mod document;
mod editor;
mod locale;
mod session;

use gtk::{gio, prelude::*};
use std::cell::OnceCell;
use std::rc::Rc;

fn main() -> gtk::glib::ExitCode {
    if let Some(exit_code) = handle_cli_options() {
        return exit_code;
    }

    if std::env::var_os("GSK_RENDERER").is_none() {
        // GTK reads this process setting at initialization, before it or the app starts threads.
        unsafe { std::env::set_var("GSK_RENDERER", "cairo") };
    }
    gtk::glib::set_application_name(editor::APP_NAME);
    let app = gtk::Application::builder()
        .application_id(editor::APP_ID)
        .flags(gio::ApplicationFlags::HANDLES_OPEN)
        .build();
    let workspace = Rc::new(OnceCell::<Rc<editor::Workspace>>::new());
    let activate = workspace.clone();
    app.connect_activate(move |app| {
        if let Some(state) = activate.get() {
            state.present();
            return;
        }
        let state = activate.get_or_init(|| editor::Workspace::new(app));
        state.restore_session();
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

fn handle_cli_options() -> Option<gtk::glib::ExitCode> {
    for argument in std::env::args_os().skip(1) {
        if argument.as_os_str() == std::ffi::OsStr::new("--") {
            break;
        }

        match argument.to_str() {
            Some("-h") | Some("--help") => {
                print!("{}", locale::cli_help());
                return Some(gtk::glib::ExitCode::SUCCESS);
            }
            Some("-V") | Some("--version") => {
                println!("tafi {}", env!("CARGO_PKG_VERSION"));
                return Some(gtk::glib::ExitCode::SUCCESS);
            }
            _ => {}
        }
    }

    None
}
