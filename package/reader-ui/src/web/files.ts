/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */

// The files a web release keeps in the storage of the browser, where an app
// keeps them in its data folder: the books of the ebook reader, and later
// anything else an app downloads. IndexedDB, which every browser keeps
// Blobs in on disk (the origin private file system writes from a page only
// in the newest browsers). A file is written in pieces as it comes, never
// held whole in memory, and is a file only once whole: the pieces of a
// download stopped on its way (the tab closed) are swept when the store
// opens, as the app sweeps its `.part` files.
//
// Tabs of one browser share the database. A write holds a lock of the
// browser on the name of its file (Web Locks, `navigator.locks`, released
// when it ends or its tab closes), and neither a sweep nor `keepOnly` of
// any tab touches a file or the pieces of a name held so, and `keepOnly`
// spares a file written in the last minute too: a tab whose list does not
// hold a book yet (another tab just added it) never drops it

// A file kept: its name, its size in bytes and when it was kept
export interface StoredFile {
  name: string
  size: number
  at: number
}

// A file being written: its pieces in order, then `finish` keeps it under
// its name, or `abort` drops what was written
export interface FileWriter {
  append: (bytes: Uint8Array) => Promise<void>
  // The size of the file kept
  finish: () => Promise<number>
  abort: () => Promise<void>
}

export interface FileStore {
  list: () => Promise<StoredFile[]>
  // The bytes of a file, read from the disk only as they are asked for
  // (`slice`), none for a file not kept
  read: (name: string) => Promise<Blob | null>
  write: (name: string, type: string) => FileWriter
  remove: (name: string) => Promise<void>
  // Drops every file but these, and the pieces of the others
  keepOnly: (names: string[]) => Promise<void>
  clear: () => Promise<void>
}

const FILES = 'files'
const PARTS = 'parts'

// A piece is written once this much came, so a large file is a few
// hundred records
const PIECE_BYTES = 1024 * 1024

// The pieces of a write older than this when the store opens belong to a
// download the page stopped on its way (closed, reloaded): no download
// takes that long
const STALE_PART_MS = 60 * 60 * 1000

// A file written this recently may be one another tab just added and not
// told this one of yet (its list comes with the next `storage` event). A
// file removed that soon after it was written goes at the next `keepOnly`
// after that, the latest on the next start of the page
const RECENT_FILE_MS = 60 * 1000

interface FileRecord extends StoredFile {
  blob: Blob
}

interface PartRecord {
  name: string
  // The write it belongs to, so two writes of one name never mix
  write: string
  index: number
  at: number
  blob: Blob
}

const done = <A>(request: IDBRequest<A>): Promise<A> =>
  new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'))
  })

const committed = (transaction: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    transaction.oncomplete = () => resolve()
    transaction.onerror = () =>
      reject(transaction.error ?? new Error('IndexedDB'))
    transaction.onabort = () =>
      reject(transaction.error ?? new Error('The write was stopped'))
  })

const openDatabase = (name: string): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const request = indexedDB.open(name, 1)
    request.onupgradeneeded = () => {
      const db = request.result
      db.createObjectStore(FILES, { keyPath: 'name' })
      db.createObjectStore(PARTS, { keyPath: ['write', 'index'] })
    }
    request.onsuccess = () => {
      const db = request.result
      // A newer release that changes the database closes this one, rather
      // than waiting for every tab
      db.onversionchange = () => db.close()
      resolve(db)
    }
    request.onerror = () => reject(request.error ?? new Error('IndexedDB'))
    request.onblocked = () =>
      reject(new Error('Another tab keeps the storage of the books open'))
  })

// Deletes the pieces that `dropPart` says go, and the files `dropFile` says
// go
const sweep = async (
  db: IDBDatabase,
  dropPart: (part: PartRecord) => boolean,
  dropFile: (name: string) => boolean,
): Promise<void> => {
  const transaction = db.transaction([FILES, PARTS], 'readwrite')
  const parts = await done<PartRecord[]>(
    transaction.objectStore(PARTS).getAll(),
  )
  for (const part of parts.filter(dropPart)) {
    transaction.objectStore(PARTS).delete([part.write, part.index])
  }
  const names = await done(transaction.objectStore(FILES).getAllKeys())
  for (const name of names) {
    if (typeof name === 'string' && dropFile(name)) {
      transaction.objectStore(FILES).delete(name)
    }
  }
  await committed(transaction)
}

const joined = (
  pieces: Uint8Array[],
  size: number,
): Uint8Array<ArrayBuffer> => {
  const bytes = new Uint8Array(size)
  let at = 0
  for (const piece of pieces) {
    bytes.set(piece, at)
    at += piece.byteLength
  }
  return bytes
}

// The locks of the browser, where it has them
const locksOf = (): LockManager | null =>
  typeof navigator === 'undefined' || !('locks' in navigator)
    ? null
    : navigator.locks

// The store of files of an app, in its own database (`ebook-reader-books`)
export const openFileStore = (
  databaseName: string,
  now: () => number = Date.now,
): FileStore => {
  const lockOf = (name: string) => `${databaseName}:${name}`

  // The names being written by any tab of this browser
  const writing = async (): Promise<Set<string>> => {
    const locks = locksOf()
    if (locks === null) {
      return new Set()
    }
    const { held = [], pending = [] } = await locks.query()
    const prefix = lockOf('')
    return new Set(
      [...held, ...pending].flatMap(({ name }) =>
        name?.startsWith(prefix) === true ? [name.slice(prefix.length)] : [],
      ),
    )
  }

  // Holds the lock of a name until the returned release is called; shared,
  // so two tabs may write the same name, each its own pieces
  const hold = (name: string): (() => void) => {
    const locks = locksOf()
    if (locks === null) {
      return () => undefined
    }
    let release: () => void = () => undefined
    let released = false
    // A browser that refuses the lock (an opaque origin) writes with none
    void locks
      .request(lockOf(name), { mode: 'shared' }, () =>
        released
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              release = resolve
            }),
      )
      .catch(() => undefined)
    return () => {
      released = true
      release()
    }
  }

  // Opened once, on first use, sweeping what a page stopped on its way left
  let opened: Promise<IDBDatabase> | null = null
  const database = (): Promise<IDBDatabase> => {
    if (opened === null) {
      opened = openDatabase(databaseName).then(async (db) => {
        const before = now() - STALE_PART_MS
        const busy = await writing()
        await sweep(
          db,
          (part) => part.at < before && !busy.has(part.name),
          () => false,
        )
        return db
      })
      // A failure is tried again on the next use
      opened.catch(() => {
        opened = null
      })
    }
    return opened
  }

  const write = (name: string, type: string): FileWriter => {
    const id = crypto.randomUUID()
    const release = hold(name)
    let pending: Uint8Array[] = []
    let pendingBytes = 0
    let index = 0
    let written = 0
    // Each piece is written after the one before
    let queue: Promise<void> = Promise.resolve()

    const flush = (): Promise<void> => {
      if (pendingBytes === 0) {
        return queue
      }
      const part: PartRecord = {
        name,
        write: id,
        index,
        at: now(),
        blob: new Blob([joined(pending, pendingBytes)]),
      }
      index += 1
      written += pendingBytes
      pending = []
      pendingBytes = 0
      queue = queue.then(async () => {
        const db = await database()
        const transaction = db.transaction(PARTS, 'readwrite')
        transaction.objectStore(PARTS).put(part)
        await committed(transaction)
      })
      return queue
    }

    const dropParts = async (): Promise<void> => {
      const db = await database()
      const transaction = db.transaction(PARTS, 'readwrite')
      transaction
        .objectStore(PARTS)
        .delete(IDBKeyRange.bound([id, 0], [id, Infinity]))
      await committed(transaction)
    }

    return {
      append: (bytes) => {
        pending.push(bytes)
        pendingBytes += bytes.byteLength
        return pendingBytes >= PIECE_BYTES ? flush() : queue
      },
      finish: async () => {
        try {
          return await finishWrite()
        } finally {
          release()
        }
      },
      abort: async () => {
        pending = []
        pendingBytes = 0
        try {
          await queue.catch(() => undefined)
          await dropParts()
        } finally {
          release()
        }
      },
    }

    async function finishWrite(): Promise<number> {
      await flush()
      const db = await database()
      const transaction = db.transaction([FILES, PARTS], 'readwrite')
      const range = IDBKeyRange.bound([id, 0], [id, Infinity])
      const parts = await done<PartRecord[]>(
        transaction.objectStore(PARTS).getAll(range),
      )
      const size = parts.reduce((sum, part) => sum + part.blob.size, 0)
      // A piece swept or dropped meanwhile (the file removed from another
      // tab) leaves a file with a hole: none is kept
      if (size !== written || parts.length !== index) {
        transaction.objectStore(PARTS).delete(range)
        await committed(transaction)
        throw new Error('The file was not written whole')
      }
      const file: FileRecord = {
        name,
        size,
        at: now(),
        blob: new Blob(
          parts.map((part) => part.blob),
          { type },
        ),
      }
      transaction.objectStore(FILES).put(file)
      transaction.objectStore(PARTS).delete(range)
      await committed(transaction)
      return size
    }
  }

  const list = async (): Promise<StoredFile[]> => {
    const db = await database()
    const transaction = db.transaction(FILES, 'readonly')
    const files = await done<FileRecord[]>(
      transaction.objectStore(FILES).getAll(),
    )
    return files.map(({ name, size, at }) => ({ name, size, at }))
  }

  return {
    list,
    read: async (name) => {
      const db = await database()
      const transaction = db.transaction(FILES, 'readonly')
      const file = await done<FileRecord | undefined>(
        transaction.objectStore(FILES).get(name),
      )
      return file?.blob ?? null
    },
    write,
    remove: async (name) => {
      const db = await database()
      await sweep(
        db,
        (part) => part.name === name,
        (each) => each === name,
      )
    },
    keepOnly: async (names) => {
      const db = await database()
      const recent = (await list())
        .filter((file) => file.at > now() - RECENT_FILE_MS)
        .map((file) => file.name)
      const kept = new Set([...names, ...recent, ...(await writing())])
      await sweep(
        db,
        (part) => !kept.has(part.name),
        (name) => !kept.has(name),
      )
    },
    clear: async () => {
      const db = await database()
      const transaction = db.transaction([FILES, PARTS], 'readwrite')
      transaction.objectStore(FILES).clear()
      transaction.objectStore(PARTS).clear()
      await committed(transaction)
    },
  }
}
