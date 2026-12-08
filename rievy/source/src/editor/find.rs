use super::Workspace;
use gtk::{gdk, glib, prelude::*};
use std::cell::Cell;
use std::rc::Rc;

pub struct FindPanel {
    overlay: gtk::Overlay,
    reveal: gtk::Revealer,
    panel: gtk::Box,
    target: Cell<i32>,
    running: Cell<bool>,
}

impl FindPanel {
    pub fn new(notebook: &gtk::Notebook, search: &gtk::Box) -> Self {
        let overlay = gtk::Overlay::new();
        overlay.set_vexpand(true);
        overlay.set_child(Some(notebook));
        let panel = gtk::Box::new(gtk::Orientation::Vertical, 0);
        panel.add_css_class("editor-find-panel");
        panel.append(search);
        let reveal = gtk::Revealer::builder()
            .halign(gtk::Align::Center)
            .valign(gtk::Align::End)
            .margin_start(12)
            .margin_end(12)
            .margin_bottom(14)
            .transition_type(gtk::RevealerTransitionType::SlideUp)
            .transition_duration(200)
            .child(&panel)
            .build();
        overlay.add_overlay(&reveal);
        Self {
            overlay,
            reveal,
            panel,
            target: Cell::new(0),
            running: Cell::new(false),
        }
    }

    pub fn widget(&self) -> &gtk::Overlay {
        &self.overlay
    }

    pub fn connect(state: &Rc<Workspace>) {
        let weak = Rc::downgrade(state);
        state.query.connect_changed(move |_| {
            if let Some(state) = weak.upgrade() {
                Self::resize(&state);
            }
        });
        let keys = gtk::EventControllerKey::new();
        keys.set_propagation_phase(gtk::PropagationPhase::Capture);
        let weak = Rc::downgrade(state);
        keys.connect_key_pressed(move |_, key, _, _| {
            if key == gdk::Key::Escape
                && let Some(state) = weak.upgrade()
                && state.find_panel.is_open()
            {
                state.hide_search();
                return glib::Propagation::Stop;
            }
            glib::Propagation::Proceed
        });
        state.window.add_controller(keys);
        let weak = Rc::downgrade(state);
        state.window.connect_realize(move |window| {
            if let Some(surface) = window.surface() {
                let weak = weak.clone();
                surface.connect_layout(move |_, _, _| {
                    let weak = weak.clone();
                    glib::idle_add_local_once(move || {
                        if let Some(state) = weak.upgrade() {
                            Self::resize(&state);
                        }
                    });
                });
            }
        });
    }

    pub fn show(state: &Rc<Workspace>) {
        let find = &state.find_panel;
        if !find.is_open() {
            find.panel
                .set_width_request(find.target_width(&state.query));
        }
        find.reveal.set_reveal_child(true);
        Self::resize(state);
        state.query.grab_focus();
    }

    pub fn is_open(&self) -> bool {
        self.reveal.reveals_child()
    }

    pub fn hide(&self) {
        self.reveal.set_reveal_child(false);
    }

    fn target_width(&self, entry: &gtk::Entry) -> i32 {
        let width = entry
            .create_pango_layout(Some(entry.text().as_str()))
            .pixel_size()
            .0;
        let available = (self.overlay.width() - 24).max(1);
        let base = available.min(352);
        (base + (width - 99).max(0)).min(available.min(680))
    }

    fn resize(state: &Rc<Workspace>) {
        let find = &state.find_panel;
        if !find.is_open() {
            return;
        }
        let target = find.target_width(&state.query);
        find.target.set(target);
        if gtk::Settings::default().is_some_and(|settings| !settings.is_gtk_enable_animations()) {
            find.panel.set_width_request(target);
            return;
        }
        if find.running.replace(true) {
            return;
        }
        let weak = Rc::downgrade(state);
        let last_time = Cell::new(0);
        // Keep the frame callback on the overlay, which stays mapped when the search closes.
        find.overlay.add_tick_callback(move |_, clock| {
            let Some(state) = weak.upgrade() else {
                return glib::ControlFlow::Break;
            };
            let find = &state.find_panel;
            let target = find.target.get();
            let current = find.panel.width_request();
            let distance = target - current;
            if !find.is_open() || distance.abs() <= 1 {
                find.panel.set_width_request(target);
                find.running.set(false);
                return glib::ControlFlow::Break;
            }
            let time = clock.frame_time();
            let previous = last_time.replace(time);
            let elapsed = if previous == 0 {
                16_667
            } else {
                time - previous
            };
            let fraction = 1.0 - (-elapsed as f64 / 49_000.0).exp();
            let pixels = ((distance as f64 * fraction).round() as i32).abs().max(1);
            find.panel
                .set_width_request(current + distance.signum() * pixels.min(distance.abs()));
            glib::ControlFlow::Continue
        });
    }
}
