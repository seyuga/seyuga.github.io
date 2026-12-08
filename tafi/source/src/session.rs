use std::io::{self, Write};
use std::os::unix::ffi::{OsStrExt, OsStringExt};
use std::path::PathBuf;

const MAGIC: &[u8] = b"TAFI-SESSION-1\0";
const MAX_SESSION_BYTES: usize = 1024 * 1024;

pub struct OpenTab {
    pub path: PathBuf,
    pub encoding: String,
}

fn session_path() -> PathBuf {
    let config_dir = std::env::var_os("XDG_CONFIG_HOME")
        .map(PathBuf::from)
        .or_else(|| std::env::var_os("HOME").map(|home| PathBuf::from(home).join(".config")))
        .unwrap_or_else(|| PathBuf::from(".config"));
    config_dir.join("tafi").join("session.bin")
}

pub fn save(tabs: &[OpenTab], active: usize) -> io::Result<()> {
    let path = session_path();
    let directory = path.parent().expect("session path has a parent");
    std::fs::create_dir_all(directory)?;
    let mut temporary = tempfile::NamedTempFile::new_in(directory)?;
    temporary.write_all(MAGIC)?;
    temporary.write_all(&(tabs.len() as u32).to_le_bytes())?;
    temporary.write_all(&(active.min(tabs.len().saturating_sub(1)) as u32).to_le_bytes())?;
    for tab in tabs {
        let path = tab.path.as_os_str().as_bytes();
        let encoding = tab.encoding.as_bytes();
        let path_len = u32::try_from(path.len())
            .map_err(|_| io::Error::other("Путь к файлу слишком длинный для восстановления."))?;
        let encoding_len = u32::try_from(encoding.len())
            .map_err(|_| io::Error::other("Название кодировки слишком длинное."))?;
        temporary.write_all(&path_len.to_le_bytes())?;
        temporary.write_all(&encoding_len.to_le_bytes())?;
        temporary.write_all(path)?;
        temporary.write_all(encoding)?;
    }
    temporary.as_file().sync_all()?;
    temporary.persist(path)?;
    Ok(())
}

pub fn load() -> io::Result<(Vec<OpenTab>, usize)> {
    let bytes = std::fs::read(session_path())?;
    if bytes.len() > MAX_SESSION_BYTES || !bytes.starts_with(MAGIC) {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "Файл последней сессии повреждён.",
        ));
    }
    let mut cursor = MAGIC.len();
    let count = read_u32(&bytes, &mut cursor)? as usize;
    let active = read_u32(&bytes, &mut cursor)? as usize;
    if count > 256 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "В последней сессии слишком много вкладок.",
        ));
    }
    let mut tabs = Vec::with_capacity(count);
    for _ in 0..count {
        let path_len = read_u32(&bytes, &mut cursor)? as usize;
        let encoding_len = read_u32(&bytes, &mut cursor)? as usize;
        let path_bytes = read_slice(&bytes, &mut cursor, path_len)?;
        let encoding_bytes = read_slice(&bytes, &mut cursor, encoding_len)?;
        let encoding = std::str::from_utf8(encoding_bytes)
            .map_err(|_| io::Error::new(io::ErrorKind::InvalidData, "Неверная кодировка сессии."))?
            .to_owned();
        tabs.push(OpenTab {
            path: PathBuf::from(std::ffi::OsString::from_vec(path_bytes.to_vec())),
            encoding,
        });
    }
    if cursor != bytes.len() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            "В файле последней сессии есть лишние данные.",
        ));
    }
    Ok((tabs, active.min(count.saturating_sub(1))))
}

fn read_u32(bytes: &[u8], cursor: &mut usize) -> io::Result<u32> {
    let raw = read_slice(bytes, cursor, 4)?;
    Ok(u32::from_le_bytes(raw.try_into().expect("four bytes")))
}

fn read_slice<'a>(bytes: &'a [u8], cursor: &mut usize, size: usize) -> io::Result<&'a [u8]> {
    let end = cursor
        .checked_add(size)
        .filter(|&end| end <= bytes.len())
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "Сессия обрезана."))?;
    let slice = &bytes[*cursor..end];
    *cursor = end;
    Ok(slice)
}
