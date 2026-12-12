use sha2::{Digest, Sha256};

#[tauri::command]
fn get_desktop_runtime_info() -> serde_json::Value {
    serde_json::json!({
        "runtime": "tauri-v2",
        "version": env!("CARGO_PKG_VERSION"),
        "os": std::env::consts::OS,
        "arch": std::env::consts::ARCH
    })
}

#[tauri::command]
fn verify_sha256_hex(data: Vec<u8>, expected_hex: String) -> bool {
    let mut hasher = Sha256::new();
    hasher.update(&data);
    let actual = hex::encode(hasher.finalize());
    actual.eq_ignore_ascii_case(expected_hex.trim())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_shell::init())
        .invoke_handler(tauri::generate_handler![
            get_desktop_runtime_info,
            verify_sha256_hex
        ])
        .run(tauri::generate_context!())
        .expect("error while running Cisco Automated Tauri v2 desktop application");
}
