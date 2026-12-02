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

// The hosts of Google Drive: the one of its links, and the one its
// downloads redirect to
const DRIVE_HOST = 'drive.google.com'
const DRIVE_HOSTS = new Set([DRIVE_HOST, 'drive.usercontent.google.com'])

// The page of a file of Drive, as its Share and Copy link give it, with or
// without `/view`, `/edit` or `/preview`, also of an account picked
// (`/file/u/<n>/d/<id>`)
const DRIVE_FILE_PAGE =
  /^\/file(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]+)(?:\/(?:view|edit|preview))?\/?$/

const DRIVE_FILE_ID = /^[A-Za-z0-9_-]+$/

// A folder of Drive, its page (`/drive/folders/<id>`, also of an account
// picked or on a phone) or its older views
const DRIVE_FOLDER = /^\/(?:drive\/(?:.*\/)?folders\/|(?:embedded)?folderview)/

// The id of the file of a link of Google Drive: its page, `/open?id=` or
// `/uc?id=`; none for any other link
const driveFileIdOf = (url: URL): string | null => {
  if (url.hostname !== DRIVE_HOST) {
    return null
  }
  const id =
    DRIVE_FILE_PAGE.exec(url.pathname)?.[1] ??
    (url.pathname === '/open' || url.pathname === '/uc'
      ? url.searchParams.get('id')
      : null)
  return id !== null && DRIVE_FILE_ID.test(id) ? id : null
}

// The direct download of a file of Drive, with the resource key of the
// link, which an older file shared by link needs
const driveDownloadOf = (url: URL, id: string): URL => {
  const asked = new URL(`https://${DRIVE_HOST}/uc`)
  asked.searchParams.set('export', 'download')
  asked.searchParams.set('id', id)
  const key = url.searchParams.get('resourcekey')
  if (key !== null) {
    asked.searchParams.set('resourcekey', key)
  }
  return asked
}

// The address a book is downloaded from: the address taken, but for a book
// of Project Gutenberg, fetched from its mirror, a file of Standard Ebooks,
// asked as its own download button asks it, and a file of Google Drive,
// asked at its direct download. The book keeps the address the user gave
// (its id, and the address synced)
export const downloadUrlOf = (url: URL): URL => {
  const driveFile = driveFileIdOf(url)
  if (driveFile !== null) {
    return driveDownloadOf(url, driveFile)
  }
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

// Whether what the address asked answers says the link given is dead: so
// for the link itself, a query added, or the direct download of the same
// file of Drive, but not a mirror, whose miss says nothing of the link
export const asksTheLinkItself = (url: URL): boolean => {
  const asked = downloadUrlOf(url)
  return (
    (asked.hostname === url.hostname && asked.pathname === url.pathname) ||
    driveFileIdOf(url) !== null
  )
}

// Why a link names no book, before it is asked: a folder of Google Drive
export const linkRefusalOf = (url: URL): string | null =>
  url.hostname === DRIVE_HOST && DRIVE_FOLDER.test(url.pathname)
    ? 'This is a link to a Google Drive folder, and a folder is not a book: open the folder and copy the link of the EPUB file in it'
    : null

export const DRIVE_PRIVATE =
  'This Google Drive file is not shared publicly: share it as Anyone with the link, or ask its owner to'

export const DRIVE_TOO_BIG_TO_SCAN =
  'Google Drive gave its page "cannot scan this file for viruses" instead of the file, as it does for a file over about 100 MB; the reader takes books of at most 100 MB'

export const DRIVE_PAGE =
  'Google Drive gave a page instead of the file, as it does while a file is downloaded too often; try again later, and check that the file is an EPUB book'

// A refusal of Drive itself: a file not shared with everyone, or one
// whose downloads Drive limits for now
const driveRefused = (status: number): string =>
  `Google Drive refused the file (${status}): it may not be shared publicly (share it as Anyone with the link), or Drive limits its downloads for now; try again later`

// The warning page of Drive for a file too big to scan for viruses, by its
// title or its text
const VIRUS_WARNING = /virus scan warning|scan this file for viruses/i

const HTML_PAGE = /<html|<!doctype html/i

// Why Google Drive did not give a file, from what answered the address
// asked (`at`, a redirect included; `page`, the start of the text of an
// answer of Drive that is not the book): its sign in page, for a file not
// shared with everyone, a refusal of Drive, its warning page for a file
// too big to scan for viruses, or another page of Drive (its page of a
// file downloaded too often), none of them a link gone; none for any other
// answer, so a file gone (404) or a file of Drive that is not an EPUB is
// a dead link
export const driveRefusalOf = (
  at: URL,
  status: number,
  page: string,
): string | null => {
  if (at.hostname === 'accounts.google.com') {
    return DRIVE_PRIVATE
  }
  if (!DRIVE_HOSTS.has(at.hostname)) {
    return null
  }
  if (status === 401 || status === 403) {
    return driveRefused(status)
  }
  if (status < 200 || status >= 300) {
    return null
  }
  return VIRUS_WARNING.test(page)
    ? DRIVE_TOO_BIG_TO_SCAN
    : HTML_PAGE.test(page)
      ? DRIVE_PAGE
      : null
}

// Whether a host is one of Google Drive, whose pages say why a file is not
// given
export const isDriveHost = (host: string): boolean => DRIVE_HOSTS.has(host)

// The name of the file of a link while its book is not read yet: a link
// of Drive names no file
export const GOOGLE_DRIVE_FILE = 'Google Drive file'

export const isDriveFileLink = (url: URL): boolean =>
  driveFileIdOf(url) !== null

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
