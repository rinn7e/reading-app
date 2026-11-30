/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { BrowserWindow, app, dialog, ipcMain, shell } from 'electron'
import { access } from 'node:fs/promises'
import { join } from 'node:path'

import { CHANNEL } from '../shared/api'
import { addBookFiles, readBookFile, removeBookFile } from './books'

// The ebook reader: one window with the shared reader (the renderer), and
// this process, which only keeps the files of the books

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

ipcMain.handle(CHANNEL.addBooks, async (event, from: unknown) => {
  const window = BrowserWindow.fromWebContents(event.sender)
  const defaultPath =
    from === 'apple-books' ? await appleBooksFolder() : undefined
  const options: Electron.OpenDialogOptions = {
    title: from === 'apple-books' ? 'Import from Apple Books' : 'Add books',
    ...(defaultPath === undefined ? {} : { defaultPath }),
    buttonLabel: 'Add',
    properties: ['openFile', 'multiSelections'],
    filters: [{ name: 'EPUB books', extensions: ['epub'] }],
  }
  const picked =
    window === null
      ? await dialog.showOpenDialog(options)
      : await dialog.showOpenDialog(window, options)
  return picked.canceled ? [] : addBookFiles(picked.filePaths)
})

ipcMain.handle(CHANNEL.addPaths, (_event, paths: unknown) => {
  if (!Array.isArray(paths) || !paths.every((p) => typeof p === 'string')) {
    throw new Error('not a list of paths')
  }
  return addBookFiles(paths)
})

ipcMain.handle(CHANNEL.readBook, (_event, id: unknown) =>
  readBookFile(String(id)),
)

ipcMain.handle(CHANNEL.removeBook, (_event, id: unknown) =>
  removeBookFile(String(id)),
)

// Only web links: the renderer must not open files or other schemes
ipcMain.handle(CHANNEL.openUrl, async (_event, url: unknown) => {
  if (typeof url !== 'string' || !/^https?:\/\//.test(url)) {
    throw new Error(`not a web link: ${String(url)}`)
  }
  await shell.openExternal(url)
})

void app.whenReady().then(() => {
  createWindow()
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit()
})
