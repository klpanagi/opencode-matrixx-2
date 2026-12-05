use serde::{Deserialize, Serialize};
use std::path::Path;

#[derive(Debug, Serialize, Deserialize)]
pub struct ConfigPaths {
    pub opencode_jsonc: String,
    pub matrixx_jsonc: String,
}

#[derive(Debug, Serialize, Deserialize)]
pub struct BackupEntry {
    pub path: String,
    pub index: u32,
    pub modified_ms: Option<u64>,
}

/// Read a config file. Returns `None` when the file does not exist so the
/// frontend can distinguish "missing" from an empty file.
#[tauri::command]
pub fn read_config(path: String) -> Result<Option<String>, String> {
    if !Path::new(&path).exists() {
        return Ok(None);
    }
    crate::file_ops::read_file(&path)
        .map(Some)
        .map_err(|e| e.to_string())
}

/// Write raw config text. The frontend owns JSONC validation, so the content
/// may legally contain comments and trailing commas.
#[tauri::command]
pub fn write_config(path: String, content: String) -> Result<(), String> {
    crate::file_ops::write_file(&path, &content).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_backups(path: String) -> Result<Vec<BackupEntry>, String> {
    crate::file_ops::list_backups(&path).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn restore_backup(path: String, index: u32) -> Result<(), String> {
    crate::file_ops::restore_backup(&path, index).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn resolve_paths() -> Result<ConfigPaths, String> {
    crate::config_path::resolve().map_err(|e| e.to_string())
}
