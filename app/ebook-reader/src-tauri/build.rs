// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

/// What the build takes from the environment for Google Drive: the OAuth
/// client, the keys of the Google Picker, and the fake Google server of a
/// debug build for the Simulator (`option_env!` in `src/drive.rs` and
/// `src/lib.rs`)
const GOOGLE_ENV: [&str; 5] = [
    "EBOOK_READER_GOOGLE_CLIENT_ID",
    "EBOOK_READER_GOOGLE_CLIENT_SECRET",
    "EBOOK_READER_GOOGLE_API_KEY",
    "EBOOK_READER_GOOGLE_APP_ID",
    "EBOOK_READER_GOOGLE_URL",
];

// The commands of the app get a permission each (`allow-<command>`), so the
// capabilities of the window name every one it may call. The values of
// Google Drive are read at build time: a change of them builds the app
// again. An iOS build runs Cargo from Xcode with only the variables Tauri
// passes on, the ones named `TAURI_...`, so `runIos` of
// `script/ios-tools.ts` gives each value there as `TAURI_<name>` too (its
// `GOOGLE_ENV`, to keep in step with this one), and it is set back under
// its own name for the code. That happens after the Tauri step, whose
// failure would print the output of this script with the client secret
fn main() {
    // A desktop reads the fake Google server at run time
    let ios = std::env::var("CARGO_CFG_TARGET_OS").as_deref() == Ok("ios");
    let names = GOOGLE_ENV
        .into_iter()
        .filter(|name| ios || *name != "EBOOK_READER_GOOGLE_URL");
    for name in names.clone() {
        println!("cargo:rerun-if-env-changed={name}");
        println!("cargo:rerun-if-env-changed=TAURI_{name}");
    }
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "library",
            "add_books",
            "add_book_file",
            "add_folder",
            "remove_folder",
            "set_add_to",
            "set_add_to_drive",
            "download_book",
            "cancel_download",
            "book_entries",
            "book_entry",
            "search_book",
            "book_original",
            "keep_converted",
            "book_path",
            "trash_book",
            "drive_use",
            "drive_connect",
            "drive_disconnect",
            "drive_import",
            "drive_email",
            "move_to_drive",
            "reset_device",
            "save_backup",
            "open_backup",
            "restore_library",
            "add_url_book",
            "use_web_books",
        ]),
    ))
    .expect("the Tauri build step failed");
    for name in names {
        if std::env::var_os(name).is_none() {
            if let Ok(value) = std::env::var(format!("TAURI_{name}")) {
                println!("cargo:rustc-env={name}={value}");
            }
        }
    }
}
