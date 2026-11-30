// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

// No console window next to the app on Windows, in a release build
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    ebook_reader_lib::run();
}
