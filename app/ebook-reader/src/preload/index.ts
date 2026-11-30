/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { contextBridge, ipcRenderer, webUtils } from 'electron'

import { type BooksApi, CHANNEL } from '../shared/api'

// The only door from the renderer to the main process
const books: BooksApi = {
  library: () => ipcRenderer.invoke(CHANNEL.library),
  add: (from) => ipcRenderer.invoke(CHANNEL.addBooks, from),
  // A sandboxed page sees no path of a dropped file: the preload asks for it
  addFiles: (files) =>
    ipcRenderer.invoke(
      CHANNEL.addPaths,
      files.map((file) => webUtils.getPathForFile(file)),
    ),
  addFolder: (from) => ipcRenderer.invoke(CHANNEL.addFolder, from),
  removeFolder: (folder) => ipcRenderer.invoke(CHANNEL.removeFolder, folder),
  setAddTo: (folder) => ipcRenderer.invoke(CHANNEL.setAddTo, folder),
  read: (id) => ipcRenderer.invoke(CHANNEL.readBook, id),
  trash: (id) => ipcRenderer.invoke(CHANNEL.trashBook, id),
  openUrl: (url) => ipcRenderer.invoke(CHANNEL.openUrl, url),
}

contextBridge.exposeInMainWorld('books', books)
