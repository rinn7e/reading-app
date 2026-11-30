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
// endpoint (PKCE checked), revoke, and the Drive files of the app, kept in
// memory. Run it, then the app with `EBOOK_READER_GOOGLE_URL` pointing at
// it (`src-tauri/src/drive.rs`):
//
//   node script/fake-google.ts [--port 5390] [book.epub ...]
//
// The books named are put in the folder of the books once the app makes it

interface FakeFile {
  name: string
  parent: string
  folder: boolean
  bytes: Buffer
  trashed: boolean
  modifiedTime: string
}

const FOLDER_TYPE = 'application/vnd.google-apps.folder'
const EPUB_TYPE = 'application/epub+zip'

const args = process.argv.slice(2)
const portAt = args.indexOf('--port')
const port = portAt >= 0 ? Number(args[portAt + 1]) : 5390
const seeds = args.filter(
  (arg, index) => arg !== '--port' && (portAt < 0 || index !== portAt + 1),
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

const add = (file: Omit<FakeFile, 'trashed' | 'modifiedTime'>): string => {
  const id = idOf()
  files.set(id, { ...file, trashed: false, modifiedTime: now() })
  return id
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
})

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
  if (method === 'GET' && path === '/drive/v3/files') {
    const q = url.searchParams.get('q') ?? ''
    const parent = /'([^']+)' in parents/.exec(q)?.[1]
    const found = [...files.entries()].filter(
      ([, file]) =>
        !file.trashed &&
        (q.startsWith('name = ')
          ? file.folder &&
            q.includes(`'${file.name}'`) &&
            file.parent === 'root'
          : file.parent === parent),
    )
    send(res, 200, { files: found.map(([id, file]) => fileJson(id, file)) })
    return
  }
  if (method === 'POST' && path === '/drive/v3/files') {
    const metadata = JSON.parse((await bodyOf(req)).toString()) as {
      name: string
    }
    const id = add({
      name: metadata.name,
      parent: 'root',
      folder: true,
      bytes: Buffer.alloc(0),
    })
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
  if (one?.[1] === undefined || file === undefined) {
    send(res, 404, { error: { message: 'File not found' } })
    return
  }
  if (method === 'GET' && url.searchParams.get('alt') === 'media') {
    res.statusCode = 200
    res.setHeader('Content-Type', EPUB_TYPE)
    res.end(file.bytes)
    return
  }
  if (method === 'PATCH') {
    file.trashed = true
    send(res, 200, { id: one[1] })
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
