use crate::commands::BackupEntry;
use std::fs;
use std::io::{self, Write};
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

const BACKUP_GENERATIONS: u32 = 3;
const BACKUP_SCAN_LIMIT: u32 = 10;

pub fn read_file(path: &str) -> io::Result<String> {
    fs::read_to_string(Path::new(path))
}

/// Append a suffix to the full file name, keeping the original extension:
/// `matrixx.jsonc` -> `matrixx.jsonc.bak.0` (never `matrixx.bak.0`).
fn backup_path(path: &Path, index: u32) -> PathBuf {
    let mut name = path.as_os_str().to_owned();
    name.push(format!(".bak.{}", index));
    PathBuf::from(name)
}

fn temp_path(path: &Path) -> PathBuf {
    let nanos = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_nanos())
        .unwrap_or(0);
    let mut name = path.as_os_str().to_owned();
    name.push(format!(".tmp.{}.{}", std::process::id(), nanos));
    PathBuf::from(name)
}

/// Rotate backups: .bak.1 -> .bak.2, .bak.0 -> .bak.1, file -> .bak.0.
/// Any failure is propagated so the caller does not overwrite the live file
/// without a valid backup.
fn rotate_backups(path: &Path) -> io::Result<()> {
    if !path.exists() {
        return Ok(());
    }

    let newest = BACKUP_GENERATIONS - 1;
    let bak2 = backup_path(path, newest);
    let bak1 = backup_path(path, newest - 1);
    let bak0 = backup_path(path, 0);

    if bak2.exists() {
        fs::remove_file(&bak2)?;
    }
    if bak1.exists() {
        fs::rename(&bak1, &bak2)?;
    }
    if bak0.exists() {
        fs::rename(&bak0, &bak1)?;
    }
    fs::rename(path, &bak0)?;
    Ok(())
}

/// Write a file atomically: flush a temp file in the same directory, rotate the
/// existing file into `.bak.0`, then rename the temp file into place.
pub fn write_file(path: &str, content: &str) -> io::Result<()> {
    let p = Path::new(path);
    if let Some(parent) = p.parent() {
        fs::create_dir_all(parent)?;
    }

    let tmp = temp_path(p);
    let write_result = (|| -> io::Result<()> {
        let mut file = fs::File::create(&tmp)?;
        file.write_all(content.as_bytes())?;
        file.sync_all()?;
        drop(file);

        rotate_backups(p)?;
        fs::rename(&tmp, p)?;
        Ok(())
    })();

    if write_result.is_err() {
        let _ = fs::remove_file(&tmp);
    }
    write_result
}

pub fn list_backups(path: &str) -> io::Result<Vec<BackupEntry>> {
    let p = Path::new(path);
    let mut entries = Vec::new();

    for index in 0..BACKUP_SCAN_LIMIT {
        let bp = backup_path(p, index);
        if let Ok(meta) = fs::metadata(&bp) {
            let modified_ms = meta
                .modified()
                .ok()
                .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
                .map(|d| d.as_millis() as u64);
            entries.push(BackupEntry {
                path: bp.to_string_lossy().to_string(),
                index,
                modified_ms,
            });
        }
    }

    Ok(entries)
}

pub fn restore_backup(path: &str, index: u32) -> io::Result<()> {
    let p = Path::new(path);
    let bp = backup_path(p, index);
    let content = fs::read_to_string(&bp)?;
    write_file(path, &content)
}
