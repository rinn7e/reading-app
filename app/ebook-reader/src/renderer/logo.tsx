/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { APP_NAME, LOGO_VARIANT } from './app'

// The variants of the logo, as the text of their files
const VARIANTS = import.meta.glob<string>('./public/logo/*.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
})

// Drawn inline rather than as an image: the webview of macOS (WebKit) draws
// the mask of an SVG image at one pixel per CSS pixel, so in an `<img>` the
// see-through lines are blurred on a Retina screen. The SVG is a file of
// this app, never anything from a book
const LOGO_SVG = (VARIANTS[`./public/logo/${LOGO_VARIANT}.svg`] ?? '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace('<svg ', '<svg width="24" height="24" aria-hidden="true" ')

// The logo of the ebook reader, in the middle of the top bar
export const logoView = () => (
  <span
    role='img'
    aria-label={APP_NAME}
    title={APP_NAME}
    className='block h-6 w-6 select-none'
    dangerouslySetInnerHTML={{ __html: LOGO_SVG }}
  />
)
