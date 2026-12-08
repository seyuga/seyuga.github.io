use super::Workspace;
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
    label: Option<gtk::Label>,
    reveal: gtk::Revealer,
    row: gtk::Box,
    handle: gtk::Label,
    up: gtk::Button,
    down: gtk::Button,
    enabled: Cell<bool>,
}

pub struct Status {
    settings: glib::KeyFile,
    path: PathBuf,
    fields: Vec<Field>,
    order: RefCell<Vec<&'static str>>,
    bar: gtk::Box,
    list: gtk::Box,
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
        let path = glib::user_config_dir()
            .join("light-text-editor")
            .join("interface.ini");
        let settings = glib::KeyFile::new();
        let _ = settings.load_from_file(&path, glib::KeyFileFlags::NONE);
        let old_position = settings.boolean(GROUP, "position").ok();
        let list = gtk::Box::new(gtk::Orientation::Vertical, 0);
        list.add_css_class("status-options-list");
        let content = gtk::Box::new(gtk::Orientation::Vertical, 4);
        let heading = gtk::Label::new(Some("Нижняя панель"));
        heading.set_xalign(0.0);
        heading.add_css_class("status-heading");
        let hint = gtk::Label::new(Some("Перетащи строку или используй стрелки"));
        hint.set_xalign(0.0);
        hint.add_css_class("status-hint");
        content.append(&heading);
        content.append(&hint);
        let alignment = gtk::Label::new(Some("Свободное место разделяет левую и правую части"));
        alignment.set_xalign(0.0);
        alignment.add_css_class("status-hint");
        content.append(&alignment);
        let scroll = gtk::ScrolledWindow::builder()
            .hscrollbar_policy(gtk::PolicyType::Never)
            .vscrollbar_policy(gtk::PolicyType::Automatic)
            .min_content_height(100)
            .max_content_height(360)
            .propagate_natural_height(true)
            .child(&list)
            .build();
        content.append(&scroll);
        let reset = gtk::Button::with_label("Вернуть порядок по умолчанию");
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
                    label.set_tooltip_text(Some(title));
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
                handle.set_tooltip_text(Some("Перетащить строку"));
                handle.set_cursor_from_name(Some("grab"));
                row.append(&handle);
                if key == "space" {
                    let label = gtk::Label::new(Some(title));
                    label.set_xalign(0.0);
                    label.set_hexpand(true);
                    row.append(&label);
                } else {
                    let option = gtk::CheckButton::with_label(title);
                    option.set_action_name(Some(&format!("win.status-{key}")));
                    option.add_css_class("status-option");
                    option.set_hexpand(true);
                    row.append(&option);
                }
                let up = super::icon_button(
                    "go-up-symbolic",
                    &format!("{title}: переместить вверх"),
                    "status-move",
                );
                let down = super::icon_button(
                    "go-down-symbolic",
                    &format!("{title}: переместить вниз"),
                    "status-move",
                );
                row.append(&up);
                row.append(&down);
                list.append(&row);
                Field {
                    key,
                    label,
                    reveal,
                    row,
                    handle,
                    up,
                    down,
                    enabled: Cell::new(enabled),
                }
            })
            .collect();
        let popover = gtk::Popover::builder()
            .child(&content)
            .position(gtk::PositionType::Top)
            .has_arrow(false)
            .build();
        popover.add_css_class("status-options");
        popover.set_parent(bar);
        let status = Self {
            settings,
            path,
            fields,
            order: RefCell::new(order),
            bar: bar.clone(),
            list,
            reset,
            popover,
        };
        status.apply_order();
        status
    }

    fn apply_order(&self) {
        let order = self.order.borrow();
        let mut previous = None;
        let mut previous_row = None;
        for (index, key) in order.iter().enumerate() {
            let field = self
                .fields
                .iter()
                .find(|field| field.key == *key)
                .expect("valid field order");
            self.bar.reorder_child_after(&field.reveal, previous);
            self.list.reorder_child_after(&field.row, previous_row);
            field.up.set_sensitive(index > 0);
            field.down.set_sensitive(index + 1 < order.len());
            previous = Some(&field.reveal);
            previous_row = Some(&field.row);
        }
    }

    fn move_field(&self, key: &str, target: usize) -> io::Result<()> {
        let mut new_order = self.order.borrow().clone();
        let Some(from) = new_order.iter().position(|item| *item == key) else {
            return Ok(());
        };
        let target = target.min(new_order.len() - 1);
        if from == target {
            return Ok(());
        }
        let item = new_order.remove(from);
        new_order.insert(target, item);
        self.save_order(new_order)
    }

    fn save_order(&self, new_order: Vec<&'static str>) -> io::Result<()> {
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

    pub fn has_line_numbers(&self) -> bool {
        self.settings.boolean(VIEW, "line-numbers").unwrap_or(false)
    }

    pub fn open_settings(&self, x: i32) {
        self.popover.set_pointing_to(Some(&gdk::Rectangle::new(
            x.clamp(0, self.bar.width()),
            0,
            1,
            1,
        )));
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
                        if let Some(target) = target
                            && let Err(error) = state.status.move_field(key, target)
                        {
                            state.error("Не удалось сохранить порядок панели", &error);
                        }
                    }
                });
            }
            let drag = gtk::DragSource::new();
            drag.set_actions(gdk::DragAction::MOVE);
            drag.connect_prepare(move |_, _, _| {
                Some(gdk::ContentProvider::for_value(&key.to_value()))
            });
            field.handle.add_controller(drag);
            let drop = gtk::DropTarget::new(String::static_type(), gdk::DragAction::MOVE);
            let weak = Rc::downgrade(state);
            drop.connect_drop(move |_, value, _, _| {
                let (Some(state), Ok(source)) = (weak.upgrade(), value.get::<String>()) else {
                    return false;
                };
                let target = {
                    state
                        .status
                        .order
                        .borrow()
                        .iter()
                        .position(|item| *item == key)
                };
                let Some(target) = target else { return false };
                if let Err(error) = state.status.move_field(&source, target) {
                    state.error("Не удалось сохранить порядок панели", &error);
                    return false;
                }
                true
            });
            field.row.add_controller(drop);
        }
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
        gesture.connect_pressed(move |gesture, _, x, _| {
            if let Some(state) = weak.upgrade() {
                gesture.set_state(gtk::EventSequenceState::Claimed);
                state.status.open_settings(x.round() as i32);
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
    pub(super) fn option_list(&self) -> &gtk::Box {
        &self.list
    }

    #[cfg(test)]
    pub(super) fn keys(&self) -> Vec<&'static str> {
        self.order.borrow().clone()
    }

    #[cfg(test)]
    pub(super) fn simulate_drop(&self, source: &str, target: &str) -> bool {
        let field = self
            .fields
            .iter()
            .find(|field| field.key == target)
            .unwrap();
        let controllers = field.row.observe_controllers();
        for index in 0..controllers.n_items() {
            if let Some(drop) = controllers.item(index).and_downcast::<gtk::DropTarget>() {
                let value = glib::value::BoxedValue(source.to_value());
                return drop.emit_by_name::<bool>("drop", &[&value, &0.0_f64, &0.0_f64]);
            }
        }
        false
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

pub fn file_size(bytes: u64) -> String {
    const KIB: u64 = 1024;
    const MIB: u64 = KIB * KIB;
    const GIB: u64 = MIB * KIB;
    let (value, units) = match bytes {
        GIB.. => (bytes as f64 / GIB as f64, "ГиБ"),
        MIB.. => (bytes as f64 / MIB as f64, "МиБ"),
        KIB.. => (bytes as f64 / KIB as f64, "КиБ"),
        _ => return format!("{bytes} Б"),
    };
    format!("{value:.1} {units}").replace('.', ",")
}
