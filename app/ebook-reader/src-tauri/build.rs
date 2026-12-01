// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

// The commands of the app get a permission each (`allow-<command>`), so the
// capabilities of the window name every one it may call. The OAuth client
// of Google Drive and the keys of the Google Picker are read at build time
// (`option_env!` in `src/drive.rs`): a change of them builds the app again
fn main() {
    println!("cargo:rerun-if-env-changed=EBOOK_READER_GOOGLE_CLIENT_ID");
    println!("cargo:rerun-if-env-changed=EBOOK_READER_GOOGLE_CLIENT_SECRET");
    println!("cargo:rerun-if-env-changed=EBOOK_READER_GOOGLE_API_KEY");
    println!("cargo:rerun-if-env-changed=EBOOK_READER_GOOGLE_APP_ID");
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "library",
            "add_books",
            "add_book_file",
            "add_folder",
            "remove_folder",
            "set_add_to",
            "set_add_to_drive",
            "read_book",
            "book_path",
            "trash_book",
            "drive_use",
            "drive_connect",
            "drive_disconnect",
            "drive_import",
            "drive_email",
            "move_to_drive",
        ]),
    ))
    .expect("the Tauri build step failed");
}
