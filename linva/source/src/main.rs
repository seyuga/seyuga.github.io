mod document;
mod editor;

use gtk::{gio, prelude::*};
use std::cell::OnceCell;
use std::rc::Rc;

fn main() -> gtk::glib::ExitCode {
    if std::env::var_os("GSK_RENDERER").is_none() {
        // GTK reads this process setting at initialization, before it or the app starts threads.
        unsafe { std::env::set_var("GSK_RENDERER", "cairo") };
    }
    gtk::glib::set_application_name(editor::APP_NAME);
    let app = gtk::Application::builder()
        .application_id(editor::APP_ID)
        .flags(gio::ApplicationFlags::HANDLES_OPEN)
        .build();
    let workspace = Rc::new(OnceCell::new());
    let activate = workspace.clone();
    app.connect_activate(move |app| {
        let state = activate.get_or_init(|| editor::Workspace::new(app));
        state.present();
    });
    app.connect_open(move |app, files, _| {
        let state = workspace.get_or_init(|| editor::Workspace::new(app));
        state.present();
        for path in files.iter().filter_map(gio::File::path) {
            state.open_path(path);
        }
    });
    app.run()
}
