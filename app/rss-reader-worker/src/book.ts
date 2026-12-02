/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  asksTheLinkItself,
  downloadUrlOf,
  driveRefusalOf,
  isDriveFileLink,
  isDriveHost,
  linkRefusalOf,
  refusedBy,
} from 'reader-ui/web/source'
import { DEAD_HEADER, SIZE_HEADER } from 'reader-ui/web/worker'

import { targetOf } from './guard'

// The route of books, `GET /book?url=<https address of an EPUB or Kindle
// book>`: a page cannot read most book files of other sites (CORS), so the
// web release
// of the ebook reader downloads a book added from a URL through here. A
// public "fetch any file" service gets abused, and a book is large, so it
// fetches only public `https` addresses (also at each redirect), passes on
// only an EPUB or a Kindle book (checked on its first bytes, before
// anything is passed on),
// at most `MAX_BOOK_BYTES`, and keeps nothing: the body is streamed
// through, never read whole, never cached and never stored. The browser is
// the only place the book is kept

// A book is at most this big, as in the apps (`MAX_WEB_BOOK_BYTES` of
// `app/ebook-reader/src/shared/api.ts` and `MAX_WEB_BOOK` of
// `app/ebook-reader/src-tauri/src/web.rs`)
export const MAX_BOOK_BYTES = 100 * 1024 * 1024

// A refusal that says the link no longer gives the book (not found or
// gone, not an EPUB, a redirect to an address refused) is marked with
// `DEAD_HEADER`, as the apps tell a dead link (`DEAD_LINK` of the ebook
// reader), and the size of the book, when its server tells it, is
// `SIZE_HEADER`: the headers the client of the routes reads
// (`reader-ui/web/worker`)
export { DEAD_HEADER, SIZE_HEADER }

const MAX_REDIRECTS = 5

// How long the server of the book has to answer, and to send the first
// bytes; the rest takes as long as it takes
const ANSWER_TIMEOUT_MS = 15_000

const EPUB_MIMETYPE = 'application/epub+zip'

const NOT_A_BOOK = 'This address does not give an EPUB or Kindle book'

// The start of an EPUB: a zip whose first entry is the file `mimetype`,
// stored as it is, holding `application/epub+zip`. The bytes the check
// needs, past which it gives up: the local header (30 bytes), the name, at
// most one extra field, and the mimetype
const ZIP_LOCAL_HEADER = 30
const MAX_HEAD_BYTES = ZIP_LOCAL_HEADER + 8 + 0xffff + EPUB_MIMETYPE.length

// How many bytes of the start of a file the EPUB check needs, or whether
// it can tell already: an EPUB (`true`), not one (`false`)
export const epubStart = (head: Uint8Array): boolean | number => {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength)
  if (head.byteLength < 4) {
    return 4
  }
  if (view.getUint32(0, true) !== 0x04034b50) {
    return false
  }
  if (head.byteLength < ZIP_LOCAL_HEADER) {
    return ZIP_LOCAL_HEADER
  }
  // Stored, not compressed, as the EPUB standard asks of its mimetype
  if (view.getUint16(8, true) !== 0) {
    return false
  }
  const nameLength = view.getUint16(26, true)
  const extraLength = view.getUint16(28, true)
  const dataAt = ZIP_LOCAL_HEADER + nameLength + extraLength
  const needed = dataAt + EPUB_MIMETYPE.length
  if (nameLength !== 8) {
    return false
  }
  if (head.byteLength < needed) {
    return needed
  }
  const text = new TextDecoder()
  return (
    text.decode(head.subarray(ZIP_LOCAL_HEADER, ZIP_LOCAL_HEADER + 8)) ===
      'mimetype' && text.decode(head.subarray(dataAt, needed)) === EPUB_MIMETYPE
  )
}

// Whether the first bytes of a file are those of a zip
const isZip = (head: Uint8Array): boolean =>
  head.byteLength >= 4 &&
  new DataView(head.buffer, head.byteOffset, 4).getUint32(0, true) ===
    0x04034b50

// A Kindle book (MOBI 6, KF8) is a Palm database whose type and creator, at
// offset 60, are `BOOKMOBI` (`isMobi` of `reader-ui/mobi/mobi`); the web
// release converts it to EPUB
const KINDLE_HEAD_BYTES = 68
const KINDLE_TYPE = 'application/x-mobipocket-ebook'

// What the start of a file is: an EPUB, a Kindle book, neither (`false`),
// or how many bytes the check needs
export const bookStart = (
  head: Uint8Array,
): 'epub' | 'kindle' | false | number => {
  if (head.byteLength < 4) {
    return 4
  }
  if (isZip(head)) {
    const epub = epubStart(head)
    return epub === true ? 'epub' : epub
  }
  if (head.byteLength < KINDLE_HEAD_BYTES) {
    return KINDLE_HEAD_BYTES
  }
  return new TextDecoder().decode(head.subarray(60, 68)) === 'BOOKMOBI'
    ? 'kindle'
    : false
}

// The address of a book to fetch, or why not: `https` only, since a plain
// `http` download could be swapped on the way, to a public host
export const bookTargetOf = (raw: string | null): URL | string => {
  const target = targetOf(raw)
  if (typeof target === 'string') {
    return target
  }
  return target.protocol !== 'https:'
    ? 'Only https addresses'
    : (linkRefusalOf(target) ?? target)
}

// A refusal of the route, in words, marked when the link no longer gives
// the book
const refused = (status: number, why: string, dead: boolean): Response =>
  new Response(why, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
      ...(dead ? { [DEAD_HEADER]: '1' } : {}),
    },
  })

const tooBig = () =>
  refused(
    413,
    `This book is too big (more than ${MAX_BOOK_BYTES / 1024 / 1024} MB)`,
    false,
  )

// Whether an error status says the book is gone: not found, gone for good,
// or withheld for a legal reason, as the apps tell it (`is_gone_status` of
// `web.rs`); any other may be a server busy for a while
const isGoneStatus = (status: number): boolean =>
  status === 404 || status === 410 || status === 451

type Fetch = (url: string, init: RequestInit) => Promise<Response>

// What fetching a book gave: an answer with the address that gave it, a
// redirect refused, or a refusal of Google Drive, which says nothing of
// whether the link is dead
type Fetched =
  | { _tag: 'Answer'; response: Response; at: URL }
  | { _tag: 'Refused'; why: string }
  | { _tag: 'Drive'; why: string }

// Follows redirects itself, each one only to an address taken; `driveFile`
// says the link given is of a file of Google Drive, whose answers say why
// Drive did not give it
const fetchBook = async (
  start: URL,
  driveFile: boolean,
  fetchFn: Fetch,
  signal: AbortSignal,
): Promise<Fetched> => {
  let url = start
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const response = await fetchFn(url.href, {
      redirect: 'manual',
      signal,
      headers: {
        'User-Agent':
          'ebook-reader-proxy (+https://github.com/rinn7e/reading-app)',
        Accept: `${EPUB_MIMETYPE}, application/zip;q=0.9, */*;q=0.1`,
      },
    })
    const location = response.headers.get('location')
    if (response.status < 300 || response.status >= 400 || location === null) {
      return { _tag: 'Answer', response, at: url }
    }
    await response.body?.cancel()
    const to = new URL(location, url)
    // Drive sends a file not shared with everyone to its sign in page
    const drive =
      driveFile && isDriveHost(url.hostname)
        ? driveRefusalOf(to, response.status, '')
        : null
    if (drive !== null) {
      return { _tag: 'Drive', why: drive }
    }
    const next = bookTargetOf(to.href)
    if (typeof next === 'string') {
      return { _tag: 'Refused', why: `A redirect elsewhere: ${next}` }
    }
    url = next
  }
  return { _tag: 'Refused', why: 'Too many redirects' }
}

// How much of a page of Drive is read to tell why it is not the file
const DRIVE_PAGE_BYTES = 64 * 1024

// The start of the text of a page, its first bytes and then as much as
// `DRIVE_PAGE_BYTES`, the rest left
const pageText = async (
  head: Uint8Array,
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<string> => {
  const pieces = [head]
  let length = head.byteLength
  while (length < DRIVE_PAGE_BYTES) {
    const { done, value } = await reader.read()
    if (done) {
      break
    }
    pieces.push(value)
    length += value.byteLength
  }
  const text = new TextDecoder()
  return pieces.map((piece) => text.decode(piece, { stream: true })).join('')
}

// The first bytes of a body, as many as the check needs, and whether it is
// an EPUB or a Kindle book; the reader keeps the rest
const readHead = async (
  reader: ReadableStreamDefaultReader<Uint8Array>,
): Promise<{ head: Uint8Array; book: 'epub' | 'kindle' | false }> => {
  let head = new Uint8Array(0)
  for (;;) {
    const verdict = bookStart(head)
    if (typeof verdict !== 'number') {
      return { head, book: verdict }
    }
    const { done, value } = await reader.read()
    if (done) {
      return { head, book: false }
    }
    const longer = new Uint8Array(head.byteLength + value.byteLength)
    longer.set(head)
    longer.set(value, head.byteLength)
    head = longer
    if (head.byteLength > MAX_HEAD_BYTES) {
      return { head, book: epubStart(head) === true ? 'epub' : false }
    }
  }
}

// The body passed on piece by piece as the page reads it, its first bytes
// first, and cut off with an error one byte past `MAX_BOOK_BYTES`, whatever
// the server said of its size: the page then drops what it got
const passedOn = (
  head: Uint8Array,
  reader: ReadableStreamDefaultReader<Uint8Array>,
): ReadableStream<Uint8Array> => {
  let sent = 0
  let first = true
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      // Cut off once the byte past the limit was read: an error at once
      // would drop it from the queue before the page reads it
      if (sent > MAX_BOOK_BYTES) {
        await reader.cancel()
        controller.error(new Error('The book is too big'))
        return
      }
      try {
        const next: ReadableStreamReadResult<Uint8Array> = first
          ? { done: false, value: head }
          : await reader.read()
        first = false
        if (next.done) {
          controller.close()
          return
        }
        const before = sent
        sent += next.value.byteLength
        if (sent > MAX_BOOK_BYTES) {
          // One byte past the limit goes on first, so the page tells a book
          // too big from a line that dropped, as the apps do
          controller.enqueue(
            next.value.subarray(0, MAX_BOOK_BYTES + 1 - before),
          )
          return
        }
        controller.enqueue(next.value)
      } catch (error) {
        controller.error(error)
      }
    },
    async cancel() {
      await reader.cancel()
    },
  })
}

// The answer of the route to the address of a book (`url` of the query),
// with no CORS headers (the Worker adds them for its origins); `fetchFn`
// fetches with no cache of the Worker (`noStoreFetch`)
export const handleBook = async (
  raw: string | null,
  fetchFn: Fetch,
): Promise<Response> => {
  const target = bookTargetOf(raw)
  if (typeof target === 'string') {
    return refused(400, target, false)
  }
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), ANSWER_TIMEOUT_MS)
  const stopTimer = () => clearTimeout(timer)
  try {
    const asked = downloadUrlOf(target)
    // Only the address given says whether its link is dead: a miss of the
    // mirror it is asked at says nothing of it (a query added, as for
    // Standard Ebooks, or the direct download of a file of Drive still
    // asks the same file)
    const dead = asksTheLinkItself(target)
    // Only a link of a file of Drive is told why Drive did not give it:
    // another page of Drive (its home, a shared list) names no book
    const driveFile = isDriveFileLink(target)
    const fetched = await fetchBook(
      asked,
      driveFile,
      fetchFn,
      controller.signal,
    )
    if (fetched._tag !== 'Answer') {
      stopTimer()
      return fetched._tag === 'Drive'
        ? refused(403, fetched.why, false)
        : refused(422, fetched.why, dead)
    }
    // The site that answered: a mirror, or the end of a redirect
    const { response: upstream, at } = fetched
    if (!upstream.ok) {
      stopTimer()
      await upstream.body?.cancel()
      const drive =
        driveFile && isDriveHost(at.hostname)
          ? driveRefusalOf(at, upstream.status, '')
          : null
      return drive !== null
        ? refused(403, drive, false)
        : isGoneStatus(upstream.status)
          ? refused(
              upstream.status,
              `The server of ${at.hostname} answered ${upstream.status}`,
              dead,
            )
          : refused(502, refusedBy(at.hostname, upstream.status, true), false)
    }
    const length = Number(upstream.headers.get('Content-Length') ?? NaN)
    if (length > MAX_BOOK_BYTES) {
      stopTimer()
      await upstream.body?.cancel()
      return tooBig()
    }
    const reader = upstream.body?.getReader()
    if (reader === undefined) {
      stopTimer()
      return refused(422, NOT_A_BOOK, dead)
    }
    const { head, book } = await readHead(reader)
    if (book === false) {
      // A page of Drive in place of the file says why, read in the time of
      // the answer
      const drive =
        driveFile && isDriveHost(at.hostname) && !isZip(head)
          ? driveRefusalOf(at, upstream.status, await pageText(head, reader))
          : null
      stopTimer()
      await reader.cancel()
      if (drive !== null) {
        return refused(422, drive, false)
      }
      // A zip that only breaks the rule of the first entry may be a book
      // the apps read (they look for the mimetype anywhere): no dead link
      // for every device of the key
      return isZip(head)
        ? refused(
            422,
            'This zip file does not look like an EPUB book as the standard writes one (its first entry is not the stored mimetype), so the web release cannot read it; if it is a book, open it in the desktop and iPhone apps',
            false,
          )
        : refused(422, NOT_A_BOOK, dead)
    }
    // The first bytes came: the rest of a large book on a slow line takes
    // longer than the answer may
    stopTimer()
    return new Response(passedOn(head, reader), {
      headers: {
        'Content-Type': book === 'kindle' ? KINDLE_TYPE : EPUB_MIMETYPE,
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
        ...(Number.isFinite(length) ? { [SIZE_HEADER]: String(length) } : {}),
      },
    })
  } catch (error) {
    stopTimer()
    return refused(
      502,
      controller.signal.aborted
        ? 'The server of the book did not answer in time'
        : `Cannot reach ${target.hostname} (${error instanceof Error ? error.message : String(error)})`,
      false,
    )
  }
}

// The fetch of the Worker with its cache turned off, so no book is kept
// on the way either
export const noStoreFetch: Fetch = (url, init) =>
  fetch(url, { ...init, cache: 'no-store' })
