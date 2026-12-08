use std::borrow::Cow;
use std::io;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Preference {
    System,
    Russian,
    English,
}

impl Preference {
    pub fn key(self) -> &'static str {
        match self {
            Self::System => "system",
            Self::Russian => "ru",
            Self::English => "en",
        }
    }

    pub fn from_key(key: &str) -> Option<Self> {
        match key.trim() {
            "system" => Some(Self::System),
            "ru" => Some(Self::Russian),
            "en" => Some(Self::English),
            _ => None,
        }
    }
}

static PREFERENCE: OnceLock<Mutex<Preference>> = OnceLock::new();

pub fn preference() -> Preference {
    *PREFERENCE
        .get_or_init(|| Mutex::new(read_preference()))
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner)
}

pub fn set_preference(preference: Preference) -> io::Result<()> {
    let path = preference_path();
    let parent = path.parent().expect("language preference has a parent");
    std::fs::create_dir_all(parent)?;
    let temporary = path.with_extension("ini.tmp");
    std::fs::write(
        &temporary,
        format!("[Language]\nmode={}\n", preference.key()),
    )?;
    std::fs::rename(temporary, path)?;
    *PREFERENCE
        .get_or_init(|| Mutex::new(read_preference()))
        .lock()
        .unwrap_or_else(std::sync::PoisonError::into_inner) = preference;
    Ok(())
}

fn preference_path() -> PathBuf {
    let config_dir = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .unwrap_or_else(|| PathBuf::from(".config"));
    config_dir.join("tafi").join("preferences.ini")
}

fn read_preference() -> Preference {
    std::fs::read_to_string(preference_path())
        .ok()
        .and_then(|contents| {
            contents.lines().find_map(|line| {
                line.trim()
                    .strip_prefix("mode=")
                    .and_then(Preference::from_key)
            })
        })
        .unwrap_or(Preference::System)
}

/// Russian is selected only when the effective system message locale is Russian.
/// Every other locale, including C/POSIX, uses English.
pub fn is_russian() -> bool {
    match preference() {
        Preference::System => system_is_russian(),
        Preference::Russian => true,
        Preference::English => false,
    }
}

fn system_is_russian() -> bool {
    detect_system_language(
        std::env::var("LC_ALL").ok().as_deref(),
        std::env::var("LC_MESSAGES").ok().as_deref(),
        std::env::var("LANGUAGE").ok().as_deref(),
        std::env::var("LANG").ok().as_deref(),
    )
}

fn detect_system_language(
    lc_all: Option<&str>,
    lc_messages: Option<&str>,
    language: Option<&str>,
    lang: Option<&str>,
) -> bool {
    let locale = [lc_all, lc_messages]
        .into_iter()
        .flatten()
        .find(|value| is_specific_locale(value))
        .or_else(|| {
            language.and_then(|value| {
                value
                    .split(':')
                    .find(|candidate| is_specific_locale(candidate))
            })
        })
        .or_else(|| lang.filter(|value| is_specific_locale(value)))
        .unwrap_or_default();
    locale_is_russian(locale)
}

fn is_specific_locale(locale: &str) -> bool {
    let language = locale
        .split(['_', '.', '@', '-'])
        .next()
        .unwrap_or_default();
    !language.is_empty()
        && !language.eq_ignore_ascii_case("c")
        && !language.eq_ignore_ascii_case("posix")
}

fn locale_is_russian(locale: &str) -> bool {
    locale
        .split(['_', '.', '@', '-'])
        .next()
        .is_some_and(|language| language.eq_ignore_ascii_case("ru"))
}

/// Translate a Russian source string to English when the system is not Russian.
/// Keeping Russian as the source key makes untranslated strings easy to find.
pub fn tr<'a>(source: &'a str) -> Cow<'a, str> {
    if is_russian() {
        return Cow::Borrowed(source);
    }
    if let Some(reason) = source.strip_prefix("Файл не является текстом UTF-8: ")
    {
        return Cow::Owned(format!("The file is not valid UTF-8 text: {reason}"));
    }
    let translated = match source {
        "Без имени" => "Untitled",
        "Найти в документе" => "Find in document",
        "Предыдущее совпадение (Shift+F3)" => "Previous match (Shift+F3)",
        "Следующее совпадение (F3)" => "Next match (F3)",
        "Предыдущая часть файла" => "Previous file part",
        "Следующая часть файла" => "Next file part",
        "Найти в документе (Ctrl+F)" => "Find in document (Ctrl+F)",
        "Закрыть вкладку" => "Close tab",
        "Не удалось отобразить файл" => "Could not display the file",
        "Не удалось прочитать часть файла" => {
            "Could not read this part of the file"
        }
        "Открыть файл" => "Open file",
        "Открываю файл…" => "Opening file…",
        "Не удалось открыть файл" => "Could not open the file",
        "Сохранить файл" => "Save file",
        "Заменить существующий файл?" => "Replace the existing file?",
        "Отмена" => "Cancel",
        "Заменить" => "Replace",
        "Сохраняю файл…" => "Saving file…",
        "Сохранено" => "Saved",
        "Не удалось сохранить файл" => "Could not save the file",
        "Сохранить изменения?" => "Save changes?",
        "Закрыть без сохранения" => "Close without saving",
        "Сохранить" => "Save",
        "Сохранить изменённые документы?" => "Save changed documents?",
        "Сохранить всё" => "Save all",
        "Ищу…" => "Searching…",
        "Не удалось перейти к совпадению" => {
            "Could not open the matching text"
        }
        "Совпадений нет" => "No matches",
        "Ошибка поиска" => "Search error",
        "Перейти к строке" => "Go to line",
        "Номер строки" => "Line number",
        "Перейти" => "Go",
        "Такой строки нет" => "That line does not exist",
        "Не удалось перейти к строке" => "Could not go to that line",
        "Файл" => "File",
        "Создать" => "New",
        "Открыть" => "Open",
        "Сохранить как" => "Save as",
        "Выйти" => "Quit",
        "Правка" => "Edit",
        "Отменить" => "Undo",
        "Повторить" => "Redo",
        "Найти" => "Find",
        "Закрыть поиск" => "Close search",
        "Следующее совпадение" => "Find next",
        "Предыдущее совпадение" => "Find previous",
        "Вид" => "View",
        "Умещать длинные строки в окне" => "Wrap long lines",
        "Номера строк" => "Line numbers",
        "Увеличить текст" => "Zoom in",
        "Уменьшить текст" => "Zoom out",
        "Масштаб 100%" => "Reset zoom to 100%",
        "Настроить нижнюю панель…" => "Customize status bar…",
        "Строка курсора" => "Cursor line",
        "Столбец курсора" => "Cursor column",
        "Выделенные символы" => "Selected characters",
        "Кодировка текста" => "Text encoding",
        "Масштаб текста" => "Text zoom",
        "Размер файла на диске" => "File size on disk",
        "Количество вкладок" => "Number of tabs",
        "Количество строк" => "Number of lines",
        "Состояние файла" => "File state",
        "Свободное место" => "Flexible spacer",
        "Части большого файла" => "Large file pages",
        "Кнопка поиска" => "Search button",
        "Нижняя панель" => "Status bar",
        "Язык" => "Language",
        "Система" => "System",
        "Русский" => "Russian",
        "Перезапусти tafi, чтобы применить язык." => {
            "Restart tafi to apply the language."
        }
        "Не удалось сохранить выбор языка" => {
            "Could not save the language choice"
        }
        "Сбросить порядок" => "Reset order",
        "Перетащить строку" => "Drag row",
        "Разделяет элементы нижней панели на левую и правую части" => {
            "Separates the status bar into left and right sections"
        }
        "Не удалось сохранить порядок панели" => {
            "Could not save the status bar order"
        }
        "Не удалось сохранить нижнюю панель" => {
            "Could not save the status bar"
        }
        "Не удалось сохранить вид редактора" => {
            "Could not save editor appearance"
        }
        "Есть правки" => "Modified",
        "Без правок" => "Saved",
        "Выбранный путь не указывает на обычный файл." => {
            "The selected path is not a regular file."
        }
        "Файл изменился или исчез. Сохрани изменения под новым именем." => {
            "The file changed or disappeared. Save your changes under a new name."
        }
        "Файл изменился на диске. Скопируй нужные правки перед повторным открытием." => {
            "The file changed on disk. Copy any needed edits before reopening it."
        }
        "В файле есть нулевые байты. Поддерживается обычный текст UTF-8." => {
            "The file contains null bytes. Only plain UTF-8 text is supported."
        }
        "Позиция в файле изменилась во время поиска." => {
            "The file position changed while searching."
        }
        "Не удалось определить позицию найденного текста." => {
            "Could not determine the position of the matching text."
        }
        "Нет папки назначения." => "The destination has no parent directory.",
        "Фоновая операция прервалась." => {
            "The background operation was interrupted."
        }
        "ГиБ" => "GiB",
        "МиБ" => "MiB",
        "КиБ" => "KiB",
        " Б" => " B",
        "Строка " => "Line ",
        "Столбец " => "Column ",
        "Выделено: " => "Selected: ",
        "Вкладки: " => "Tabs: ",
        "Всего строк: " => "Total lines: ",
        "Часть " => "Part ",
        " из " => " of ",
        "переместить вверх" => "move up",
        "переместить вниз" => "move down",
        _ => return Cow::Borrowed(source),
    };
    Cow::Borrowed(translated)
}

pub fn cli_help() -> &'static str {
    if is_russian() {
        "tafi — текстовый редактор\n\nИспользование:\n  tafi [ПАРАМЕТР] [ФАЙЛ…]\n\nПараметры:\n  -h, --help      показать эту справку\n  -V, --version   показать версию\n\nМожно передать один или несколько файлов. Если tafi уже запущен,\nони откроются в его окне. Подробные параметры GTK: tafi --help-all.\n"
    } else {
        "tafi — text editor\n\nUsage:\n  tafi [OPTION] [FILE…]\n\nOptions:\n  -h, --help      show this help\n  -V, --version   show version\n\nYou can pass one or more files. If tafi is already running,\nthey will open in its window. GTK options: tafi --help-all.\n"
    }
}

#[cfg(test)]
mod tests {
    #[test]
    fn application_copy_follows_system_language() {
        let expected = if super::is_russian() {
            "Нижняя панель"
        } else {
            "Status bar"
        };
        assert_eq!(super::tr("Нижняя панель").as_ref(), expected);

        let line_error = if super::is_russian() {
            "Не удалось перейти к строке"
        } else {
            "Could not go to that line"
        };
        assert_eq!(
            super::tr("Не удалось перейти к строке").as_ref(),
            line_error
        );

        let utf8_error = "Файл не является текстом UTF-8: invalid byte";
        let expected_error = if super::is_russian() {
            utf8_error
        } else {
            "The file is not valid UTF-8 text: invalid byte"
        };
        assert_eq!(super::tr(utf8_error).as_ref(), expected_error);
    }

    #[test]
    fn detects_only_russian_locale_tags() {
        for locale in ["ru", "ru_RU.UTF-8", "RU-ru", "ru@latin"] {
            assert!(super::locale_is_russian(locale), "{locale}");
        }
        for locale in ["en_US.UTF-8", "C.UTF-8", "POSIX", "uk_UA.UTF-8"] {
            assert!(!super::locale_is_russian(locale), "{locale}");
        }
    }
}
