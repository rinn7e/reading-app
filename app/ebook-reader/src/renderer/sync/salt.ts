/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The salt of the sync keys of the ebook reader (`deriveSyncKeys`), apart
// from the one of the RSS reader, so the same words open another box.
// Fixed for every user, and never changed: a new salt would move every box
export const SALT = 'ebook-reader-sync-v1'
