/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { contextBridge, ipcRenderer, webUtils } from 'electron'

import { type BooksApi, CHANNEL } from '../shared/api'

// The only door from the renderer to the main process
const books: BooksApi = {
  add: (from) => ipcRenderer.invoke(CHANNEL.addBooks, from),
  // A sandboxed page sees no path of a dropped file: the preload asks for it
  addFiles: (files) =>
    ipcRenderer.invoke(
      CHANNEL.addPaths,
      files.map((file) => webUtils.getPathForFile(file)),
    ),
  read: (id) => ipcRenderer.invoke(CHANNEL.readBook, id),
  remove: (id) => ipcRenderer.invoke(CHANNEL.removeBook, id),
  openUrl: (url) => ipcRenderer.invoke(CHANNEL.openUrl, url),
}

contextBridge.exposeInMainWorld('books', books)
