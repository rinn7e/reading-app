// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

// The commands of the app get a permission each (`allow-<command>`), so the
// capabilities of the window name every one it may call
fn main() {
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(
        tauri_build::AppManifest::new().commands(&[
            "library",
            "add_books",
            "add_book_file",
            "add_folder",
            "remove_folder",
            "set_add_to",
            "read_book",
            "book_path",
            "trash_book",
        ]),
    ))
    .expect("the Tauri build step failed");
}
