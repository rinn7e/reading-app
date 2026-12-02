/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// Where a book is downloaded from, and what a refusal of its site says
// (`app/ebook-reader/doc/book-sources.md`). The apps run the same rules in
// `download_url_of` and `refused_by` of `app/ebook-reader/src-tauri/src/web.rs`,
// both held to the cases of `test/fixture/book-sources.json`

// The official mirror of Project Gutenberg that keeps its generated EPUB
// files at the same paths (`MIRRORS.ALL`): the website of Gutenberg is for
// people, and sends programs to its mirrors
export const GUTENBERG_MIRROR = 'gutenberg.pglaf.org'

const GUTENBERG_HOSTS = new Set(['www.gutenberg.org', 'gutenberg.org'])

// The files of a book of Gutenberg behind the links of its page, by the
// end of the link: EPUB 3 with images, older EPUB with images, and with none
const GUTENBERG_EBOOK =
  /^\/ebooks\/(\d+)\.(epub3\.images|epub\.images|epub\.noimages)$/

const gutenbergFile = (n: string, kind: string): string =>
  kind === 'epub3.images'
    ? `pg${n}-images-3.epub`
    : kind === 'epub.images'
      ? `pg${n}-images.epub`
      : `pg${n}.epub`

// A file of Standard Ebooks; its link gives the book only with
// `?source=download`, and otherwise a page that refreshes to that address
const STANDARD_EBOOKS_FILE = /^\/ebooks\/.+\/downloads\/[^/]+$/

// The address a book is downloaded from: the address taken, but for a book
// of Project Gutenberg, fetched from its mirror, and a file of Standard
// Ebooks, asked as its own download button asks it. The book keeps the
// address the user gave (its id, and the address synced)
export const downloadUrlOf = (url: URL): URL => {
  if (GUTENBERG_HOSTS.has(url.hostname)) {
    const [, n, kind] = GUTENBERG_EBOOK.exec(url.pathname) ?? []
    const path =
      n !== undefined && kind !== undefined
        ? `/cache/epub/${n}/${gutenbergFile(n, kind)}`
        : url.pathname.startsWith('/cache/epub/')
          ? url.pathname
          : null
    return path === null ? url : new URL(`https://${GUTENBERG_MIRROR}${path}`)
  }
  if (
    url.hostname === 'standardebooks.org' &&
    STANDARD_EBOOKS_FILE.test(url.pathname) &&
    !url.searchParams.has('source')
  ) {
    // Added to the query as it is, which the apps keep as written too
    const asked = new URL(url)
    asked.search =
      url.search === '' ? '?source=download' : `${url.search}&source=download`
    return asked
  }
  return url
}

// What a refusal of the site of a book says, naming the site, for a status
// that is not a link gone (`isGoneStatus` of `book.ts`): a refusal of the
// download (401, 403), which some sites give every server, a site asking to
// slow down (429), or one that cannot answer now. `server` says the
// download goes through a server (the Worker), so the apps may still get
// the book from the connection of the user
export const refusedBy = (
  host: string,
  status: number,
  server: boolean,
): string =>
  status === 401 || status === 403
    ? server
      ? `${host} refused the download (${status}): some sites refuse downloads that come through a server, as the web release does; the desktop and iPhone apps download from your own connection`
      : `${host} refused the download (${status}); try again later, or from another network`
    : status === 429
      ? `${host} asks to slow down (429); try again later`
      : `${host} cannot give the book now (${status}); try again later`
