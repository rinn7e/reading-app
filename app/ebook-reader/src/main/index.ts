/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron'
import { access, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'

import { CHANNEL, type LibrarySettings, type LibraryState } from '../shared/api'
import {
  copyInto,
  decodeSettings,
  defaultSettings,
  isLibraryId,
  readBook,
  scanLibrary,
  withFolder,
  withoutFolder,
} from './library'

// The ebook reader: one window with the shared reader (the renderer), and
// this process, which keeps the library folders and reads the books in them

const settingsPath = () => join(app.getPath('userData'), 'library.json')

const loadSettings = async (): Promise<LibrarySettings> => {
  let raw: string | null = null
  try {
    raw = await readFile(settingsPath(), 'utf8')
  } catch {
    raw = null
  }
  return decodeSettings(raw, app.getPath('home'))
}

const saveSettings = (settings: LibrarySettings) =>
  writeFile(settingsPath(), JSON.stringify(settings, null, 2))

// The path of each book of the last scan, by its id: the only books the
// window can read or move to the Trash
let paths = new Map<string, string>()

const scan = async (): Promise<LibraryState> => {
  const settings = await loadSettings()
  // The folder new books go to is made when missing (`~/Books` at first)
  if (settings.addTo !== '') {
    await mkdir(settings.addTo, { recursive: true }).catch(() => undefined)
  }
  const found = await scanLibrary(settings)
  paths = new Map(found.map((book) => [book.id, book.path]))
  return {
    settings,
    files: found.map(({ path: _path, ...file }) => file),
  }
}

const changeSettings = async (
  change: (settings: LibrarySettings) => LibrarySettings,
): Promise<LibraryState> => {
  await saveSettings(change(await loadSettings()))
  return scan()
}

const pathOf = (id: unknown): string => {
  const path = isLibraryId(id) ? paths.get(id) : undefined
  if (path === undefined) {
    throw new Error('This book is not in the library')
  }
  return path
}

// Where Apple Books keeps the books added to it: with Books in iCloud on,
// then on this Mac alone
const appleBooksFolder = async (): Promise<string | undefined> => {
  const home = app.getPath('home')
  for (const folder of [
    join(home, 'Library/Mobile Documents/iCloud~com~apple~iBooks/Documents'),
    join(
      home,
      'Library/Containers/com.apple.BKAgentService/Data/Documents/iBooks/Books',
    ),
  ]) {
    try {
      await access(folder)
      return folder
    } catch {
      // Not there, or not shown to this app: the next one
    }
  }
  return undefined
}

const showOpen = async (
  sender: Electron.WebContents,
  options: Electron.OpenDialogOptions,
) => {
  const window = BrowserWindow.fromWebContents(sender)
  return window === null
    ? dialog.showOpenDialog(options)
    : dialog.showOpenDialog(window, options)
}

const createWindow = (): void => {
  const window = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 560,
    title: 'Ebook Reader',
    webPreferences: {
      preload: join(import.meta.dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
    },
  })
  // Links of a book never open inside the reader
  window.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) {
      void shell.openExternal(url)
    }
    return { action: 'deny' }
  })
  // Set by electron-vite while developing, for hot reload
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (devUrl) {
    void window.loadURL(devUrl)
  } else {
    void window.loadFile(join(import.meta.dirname, '../renderer/index.html'))
  }
}

ipcMain.handle(CHANNEL.library, () => scan())

ipcMain.handle(CHANNEL.addBooks, async (event, from: unknown) => {
  const defaultPath =
    from === 'apple-books' ? await appleBooksFolder() : undefined
  const picked = await showOpen(event.sender, {
    title: from === 'apple-books' ? 'Import from Apple Books' : 'Add books',
    buttonLabel: 'Add',
    ...(defaultPath === undefined ? {} : { defaultPath }),
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'EPUB books', extensions: ['epub'] }],
  })
  const settings = await loadSettings()
  if (!picked.canceled && settings.addTo !== '') {
    await copyInto(settings.addTo, picked.filePaths)
  }
  return scan()
})

ipcMain.handle(CHANNEL.addPaths, async (_event, given: unknown) => {
  if (!Array.isArray(given) || !given.every((p) => typeof p === 'string')) {
    throw new Error('not a list of paths')
  }
  const settings = await loadSettings()
  if (settings.addTo !== '') {
    await copyInto(settings.addTo, given)
  }
  return scan()
})

ipcMain.handle(CHANNEL.addFolder, async (event, from: unknown) => {
  const defaultPath =
    from === 'apple-books' ? await appleBooksFolder() : undefined
  const picked = await showOpen(event.sender, {
    title: 'Add a library folder',
    buttonLabel: 'Add folder',
    ...(defaultPath === undefined ? {} : { defaultPath }),
    properties: ['openDirectory', 'createDirectory'],
  })
  const folder = picked.filePaths[0]
  return picked.canceled || folder === undefined
    ? scan()
    : changeSettings((settings) => withFolder(settings, folder))
})

ipcMain.handle(CHANNEL.removeFolder, (_event, folder: unknown) =>
  changeSettings((settings) => withoutFolder(settings, String(folder))),
)

ipcMain.handle(CHANNEL.setAddTo, (_event, folder: unknown) =>
  changeSettings((settings) =>
    settings.folders.includes(String(folder))
      ? { ...settings, addTo: String(folder) }
      : settings,
  ),
)

ipcMain.handle(CHANNEL.readBook, (_event, id: unknown) => readBook(pathOf(id)))

ipcMain.handle(CHANNEL.trashBook, async (_event, id: unknown) => {
  await shell.trashItem(pathOf(id))
  return scan()
})

// Only web links: the renderer must not open files or other schemes
ipcMain.handle(CHANNEL.openUrl, async (_event, url: unknown) => {
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) {
    throw new Error(`not a web link: ${String(url)}`)
  }
  await shell.openExternal(url)
})

void app.whenReady().then(async () => {
  // A packaged app takes its icon from the bundle; a dev run is Electron's
  // own bundle, so it gets the icon here, found from the built main
  // (`out/main/`) however Electron was started. A missing icon never keeps
  // the window from opening
  if (!app.isPackaged) {
    try {
      app.dock?.setIcon(join(import.meta.dirname, '../../build/icon-1024.png'))
    } catch {
      // Electron keeps its own icon
    }
  }
  // The first run starts with `~/Books`, kept so it shows in the settings
  try {
    await access(settingsPath())
  } catch {
    await saveSettings(defaultSettings(app.getPath('home')))
  }
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
