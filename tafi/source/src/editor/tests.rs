use super::*;
use std::fs::File;
use std::io::{BufWriter, Read, Seek, SeekFrom, Write};
use std::time::Instant;

#[track_caller]
fn until(mut ready: impl FnMut() -> bool) {
    let context = glib::MainContext::default();
    let timeout = Instant::now() + Duration::from_secs(12);
    while !ready() {
        context.iteration(false);
        assert!(Instant::now() < timeout, "timed out waiting for GTK");
        std::thread::sleep(Duration::from_millis(2));
    }
}

#[test]
#[ignore = "requires a graphical session"]
fn large_file_gtk_workflow() -> io::Result<()> {
    gtk::init().unwrap();
    let app = gtk::Application::builder()
        .application_id("io.github.seyuga.EditorQa")
        .flags(gio::ApplicationFlags::NON_UNIQUE)
        .build();
    app.register(gio::Cancellable::NONE).unwrap();
    let state = Workspace::new(&app);
    let settings = gtk::Settings::default().expect("GTK settings are available");
    assert!(!settings.is_gtk_error_bell());
    state.present();
    until(|| state.window.is_mapped());
    let first = state.current().unwrap();
    assert_eq!(
        gtk::prelude::GtkWindowExt::focus(&state.window),
        Some(first.view.clone().upcast())
    );
    assert_eq!(
        state.status.field("line").0.text(),
        format!("{}1", locale::tr("Строка "))
    );
    assert_eq!(
        state.status.field("column").0.text(),
        format!("{}1", locale::tr("Столбец "))
    );
    assert_eq!(state.status.field("zoom").0.text(), "100%");
    let original_width = first
        .view
        .create_pango_layout(Some("Проверка 123"))
        .pixel_size()
        .0;
    state
        .window
        .lookup_action("zoom-in")
        .unwrap()
        .activate(None);
    until(|| {
        first
            .view
            .create_pango_layout(Some("Проверка 123"))
            .pixel_size()
            .0
            > original_width
    });
    assert_eq!(state.status.field("zoom").0.text(), "110%");
    assert_eq!(first.zoom.get(), 110);
    state
        .window
        .lookup_action("zoom-reset")
        .unwrap()
        .activate(None);
    assert_eq!(state.status.field("zoom").0.text(), "100%");
    let mut child = state.notebook.first_child();
    let mut no_transition = false;
    while let Some(widget) = child {
        child = widget.next_sibling();
        if let Ok(stack) = widget.downcast::<gtk::Stack>() {
            no_transition = stack.transition_type() == gtk::StackTransitionType::None;
        }
    }
    assert!(no_transition, "tab transitions must be disabled");
    assert!(!state.status.field("line").0.is_focusable());
    assert_eq!(
        state.window.title().as_deref(),
        Some(locale::tr("Без имени").as_ref())
    );
    assert!(state.notebook.shows_tabs());
    assert!(state.notebook.action_widget(gtk::PackType::End).is_none());
    assert!(!state.status.field("selection").1);
    let toggle = |field: &str, enabled: bool| {
        state
            .window
            .lookup_action(&format!("status-{field}"))
            .unwrap()
            .change_state(&enabled.to_variant());
    };
    state
        .window
        .lookup_action("status-options")
        .unwrap()
        .activate(None);
    until(|| state.status.popover().is_mapped());
    let options = state.status.option_list();
    let mut row = options.first_child().unwrap();
    let encoding = loop {
        let mut item = row.first_child();
        let mut found = None;
        while let Some(widget) = item {
            item = widget.next_sibling();
            if let Ok(button) = widget.downcast::<gtk::CheckButton>()
                && button.label().as_deref() == Some(locale::tr("Кодировка текста").as_ref())
            {
                found = Some(button);
                break;
            }
        }
        if let Some(button) = found {
            break button;
        }
        row = row.next_sibling().unwrap();
    };
    encoding.activate();
    assert!(!state.status.field("encoding").1);
    assert!(state.status.popover().is_mapped());
    encoding.activate();
    assert!(state.status.field("encoding").1);
    assert!(state.status.popover().is_mapped());
    toggle("encoding", false);
    toggle("column", false);
    toggle("tabs", true);
    toggle("size", true);
    assert!(!state.status.field("encoding").1);
    assert!(!state.status.field("column").1);
    assert!(state.status.field("line").1);
    assert_eq!(
        state.status.field("tabs").0.text(),
        format!("{}1", locale::tr("Вкладки: "))
    );
    assert!(!state.status.field("size").1);
    let first_row = options.first_child().unwrap();
    until(|| options.is_mapped() && first_row.height() > 0);
    let animation_settings = gtk::Settings::default().unwrap();
    let enabled = animation_settings.is_gtk_enable_animations();
    animation_settings.set_gtk_enable_animations(true);
    let position = || first_row.compute_bounds(options).unwrap().y();
    let step = options.row_height() as f32;
    assert_eq!(position(), 0.0);
    state.status.down_button("line").emit_clicked();
    assert_eq!(state.status.keys()[1], "line");
    until(|| 0.0 < position() && position() < step);
    until(|| position() == step);
    animation_settings.set_gtk_enable_animations(enabled);
    assert!(state.status.simulate_drop("find", "line"));
    assert_eq!(state.status.keys()[1], "find");
    state.status.popover().popdown();
    state
        .window
        .lookup_action("status-find")
        .unwrap()
        .change_state(&false.to_variant());
    assert!(!state.status.control_visible("find"));
    state
        .window
        .lookup_action("status-find")
        .unwrap()
        .change_state(&true.to_variant());
    assert!(state.status.control_visible("find"));
    let restored = Status::new(
        &gtk::Box::new(gtk::Orientation::Horizontal, 0),
        &gtk::Label::new(None),
        &gtk::Box::new(gtk::Orientation::Horizontal, 0),
        &gtk::Button::new(),
    );
    assert_eq!(restored.keys()[1], "find");
    state.status.reset_button().emit_clicked();
    assert_eq!(state.status.keys()[0], "line");
    assert_eq!(state.status.keys().last(), Some(&"find"));
    assert!(!restored.enabled("encoding"));
    assert!(restored.enabled("tabs"));
    let line_numbers = state.window.lookup_action("line-numbers").unwrap();
    line_numbers.change_state(&true.to_variant());
    assert!(first.gutter.reveals_child());
    if let Some(settings) = gtk::Settings::default()
        && settings
            .find_property("gtk-interface-color-scheme")
            .is_some()
    {
        for (scheme, expected) in [(1_u32, "dark"), (2, "light")] {
            apply_color_scheme(scheme.to_variant());
            let value = settings.property_value("gtk-interface-color-scheme");
            let (_, scheme) = glib::EnumValue::from_value(&value).unwrap();
            assert_eq!(scheme.nick(), expected);
        }
    }
    // Exercise the same actions used by the search arrows, including wrap-around.
    let buffer = first.view.buffer();
    buffer.set_text("кот и кот и кот");
    buffer.place_cursor(&buffer.start_iter());
    state.show_search();
    state.query.set_text("");
    state
        .window
        .lookup_action("find-next")
        .unwrap()
        .activate(None);
    state
        .window
        .lookup_action("find-previous")
        .unwrap()
        .activate(None);
    state.query.emit_by_name::<()>("activate", &[]);
    assert!(!first.searching.get());
    assert!(state.search_info.text().is_empty());
    assert!(!buffer.has_selection());
    state.query.set_text("кот");
    let selected_offset = || buffer.selection_bounds().map(|(start, _)| start.offset());
    state
        .window
        .lookup_action("find-next")
        .unwrap()
        .activate(None);
    until(|| !first.searching.get());
    assert_eq!(selected_offset(), Some(0));
    state
        .window
        .lookup_action("find-next")
        .unwrap()
        .activate(None);
    until(|| !first.searching.get());
    assert_eq!(selected_offset(), Some(6));
    state
        .window
        .lookup_action("find-previous")
        .unwrap()
        .activate(None);
    until(|| !first.searching.get());
    assert_eq!(selected_offset(), Some(0));
    state
        .window
        .lookup_action("find-previous")
        .unwrap()
        .activate(None);
    until(|| !first.searching.get());
    assert_eq!(selected_offset(), Some(12));
    state
        .window
        .lookup_action("find-close")
        .unwrap()
        .activate(None);
    assert!(!state.find_panel.is_open());
    assert_eq!(first.label.text(), format!("• {}", locale::tr("Без имени")));
    buffer.set_text("");
    buffer.place_cursor(&buffer.start_iter());

    let directory = tempfile::tempdir()?;
    let path = directory.path().join("app.log");
    let row = "Тестовая строка 0000000000\r\n";
    let marker = "\r\nУНИКАЛЬНАЯ_ЗАПИСЬ\r\n";
    let size = std::env::var("TAFI_TEST_FILE_BYTES")
        .ok()
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(200_000_000);
    assert!(size > marker.len());
    let remaining = size - marker.len();
    let block = row.repeat(8192);
    let mut writer = BufWriter::new(File::create(&path)?);
    for _ in 0..remaining / block.len() {
        writer.write_all(block.as_bytes())?;
    }
    let tail = vec![b'x'; remaining % block.len()];
    writer.write_all(&tail)?;
    writer.write_all(marker.as_bytes())?;
    writer.flush()?;
    drop(writer);

    state.open_path(path.clone());
    assert_eq!(state.progress.text(), locale::tr("Открываю файл…").as_ref());
    first.view.buffer().insert_at_cursor("port=8080");
    assert!(first.dirty.get());
    until(|| {
        state
            .current()
            .is_some_and(|tab| tab.model.borrow().path() == Some(&path))
    });
    assert_eq!(state.tabs.borrow().len(), 2);
    assert_eq!(
        state.status.field("tabs").0.text(),
        format!("{}2", locale::tr("Вкладки: "))
    );
    assert_eq!(
        state.status.field("size").0.text(),
        status::file_size(size as u64)
    );
    let tab = state.current().unwrap();
    assert!(tab.gutter.reveals_child());
    assert_eq!(state.window.title().as_deref(), Some("app.log"));
    assert_eq!(tab.label.text(), "app.log");
    assert_eq!(tab.label.ellipsize(), gtk::pango::EllipsizeMode::None);
    assert!(tab.model.borrow().pages() > 1);
    state.show_search();
    state.query.set_text("УНИКАЛЬНАЯ_ЗАПИСЬ");
    state.search();
    until(|| tab.view.buffer().has_selection());
    let buffer = tab.view.buffer();
    let (begin, end) = buffer.selection_bounds().unwrap();
    assert_eq!(buffer.text(&begin, &end, true), "УНИКАЛЬНАЯ_ЗАПИСЬ");
    assert_eq!(
        state.status.field("selection").0.text(),
        format!("{}17", locale::tr("Выделено: "))
    );
    assert!(state.status.field("selection").1);
    state.hide_search();
    buffer.begin_user_action();
    buffer.delete_selection(true, true);
    buffer.insert_at_cursor("ГОТОВО");
    buffer.end_user_action();
    assert!(!state.status.field("selection").1);
    let saved = Rc::new(Cell::new(false));
    let completion = saved.clone();
    state.save_tab(
        tab.clone(),
        false,
        Box::new(move |success| completion.set(success)),
    );
    until(|| saved.get());
    let mut output = File::open(&path)?;
    output.seek(SeekFrom::End(-("ГОТОВО\r\n".len() as i64)))?;
    let mut text = String::new();
    output.read_to_string(&mut text)?;
    assert_eq!(text, "ГОТОВО\r\n");
    assert!(!tab.dirty.get());
    assert_eq!(tab.label.text(), "app.log");
    assert!(first.dirty.get());
    assert_eq!(first.label.text(), format!("• {}", locale::tr("Без имени")));

    let new_file = directory.path().join("settings.toml");
    let result = Rc::new(Cell::new(None));
    let completion = result.clone();
    state.save_to(
        first,
        new_file.clone(),
        false,
        Box::new(move |success| completion.set(Some(success))),
    );
    until(|| result.get().is_some());
    assert_eq!(result.get(), Some(true));
    assert_eq!(std::fs::read_to_string(new_file)?, "port=8080");

    tab.view.buffer().insert_at_cursor(" правка");
    let result = Rc::new(Cell::new(None));
    let completion = result.clone();
    state.save_to(
        tab.clone(),
        directory.path().join("отсутствует").join("document.txt"),
        false,
        Box::new(move |success| completion.set(Some(success))),
    );
    until(|| result.get().is_some());
    assert_eq!(result.get(), Some(false));
    assert!(tab.dirty.get());
    assert!(tab.view.is_editable());
    assert!(
        tab.view
            .buffer()
            .text(
                &tab.view.buffer().start_iter(),
                &tab.view.buffer().end_iter(),
                true,
            )
            .contains(" правка")
    );
    let mut output = File::open(&path)?;
    output.seek(SeekFrom::End(-("ГОТОВО\r\n".len() as i64)))?;
    let mut text = String::new();
    output.read_to_string(&mut text)?;
    assert_eq!(text, "ГОТОВО\r\n");
    state.close_now();
    Ok(())
}
