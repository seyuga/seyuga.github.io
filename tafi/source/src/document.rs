use std::fs::{File, Metadata, Permissions};
use std::io::{self, BufWriter, Write};
use std::os::unix::fs::{FileExt, MetadataExt};
use std::path::{Path, PathBuf};
use std::sync::Arc;

const PAGE_BYTES: usize = 192 * 1024;
const LONG_LINE_BYTES: usize = 16 * 1024;

#[derive(Clone, Copy, Default)]
pub struct Position {
    pub line: usize,
    pub column: usize,
}

impl Position {
    pub fn advance(&mut self, suffix: Self) {
        self.line += suffix.line;
        if suffix.line == 0 {
            self.column += suffix.column;
        } else {
            self.column = suffix.column;
        }
    }
}

fn extent(text: &str) -> Position {
    let line = text.bytes().filter(|&b| b == b'\n').count();
    let tail = text.rsplit('\n').next().unwrap_or_default();
    Position {
        line,
        column: tail.chars().count(),
    }
}

#[derive(Clone, Copy, PartialEq, Eq)]
struct Stamp {
    device: u64,
    inode: u64,
    bytes: u64,
    modified: (i64, i64),
    changed: (i64, i64),
}

impl From<Metadata> for Stamp {
    fn from(meta: Metadata) -> Self {
        Self {
            device: meta.dev(),
            inode: meta.ino(),
            bytes: meta.len(),
            modified: (meta.mtime(), meta.mtime_nsec()),
            changed: (meta.ctime(), meta.ctime_nsec()),
        }
    }
}

#[derive(Clone)]
struct Source {
    path: PathBuf,
    file: Arc<File>,
    stamp: Stamp,
    permissions: Permissions,
}

impl Source {
    fn open(path: &Path) -> io::Result<Self> {
        let path = path.canonicalize()?;
        if !path.metadata()?.is_file() {
            return Err(io::Error::other(
                "Выбранный путь не указывает на обычный файл.",
            ));
        }
        let file = Arc::new(File::open(&path)?);
        let meta = file.metadata()?;
        if !meta.is_file() {
            return Err(io::Error::other(
                "Выбранный путь не указывает на обычный файл.",
            ));
        }
        let permissions = meta.permissions();
        Ok(Self {
            path,
            file,
            stamp: meta.into(),
            permissions,
        })
    }

    fn verify(&self) -> io::Result<()> {
        if self
            .path
            .metadata()
            .is_ok_and(|meta| Stamp::from(meta) == self.stamp)
        {
            return Ok(());
        }
        Err(io::Error::other(
            "Файл изменился или исчез. Сохрани изменения под новым именем.",
        ))
    }

    fn verify_contents(&self) -> io::Result<()> {
        let current = Stamp::from(self.file.metadata()?);
        if current.bytes == self.stamp.bytes && current.modified == self.stamp.modified {
            return Ok(());
        }
        Err(io::Error::other(
            "Файл изменился на диске. Скопируй нужные правки перед повторным открытием.",
        ))
    }
}

#[derive(Clone)]
struct Part {
    offset: u64,
    length: usize,
    extent: Position,
    replacement: Option<Arc<str>>,
}

impl Part {
    fn recorded(offset: u64, text: &str) -> Self {
        Self {
            offset,
            length: text.len(),
            extent: extent(text),
            replacement: None,
        }
    }

    fn bytes(&self) -> usize {
        self.replacement.as_ref().map_or(self.length, |s| s.len())
    }
}

#[derive(Clone)]
pub struct Document {
    source: Option<Source>,
    parts: Vec<Part>,
}

pub struct Selection {
    pub page: usize,
    pub start: i32,
    pub end: i32,
    pub next: u64,
}

impl Document {
    pub fn empty() -> Self {
        Self {
            source: None,
            parts: vec![Part::recorded(0, "")],
        }
    }

    pub fn open(path: &Path) -> io::Result<Self> {
        let source = Source::open(path)?;
        let mut parts = Vec::new();
        let mut offset = 0;
        let mut buffer = vec![0; PAGE_BYTES];
        while offset < source.stamp.bytes {
            let read = (source.stamp.bytes - offset).min(PAGE_BYTES as u64) as usize;
            source.file.read_exact_at(&mut buffer[..read], offset)?;
            let valid = match std::str::from_utf8(&buffer[..read]) {
                Ok(text) => text,
                Err(error)
                    if error.error_len().is_none()
                        && offset + (read as u64) < source.stamp.bytes =>
                {
                    std::str::from_utf8(&buffer[..error.valid_up_to()]).map_err(invalid_text)?
                }
                Err(error) => return Err(invalid_text(error)),
            };
            if valid.as_bytes().contains(&0) {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    "В файле есть нулевые байты. Поддерживается обычный текст UTF-8.",
                ));
            }
            let end = if let Some(newline) = valid.rfind('\n') {
                if offset + valid.len() as u64 == source.stamp.bytes {
                    valid.len()
                } else {
                    newline + 1
                }
            } else if valid.len() > LONG_LINE_BYTES {
                let mut end = LONG_LINE_BYTES;
                while !valid.is_char_boundary(end) {
                    end -= 1;
                }
                end
            } else {
                valid.len()
            };
            let end = if valid.as_bytes()[end - 1] == b'\r'
                && offset + (end as u64) < source.stamp.bytes
            {
                end - 1
            } else {
                end
            };
            let page = &valid[..end];
            parts.push(Part::recorded(offset, page));
            offset += end as u64;
        }
        source.verify()?;
        if parts.is_empty() {
            parts.push(Part::recorded(0, ""));
        }
        Ok(Self {
            source: Some(source),
            parts,
        })
    }

    pub fn path(&self) -> Option<&Path> {
        self.source.as_ref().map(|source| source.path.as_path())
    }

    pub fn disk_bytes(&self) -> Option<u64> {
        self.source.as_ref().map(|source| source.stamp.bytes)
    }

    pub fn pages(&self) -> usize {
        self.parts.len()
    }

    pub fn lines_with_page(&self, page: usize, page_lines: usize) -> usize {
        self.parts
            .iter()
            .map(|part| part.extent.line)
            .sum::<usize>()
            - self.parts[page].extent.line
            + page_lines
    }

    pub fn text(&self, page: usize) -> io::Result<String> {
        let part = &self.parts[page];
        if let Some(replacement) = &part.replacement {
            return Ok(replacement.to_string());
        }
        if part.length == 0 {
            return Ok(String::new());
        }
        let mut bytes = vec![0; part.length];
        let source = self.source.as_ref().expect("nonempty part has a source");
        source.verify_contents()?;
        source.file.read_exact_at(&mut bytes, part.offset)?;
        source.verify_contents()?;
        String::from_utf8(bytes).map_err(invalid_text)
    }

    pub fn replace_page(&mut self, page: usize, text: String) {
        let part = &mut self.parts[page];
        part.extent = extent(&text);
        part.replacement = Some(text.into());
    }

    pub fn before_page(&self, page: usize) -> Position {
        let mut prefix = Position::default();
        for part in &self.parts[..page] {
            prefix.advance(part.extent);
        }
        prefix
    }

    pub fn page_at_line(&self, line: usize) -> Option<(usize, usize)> {
        let mut current = 0;
        for (page, part) in self.parts.iter().enumerate() {
            let end = current + part.extent.line;
            if line < end || (line == end && (page + 1 == self.pages() || part.extent.column != 0))
            {
                return Some((page, line - current));
            }
            current = end;
        }
        None
    }

    pub fn byte_before_page(&self, page: usize) -> u64 {
        self.parts[..page]
            .iter()
            .map(|part| part.bytes() as u64)
            .sum()
    }

    #[cfg(test)]
    pub fn find(&self, needle: &str, from: u64) -> io::Result<Option<Selection>> {
        self.find_direction(needle, from, false)
    }

    pub fn find_direction(
        &self,
        needle: &str,
        from: u64,
        backwards: bool,
    ) -> io::Result<Option<Selection>> {
        if needle.is_empty() {
            return Ok(None);
        }
        let mut carry = String::new();
        let mut total = 0;
        let mut first = None;
        let mut before = None;
        let mut last = None;
        for page in 0..self.pages() {
            let text = self.text(page)?;
            let bytes = text.len();
            let base = total - carry.len() as u64;
            let joined = if carry.is_empty() {
                text
            } else {
                carry + &text
            };
            for (relative, _) in joined.match_indices(needle) {
                if relative + needle.len() <= (total - base) as usize {
                    continue;
                }
                let absolute = base + relative as u64;
                if backwards {
                    if absolute < from {
                        before = Some(absolute);
                    }
                    last = Some(absolute);
                } else {
                    if absolute >= from {
                        return self.selection_at(absolute, needle.len()).map(Some);
                    }
                    first.get_or_insert(absolute);
                }
            }
            total += bytes as u64;
            // Once the whole search window before `from` is read, a later page
            // cannot contain an earlier match. Keep enough bytes for a match
            // that begins just before `from` and crosses a page boundary.
            if backwards
                && total >= from.saturating_add(needle.len() as u64).saturating_sub(1)
                && let Some(offset) = before
            {
                return self.selection_at(offset, needle.len()).map(Some);
            }
            let mut start = joined.len().saturating_sub(needle.len().saturating_sub(1));
            while !joined.is_char_boundary(start) {
                start -= 1;
            }
            carry = joined[start..].to_string();
        }
        (if backwards { before.or(last) } else { first })
            .map(|offset| self.selection_at(offset, needle.len()))
            .transpose()
    }

    fn selection_at(&self, offset: u64, length: usize) -> io::Result<Selection> {
        let mut total = 0;
        for (page, part) in self.parts.iter().enumerate() {
            let end = total + part.bytes() as u64;
            if offset < end {
                let text = self.text(page)?;
                let start = (offset - total) as usize;
                let end = (start + length).min(text.len());
                let columns = |index| {
                    text.get(..index)
                        .map(|prefix| prefix.chars().count() as i32)
                        .ok_or_else(|| {
                            io::Error::other("Позиция в файле изменилась во время поиска.")
                        })
                };
                return Ok(Selection {
                    page,
                    start: columns(start)?,
                    end: columns(end)?,
                    next: offset + length as u64,
                });
            }
            total = end;
        }
        Err(io::Error::other(
            "Не удалось определить позицию найденного текста.",
        ))
    }

    pub fn save(&self, path: &Path, overwrite: bool) -> io::Result<Self> {
        let same_target = self.path() == Some(path);
        if same_target {
            self.source
                .as_ref()
                .expect("document has source")
                .verify()?;
        }
        let existing = if overwrite && !same_target && path.exists() {
            Some(Source::open(path)?)
        } else {
            None
        };
        let destination = existing
            .as_ref()
            .map_or(path, |source| source.path.as_path());
        let directory = destination
            .parent()
            .ok_or_else(|| io::Error::other("Нет папки назначения."))?;
        let mut temporary = tempfile::NamedTempFile::new_in(directory)?;
        if let Some(source) = existing
            .as_ref()
            .or(self.source.as_ref().filter(|_| same_target))
        {
            temporary
                .as_file()
                .set_permissions(source.permissions.clone())?;
        }
        let mut parts = Vec::with_capacity(self.parts.len());
        let mut writer = BufWriter::with_capacity(PAGE_BYTES, temporary.as_file_mut());
        let mut offset = 0;
        for page in 0..self.pages() {
            let text = self.text(page)?;
            writer.write_all(text.as_bytes())?;
            parts.push(Part::recorded(offset, &text));
            offset += text.len() as u64;
        }
        writer.flush()?;
        drop(writer);
        temporary.as_file().sync_all()?;
        if let Some(source) = existing.as_ref() {
            source.verify()?;
        }
        if let Some(source) = self.source.as_ref() {
            if same_target {
                source.verify()?;
            } else if self
                .parts
                .iter()
                .any(|part| part.replacement.is_none() && part.length > 0)
            {
                source.verify_contents()?;
            }
        }
        if same_target || existing.is_some() {
            temporary.persist(destination)?;
        } else {
            temporary.persist_noclobber(destination)?;
        }
        let source = Source::open(destination)?;
        Ok(Self {
            source: Some(source),
            parts,
        })
    }
}

fn invalid_text(error: impl std::fmt::Display) -> io::Error {
    io::Error::new(
        io::ErrorKind::InvalidData,
        format!("Файл не является текстом UTF-8: {error}"),
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;

    #[test]
    fn searches_across_page_with_utf8_and_preserves_every_other_byte() -> io::Result<()> {
        let directory = tempfile::tempdir()?;
        let path = directory.path().join("тест.log");
        let prefix = format!("{}abc\n", "а".repeat((PAGE_BYTES - 4) / 2));
        let original = format!("{prefix}needle\r\n{}", "остальное\n".repeat(20_000));
        fs::write(&path, &original)?;
        let mut document = Document::open(&path)?;
        assert!(document.pages() > 1);
        let found = document.find("abc\nneedle", 0)?.unwrap();
        assert_eq!(found.page, 0);
        assert_eq!(found.end - found.start, 4);
        let across = document
            .find_direction("abc\nneedle", prefix.len() as u64, true)?
            .unwrap();
        assert_eq!(across.page, 0);
        assert_eq!(across.start, found.start);
        let wrapped = document.find_direction("abc\nneedle", 0, true)?.unwrap();
        assert_eq!(wrapped.start, found.start);
        let found = document.find("needle", 0)?.unwrap();
        assert_eq!(found.page, 1);
        assert_eq!(document.page_at_line(1), Some((1, 0)));
        let page = document.text(found.page)?;
        document.replace_page(found.page, page.replacen("needle", "исправлено", 1));
        document.save(&path, false)?;
        assert_eq!(
            fs::read_to_string(path)?,
            original.replacen("needle", "исправлено", 1)
        );
        Ok(())
    }

    #[test]
    fn finds_previous_and_wraps_with_utf8() -> io::Result<()> {
        let directory = tempfile::tempdir()?;
        let path = directory.path().join("search.txt");
        fs::write(&path, "ёж ёж ёж")?;
        let document = Document::open(&path)?;
        assert_eq!(document.find_direction("ёж", 9, true)?.unwrap().start, 3);
        assert_eq!(document.find_direction("ёж", 0, true)?.unwrap().start, 6);
        assert_eq!(document.find_direction("ёж", 5, false)?.unwrap().start, 3);
        assert!(document.find_direction("", 0, true)?.is_none());
        Ok(())
    }

    #[test]
    fn external_change_refuses_overwrite_but_keeps_editable_text_for_copy() -> io::Result<()> {
        let directory = tempfile::tempdir()?;
        let path = directory.path().join("input.txt");
        let copy = directory.path().join("copy.txt");
        fs::write(&path, "original")?;
        let mut document = Document::open(&path)?;
        let previously_opened = document.clone();
        document.replace_page(0, "my edits".into());
        fs::write(&path, "external data")?;
        assert!(previously_opened.text(0).is_err());
        assert!(document.save(&path, false).is_err());
        assert_eq!(fs::read_to_string(&path)?, "external data");
        document.save(&copy, false)?;
        assert_eq!(fs::read_to_string(copy)?, "my edits");
        Ok(())
    }

    #[test]
    fn pages_a_very_long_line_and_tracks_the_global_column() -> io::Result<()> {
        let directory = tempfile::tempdir()?;
        let path = directory.path().join("long.txt");
        let prefix = "Ж".repeat(PAGE_BYTES);
        let text = format!("{prefix}найдено\nследующая");
        fs::write(&path, &text)?;
        let document = Document::open(&path)?;
        let found = document.find("найдено", 0)?.unwrap();
        assert!(found.page > 0);
        let before = document.before_page(found.page);
        assert_eq!(before.line, 0);
        assert_eq!(before.column + found.start as usize, prefix.chars().count());
        assert!(document.page_at_line(1).is_some());
        Ok(())
    }
}
