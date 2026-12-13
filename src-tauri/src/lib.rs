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
    const MAX_BUNDLE_BYTES: usize = 32 * 1024 * 1024;
    let trimmed = expected_hex.trim();
    if data.is_empty() || data.len() > MAX_BUNDLE_BYTES || trimmed.len() != 64 {
        return false;
    }
    let mut expected_bytes = [0u8; 32];
    if hex::decode_to_slice(trimmed, &mut expected_bytes).is_err() {
        return false;
    }
    let mut hasher = Sha256::new();
    hasher.update(&data);
    let actual = hasher.finalize();
    // Constant-time equality comparison
    let mut diff: u8 = 0;
    for (a, b) in actual.iter().zip(expected_bytes.iter()) {
        diff |= a ^ b;
    }
    diff == 0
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
