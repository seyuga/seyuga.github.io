use crate::document::{Document, Position};
use crate::locale;
use crate::session::{self, OpenTab};
use encoding_rs::{Encoding, UTF_8};
use gtk::{gdk, gio, glib, prelude::*};
use std::cell::{Cell, RefCell};
use std::collections::HashMap;
use std::io;
use std::path::PathBuf;
use std::rc::Rc;
use std::sync::mpsc;
use std::time::Duration;

mod find;
mod reorder;
mod status;

use find::FindPanel;
use status::Status;

#[cfg(test)]
mod tests;

pub const APP_ID: &str = "io.github.seyuga.tafi";
pub const APP_NAME: &str = "tafi";

const ENCODINGS: &[(&str, &str)] = &[
    ("UTF-8", "utf-8"),
    ("UTF-16 LE", "utf-16le"),
    ("UTF-16 BE", "utf-16be"),
    ("Windows-1250", "windows-1250"),
    ("Windows-1251", "windows-1251"),
    ("Windows-1252 / Latin-1", "windows-1252"),
    ("Windows-1253", "windows-1253"),
    ("Windows-1254", "windows-1254"),
    ("Windows-1255", "windows-1255"),
    ("Windows-1256", "windows-1256"),
    ("Windows-1257", "windows-1257"),
    ("Windows-1258", "windows-1258"),
    ("Windows-874", "windows-874"),
    ("KOI8-R", "koi8-r"),
    ("KOI8-U", "koi8-u"),
    ("IBM866", "ibm866"),
    ("Mac Cyrillic", "x-mac-cyrillic"),
    ("ISO-8859-2", "iso-8859-2"),
    ("ISO-8859-3", "iso-8859-3"),
    ("ISO-8859-4", "iso-8859-4"),
    ("ISO-8859-5", "iso-8859-5"),
    ("ISO-8859-6", "iso-8859-6"),
    ("ISO-8859-7", "iso-8859-7"),
    ("ISO-8859-8", "iso-8859-8"),
    ("ISO-8859-10", "iso-8859-10"),
    ("ISO-8859-13", "iso-8859-13"),
    ("ISO-8859-14", "iso-8859-14"),
    ("ISO-8859-15", "iso-8859-15"),
    ("ISO-8859-16", "iso-8859-16"),
    ("Shift_JIS", "shift_jis"),
    ("EUC-JP", "euc-jp"),
    ("ISO-2022-JP", "iso-2022-jp"),
    ("EUC-KR", "euc-kr"),
    ("GBK", "gbk"),
    ("GB18030", "gb18030"),
    ("Big5", "big5"),
];

type Completion = Box<dyn FnOnce(bool)>;

struct Tab {
    model: RefCell<Document>,
    page: Cell<usize>,
    scroller: gtk::ScrolledWindow,
    content: gtk::Box,
    gutter: gtk::Revealer,
    gutter_draw: gtk::DrawingArea,
    outline: gtk::DrawingArea,
    zoom: Cell<i32>,
    view: gtk::TextView,
    label: gtk::Label,
    dirty: Cell<bool>,
    saving: Cell<bool>,
    changed: Cell<bool>,
    edited_buffers: RefCell<HashMap<usize, gtk::TextBuffer>>,
    revision: Cell<u64>,
    search: RefCell<(String, u64)>,
    searching: Cell<bool>,
}

impl Tab {
    fn new(model: Document) -> Rc<Self> {
        let view = gtk::TextView::builder()
            .monospace(true)
            .left_margin(8)
            .right_margin(8)
            .top_margin(6)
            .bottom_margin(6)
            .wrap_mode(if model.pages() > 1 {
                gtk::WrapMode::None
            } else {
                gtk::WrapMode::WordChar
            })
            .build();
        view.add_css_class("editor-text");
        let scroller = gtk::ScrolledWindow::builder()
            .child(&view)
            .hexpand(true)
            .build();
        let gutter_draw = gtk::DrawingArea::builder().content_width(64).build();
        gutter_draw.add_css_class("editor-gutter");
        let gutter = gtk::Revealer::builder()
            .transition_type(gtk::RevealerTransitionType::SlideRight)
            .transition_duration(165)
            .child(&gutter_draw)
            .build();
        let content = gtk::Box::new(gtk::Orientation::Horizontal, 0);
        content.append(&gutter);
        content.append(&scroller);
        let label = gtk::Label::new(None);
        label.add_css_class("editor-tab-label");
        Rc::new(Self {
            model: RefCell::new(model),
            scroller,
            content,
            gutter,
            gutter_draw,
            outline: gtk::DrawingArea::new(),
            zoom: Cell::new(100),
            view,
            label,
            page: Cell::new(0),
            dirty: Cell::new(false),
            changed: Cell::new(false),
            saving: Cell::new(false),
            edited_buffers: RefCell::new(HashMap::new()),
            revision: Cell::new(0),
            search: RefCell::new((String::new(), 0)),
            searching: Cell::new(false),
        })
    }

    fn name(&self) -> String {
        self.model
            .borrow()
            .path()
            .and_then(|path| path.file_name())
            .map_or_else(
                || locale::tr("Без имени").into_owned(),
                |name| name.to_string_lossy().into_owned(),
            )
    }

    fn update_label(&self) {
        let name = self.name();
        let dot = if self.dirty.get() { "• " } else { "" };
        let title = format!("{dot}{name}");
        let long = title.chars().take(29).count() > 28;
        if long != (self.label.width_chars() == 28) {
            self.label.set_width_chars(if long { 28 } else { -1 });
            self.label.set_ellipsize(if long {
                gtk::pango::EllipsizeMode::Middle
            } else {
                gtk::pango::EllipsizeMode::None
            });
        }
        self.label.set_label(&title);
        let model = self.model.borrow();
        self.label
            .set_tooltip_text(model.path().map(|path| path.to_string_lossy()).as_deref());
    }

    fn synchronize(&self) {
        if self.changed.replace(false) {
            let buffer = self.view.buffer();
            let text = buffer.text(&buffer.start_iter(), &buffer.end_iter(), true);
            self.model
                .borrow_mut()
                .replace_page(self.page.get(), text.to_string());
        }
    }

    fn snapshot(&self) -> Document {
        self.synchronize();
        self.model.borrow().clone()
    }

    fn bind_page(
        self: &Rc<Self>,
        state: &Rc<Workspace>,
        page: usize,
        first: Option<String>,
    ) -> io::Result<()> {
        self.synchronize();
        let stored = self.edited_buffers.borrow().get(&page).cloned();
        let buffer = if let Some(buffer) = stored {
            buffer
        } else {
            let text = match first {
                Some(text) => text,
                None => self.model.borrow().text(page)?,
            };
            let buffer = gtk::TextBuffer::new(None);
            buffer.set_enable_undo(false);
            buffer.set_text(&text);
            buffer.set_enable_undo(true);
            let weak_tab = Rc::downgrade(self);
            let weak_state = Rc::downgrade(state);
            buffer.connect_changed(move |buffer| {
                let (Some(tab), Some(state)) = (weak_tab.upgrade(), weak_state.upgrade()) else {
                    return;
                };
                tab.edited_buffers
                    .borrow_mut()
                    .entry(page)
                    .or_insert_with(|| buffer.clone());
                if tab.page.get() == page {
                    tab.dirty.set(true);
                    tab.changed.set(true);
                    tab.revision.set(tab.revision.get() + 1);
                    tab.search.borrow_mut().1 = 0;
                    tab.update_label();
                    state.refresh();
                }
            });
            let weak_tab = Rc::downgrade(self);
            let weak_state = Rc::downgrade(state);
            buffer.connect_mark_set(move |_, _, mark| {
                if matches!(mark.name().as_deref(), Some("insert" | "selection_bound"))
                    && let (Some(tab), Some(state)) = (weak_tab.upgrade(), weak_state.upgrade())
                    && tab.page.get() == page
                {
                    state.refresh_position(&tab);
                }
            });
            buffer
        };
        self.page.set(page);
        self.view.set_buffer(Some(&buffer));
        self.gutter_draw.queue_draw();
        state.refresh();
        Ok(())
    }

    fn position(&self) -> Position {
        let mut position = self.model.borrow().before_page(self.page.get());
        let buffer = self.view.buffer();
        let iter = buffer.iter_at_mark(&buffer.get_insert());
        position.advance(Position {
            line: iter.line() as usize,
            column: iter.line_offset() as usize,
        });
        position
    }

    fn scroll_to(&self, iter: &gtk::TextIter) {
        let mut iter = *iter;
        self.view.scroll_to_iter(&mut iter, 0.1, false, 0.0, 0.0);
    }

    fn line_count(&self) -> usize {
        self.model
            .borrow()
            .lines_with_page(self.page.get(), self.view.buffer().line_count() as usize)
    }

    fn update_gutter_width(&self, lines: usize) {
        let digits = lines.max(999).ilog10() as i32 + 1;
        let width = ((17 + 7 * digits) * self.zoom.get() / 100).max(24);
        if self.gutter_draw.content_width() != width {
            self.gutter_draw.set_content_width(width);
        }
    }
}

pub struct Workspace {
    window: gtk::ApplicationWindow,
    notebook: gtk::Notebook,
    menu: gtk::PopoverMenuBar,
    tabs: RefCell<Vec<Rc<Tab>>>,
    status: Status,
    zoom: Cell<i32>,
    zoom_provider: gtk::CssProvider,
    scroll_zoom: Cell<f64>,
    progress: gtk::Label,
    page_controls: gtk::Box,
    page_count: gtk::Label,
    previous_page: gtk::Button,
    next_page: gtk::Button,
    find_panel: FindPanel,
    query: gtk::Entry,
    search_info: gtk::Label,
    allow_close: Cell<bool>,
    ready: Cell<bool>,
    restoring: Cell<bool>,
    theme_signal: RefCell<Option<gio::SignalSubscription>>,
}

impl Workspace {
    pub fn new(app: &gtk::Application) -> Rc<Self> {
        if let Some(settings) = gtk::Settings::default() {
            settings.set_gtk_error_bell(false);
        }
        let stylesheet = gtk::CssProvider::new();
        stylesheet.load_from_data(include_str!("editor.css"));
        let window = gtk::ApplicationWindow::builder()
            .application(app)
            .title(APP_NAME)
            .default_width(850)
            .default_height(590)
            .build();
        gtk::style_context_add_provider_for_display(
            &WidgetExt::display(&window),
            &stylesheet,
            gtk::STYLE_PROVIDER_PRIORITY_APPLICATION,
        );
        let zoom_provider = gtk::CssProvider::new();
        gtk::style_context_add_provider_for_display(
            &WidgetExt::display(&window),
            &zoom_provider,
            gtk::STYLE_PROVIDER_PRIORITY_APPLICATION + 1,
        );
        gtk::Window::set_default_icon_name(APP_ID);
        window.add_css_class("editor-window");
        let column = gtk::Box::new(gtk::Orientation::Vertical, 0);
        let menu = gtk::PopoverMenuBar::from_model(Some(&menus()));
        menu.add_css_class("editor-menu");
        column.append(&menu);

        let search_row = gtk::Box::new(gtk::Orientation::Horizontal, 4);
        let query = gtk::Entry::builder()
            .placeholder_text(locale::tr("Найти в документе").as_ref())
            .width_chars(12)
            .hexpand(true)
            .build();
        let find_previous = icon_button(
            "go-up-symbolic",
            locale::tr("Предыдущее совпадение (Shift+F3)").as_ref(),
            "editor-icon",
        );
        find_previous.set_action_name(Some("win.find-previous"));
        let find_next = icon_button(
            "go-down-symbolic",
            locale::tr("Следующее совпадение (F3)").as_ref(),
            "editor-icon",
        );
        find_next.set_action_name(Some("win.find-next"));
        let search_info = gtk::Label::new(None);
        search_info.add_css_class("editor-search-info");
        search_info.set_ellipsize(gtk::pango::EllipsizeMode::End);
        search_info.set_xalign(0.0);
        let feedback = gtk::Revealer::builder()
            .child(&search_info)
            .transition_type(gtk::RevealerTransitionType::SlideDown)
            .transition_duration(150)
            .build();
        let weak = feedback.downgrade();
        search_info.connect_label_notify(move |label| {
            if let Some(feedback) = weak.upgrade() {
                feedback.set_reveal_child(!label.text().is_empty());
            }
        });
        search_row.append(&query);
        search_row.append(&find_previous);
        search_row.append(&find_next);
        let search = gtk::Box::new(gtk::Orientation::Vertical, 3);
        search.append(&search_row);
        search.append(&feedback);

        let notebook = gtk::Notebook::builder()
            .vexpand(true)
            .scrollable(true)
            .show_border(false)
            .build();
        notebook.add_css_class("editor-notebook");
        let mut child = notebook.first_child();
        while let Some(widget) = child {
            child = widget.next_sibling();
            if let Ok(stack) = widget.downcast::<gtk::Stack>() {
                stack.set_transition_type(gtk::StackTransitionType::None);
            }
        }
        let find_panel = FindPanel::new(&notebook, &search);
        column.append(find_panel.widget());
        // Collapsed fields must not leave the Box's inter-child spacing behind.
        let status = gtk::Box::new(gtk::Orientation::Horizontal, 0);
        status.add_css_class("editor-status");
        let progress = gtk::Label::new(None);
        progress.add_css_class("editor-progress");
        progress.set_halign(gtk::Align::Start);
        progress.set_hexpand(true);
        progress.set_ellipsize(gtk::pango::EllipsizeMode::End);
        let page_controls = gtk::Box::new(gtk::Orientation::Horizontal, 4);
        let previous_page = icon_button(
            "go-previous-symbolic",
            locale::tr("Предыдущая часть файла").as_ref(),
            "editor-icon",
        );
        let next_page = icon_button(
            "go-next-symbolic",
            locale::tr("Следующая часть файла").as_ref(),
            "editor-icon",
        );
        let page_count = gtk::Label::new(None);
        page_count.set_ellipsize(gtk::pango::EllipsizeMode::End);
        page_controls.append(&previous_page);
        page_controls.append(&page_count);
        page_controls.append(&next_page);
        let find = icon_button(
            "edit-find-symbolic",
            locale::tr("Найти в документе (Ctrl+F)").as_ref(),
            "editor-find",
        );
        find.set_action_name(Some("win.find-toggle"));
        let preferences = Status::new(&status, &progress, &page_controls, &find);
        column.append(&status);
        window.set_child(Some(&column));
        let state = Rc::new(Self {
            window,
            notebook,
            menu,
            status: preferences,
            zoom: Cell::new(100),
            zoom_provider,
            scroll_zoom: Cell::new(0.0),
            progress,
            page_controls,
            page_count,
            previous_page,
            next_page,
            find_panel,
            query,
            search_info,
            tabs: RefCell::new(Vec::new()),
            allow_close: Cell::new(false),
            ready: Cell::new(false),
            restoring: Cell::new(false),
            theme_signal: RefCell::new(None),
        });
        state.install_actions(app);
        Status::connect(&state);
        FindPanel::connect(&state);
        state.follow_system_theme();
        let weak = Rc::downgrade(&state);
        state.notebook.connect_switch_page(move |_, _, _| {
            let weak = weak.clone();
            glib::idle_add_local_once(move || {
                if let Some(state) = weak.upgrade() {
                    state.search_info.set_text("");
                    for tab in state.tabs.borrow().iter() {
                        tab.outline.queue_draw();
                    }
                    state.refresh();
                    state.persist_session();
                }
            });
        });
        let weak = Rc::downgrade(&state);
        state.window.connect_close_request(move |_| {
            weak.upgrade().map_or(glib::Propagation::Proceed, |state| {
                state.confirm_window_close()
            })
        });
        let weak = Rc::downgrade(&state);
        state.query.connect_activate(move |_| {
            if let Some(state) = weak.upgrade() {
                state.search();
            }
        });
        for (button, step) in [(&state.previous_page, -1), (&state.next_page, 1)] {
            let weak = Rc::downgrade(&state);
            button.connect_clicked(move |_| {
                if let Some(state) = weak.upgrade()
                    && let Some(tab) = state.current()
                {
                    state.step_page(&tab, step);
                }
            });
        }
        state.add_tab(Document::empty(), String::new());
        state.ready.set(true);
        state
    }

    pub fn restore_session(self: &Rc<Self>) {
        let Ok((saved_tabs, active)) = session::load() else {
            return;
        };
        if saved_tabs.is_empty() {
            return;
        }
        self.restoring.set(true);
        self.progress
            .set_text(locale::tr("Восстанавливаю вкладки…").as_ref());
        let weak = Rc::downgrade(self);
        worker(
            move || {
                let opened = saved_tabs
                    .into_iter()
                    .enumerate()
                    .map(|(index, saved)| {
                        let encoding =
                            Encoding::for_label(saved.encoding.as_bytes()).unwrap_or(UTF_8);
                        (
                            index,
                            Document::open_with_encoding(&saved.path, encoding).and_then(
                                |document| {
                                    let first = document.text(0)?;
                                    Ok((document, first))
                                },
                            ),
                        )
                    })
                    .collect::<Vec<_>>();
                Ok(opened)
            },
            move |result| {
                let Some(state) = weak.upgrade() else { return };
                let Ok(opened) = result else {
                    state.restoring.set(false);
                    state.progress.set_text("");
                    return;
                };
                for tab in state.tabs.borrow().clone() {
                    state.remove_tab(&tab);
                }
                let mut restored: usize = 0;
                let mut selected_page = None;
                for (saved_index, result) in opened {
                    if let Ok((document, first)) = result {
                        if saved_index == active {
                            selected_page = Some(restored as u32);
                        }
                        state.add_tab(document, first);
                        restored += 1;
                    }
                }
                if restored == 0 {
                    state.add_tab(Document::empty(), String::new());
                } else {
                    state
                        .notebook
                        .set_current_page(Some(selected_page.unwrap_or(0)));
                }
                state.restoring.set(false);
                state.progress.set_text("");
                state.persist_session();
            },
        );
    }

    fn persist_session(&self) {
        if !self.ready.get() || self.restoring.get() {
            return;
        }
        let current = self.current();
        let tabs = self.tabs.borrow();
        let mut saved = Vec::new();
        let mut active = 0;
        for tab in tabs.iter() {
            let model = tab.model.borrow();
            if let Some(path) = model.path() {
                if current
                    .as_ref()
                    .is_some_and(|current| Rc::ptr_eq(current, tab))
                {
                    active = saved.len();
                }
                saved.push(OpenTab {
                    path: path.to_path_buf(),
                    encoding: model.source_encoding().name().to_ascii_lowercase(),
                });
            }
        }
        let _ = session::save(&saved, active);
    }

    pub fn present(&self) {
        if let Some(tab) = self.current() {
            gtk::prelude::GtkWindowExt::set_focus(&self.window, Some(&tab.view));
        }
        self.window.present();
    }

    fn add_tab(self: &Rc<Self>, model: Document, first: String) {
        let reusable = self.current().filter(|tab| {
            tab.model.borrow().path().is_none() && !tab.dirty.get() && !tab.saving.get()
        });
        let tab = Tab::new(model);
        tab.zoom.set(self.zoom.get());
        let tab_label = gtk::Box::new(gtk::Orientation::Horizontal, 4);
        tab_label.append(&tab.label);
        let close = icon_button(
            "window-close-symbolic",
            "Закрыть вкладку",
            "editor-tab-close",
        );
        tab_label.append(&close);
        let weak_state = Rc::downgrade(self);
        let weak_tab = Rc::downgrade(&tab);
        close.connect_clicked(move |_| {
            if let (Some(state), Some(tab)) = (weak_state.upgrade(), weak_tab.upgrade()) {
                state.close_tab(tab);
            }
        });
        tab_label.set_margin_start(14);
        tab_label.set_margin_end(14);
        let overlay = gtk::Overlay::new();
        overlay.set_child(Some(&tab_label));
        tab.outline.set_can_target(false);
        tab.outline.set_hexpand(true);
        tab.outline.set_vexpand(true);
        overlay.add_overlay(&tab.outline);
        let weak_state = Rc::downgrade(self);
        let weak_tab = Rc::downgrade(&tab);
        tab.outline
            .set_draw_func(move |area, context, width, height| {
                let (Some(state), Some(tab)) = (weak_state.upgrade(), weak_tab.upgrade()) else {
                    return;
                };
                if !state
                    .current()
                    .is_some_and(|active| Rc::ptr_eq(&active, &tab))
                {
                    return;
                }
                let ink = area.color();
                let w = f64::from(width);
                let h = f64::from(height);
                if w < 32.0 || h < 12.0 {
                    return;
                }
                context.set_line_width(1.0);
                let edge = (ink.red() as f64, ink.green() as f64, ink.blue() as f64);
                let gradient = gtk::cairo::LinearGradient::new(0.0, 0.0, w, 0.0);
                gradient.add_color_stop_rgba(0.0, edge.0, edge.1, edge.2, 0.15);
                gradient.add_color_stop_rgba((8.0 / w).min(0.5), 0.749, 0.502, 0.502, 0.9);
                gradient.add_color_stop_rgba(1.0 - (8.0 / w).min(0.5), 0.749, 0.502, 0.502, 0.9);
                gradient.add_color_stop_rgba(1.0, edge.0, edge.1, edge.2, 0.15);
                let _ = context.set_source(&gradient);
                // Bend the two ends into the notebook header divider.
                context.move_to(0.0, h - 0.5);
                context.curve_to(4.0, h - 0.5, 6.0, h - 2.5, 6.0, h - 6.0);
                context.line_to(6.0, 10.0);
                context.curve_to(6.0, 4.5, 10.0, 0.5, 15.5, 0.5);
                context.line_to(w - 15.5, 0.5);
                context.curve_to(w - 10.0, 0.5, w - 6.0, 4.5, w - 6.0, 10.0);
                context.line_to(w - 6.0, h - 6.0);
                context.curve_to(w - 6.0, h - 2.5, w - 4.0, h - 0.5, w, h - 0.5);
                let _ = context.stroke();
            });
        let index = self.notebook.append_page(&tab.content, Some(&overlay));
        self.notebook.set_tab_reorderable(&tab.content, true);
        self.tabs.borrow_mut().push(tab.clone());
        tab.update_label();
        if let Err(error) = tab.bind_page(self, 0, Some(first)) {
            self.error("Не удалось отобразить файл", &error);
        }
        self.notebook.set_current_page(Some(index));
        if tab.model.borrow().path().is_some()
            && let Some(old) = reusable
        {
            self.remove_tab(&old);
        }
        self.persist_session();
        let scroll = gtk::EventControllerScroll::new(gtk::EventControllerScrollFlags::VERTICAL);
        scroll.set_propagation_phase(gtk::PropagationPhase::Capture);
        let weak_state = Rc::downgrade(self);
        let weak_tab = Rc::downgrade(&tab);
        scroll.connect_scroll(move |controller, _, delta| {
            let (Some(state), Some(tab)) = (weak_state.upgrade(), weak_tab.upgrade()) else {
                return glib::Propagation::Proceed;
            };
            if controller
                .current_event_state()
                .contains(gdk::ModifierType::CONTROL_MASK)
            {
                let mut accumulated = state.scroll_zoom.get() + delta;
                while accumulated.abs() >= 1.0 {
                    state.change_zoom(if accumulated < 0.0 { 10 } else { -10 });
                    accumulated -= accumulated.signum();
                }
                state.scroll_zoom.set(accumulated);
                return glib::Propagation::Stop;
            }
            state.scroll_zoom.set(0.0);
            let bar = tab.scroller.vadjustment();
            let boundary = if delta > 0.0 {
                bar.value() >= bar.upper() - bar.page_size() - 0.5
            } else {
                delta < 0.0 && bar.value() <= bar.lower() + 0.5
            };
            if boundary && state.step_page(&tab, if delta > 0.0 { 1 } else { -1 }) {
                glib::Propagation::Stop
            } else {
                glib::Propagation::Proceed
            }
        });
        tab.scroller.add_controller(scroll);
        let keys = gtk::EventControllerKey::new();
        keys.set_propagation_phase(gtk::PropagationPhase::Capture);
        let state = Rc::downgrade(self);
        let view = Rc::downgrade(&tab);
        keys.connect_key_pressed(move |_, key, _, mods| {
            let (Some(state), Some(tab)) = (state.upgrade(), view.upgrade()) else {
                return glib::Propagation::Proceed;
            };
            if mods.contains(gdk::ModifierType::CONTROL_MASK)
                && !mods.contains(gdk::ModifierType::SHIFT_MASK)
                && matches!(key, gdk::Key::Home | gdk::Key::End)
                && tab.model.borrow().pages() > 1
            {
                let last = key == gdk::Key::End;
                let page = if last {
                    tab.model.borrow().pages() - 1
                } else {
                    0
                };
                state.visit_page(&tab, page, last);
                return glib::Propagation::Stop;
            }
            glib::Propagation::Proceed
        });
        tab.scroller.add_controller(keys);
        tab.gutter.set_reveal_child(self.status.has_line_numbers());
        let weak_tab = Rc::downgrade(&tab);
        tab.gutter_draw
            .set_draw_func(move |area, context, width, height| {
                if let Some(tab) = weak_tab.upgrade() {
                    draw_line_numbers(&tab, area, context, width, height);
                }
            });
        let gutter = tab.gutter_draw.downgrade();
        let adjustment = tab.scroller.vadjustment();
        adjustment.connect_value_changed(move |_| {
            if let Some(gutter) = gutter.upgrade() {
                gutter.queue_draw();
            }
        });
        let gutter = tab.gutter_draw.downgrade();
        adjustment.connect_changed(move |_| {
            if let Some(gutter) = gutter.upgrade() {
                gutter.queue_draw();
            }
        });
        tab.view.grab_focus();
        self.refresh();
    }

    fn current(&self) -> Option<Rc<Tab>> {
        let child = self.notebook.nth_page(self.notebook.current_page())?;
        self.tabs
            .borrow()
            .iter()
            .find(|tab| tab.content.upcast_ref::<gtk::Widget>() == &child)
            .cloned()
    }

    fn change_zoom(&self, delta: i32) {
        let zoom = (self.zoom.get() + delta).clamp(50, 300);
        self.zoom.set(zoom);
        self.zoom_provider.load_from_data(&format!(
            "textview.editor-text {{ font-size: {:.2}em; }}",
            zoom as f64 / 100.0
        ));
        self.status.show("zoom", Some(&format!("{zoom}%")));
        for tab in self.tabs.borrow().iter() {
            tab.zoom.set(zoom);
            if tab.gutter.reveals_child() {
                tab.update_gutter_width(tab.line_count());
            }
            tab.gutter_draw.queue_draw();
        }
    }

    fn refresh(&self) {
        if let Some(tab) = self.current() {
            let count = tab.model.borrow().pages();
            let page = tab.page.get();
            self.page_controls.set_visible(count > 1);
            self.page_count.set_text(&format!(
                "{}{}{}{}",
                locale::tr("Часть "),
                page + 1,
                locale::tr(" из "),
                count
            ));
            self.previous_page.set_sensitive(page > 0);
            self.next_page.set_sensitive(page + 1 < count);
            self.window.set_title(Some(&tab.name()));
            let encoding = tab.model.borrow().encoding().name();
            self.status.show("encoding", Some(encoding));
            if let Some(action) = self
                .window
                .lookup_action("encoding")
                .and_downcast::<gio::SimpleAction>()
            {
                action.set_state(&encoding.to_ascii_lowercase().to_variant());
            }
            self.status
                .show("zoom", Some(&format!("{}%", self.zoom.get())));
            self.status.show(
                "tabs",
                Some(&format!(
                    "{}{}",
                    locale::tr("Вкладки: "),
                    self.notebook.n_pages()
                )),
            );
            let size = tab.model.borrow().disk_bytes().map(status::file_size);
            self.status.show("size", size.as_deref());
            let show_total = self.status.enabled("lines");
            let lines = if tab.gutter.reveals_child() || show_total {
                let count = tab.line_count();
                tab.update_gutter_width(count);
                show_total.then(|| format!("{}{count}", locale::tr("Всего строк: ")))
            } else {
                None
            };
            self.status.show("lines", lines.as_deref());
            let saved_state = if tab.dirty.get() {
                locale::tr("Есть правки").into_owned()
            } else {
                locale::tr("Без правок").into_owned()
            };
            self.status.show("saved", Some(&saved_state));
            if let Some(action) = self
                .window
                .lookup_action("wrap")
                .and_downcast::<gio::SimpleAction>()
            {
                action.set_state(&(tab.view.wrap_mode() != gtk::WrapMode::None).to_variant());
            }
            self.refresh_position(&tab);
        }
    }

    fn refresh_position(&self, tab: &Rc<Tab>) {
        if self
            .current()
            .is_some_and(|active| Rc::ptr_eq(&active, tab))
        {
            let position = tab.position();
            self.status.show(
                "line",
                Some(&format!(
                    "{}{value}",
                    locale::tr("Строка "),
                    value = position.line + 1
                )),
            );
            self.status.show(
                "column",
                Some(&format!(
                    "{}{value}",
                    locale::tr("Столбец "),
                    value = position.column + 1
                )),
            );
            let selected = tab.view.buffer().selection_bounds().map(|(start, end)| {
                format!(
                    "{}{}",
                    locale::tr("Выделено: "),
                    end.offset() - start.offset()
                )
            });
            self.status.show("selection", selected.as_deref());
            tab.gutter_draw.queue_draw();
        }
    }

    fn step_page(self: &Rc<Self>, tab: &Rc<Tab>, delta: isize) -> bool {
        let Some(next) = tab.page.get().checked_add_signed(delta) else {
            return false;
        };
        if next >= tab.model.borrow().pages() {
            return false;
        }
        self.visit_page(tab, next, delta < 0)
    }

    fn visit_page(self: &Rc<Self>, tab: &Rc<Tab>, page: usize, at_end: bool) -> bool {
        match tab.bind_page(self, page, None) {
            Ok(()) => {
                let buffer = tab.view.buffer();
                let iter = if at_end {
                    buffer.end_iter()
                } else {
                    buffer.start_iter()
                };
                buffer.place_cursor(&iter);
                tab.scroll_to(&iter);
                true
            }
            Err(error) => {
                self.error(
                    locale::tr("Не удалось прочитать часть файла").as_ref(),
                    &error,
                );
                false
            }
        }
    }

    fn open_dialog(self: &Rc<Self>) {
        let dialog = gtk::FileDialog::builder()
            .title(locale::tr("Открыть файл").as_ref())
            .build();
        let weak = Rc::downgrade(self);
        dialog.open_multiple(Some(&self.window), gio::Cancellable::NONE, move |result| {
            if let (Some(state), Ok(files)) = (weak.upgrade(), result) {
                for path in files
                    .iter::<gio::File>()
                    .flatten()
                    .filter_map(|file| file.path())
                {
                    state.open_path(path);
                }
            }
        });
    }

    pub fn open_path(self: &Rc<Self>, path: PathBuf) {
        self.open_path_with_encoding(path, None);
    }

    fn open_path_with_encoding(
        self: &Rc<Self>,
        path: PathBuf,
        encoding: Option<&'static Encoding>,
    ) {
        self.progress
            .set_text(locale::tr("Открываю файл…").as_ref());
        let weak = Rc::downgrade(self);
        let worker_path = path.clone();
        worker(
            move || {
                let doc = match encoding {
                    Some(encoding) => Document::open_with_encoding(&worker_path, encoding)?,
                    None => Document::open(&worker_path)?,
                };
                let first = doc.text(0)?;
                Ok((doc, first))
            },
            move |result| {
                let Some(state) = weak.upgrade() else { return };
                state.progress.set_text("");
                match result {
                    Ok((doc, first)) => {
                        let existing = state
                            .tabs
                            .borrow()
                            .iter()
                            .find(|tab| tab.model.borrow().path() == doc.path())
                            .cloned();
                        if let Some(tab) = existing {
                            state
                                .notebook
                                .set_current_page(state.notebook.page_num(&tab.content));
                            tab.view.grab_focus();
                        } else {
                            state.add_tab(doc, first);
                        }
                    }
                    Err(error) => {
                        if encoding.is_none()
                            && error.kind() == io::ErrorKind::InvalidData
                            && error
                                .to_string()
                                .starts_with("Файл не является текстом UTF-8:")
                        {
                            state.choose_encoding(path);
                        } else {
                            state.error(locale::tr("Не удалось открыть файл").as_ref(), &error)
                        }
                    }
                }
            },
        );
    }

    fn choose_encoding(self: &Rc<Self>, path: PathBuf) {
        self.encoding_picker(Some(path));
    }

    fn encoding_picker(self: &Rc<Self>, open_path: Option<PathBuf>) {
        let is_open = open_path.is_some();
        let dialog_title = if is_open {
            locale::tr("Выбери кодировку файла")
        } else {
            locale::tr("Кодировка текста")
        };
        let dialog = gtk::Window::builder()
            .title(dialog_title.as_ref())
            .transient_for(&self.window)
            .modal(true)
            .default_width(340)
            .build();
        dialog.add_css_class("editor-window");
        let prompt = gtk::Label::new(Some(
            if is_open {
                locale::tr("Выбери кодировку файла")
            } else {
                locale::tr("Выбери кодировку для сохранения")
            }
            .as_ref(),
        ));
        prompt.set_xalign(0.0);
        prompt.set_wrap(true);
        let labels = ENCODINGS.iter().map(|(name, _)| *name).collect::<Vec<_>>();
        let dropdown = gtk::DropDown::from_strings(&labels);
        dropdown.set_enable_search(true);
        dropdown.set_hexpand(true);
        if is_open {
            let preferred = if locale::is_russian() {
                "windows-1251"
            } else {
                "windows-1252"
            };
            let index = ENCODINGS
                .iter()
                .position(|(_, label)| *label == preferred)
                .unwrap_or(0);
            dropdown.set_selected(index as u32);
        } else if let Some(tab) = self.current() {
            let current = tab.model.borrow().encoding();
            if let Some(index) = ENCODINGS
                .iter()
                .position(|(_, label)| Encoding::for_label(label.as_bytes()) == Some(current))
            {
                dropdown.set_selected(index as u32);
            }
        } else {
            dropdown.set_selected(0);
        }
        let buttons = gtk::Box::new(gtk::Orientation::Horizontal, 8);
        buttons.set_halign(gtk::Align::End);
        let cancel = gtk::Button::with_label(locale::tr("Отмена").as_ref());
        let apply_label = if is_open {
            locale::tr("Открыть")
        } else {
            locale::tr("Применить")
        };
        let apply = gtk::Button::with_label(apply_label.as_ref());
        apply.add_css_class("suggested-action");
        buttons.append(&cancel);
        buttons.append(&apply);
        let body = gtk::Box::new(gtk::Orientation::Vertical, 10);
        body.set_margin_start(16);
        body.set_margin_end(16);
        body.set_margin_top(16);
        body.set_margin_bottom(16);
        body.append(&prompt);
        if let Some(path) = open_path.as_ref() {
            let filename = gtk::Label::new(Some(
                &path.file_name().unwrap_or_default().to_string_lossy(),
            ));
            filename.set_xalign(0.0);
            filename.set_ellipsize(gtk::pango::EllipsizeMode::Middle);
            body.append(&filename);
        }
        body.append(&dropdown);
        body.append(&buttons);
        dialog.set_child(Some(&body));
        dialog.set_default_widget(Some(&apply));
        let weak_dialog = dialog.downgrade();
        cancel.connect_clicked(move |_| {
            if let Some(dialog) = weak_dialog.upgrade() {
                dialog.close();
            }
        });
        let weak_state = Rc::downgrade(self);
        let weak_dialog = dialog.downgrade();
        let selected = dropdown.downgrade();
        apply.connect_clicked(move |_| {
            let (Some(state), Some(dropdown)) = (weak_state.upgrade(), selected.upgrade()) else {
                return;
            };
            let choice = dropdown.selected() as usize;
            if let Some((_, label)) = ENCODINGS.get(choice)
                && let Some(encoding) = Encoding::for_label(label.as_bytes())
            {
                if let Some(path) = open_path.clone() {
                    state.open_path_with_encoding(path, Some(encoding));
                } else if let Some(tab) = state.current() {
                    let mut model = tab.model.borrow_mut();
                    if model.encoding() != encoding {
                        model.set_encoding(encoding);
                        tab.dirty.set(true);
                        tab.update_label();
                    }
                    state.refresh();
                }
            }
            if let Some(dialog) = weak_dialog.upgrade() {
                dialog.close();
            }
        });
        dialog.present();
    }

    fn save_tab(self: &Rc<Self>, tab: Rc<Tab>, save_as: bool, completion: Completion) {
        if tab.saving.get() {
            completion(false);
            return;
        }
        let path = tab.model.borrow().path().map(PathBuf::from);
        if let Some(path) = path.filter(|_| !save_as) {
            self.save_to(tab, path, false, completion);
            return;
        }
        let dialog = gtk::FileDialog::builder()
            .title(locale::tr("Сохранить файл").as_ref())
            .build();
        dialog.set_initial_name(Some(&tab.name()));
        let weak = Rc::downgrade(self);
        dialog.save(Some(&self.window), gio::Cancellable::NONE, move |result| {
            if let (Some(state), Some(path)) =
                (weak.upgrade(), result.ok().and_then(|file| file.path()))
            {
                state.save_to(tab, path, false, completion);
            } else {
                completion(false);
            }
        });
    }

    fn save_to(
        self: &Rc<Self>,
        tab: Rc<Tab>,
        path: PathBuf,
        overwrite: bool,
        completion: Completion,
    ) {
        if !overwrite && path.exists() && tab.model.borrow().path() != Some(&path) {
            let dialog = gtk::AlertDialog::builder()
                .message(locale::tr("Заменить существующий файл?").as_ref())
                .detail(path.to_string_lossy())
                .buttons([
                    locale::tr("Отмена").as_ref(),
                    locale::tr("Заменить").as_ref(),
                ])
                .cancel_button(0)
                .default_button(0)
                .build();
            let weak = Rc::downgrade(self);
            dialog.choose(Some(&self.window), gio::Cancellable::NONE, move |answer| {
                if let (Some(state), Ok(1)) = (weak.upgrade(), answer) {
                    state.save_to(tab, path, true, completion);
                } else {
                    completion(false);
                }
            });
            return;
        }
        let snapshot = tab.snapshot();
        tab.saving.set(true);
        tab.view.set_editable(false);
        self.progress
            .set_text(locale::tr("Сохраняю файл…").as_ref());
        let weak = Rc::downgrade(self);
        worker(
            move || snapshot.save(&path, overwrite),
            move |result| {
                let Some(state) = weak.upgrade() else { return };
                tab.saving.set(false);
                tab.view.set_editable(true);
                match result {
                    Ok(model) => {
                        tab.model.replace(model);
                        tab.dirty.set(false);
                        tab.update_label();
                        state.progress.set_text(locale::tr("Сохранено").as_ref());
                        state.persist_session();
                        state.refresh();
                        completion(true);
                    }
                    Err(error) => {
                        state.progress.set_text("");
                        state.error(locale::tr("Не удалось сохранить файл").as_ref(), &error);
                        completion(false);
                    }
                }
            },
        );
    }

    fn remove_tab(&self, tab: &Rc<Tab>) {
        let page = self.notebook.page_num(&tab.content);
        self.tabs
            .borrow_mut()
            .retain(|other| !Rc::ptr_eq(other, tab));
        if page.is_some() {
            self.notebook.remove_page(page);
        }
    }

    fn close_tab(self: &Rc<Self>, tab: Rc<Tab>) {
        if tab.saving.get() {
            return;
        }
        if !tab.dirty.get() {
            self.finish_close(&tab);
            return;
        }
        let dialog = gtk::AlertDialog::builder()
            .message(locale::tr("Сохранить изменения?").as_ref())
            .detail(tab.name())
            .buttons([
                locale::tr("Отмена").as_ref(),
                locale::tr("Закрыть без сохранения").as_ref(),
                locale::tr("Сохранить").as_ref(),
            ])
            .cancel_button(0)
            .default_button(2)
            .build();
        let weak = Rc::downgrade(self);
        dialog.choose(Some(&self.window), gio::Cancellable::NONE, move |answer| {
            let Some(state) = weak.upgrade() else { return };
            match answer {
                Ok(1) => state.finish_close(&tab),
                Ok(2) => {
                    let weak = Rc::downgrade(&state);
                    state.save_tab(
                        tab.clone(),
                        false,
                        Box::new(move |saved| {
                            if saved && let Some(state) = weak.upgrade() {
                                state.finish_close(&tab);
                            }
                        }),
                    );
                }
                _ => {}
            }
        });
    }

    fn finish_close(&self, tab: &Rc<Tab>) {
        let last_tab = matches!(self.tabs.borrow().as_slice(), [only] if Rc::ptr_eq(only, tab));
        if last_tab {
            self.remove_tab(tab);
            self.close_now();
        } else {
            self.remove_tab(tab);
            self.refresh();
            self.persist_session();
        }
    }

    fn confirm_window_close(self: &Rc<Self>) -> glib::Propagation {
        if self.allow_close.get() {
            return glib::Propagation::Proceed;
        }
        if self.tabs.borrow().iter().any(|tab| tab.saving.get()) {
            return glib::Propagation::Stop;
        }
        let dirty: Vec<_> = self
            .tabs
            .borrow()
            .iter()
            .filter(|tab| tab.dirty.get())
            .cloned()
            .collect();
        if dirty.is_empty() {
            self.persist_session();
            return glib::Propagation::Proceed;
        }
        let dialog = gtk::AlertDialog::builder()
            .message(locale::tr("Сохранить изменённые документы?").as_ref())
            .buttons([
                locale::tr("Отмена").as_ref(),
                locale::tr("Закрыть без сохранения").as_ref(),
                locale::tr("Сохранить всё").as_ref(),
            ])
            .cancel_button(0)
            .default_button(2)
            .build();
        let weak = Rc::downgrade(self);
        dialog.choose(Some(&self.window), gio::Cancellable::NONE, move |answer| {
            if let Some(state) = weak.upgrade() {
                match answer {
                    Ok(1) => state.close_now(),
                    Ok(2) => state.save_all(dirty),
                    _ => {}
                }
            }
        });
        glib::Propagation::Stop
    }

    fn save_all(self: &Rc<Self>, mut tabs: Vec<Rc<Tab>>) {
        if let Some(tab) = tabs.pop() {
            let weak = Rc::downgrade(self);
            self.save_tab(
                tab,
                false,
                Box::new(move |saved| {
                    if saved && let Some(state) = weak.upgrade() {
                        state.save_all(tabs);
                    }
                }),
            );
        } else {
            self.window.close();
        }
    }

    fn close_now(&self) {
        self.persist_session();
        self.allow_close.set(true);
        self.window.close();
    }

    fn show_search(self: &Rc<Self>) {
        FindPanel::show(self);
    }

    fn hide_search(&self) {
        self.find_panel.hide();
        self.search_info.set_text("");
        if let Some(tab) = self.current() {
            tab.view.grab_focus();
        }
    }

    fn search(self: &Rc<Self>) {
        self.search_direction(false);
    }

    fn search_direction(self: &Rc<Self>, backwards: bool) {
        let query = self.query.text().to_string();
        let Some(tab) = self.current() else { return };
        if query.is_empty() || tab.searching.replace(true) {
            return;
        }
        self.search_info.set_text(locale::tr("Ищу…").as_ref());
        let doc = tab.snapshot();
        let revision = tab.revision.get();
        let (previous, next) = &*tab.search.borrow();
        let from = if previous == &query {
            if backwards {
                next.saturating_sub(query.len() as u64)
            } else {
                *next
            }
        } else {
            let buffer = tab.view.buffer();
            let cursor = buffer.iter_at_mark(&buffer.get_insert());
            doc.byte_before_page(tab.page.get())
                + buffer.text(&buffer.start_iter(), &cursor, true).len() as u64
        };
        let needle = query.clone();
        let weak = Rc::downgrade(self);
        let weak_tab = Rc::downgrade(&tab);
        worker(
            move || doc.find_direction(&needle, from, backwards),
            move |result| {
                let (Some(state), Some(tab)) = (weak.upgrade(), weak_tab.upgrade()) else {
                    return;
                };
                tab.searching.set(false);
                if !state
                    .current()
                    .is_some_and(|current| Rc::ptr_eq(&current, &tab))
                {
                    return;
                }
                if tab.revision.get() != revision || state.query.text() != query {
                    state.search_info.set_text("");
                    return;
                }
                match result {
                    Ok(Some(found)) => {
                        if tab.page.get() != found.page
                            && let Err(error) = tab.bind_page(&state, found.page, None)
                        {
                            state.search_info.set_text("");
                            state.error(
                                locale::tr("Не удалось перейти к совпадению").as_ref(),
                                &error,
                            );
                            return;
                        }
                        let buffer = tab.view.buffer();
                        let start = buffer.iter_at_offset(found.start);
                        let end = buffer.iter_at_offset(found.end);
                        buffer.select_range(&end, &start);
                        tab.scroll_to(&start);
                        tab.search.replace((query, found.next));
                        state.search_info.set_text("");
                    }
                    Ok(None) => state
                        .search_info
                        .set_text(locale::tr("Совпадений нет").as_ref()),
                    Err(error) => {
                        state.search_info.set_text("");
                        state.error(locale::tr("Ошибка поиска").as_ref(), &error);
                    }
                }
            },
        );
    }

    fn goto(self: &Rc<Self>) {
        let dialog = gtk::Window::builder()
            .title(locale::tr("Перейти к строке").as_ref())
            .transient_for(&self.window)
            .modal(true)
            .default_width(280)
            .build();
        dialog.add_css_class("editor-window");
        let entry = gtk::Entry::builder()
            .placeholder_text(locale::tr("Номер строки").as_ref())
            .input_purpose(gtk::InputPurpose::Digits)
            .activates_default(true)
            .margin_start(12)
            .margin_end(12)
            .margin_top(12)
            .margin_bottom(12)
            .build();
        let body = gtk::Box::new(gtk::Orientation::Vertical, 0);
        let buttons = gtk::Box::new(gtk::Orientation::Horizontal, 6);
        buttons.set_halign(gtk::Align::End);
        buttons.set_margin_end(12);
        buttons.set_margin_bottom(12);
        let cancel = gtk::Button::with_label(locale::tr("Отмена").as_ref());
        let go = gtk::Button::with_label(locale::tr("Перейти").as_ref());
        go.add_css_class("suggested-action");
        buttons.append(&cancel);
        buttons.append(&go);
        body.append(&entry);
        body.append(&buttons);
        dialog.set_child(Some(&body));
        dialog.set_default_widget(Some(&go));
        let weak = dialog.downgrade();
        cancel.connect_clicked(move |_| {
            if let Some(dialog) = weak.upgrade() {
                dialog.close();
            }
        });
        let weak = Rc::downgrade(self);
        let weak_dialog = dialog.downgrade();
        let weak_entry = entry.downgrade();
        go.connect_clicked(move |_| {
            if let (Some(state), Some(dialog), Some(entry)) =
                (weak.upgrade(), weak_dialog.upgrade(), weak_entry.upgrade())
                && let Some(tab) = state.current()
            {
                tab.synchronize();
                let found = entry
                    .text()
                    .trim()
                    .parse::<usize>()
                    .ok()
                    .and_then(|line| line.checked_sub(1))
                    .and_then(|line| tab.model.borrow().page_at_line(line));
                if let Some((page, line)) = found {
                    if page != tab.page.get()
                        && let Err(error) = tab.bind_page(&state, page, None)
                    {
                        state.error(locale::tr("Не удалось перейти к строке").as_ref(), &error);
                        dialog.close();
                        return;
                    }
                    let buffer = tab.view.buffer();
                    if let Some(iter) = buffer.iter_at_line(line as i32) {
                        buffer.place_cursor(&iter);
                        tab.scroll_to(&iter);
                    }
                    dialog.close();
                    tab.view.grab_focus();
                } else {
                    entry.add_css_class("error");
                    entry.select_region(0, -1);
                    entry.set_placeholder_text(Some(locale::tr("Такой строки нет").as_ref()));
                }
            }
        });
        dialog.present();
        entry.grab_focus();
    }

    fn follow_system_theme(self: &Rc<Self>) {
        const PORTAL: &str = "org.freedesktop.portal.Desktop";
        const PATH: &str = "/org/freedesktop/portal/desktop";
        const SETTINGS: &str = "org.freedesktop.portal.Settings";
        const APPEARANCE: &str = "org.freedesktop.appearance";
        const COLOR: &str = "color-scheme";
        let state = Rc::downgrade(self);
        glib::MainContext::default().spawn_local(async move {
            let Ok(bus) = gio::bus_get_future(gio::BusType::Session).await else {
                return;
            };
            let query = (APPEARANCE, COLOR).to_variant();
            if let Ok(value) = bus
                .call_future(
                    Some(PORTAL),
                    PATH,
                    SETTINGS,
                    "Read",
                    Some(&query),
                    None,
                    gio::DBusCallFlags::NO_AUTO_START,
                    800,
                )
                .await
            {
                apply_color_scheme(value.child_value(0));
            }
            if let Some(state) = state.upgrade() {
                let subscription = bus.subscribe_to_signal(
                    Some(PORTAL),
                    Some(SETTINGS),
                    Some("SettingChanged"),
                    Some(PATH),
                    Some(APPEARANCE),
                    gio::DBusSignalFlags::NONE,
                    |signal| {
                        if let Some((_, name, value)) =
                            signal.parameters.get::<(String, String, glib::Variant)>()
                            && name == COLOR
                        {
                            apply_color_scheme(value);
                        }
                    },
                );
                state.theme_signal.replace(Some(subscription));
            }
        });
    }

    fn error(&self, title: &str, error: &io::Error) {
        let translated_title = locale::tr(title);
        let detail = error.to_string();
        let translated = locale::tr(&detail);
        let dialog = gtk::AlertDialog::builder()
            .message(translated_title.as_ref())
            .detail(translated.as_ref())
            .build();
        dialog.show(Some(&self.window));
    }

    fn retranslate(&self) {
        self.menu.set_menu_model(Some(&menus()));
        if let Some(root) = self.window.child() {
            retranslate_widget(&root);
        }
        self.status.retranslate();
        for tab in self.tabs.borrow().iter() {
            tab.update_label();
        }
        self.refresh();
    }

    fn install_actions(self: &Rc<Self>, app: &gtk::Application) {
        self.action(app, "new", &["<Primary>n"], |state| {
            state.add_tab(Document::empty(), String::new())
        });
        self.action(app, "open", &["<Primary>o"], |state| state.open_dialog());
        self.action(app, "save", &["<Primary>s"], |state| {
            if let Some(tab) = state.current() {
                state.save_tab(tab, false, Box::new(|_| {}));
            }
        });
        self.action(app, "save-as", &["<Primary><Shift>s"], |state| {
            if let Some(tab) = state.current() {
                state.save_tab(tab, true, Box::new(|_| {}));
            }
        });
        self.action(app, "close", &["<Primary>w"], |state| {
            if let Some(tab) = state.current() {
                state.close_tab(tab);
            }
        });
        self.action(app, "quit", &["<Primary>q"], |state| state.window.close());
        self.action(app, "find", &["<Primary>f"], |state| state.show_search());
        self.action(app, "find-close", &[], |state| state.hide_search());
        self.action(app, "find-toggle", &[], |state| {
            if state.find_panel.is_open() {
                state.hide_search();
            } else {
                state.show_search();
            }
        });
        self.action(app, "status-options", &[], |state| {
            let weak = Rc::downgrade(state);
            glib::idle_add_local_once(move || {
                if let Some(state) = weak.upgrade() {
                    state.status.open_settings();
                }
            });
        });
        self.action(app, "encoding-more", &[], |state| {
            state.encoding_picker(None)
        });
        let language = gio::SimpleAction::new_stateful(
            "language",
            Some(glib::VariantTy::STRING),
            &locale::preference().key().to_variant(),
        );
        let weak = Rc::downgrade(self);
        language.connect_change_state(move |action, value| {
            let Some(mode) = value.and_then(glib::Variant::get::<String>) else {
                return;
            };
            let Some(preference) = locale::Preference::from_key(&mode) else {
                return;
            };
            if let Some(state) = weak.upgrade() {
                match locale::set_preference(preference) {
                    Ok(()) => {
                        action.set_state(&mode.to_variant());
                        state.retranslate();
                    }
                    Err(error) => state.error("Не удалось сохранить выбор языка", &error),
                }
            }
        });
        self.window.add_action(&language);
        let encoding = gio::SimpleAction::new_stateful(
            "encoding",
            Some(glib::VariantTy::STRING),
            &UTF_8.name().to_ascii_lowercase().to_variant(),
        );
        let weak = Rc::downgrade(self);
        encoding.connect_change_state(move |action, value| {
            let Some(mode) = value.and_then(glib::Variant::get::<String>) else {
                return;
            };
            let Some(encoding) = Encoding::for_label(mode.as_bytes()) else {
                return;
            };
            if let Some(state) = weak.upgrade() {
                if let Some(tab) = state.current() {
                    let mut model = tab.model.borrow_mut();
                    if model.encoding() != encoding {
                        model.set_encoding(encoding);
                        tab.dirty.set(true);
                        tab.update_label();
                    }
                    action.set_state(&encoding.name().to_ascii_lowercase().to_variant());
                    state.refresh();
                }
            }
        });
        self.window.add_action(&encoding);
        self.action(
            app,
            "zoom-in",
            &["<Primary>plus", "<Primary>equal"],
            |state| state.change_zoom(10),
        );
        self.action(app, "zoom-out", &["<Primary>minus"], |state| {
            state.change_zoom(-10)
        });
        self.action(app, "zoom-reset", &["<Primary>0"], |state| {
            state.change_zoom(100 - state.zoom.get())
        });
        self.action(app, "find-next", &["F3"], |state| state.search());
        self.action(app, "find-previous", &["<Shift>F3"], |state| {
            state.search_direction(true)
        });
        self.action(app, "goto", &["<Primary>g"], |state| state.goto());
        self.action(app, "undo", &[], |state| {
            if let Some(tab) = state.current()
                && !tab.saving.get()
            {
                tab.view.buffer().undo();
            }
        });
        self.action(app, "redo", &[], |state| {
            if let Some(tab) = state.current()
                && !tab.saving.get()
            {
                tab.view.buffer().redo();
            }
        });
        let wrap = gio::SimpleAction::new_stateful("wrap", None, &true.to_variant());
        let weak = Rc::downgrade(self);
        wrap.connect_change_state(move |action, value| {
            if let (Some(state), Some(enabled)) =
                (weak.upgrade(), value.and_then(glib::Variant::get::<bool>))
                && let Some(tab) = state.current()
            {
                tab.view.set_wrap_mode(if enabled {
                    gtk::WrapMode::WordChar
                } else {
                    gtk::WrapMode::None
                });
                action.set_state(&enabled.to_variant());
                tab.gutter_draw.queue_draw();
            }
        });
        self.window.add_action(&wrap);
    }

    fn action(
        self: &Rc<Self>,
        app: &gtk::Application,
        name: &str,
        keys: &[&str],
        run: impl Fn(&Rc<Self>) + 'static,
    ) {
        let action = gio::SimpleAction::new(name, None);
        let weak = Rc::downgrade(self);
        action.connect_activate(move |_, _| {
            if let Some(state) = weak.upgrade() {
                run(&state);
            }
        });
        self.window.add_action(&action);
        app.set_accels_for_action(&format!("win.{name}"), keys);
    }
}

fn draw_line_numbers(
    tab: &Tab,
    area: &gtk::DrawingArea,
    context: &gtk::cairo::Context,
    width: i32,
    height: i32,
) {
    let view = &tab.view;
    let bounds = view.visible_rect();
    let offset = tab.model.borrow().before_page(tab.page.get()).line;
    let (mut iter, _) = view.line_at_y(bounds.y());
    let color = area.color();
    context.select_font_face(
        "monospace",
        gtk::cairo::FontSlant::Normal,
        gtk::cairo::FontWeight::Normal,
    );
    context.set_font_size(11.0 * f64::from(tab.zoom.get()) / 100.0);
    let Ok(font) = context.font_extents() else {
        return;
    };
    context.set_source_rgba(
        color.red().into(),
        color.green().into(),
        color.blue().into(),
        color.alpha().into(),
    );
    loop {
        let (top, _) = view.line_yrange(&iter);
        let y = top - bounds.y();
        let line_height = view.iter_location(&iter).height();
        if y >= height {
            break;
        }
        let number = (offset + iter.line() as usize + 1).to_string();
        if y + line_height > 0
            && let Ok(metrics) = context.text_extents(&number)
        {
            context.move_to(
                f64::from(width - 9) - metrics.x_advance(),
                f64::from(y) + (f64::from(line_height) - font.height()) / 2.0 + font.ascent(),
            );
            let _ = context.show_text(&number);
        }
        let previous_line = iter.line();
        iter.forward_line();
        if iter.line() == previous_line {
            break;
        }
    }
}

fn icon_button(icon: &str, label: &str, class: &str) -> gtk::Button {
    let button = gtk::Button::from_icon_name(icon);
    button.set_has_frame(false);
    button.set_tooltip_text(Some(locale::tr(label).as_ref()));
    let accessible_label = locale::tr(label);
    button.update_property(&[gtk::accessible::Property::Label(accessible_label.as_ref())]);
    button.add_css_class(class);
    button
}

fn apply_color_scheme(mut value: glib::Variant) {
    while value.is_type(glib::VariantTy::VARIANT) {
        let Some(inner) = value.as_variant() else {
            return;
        };
        value = inner;
    }
    if let Some(scheme) = value.get::<u32>()
        && let Some(settings) = gtk::Settings::default()
    {
        if let Some(property) = settings.find_property("gtk-interface-color-scheme")
            && let Some(class) = glib::EnumClass::with_type(property.value_type())
        {
            let nick = match scheme {
                1 => "dark",
                2 => "light",
                _ => "default",
            };
            if let Some(value) = class.to_value_by_nick(nick) {
                settings.set_property_from_value("gtk-interface-color-scheme", &value);
            }
            return;
        }
        match scheme {
            1 => settings.set_gtk_application_prefer_dark_theme(true),
            2 => settings.set_gtk_application_prefer_dark_theme(false),
            _ => settings.reset_property("gtk-application-prefer-dark-theme"),
        }
    }
}

fn menus() -> gio::Menu {
    let menu = gio::Menu::new();
    for (title, items) in [
        (
            "Файл",
            &[
                ("Создать", "win.new"),
                ("Открыть", "win.open"),
                ("Сохранить", "win.save"),
                ("Сохранить как", "win.save-as"),
                ("Закрыть вкладку", "win.close"),
                ("Выйти", "win.quit"),
            ][..],
        ),
        (
            "Правка",
            &[
                ("Отменить", "win.undo"),
                ("Повторить", "win.redo"),
                ("Найти", "win.find"),
                ("Закрыть поиск", "win.find-close"),
                ("Следующее совпадение", "win.find-next"),
                ("Предыдущее совпадение", "win.find-previous"),
                ("Перейти к строке", "win.goto"),
            ][..],
        ),
        (
            "Вид",
            &[
                ("Умещать длинные строки в окне", "win.wrap"),
                ("Номера строк", "win.line-numbers"),
                ("Увеличить текст", "win.zoom-in"),
                ("Уменьшить текст", "win.zoom-out"),
                ("Масштаб 100%", "win.zoom-reset"),
                ("Настроить нижнюю панель…", "win.status-options"),
            ][..],
        ),
    ] {
        let submenu = gio::Menu::new();
        for (label, action) in items {
            submenu.append(Some(locale::tr(label).as_ref()), Some(action));
        }
        if title == "Вид" {
            let language = gio::Menu::new();
            for (label, mode) in [("Система", "system"), ("Русский", "ru"), ("English", "en")]
            {
                let item = gio::MenuItem::new(Some(locale::tr(label).as_ref()), None);
                item.set_action_and_target_value(Some("win.language"), Some(&mode.to_variant()));
                language.append_item(&item);
            }
            submenu.append_submenu(Some(locale::tr("Язык").as_ref()), &language);
            let encodings = gio::Menu::new();
            for (label, mode) in [
                ("UTF-8", "utf-8"),
                ("Windows-1251", "windows-1251"),
                ("KOI8-R", "koi8-r"),
                ("Windows-1252", "windows-1252"),
                ("UTF-16 LE", "utf-16le"),
                ("UTF-16 BE", "utf-16be"),
                ("Shift_JIS", "shift_jis"),
                ("GBK", "gbk"),
            ] {
                let item = gio::MenuItem::new(Some(locale::tr(label).as_ref()), None);
                item.set_action_and_target_value(Some("win.encoding"), Some(&mode.to_variant()));
                encodings.append_item(&item);
            }
            submenu.append_submenu(Some(locale::tr("Кодировка").as_ref()), &encodings);
            submenu.append(
                Some(locale::tr("Другая кодировка…").as_ref()),
                Some("win.encoding-more"),
            );
        }
        menu.append_submenu(Some(locale::tr(title).as_ref()), &submenu);
    }
    menu
}

fn retranslate_widget(widget: &gtk::Widget) {
    if let Some(label) = widget.downcast_ref::<gtk::Label>()
        && !label.has_css_class("editor-tab-label")
    {
        let text = label.text();
        let translated = locale::current(&text);
        if translated.as_ref() != text {
            label.set_text(translated.as_ref());
        }
    }
    if let Some(entry) = widget.downcast_ref::<gtk::Entry>()
        && let Some(text) = entry.placeholder_text()
    {
        let translated = locale::current(&text);
        if translated.as_ref() != text {
            entry.set_placeholder_text(Some(translated.as_ref()));
        }
    }
    if let Some(button) = widget.downcast_ref::<gtk::Button>()
        && let Some(text) = button.tooltip_text()
    {
        let translated = locale::current(&text);
        if translated.as_ref() != text {
            button.set_tooltip_text(Some(translated.as_ref()));
        }
        if let Some(accessible) = button.tooltip_text() {
            button.update_property(&[gtk::accessible::Property::Label(&accessible)]);
        }
    }
    let mut child = widget.first_child();
    while let Some(current) = child {
        child = current.next_sibling();
        retranslate_widget(&current);
    }
}

fn worker<T: Send + 'static>(
    run: impl FnOnce() -> io::Result<T> + Send + 'static,
    done: impl FnOnce(io::Result<T>) + 'static,
) {
    let (sender, receiver) = mpsc::sync_channel(1);
    std::thread::spawn(move || {
        let _ = sender.send(run());
    });
    let mut done = Some(done);
    glib::timeout_add_local(Duration::from_millis(4), move || {
        let outcome = match receiver.try_recv() {
            Ok(result) => result,
            Err(mpsc::TryRecvError::Disconnected) => {
                Err(io::Error::other("Фоновая операция прервалась."))
            }
            Err(mpsc::TryRecvError::Empty) => return glib::ControlFlow::Continue,
        };
        done.take().expect("completion runs once")(outcome);
        glib::ControlFlow::Break
    });
}
