/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// Where a shared component keeps its settings. Each app gives its own: it
// puts its prefix before the key (`theme:v1` becomes `rss-reader:theme:v1`)
// and refuses to write from a page whose stored format is out of date (its
// storage schema, `storage/schema.ts`), so the shared components never
// touch localStorage themselves
export interface Store {
  read: (key: string) => string | null
  // Throws for a page whose stored format is out of date
  write: (key: string, value: unknown) => void
  remove: (key: string) => void
}

// A store in memory, for tests and for a page that keeps nothing
export const memoryStore = (): Store => {
  const items = new Map<string, string>()
  return {
    read: (key) => items.get(key) ?? null,
    write: (key, value) => {
      items.set(key, JSON.stringify(value))
    },
    remove: (key) => {
      items.delete(key)
    },
  }
}
