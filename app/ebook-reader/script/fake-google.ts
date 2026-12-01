/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { createHash, randomBytes } from 'node:crypto'
import { readFileSync } from 'node:fs'
import {
  type IncomingMessage,
  type ServerResponse,
  createServer,
} from 'node:http'
import { basename } from 'node:path'

// A fake of the parts of Google the ebook reader uses, to try Google Drive
// in a debug build with no Google Cloud project: the consent page (it
// agrees at once and sends the browser back with a code), the token
// endpoint (PKCE checked), revoke, the account (`about`), the Drive files,
// kept in memory, of which the app sees only the ones it made or was given
// in the Picker (`drive.file`), and a stand-in of the Google Picker
// (`script/fake-picker.js`, served as `/js/api.js`). Run it, then the app
// with `EBOOK_READER_GOOGLE_URL` pointing at it (`src-tauri/src/drive.rs`):
//
//   node script/fake-google.ts [--port 5390] [--email <email>] [--rate <MB/s>] [book.epub ...] [--elsewhere book.epub ...]
//
// The books named first are put in the folder of the books once the app
// makes it; the books after `--elsewhere` are in My Drive from the start,
// files of the user the app sees only once they are picked. `--rate` sends
// a book at that many MB a second, so the progress of a download can be
// watched (all at once by default)

interface FakeFile {
  name: string
  parent: string
  folder: boolean
  bytes: Buffer
  trashed: boolean
  modifiedTime: string
  // The `appProperties` of the app
  marks: Record<string, string>
  // Whether the app may see it: made by it, or picked for it
  granted: boolean
}

const FOLDER_TYPE = 'application/vnd.google-apps.folder'
const EPUB_TYPE = 'application/epub+zip'

const MARK_KEY = 'r7EbookReader'

const args = process.argv.slice(2)
const valueOf = (flag: string): string | undefined => {
  const at = args.indexOf(flag)
  return at >= 0 ? args[at + 1] : undefined
}
const port = Number(valueOf('--port') ?? 5390)
const email = valueOf('--email') ?? 'reader@example.com'
// A rate that is not a positive number sends a book at once
const rateGiven = Number(valueOf('--rate') ?? 0)
const rate = Number.isFinite(rateGiven) && rateGiven > 0 ? rateGiven : 0
const elsewhereAt = args.indexOf('--elsewhere')
// The books of the folder: the arguments before `--elsewhere` that are not
// a flag or its value
const seeds = (elsewhereAt >= 0 ? args.slice(0, elsewhereAt) : args).filter(
  (arg, index, all) =>
    !arg.startsWith('--') && !(all[index - 1] ?? '').startsWith('--'),
)
const elsewhere = elsewhereAt >= 0 ? args.slice(elsewhereAt + 1) : []
const pickerScript = readFileSync(
  new URL('fake-picker.js', import.meta.url),
  'utf8',
)

const files = new Map<string, FakeFile>()
const codes = new Map<string, string>()
const refreshTokens = new Set<string>()
const accessTokens = new Set<string>()
let next = 0

const idOf = () =>
  `fake${String(++next).padStart(4, '0')}${randomBytes(4).toString('hex')}`
const now = () => new Date().toISOString()
const base64url = (bytes: Buffer) => bytes.toString('base64url')

const add = (
  file: Omit<FakeFile, 'trashed' | 'modifiedTime' | 'marks' | 'granted'>,
  granted = true,
): string => {
  const id = idOf()
  files.set(id, {
    ...file,
    trashed: false,
    modifiedTime: now(),
    marks: {},
    granted,
  })
  return id
}

for (const book of elsewhere) {
  add(
    {
      name: basename(book),
      parent: 'root',
      folder: false,
      bytes: readFileSync(book),
    },
    false,
  )
}

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.statusCode = status
  res.setHeader('Content-Type', 'application/json; charset=utf-8')
  res.end(JSON.stringify(body))
}

const bodyOf = async (req: IncomingMessage): Promise<Buffer> => {
  const chunks: Buffer[] = []
  for await (const chunk of req) {
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

const fileJson = (id: string, file: FakeFile) => ({
  id,
  name: file.name,
  mimeType: file.folder ? FOLDER_TYPE : EPUB_TYPE,
  modifiedTime: file.modifiedTime,
  parents: [file.parent],
  trashed: file.trashed,
  // Drive tells a size as a string, and none for a folder
  ...(file.folder ? {} : { size: String(file.bytes.length) }),
})

// The bytes of a book, at `rate` MB a second when set, in pieces of a
// tenth of a second each; stopped when the app goes away (a cancel)
const sendBook = (res: ServerResponse, bytes: Buffer) => {
  res.statusCode = 200
  res.setHeader('Content-Type', EPUB_TYPE)
  res.setHeader('Content-Length', bytes.length)
  if (rate <= 0) {
    res.end(bytes)
    return
  }
  const piece = Math.max(1, Math.round((rate * 1_000_000) / 10))
  let at = 0
  const more = () => {
    if (res.destroyed) {
      return
    }
    const end = Math.min(bytes.length, at + piece)
    res.write(bytes.subarray(at, end))
    at = end
    if (at < bytes.length) {
      setTimeout(more, 100)
    } else {
      res.end()
    }
  }
  more()
}

const authorized = (req: IncomingMessage) =>
  accessTokens.has((req.headers.authorization ?? '').replace(/^Bearer /, ''))

const handle = async (req: IncomingMessage, res: ServerResponse) => {
  const url = new URL(req.url ?? '/', `http://localhost:${port}`)
  const path = url.pathname
  const method = req.method ?? 'GET'
  console.log(method, path)
  if (method === 'GET' && path === '/o/oauth2/v2/auth') {
    const code = base64url(randomBytes(16))
    codes.set(code, url.searchParams.get('code_challenge') ?? '')
    const back = new URL(url.searchParams.get('redirect_uri') ?? '')
    back.searchParams.set('code', code)
    back.searchParams.set('state', url.searchParams.get('state') ?? '')
    res.statusCode = 302
    res.setHeader('Location', back.href)
    res.end()
    return
  }
  if (method === 'POST' && path === '/token') {
    const form = new URLSearchParams((await bodyOf(req)).toString())
    if (form.get('grant_type') === 'authorization_code') {
      const challenge = base64url(
        createHash('sha256')
          .update(form.get('code_verifier') ?? '')
          .digest(),
      )
      if (codes.get(form.get('code') ?? '') !== challenge) {
        send(res, 400, { error: 'invalid_grant' })
        return
      }
      codes.delete(form.get('code') ?? '')
      const refresh = `fake-refresh-${base64url(randomBytes(12))}`
      refreshTokens.add(refresh)
      send(res, 200, { refresh_token: refresh, expires_in: 3599 })
      return
    }
    if (!refreshTokens.has(form.get('refresh_token') ?? '')) {
      send(res, 400, { error: 'invalid_grant' })
      return
    }
    const access = `fake-access-${base64url(randomBytes(12))}`
    accessTokens.add(access)
    send(res, 200, { access_token: access, expires_in: 3599 })
    return
  }
  if (method === 'GET' && path === '/js/api.js') {
    res.statusCode = 200
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
    res.end(pickerScript)
    return
  }
  // The Picker sees every EPUB file of the Drive, with the session of the
  // user rather than the access of the app
  if (method === 'GET' && path === '/fake/picker-files') {
    res.setHeader('Access-Control-Allow-Origin', '*')
    send(res, 200, {
      files: [...files.entries()]
        .filter(([, file]) => !file.folder && !file.trashed)
        .map(([id, file]) => ({ id, name: file.name })),
    })
    return
  }
  // A pick gives the app the files picked, for the access token the page
  // of the app gave the Picker
  if (method === 'POST' && path === '/fake/pick') {
    res.setHeader('Access-Control-Allow-Origin', '*')
    const picked = JSON.parse((await bodyOf(req)).toString()) as {
      ids: string[]
      token: string
    }
    if (!accessTokens.has(picked.token)) {
      send(res, 401, { error: { message: 'No access token' } })
      return
    }
    for (const id of picked.ids) {
      const file = files.get(id)
      if (file !== undefined) {
        file.granted = true
      }
    }
    send(res, 200, {})
    return
  }
  if (method === 'POST' && path === '/revoke') {
    refreshTokens.delete(
      new URLSearchParams((await bodyOf(req)).toString()).get('token') ?? '',
    )
    send(res, 200, {})
    return
  }
  if (!authorized(req)) {
    send(res, 401, { error: { message: 'No access token' } })
    return
  }
  if (method === 'GET' && path === '/drive/v3/about') {
    send(res, 200, { user: { emailAddress: email } })
    return
  }
  if (method === 'GET' && path === '/drive/v3/files') {
    const q = url.searchParams.get('q') ?? ''
    const parent = /'([^']+)' in parents/.exec(q)?.[1]
    const marked = (file: FakeFile, value: string) =>
      file.marks[MARK_KEY] === value
    const found = [...files.entries()].filter(([, file]) => {
      if (file.trashed || !file.granted) {
        return false
      }
      if (q.includes(`value='library'`)) {
        return file.folder && marked(file, 'library')
      }
      if (q.startsWith('name = ')) {
        return file.folder && q.includes(`'${file.name}'`)
      }
      return (
        file.parent === parent ||
        (q.includes(`value='book'`) && marked(file, 'book'))
      )
    })
    send(res, 200, { files: found.map(([id, file]) => fileJson(id, file)) })
    return
  }
  if (method === 'POST' && path === '/drive/v3/files') {
    const metadata = JSON.parse((await bodyOf(req)).toString()) as {
      name: string
      appProperties?: Record<string, string>
    }
    const id = add({
      name: metadata.name,
      parent: 'root',
      folder: true,
      bytes: Buffer.alloc(0),
    })
    const made = files.get(id)
    if (made !== undefined) {
      made.marks = metadata.appProperties ?? {}
    }
    for (const seed of seeds) {
      add({
        name: basename(seed),
        parent: id,
        folder: false,
        bytes: readFileSync(seed),
      })
    }
    send(res, 200, { id })
    return
  }
  if (method === 'POST' && path === '/upload/drive/v3/files') {
    const body = await bodyOf(req)
    const boundary = /boundary=(.+)$/.exec(
      req.headers['content-type'] ?? '',
    )?.[1]
    if (boundary === undefined) {
      send(res, 400, { error: { message: 'No boundary' } })
      return
    }
    const parts = body
      .toString('latin1')
      .split(`--${boundary}`)
      .slice(1, -1)
      .map((part) => {
        const at = part.indexOf('\r\n\r\n')
        return Buffer.from(part.slice(at + 4, -2), 'latin1')
      })
    const metadata = JSON.parse(parts[0]?.toString() ?? '{}') as {
      name: string
      parents: string[]
    }
    const id = add({
      name: metadata.name,
      parent: metadata.parents[0] ?? 'root',
      folder: false,
      bytes: parts[1] ?? Buffer.alloc(0),
    })
    const file = files.get(id)
    send(res, 200, file === undefined ? {} : fileJson(id, file))
    return
  }
  const one = /^\/drive\/v3\/files\/([\w-]+)$/.exec(path)
  const file = one?.[1] === undefined ? undefined : files.get(one[1])
  if (one?.[1] === undefined || file === undefined || !file.granted) {
    send(res, 404, { error: { message: 'File not found' } })
    return
  }
  if (method === 'GET' && url.searchParams.get('alt') === 'media') {
    sendBook(res, file.bytes)
    return
  }
  if (method === 'GET') {
    send(res, 200, fileJson(one[1], file))
    return
  }
  if (method === 'PATCH') {
    const change = JSON.parse((await bodyOf(req)).toString()) as {
      trashed?: boolean
      name?: string
      appProperties?: Record<string, string | null>
    }
    if (change.trashed === true) {
      file.trashed = true
    }
    if (change.name !== undefined) {
      file.name = change.name
    }
    for (const [key, value] of Object.entries(change.appProperties ?? {})) {
      if (value === null) {
        delete file.marks[key]
      } else {
        file.marks[key] = value
      }
    }
    send(res, 200, fileJson(one[1], file))
    return
  }
  send(res, 404, { error: { message: 'No such route' } })
}

createServer((req, res) => {
  handle(req, res).catch((error: unknown) => {
    send(res, 500, { error: { message: String(error) } })
  })
}).listen(port, '127.0.0.1', () => {
  console.log(`A fake Google on http://127.0.0.1:${port}`)
})
