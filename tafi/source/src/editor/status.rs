use super::{Workspace, reorder::ReorderList};
use crate::locale;
use gtk::{gdk, gio, glib, prelude::*};
use std::cell::{Cell, RefCell};
use std::io::{self, Write};
use std::path::PathBuf;
use std::rc::Rc;

const GROUP: &str = "BottomBar";
const VIEW: &str = "View";
const FIELDS: &[(&str, &str, bool)] = &[
    ("line", "Строка курсора", true),
    ("column", "Столбец курсора", true),
    ("selection", "Выделенные символы", true),
    ("encoding", "Кодировка текста", true),
    ("zoom", "Масштаб текста", true),
    ("size", "Размер файла на диске", false),
    ("tabs", "Количество вкладок", false),
    ("lines", "Количество строк", false),
    ("saved", "Состояние файла", false),
    ("space", "Свободное место", true),
    ("pages", "Части большого файла", true),
    ("find", "Кнопка поиска", true),
];

struct Field {
    key: &'static str,
    title: &'static str,
    label: Option<gtk::Label>,
    option: Option<gtk::CheckButton>,
    spacer: Option<gtk::Label>,
    reveal: gtk::Revealer,
    row: gtk::Box,
    handle: gtk::Label,
    up: gtk::Button,
    down: gtk::Button,
    enabled: Cell<bool>,
}

struct RowDrag {
    key: &'static str,
    pointer_y: Option<f64>,
    slot: Option<usize>,
}

pub struct Status {
    settings: glib::KeyFile,
    path: PathBuf,
    fields: Vec<Field>,
    order: RefCell<Vec<&'static str>>,
    bar: gtk::Box,
    list: ReorderList,
    scroll: gtk::ScrolledWindow,
    drag: RefCell<Option<RowDrag>>,
    scrolling: Cell<bool>,
    drag_overlay: gtk::Fixed,
    drag_label: gtk::Label,
    heading: gtk::Label,
    reset: gtk::Button,
    popover: gtk::Popover,
}

impl Status {
    pub fn new(
        bar: &gtk::Box,
        progress: &gtk::Label,
        pages: &gtk::Box,
        find: &gtk::Button,
    ) -> Self {
        let config_dir = glib::user_config_dir();
        let path = config_dir.join("tafi").join("interface.ini");
        let legacy_path = config_dir.join("light-text-editor").join("interface.ini");
        let settings = glib::KeyFile::new();
        if settings
            .load_from_file(&path, glib::KeyFileFlags::NONE)
            .is_err()
        {
            let _ = settings.load_from_file(&legacy_path, glib::KeyFileFlags::NONE);
        }
        let old_position = settings.boolean(GROUP, "position").ok();
        let list = ReorderList::new();
        list.set_margin_start(2);
        list.set_margin_end(2);
        let content = gtk::Box::new(gtk::Orientation::Vertical, 2);
        let heading = gtk::Label::new(Some(locale::tr("Нижняя панель").as_ref()));
        heading.add_css_class("status-heading");
        content.append(&heading);
        let scroll = gtk::ScrolledWindow::builder()
            .hscrollbar_policy(gtk::PolicyType::Never)
            .vscrollbar_policy(gtk::PolicyType::Automatic)
            .min_content_height(100)
            .max_content_height(360)
            .propagate_natural_height(true)
            .child(&list)
            .build();
        let overlay = gtk::Overlay::new();
        overlay.set_child(Some(&scroll));
        let drag_overlay = gtk::Fixed::new();
        drag_overlay.set_can_target(false);
        overlay.add_overlay(&drag_overlay);
        overlay.set_clip_overlay(&drag_overlay, true);
        let drag_label = gtk::Label::new(None);
        drag_label.add_css_class("status-drag-label");
        drag_label.set_can_target(false);
        drag_label.set_visible(false);
        drag_overlay.put(&drag_label, 0.0, 0.0);
        content.append(&overlay);
        let reset = gtk::Button::with_label(locale::tr("Сбросить порядок").as_ref());
        reset.add_css_class("status-reset");
        content.append(&reset);
        let mut order = Vec::new();
        if let Ok(saved) = settings.string(GROUP, "order") {
            for key in saved.split(',') {
                if let Some(&(found, _, _)) =
                    FIELDS.iter().find(|&&(candidate, _, _)| candidate == key)
                    && !order.contains(&found)
                {
                    order.push(found);
                }
            }
        }
        for &(key, _, _) in FIELDS {
            if !order.contains(&key) {
                order.push(key);
            }
        }
        let fields = FIELDS
            .iter()
            .map(|&(key, title, default)| {
                let source_title = title;
                let title = locale::tr(source_title);
                let enabled = if key == "space" {
                    true
                } else {
                    settings.boolean(GROUP, key).unwrap_or_else(|_| {
                        if matches!(key, "line" | "column") {
                            old_position.unwrap_or(default)
                        } else {
                            default
                        }
                    })
                };
                let label = if matches!(key, "space" | "pages" | "find") {
                    None
                } else {
                    let label = gtk::Label::builder()
                        .ellipsize(gtk::pango::EllipsizeMode::End)
                        .build();
                    label.add_css_class("editor-status-field");
                    label.set_tooltip_text(Some(title.as_ref()));
                    Some(label)
                };
                let reveal = gtk::Revealer::builder()
                    .transition_type(gtk::RevealerTransitionType::SlideRight)
                    .transition_duration(165)
                    .build();
                match key {
                    "space" => {
                        reveal.set_child(Some(progress));
                        reveal.set_hexpand(true);
                    }
                    "pages" => reveal.set_child(Some(pages)),
                    "find" => reveal.set_child(Some(find)),
                    _ => reveal.set_child(label.as_ref()),
                }
                if matches!(key, "space" | "pages" | "find") {
                    reveal.set_reveal_child(enabled);
                }
                bar.append(&reveal);
                let row = gtk::Box::new(gtk::Orientation::Horizontal, 3);
                row.add_css_class("status-row");
                let handle = gtk::Label::new(Some("⠿"));
                handle.add_css_class("status-drag-handle");
                handle.set_tooltip_text(Some(locale::tr("Перетащить строку").as_ref()));
                handle.set_cursor_from_name(Some("grab"));
                row.append(&handle);
                let mut option_widget = None;
                let mut spacer_widget = None;
                if key == "space" {
                    let label = gtk::Label::new(Some(title.as_ref()));
                    label.set_xalign(0.0);
                    label.set_hexpand(true);
                    label.set_tooltip_text(Some(
                        locale::tr("Разделяет элементы нижней панели на левую и правую части")
                            .as_ref(),
                    ));
                    row.append(&label);
                    spacer_widget = Some(label);
                } else {
                    let option = gtk::CheckButton::with_label(title.as_ref());
                    option.set_action_name(Some(&format!("win.status-{key}")));
                    option.add_css_class("status-option");
                    option.set_hexpand(true);
                    row.append(&option);
                    option_widget = Some(option);
                }
                let up = super::icon_button(
                    "go-up-symbolic",
                    &format!("{title}: {}", locale::tr("переместить вверх")),
                    "status-move",
                );
                let down = super::icon_button(
                    "go-down-symbolic",
                    &format!("{title}: {}", locale::tr("переместить вниз")),
                    "status-move",
                );
                row.append(&up);
                row.append(&down);
                list.append(&row);
                Field {
                    key,
                    title: source_title,
                    label,
                    option: option_widget,
                    spacer: spacer_widget,
                    reveal,
                    row,
                    handle,
                    up,
                    down,
                    enabled: Cell::new(enabled),
                }
            })
            .collect();
        let content_reveal = gtk::Revealer::builder()
            .transition_type(gtk::RevealerTransitionType::Crossfade)
            .transition_duration(145)
            .child(&content)
            .build();
        let popover = gtk::Popover::builder()
            .child(&content_reveal)
            .position(gtk::PositionType::Top)
            .has_arrow(false)
            .build();
        popover.add_css_class("status-options");
        popover.connect_map(|popover| {
            if let Some(reveal) = popover.child().and_downcast::<gtk::Revealer>() {
                reveal.set_reveal_child(true);
            }
        });
        popover.connect_unmap(|popover| {
            if let Some(reveal) = popover.child().and_downcast::<gtk::Revealer>() {
                reveal.set_reveal_child(false);
            }
        });
        popover.set_parent(bar);
        let status = Self {
            settings,
            path,
            fields,
            order: RefCell::new(order),
            bar: bar.clone(),
            list,
            scroll,
            drag: RefCell::new(None),
            scrolling: Cell::new(false),
            drag_overlay,
            drag_label,
            heading,
            reset,
            popover,
        };
        status.apply_order();
        status
    }

    fn apply_order(&self) {
        let order = self.order.borrow();
        let mut previous = None;
        for (index, key) in order.iter().enumerate() {
            let field = &self.fields[self.index(key)];
            self.bar.reorder_child_after(&field.reveal, previous);
            field.up.set_sensitive(index > 0);
            field.down.set_sensitive(index + 1 < order.len());
            previous = Some(&field.reveal);
        }
        self.arrange(&order, true);
    }

    fn index(&self, key: &str) -> usize {
        self.fields
            .iter()
            .position(|field| field.key == key)
            .unwrap()
    }

    fn arrange(&self, order: &[&str], commit: bool) {
        self.list
            .arrange(order.iter().map(|key| self.index(key)).collect(), commit);
    }

    fn moved_order(&self, key: &str, target: usize) -> Option<Vec<&'static str>> {
        let mut order = self.order.borrow().clone();
        let from = order.iter().position(|item| *item == key)?;
        let target = target.min(order.len() - 1);
        let item = order.remove(from);
        order.insert(target, item);
        Some(order)
    }

    fn move_field(&self, key: &str, target: usize) -> io::Result<()> {
        if let Some(order) = self.moved_order(key, target) {
            self.save_order(order)?;
        }
        Ok(())
    }

    fn save_order(&self, new_order: Vec<&'static str>) -> io::Result<()> {
        if *self.order.borrow() == new_order {
            return Ok(());
        }
        let old = self.settings.string(GROUP, "order").ok();
        self.settings
            .set_string(GROUP, "order", &new_order.join(","));
        if let Err(error) = self.write_settings() {
            if let Some(old) = old {
                self.settings.set_string(GROUP, "order", &old);
            } else {
                let _ = self.settings.remove_key(GROUP, "order");
            }
            return Err(error);
        }
        self.order.replace(new_order);
        self.apply_order();
        Ok(())
    }

    fn begin_drag(&self, key: &'static str) {
        self.drag.replace(Some(RowDrag {
            key,
            pointer_y: None,
            slot: None,
        }));
    }

    fn update_drag(&self, pointer_y: f64) -> Option<usize> {
        let mut active = self.drag.borrow_mut();
        let drag = active.as_mut()?;
        let adjustment = self.scroll.vadjustment();
        drag.pointer_y = Some(pointer_y);
        let y = pointer_y + adjustment.value();
        let slot =
            ((y / f64::from(self.list.row_height())).floor() as usize).min(self.fields.len() - 1);
        if drag.slot != Some(slot) {
            drag.slot = Some(slot);
            self.fields[self.index(drag.key)]
                .row
                .add_css_class("status-drop-slot");
            if let Some(order) = self.moved_order(drag.key, slot) {
                self.arrange(&order, false);
            }
        }
        Some(slot)
    }

    fn clear_preview(&self) {
        self.drag_label.set_visible(false);
        if let Some(drag) = self.drag.borrow_mut().as_mut() {
            drag.pointer_y = None;
            drag.slot = None;
            self.fields[self.index(drag.key)]
                .row
                .remove_css_class("status-drop-slot");
        }
        self.arrange(&self.order.borrow(), false);
    }

    fn finish_drag(&self, key: &str, y: f64) -> io::Result<bool> {
        if !self
            .drag
            .borrow()
            .as_ref()
            .is_some_and(|drag| drag.key == key)
        {
            return Ok(false);
        }
        let target = self.update_drag(y).expect("an internal drag is active");
        let result = self.move_field(key, target);
        self.clear_preview();
        self.drag.take();
        result.map(|()| true)
    }

    fn connect_drag(state: &Rc<Workspace>) {
        let gesture = gtk::GestureDrag::builder()
            .button(gdk::BUTTON_PRIMARY)
            .propagation_phase(gtk::PropagationPhase::Capture)
            .build();
        let weak = Rc::downgrade(state);
        gesture.connect_drag_begin(move |gesture, x, y| {
            let Some(state) = weak.upgrade() else { return };
            let status = &state.status;
            let point = gtk::graphene::Point::new(x as f32, y as f32);
            let field = status.fields.iter().find(|field| {
                field
                    .handle
                    .compute_bounds(&status.scroll)
                    .is_some_and(|bounds| bounds.contains_point(&point))
            });
            if let Some(field) = field {
                status.begin_drag(field.key);
                status
                    .drag_label
                    .set_label(FIELDS[status.index(field.key)].1);
                gesture.set_state(gtk::EventSequenceState::Claimed);
            } else {
                gesture.set_state(gtk::EventSequenceState::Denied);
            }
        });
        let weak = Rc::downgrade(state);
        gesture.connect_drag_update(move |gesture, dx, dy| {
            let (Some(state), Some((x, y))) = (weak.upgrade(), gesture.start_point()) else {
                return;
            };
            let status = &state.status;
            if !status.drag_label.is_visible() && dx.abs().max(dy.abs()) < 4.0 {
                return;
            }
            if status.update_drag(y + dy).is_some() {
                status.drag_label.set_visible(true);
                let (_, width, _, _) = status.drag_label.measure(gtk::Orientation::Horizontal, -1);
                let label_x =
                    (x + dx + 12.0).clamp(0.0, f64::from((status.scroll.width() - width).max(0)));
                let label_y = (y + dy + 8.0).clamp(0.0, f64::from(status.scroll.height()));
                status
                    .drag_overlay
                    .move_(&status.drag_label, label_x, label_y);
                Self::scroll_during_drag(&state);
            }
        });
        let weak = Rc::downgrade(state);
        gesture.connect_drag_end(move |gesture, dx, dy| {
            let Some(state) = weak.upgrade() else { return };
            let status = &state.status;
            let key = status.drag.borrow().as_ref().map(|drag| drag.key);
            if let (Some(key), Some((x, y))) = (key, gesture.start_point())
                && status.drag_label.is_visible()
                && (0.0..f64::from(status.scroll.width())).contains(&(x + dx))
                && (0.0..f64::from(status.scroll.height())).contains(&(y + dy))
                && let Err(error) = status.finish_drag(key, y + dy)
            {
                state.error("Не удалось сохранить порядок панели", &error);
            }
            status.cancel_drag();
        });
        let weak = Rc::downgrade(state);
        gesture.connect_cancel(move |_, _| {
            if let Some(state) = weak.upgrade() {
                state.status.cancel_drag();
            }
        });
        state.status.scroll.add_controller(gesture);

        let keys = gtk::EventControllerKey::new();
        keys.set_propagation_phase(gtk::PropagationPhase::Capture);
        let weak = Rc::downgrade(state);
        keys.connect_key_pressed(move |_, key, _, _| {
            if key == gdk::Key::Escape
                && let Some(state) = weak.upgrade()
                && state.status.drag.borrow().is_some()
            {
                state.status.cancel_drag();
                return glib::Propagation::Stop;
            }
            glib::Propagation::Proceed
        });
        state.status.popover.add_controller(keys);
        let weak = Rc::downgrade(state);
        state.status.popover.connect_closed(move |_| {
            if let Some(state) = weak.upgrade() {
                state.status.cancel_drag();
            }
        });
    }

    fn cancel_drag(&self) {
        if self.drag.borrow().is_some() {
            self.clear_preview();
            self.drag.take();
        }
    }

    fn scroll_during_drag(state: &Rc<Workspace>) {
        if state.status.scrolling.replace(true) {
            return;
        }
        let weak = Rc::downgrade(state);
        let last_frame = Cell::new(0);
        state.status.scroll.add_tick_callback(move |_, clock| {
            let Some(state) = weak.upgrade() else {
                return glib::ControlFlow::Break;
            };
            let status = &state.status;
            let y = status
                .drag
                .borrow()
                .as_ref()
                .and_then(|drag| drag.pointer_y);
            let Some(y) = y else {
                status.scrolling.set(false);
                return glib::ControlFlow::Break;
            };
            let adj = status.scroll.vadjustment();
            let edge = 26.0_f64.min(adj.page_size() / 3.0);
            let proximity =
                (y - (adj.page_size() - edge)).clamp(0.0, edge) - (edge - y).clamp(0.0, edge);
            let now = clock.frame_time();
            let elapsed = (now - last_frame.replace(now)).clamp(0, 40_000);
            if proximity != 0.0 {
                let old = adj.value();
                adj.set_value(old + proximity * 15.0 * elapsed as f64 / 1_000_000.0);
                if adj.value() != old {
                    status.update_drag(y);
                }
            }
            glib::ControlFlow::Continue
        });
    }

    pub fn enabled(&self, key: &str) -> bool {
        self.fields
            .iter()
            .any(|field| field.key == key && field.enabled.get())
    }

    pub fn show(&self, key: &str, text: Option<&str>) {
        if let Some(field) = self.fields.iter().find(|field| field.key == key) {
            if let (Some(label), Some(text)) = (&field.label, text) {
                label.set_text(text);
            }
            field
                .reveal
                .set_reveal_child(field.enabled.get() && text.is_some());
        }
    }

    pub fn retranslate(&self) {
        self.heading.set_text(locale::tr("Нижняя панель").as_ref());
        self.reset
            .set_label(locale::tr("Сбросить порядок").as_ref());
        self.drag_label.set_text(
            locale::tr(
                self.drag
                    .borrow()
                    .as_ref()
                    .map_or("Строка курсора", |drag| {
                        FIELDS[self.index(drag.key)].1
                    }),
            )
            .as_ref(),
        );
        for field in &self.fields {
            let title = locale::tr(field.title);
            field
                .handle
                .set_tooltip_text(Some(locale::tr("Перетащить строку").as_ref()));
            if let Some(label) = &field.label {
                label.set_tooltip_text(Some(title.as_ref()));
            }
            if let Some(option) = &field.option {
                option.set_label(Some(title.as_ref()));
            }
            if let Some(spacer) = &field.spacer {
                spacer.set_text(title.as_ref());
                spacer.set_tooltip_text(Some(
                    locale::tr("Разделяет элементы нижней панели на левую и правую части").as_ref(),
                ));
            }
            let up_title = format!("{}: {}", title, locale::tr("переместить вверх"));
            field.up.set_tooltip_text(Some(&up_title));
            field
                .up
                .update_property(&[gtk::accessible::Property::Label(&up_title)]);
            let down_title = format!("{}: {}", title, locale::tr("переместить вниз"));
            field.down.set_tooltip_text(Some(&down_title));
            field
                .down
                .update_property(&[gtk::accessible::Property::Label(&down_title)]);
        }
    }

    pub fn has_line_numbers(&self) -> bool {
        self.settings.boolean(VIEW, "line-numbers").unwrap_or(false)
    }

    pub fn open_settings(&self) {
        if let Some(root) = self.bar.root().and_downcast::<gtk::Window>() {
            self.scroll
                .set_max_content_height((root.height() - 112).clamp(100, 360));
        }
        self.popover
            .set_pointing_to(Some(&gdk::Rectangle::new(0, 0, self.bar.width(), 1)));
        self.popover.popup();
    }

    pub fn connect(state: &Rc<Workspace>) {
        for field in &state.status.fields {
            let key = field.key;
            if key != "space" {
                let action = gio::SimpleAction::new_stateful(
                    &format!("status-{key}"),
                    None,
                    &field.enabled.get().to_variant(),
                );
                let weak = Rc::downgrade(state);
                action.connect_change_state(move |action, value| {
                    if let (Some(state), Some(enabled)) =
                        (weak.upgrade(), value.and_then(glib::Variant::get::<bool>))
                    {
                        if let Err(error) = state.status.save(GROUP, key, enabled) {
                            state.error("Не удалось сохранить нижнюю панель", &error);
                            return;
                        }
                        if let Some(field) =
                            state.status.fields.iter().find(|field| field.key == key)
                        {
                            field.enabled.set(enabled);
                            if matches!(key, "pages" | "find") {
                                field.reveal.set_reveal_child(enabled);
                            }
                        }
                        action.set_state(&enabled.to_variant());
                        state.refresh();
                    }
                });
                state.window.add_action(&action);
            }
            for (button, step) in [(&field.up, -1_isize), (&field.down, 1_isize)] {
                let weak = Rc::downgrade(state);
                button.connect_clicked(move |_| {
                    if let Some(state) = weak.upgrade() {
                        let target = {
                            let order = state.status.order.borrow();
                            order
                                .iter()
                                .position(|item| *item == key)
                                .and_then(|index| index.checked_add_signed(step))
                        };
                        if let Some(target) = target {
                            if let Err(error) = state.status.move_field(key, target) {
                                state.error("Не удалось сохранить порядок панели", &error);
                                return;
                            }
                            let height = f64::from(state.status.list.row_height());
                            let top = target as f64 * height;
                            state
                                .status
                                .scroll
                                .vadjustment()
                                .clamp_page(top, top + height);
                        }
                    }
                });
            }
        }
        Self::connect_drag(state);
        let weak = Rc::downgrade(state);
        state.status.reset.connect_clicked(move |_| {
            if let Some(state) = weak.upgrade() {
                let defaults = FIELDS.iter().map(|&(key, _, _)| key).collect();
                if let Err(error) = state.status.save_order(defaults) {
                    state.error("Не удалось сохранить порядок панели", &error);
                }
            }
        });
        let action = gio::SimpleAction::new_stateful(
            "line-numbers",
            None,
            &state.status.has_line_numbers().to_variant(),
        );
        let weak = Rc::downgrade(state);
        action.connect_change_state(move |action, value| {
            if let (Some(state), Some(enabled)) =
                (weak.upgrade(), value.and_then(glib::Variant::get::<bool>))
            {
                if let Err(error) = state.status.save(VIEW, "line-numbers", enabled) {
                    state.error("Не удалось сохранить вид редактора", &error);
                    return;
                }
                action.set_state(&enabled.to_variant());
                for tab in state.tabs.borrow().iter() {
                    if enabled {
                        tab.update_gutter_width(tab.line_count());
                    }
                    tab.gutter.set_reveal_child(enabled);
                }
            }
        });
        state.window.add_action(&action);
        let gesture = gtk::GestureClick::builder()
            .button(gdk::BUTTON_SECONDARY)
            .build();
        gesture.set_propagation_phase(gtk::PropagationPhase::Capture);
        let weak = Rc::downgrade(state);
        gesture.connect_pressed(move |gesture, _, _, _| {
            if let Some(state) = weak.upgrade() {
                gesture.set_state(gtk::EventSequenceState::Claimed);
                state.status.open_settings();
            }
        });
        state.status.bar.add_controller(gesture);
    }

    fn write_settings(&self) -> io::Result<()> {
        let directory = self.path.parent().expect("settings path has a directory");
        std::fs::create_dir_all(directory)?;
        let mut file = tempfile::NamedTempFile::new_in(directory)?;
        file.write_all(self.settings.to_data().as_bytes())?;
        file.persist(&self.path)?;
        Ok(())
    }

    fn save(&self, group: &str, key: &str, value: bool) -> io::Result<()> {
        let previous = self.settings.boolean(group, key).ok();
        self.settings.set_boolean(group, key, value);
        let result = self.write_settings();
        if result.is_err() {
            if let Some(previous) = previous {
                self.settings.set_boolean(group, key, previous);
            } else {
                let _ = self.settings.remove_key(group, key);
            }
        }
        result
    }

    #[cfg(test)]
    pub(super) fn field(&self, key: &str) -> (&gtk::Label, bool) {
        let field = self.fields.iter().find(|field| field.key == key).unwrap();
        (field.label.as_ref().unwrap(), field.reveal.reveals_child())
    }

    #[cfg(test)]
    pub(super) fn popover(&self) -> &gtk::Popover {
        &self.popover
    }

    #[cfg(test)]
    pub(super) fn option_list(&self) -> &ReorderList {
        &self.list
    }

    #[cfg(test)]
    pub(super) fn keys(&self) -> Vec<&'static str> {
        self.order.borrow().clone()
    }

    #[cfg(test)]
    pub(super) fn simulate_drop(&self, source: &'static str, target: &str) -> bool {
        let slot = self
            .order
            .borrow()
            .iter()
            .position(|key| *key == target)
            .unwrap();
        let y = (slot as f64 + 0.5) * f64::from(self.list.row_height());
        self.begin_drag(source);
        let original = self.keys();
        assert_eq!(self.update_drag(y), Some(slot));
        assert!(
            self.fields[self.index(source)]
                .row
                .has_css_class("status-drop-slot")
        );
        assert_eq!(self.keys(), original);
        self.finish_drag(source, y).unwrap()
    }

    #[cfg(test)]
    pub(super) fn reset_button(&self) -> &gtk::Button {
        &self.reset
    }

    #[cfg(test)]
    pub(super) fn down_button(&self, key: &str) -> &gtk::Button {
        &self
            .fields
            .iter()
            .find(|field| field.key == key)
            .unwrap()
            .down
    }

    #[cfg(test)]
    pub(super) fn control_visible(&self, key: &str) -> bool {
        self.fields
            .iter()
            .find(|field| field.key == key)
            .unwrap()
            .reveal
            .reveals_child()
    }
}

impl Drop for Status {
    fn drop(&mut self) {
        self.popover.unparent();
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn file_size_uses_the_selected_locale() {
        let expected = if crate::locale::is_russian() {
            "1,0 МиБ"
        } else {
            "1.0 MiB"
        };
        assert_eq!(super::file_size(1_048_576), expected);
    }
}

pub fn file_size(bytes: u64) -> String {
    const KIB: u64 = 1024;
    const MIB: u64 = KIB * KIB;
    const GIB: u64 = MIB * KIB;
    let (value, units) = match bytes {
        GIB.. => (bytes as f64 / GIB as f64, locale::tr("ГиБ")),
        MIB.. => (bytes as f64 / MIB as f64, locale::tr("МиБ")),
        KIB.. => (bytes as f64 / KIB as f64, locale::tr("КиБ")),
        _ => return format!("{bytes}{}", locale::tr(" Б")),
    };
    let decimal = format!("{value:.1}");
    let decimal = if locale::is_russian() {
        decimal.replace('.', ",")
    } else {
        decimal
    };
    format!("{decimal} {units}")
}
