/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: GPL-3.0-only
 */
import 'react'

// The views set CSS variables inline (`--reading-size`, `--panel-width`):
// typed here, so a `style` needs no cast
declare module 'react' {
  interface CSSProperties {
    [variable: `--${string}`]: string | number | undefined
  }
}
