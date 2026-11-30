/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type LayoutModel, type LayoutMsg } from 'reader-ui/layout/layout'
import { type Reading, type ReadingMsg } from 'reader-ui/reading/reading'
import { type ThemeModel, type ThemeMsg } from 'reader-ui/theme/theme'

import {
  type LibraryFile,
  type LibrarySettings,
  type LibraryState,
} from '../shared/api'
import { type Panel } from './app'
import { type Epub } from './epub/epub'
import { type Book } from './library'

// Where the reader goes in a chapter once it shows: back to where it was
// left, to a place of the contents, or to the top
export type Target =
  | { _tag: 'Progress'; progress: number }
  | { _tag: 'Fragment'; id: string }
  | { _tag: 'Top' }

// The content of a chapter, ready for the sanitizer
export interface ChapterContent {
  html: string
  base: string
}

// The book open: read from its file once, then one chapter at a time
export interface OpenBook {
  id: string
  epub: Epub
  // The `blob:` addresses of its images, freed when it closes
  images: { url: (path: string) => string | null; free: () => void }
  chapter: number
  // None while the chapter is being read
  content: ChapterContent | null
  target: Target
  // Counts the moves, so the reader goes to the target of each once
  moveSeq: number
}

export type Opening =
  | { _tag: 'None' }
  | { _tag: 'Opening'; id: string }
  | { _tag: 'Open'; book: OpenBook }

export type SettingsTab = 'library' | 'customize' | 'about'

export type Dialog =
  { _tag: 'Settings'; tab: SettingsTab } | { _tag: 'RemoveBook'; id: string }

export interface Model {
  layout: LayoutModel<Panel>
  reading: Reading
  theme: ThemeModel
  // The library folders and the books found in them, none before the
  // first scan
  library: { settings: LibrarySettings; files: LibraryFile[] } | null
  // What was read from each book found (its title and author) and the
  // place reached in it, by its id, kept on this device
  books: Book[]
  // Why a book found cannot be read (a book bought in Apple Books, locked
  // to it), by its id, so it is not read again on every scan
  unreadable: Record<string, string>
  opening: Opening
  dialog: Dialog | null
  // Books found being read for their title
  readingTitles: number
  // Counts the requests to the library, so an answer older than the last
  // one (a scan that ran while a book went to the Trash) is not taken
  scanSeq: number
  // The last problem to tell, until the next one or until closed
  notice: string | null
  // Counts the scrolls, so only the last of a burst keeps the place
  positionSeq: number
  // A newer release took over the stored data in another window: this one
  // saves nothing more and asks to be reloaded
  outdated: boolean
}

export type Msg =
  | { _tag: 'NoOp' }
  | { _tag: 'Layout'; msg: LayoutMsg<Panel> }
  | { _tag: 'Reading'; msg: ReadingMsg }
  | { _tag: 'Theme'; msg: ThemeMsg }
  // From the dialog of the system, opened in the folder of Apple Books
  // for an import from it
  | { _tag: 'AddBooks'; from: 'file' | 'apple-books' }
  | { _tag: 'FilesDropped'; files: File[] }
  | { _tag: 'AddFolder'; from: 'folder' | 'apple-books' }
  | { _tag: 'RemoveFolder'; folder: string }
  | { _tag: 'SetAddTo'; folder: string }
  // The library looked at again: on start, when the window comes back, and
  // after every change
  | { _tag: 'Rescan' }
  | { _tag: 'Scanned'; state: LibraryState; seq: number }
  | { _tag: 'BookRead'; book: Book }
  | { _tag: 'BookUnreadable'; id: string; error: string }
  | { _tag: 'OpenBook'; id: string }
  | { _tag: 'BookOpened'; id: string; epub: Epub }
  | { _tag: 'ShowChapter'; chapter: number; target: Target }
  // A link or an entry of the contents: a file of the book and a place
  | { _tag: 'GoTo'; path: string; fragment: string | null }
  | {
      _tag: 'ChapterLoaded'
      id: string
      chapter: number
      content: ChapterContent
    }
  | { _tag: 'Scrolled'; progress: number }
  | { _tag: 'PositionDue'; seq: number }
  | { _tag: 'OpenDialog'; dialog: Dialog }
  | { _tag: 'CloseDialog' }
  | { _tag: 'ShowSettingsTab'; tab: SettingsTab }
  | { _tag: 'RemoveBook'; id: string }
  | { _tag: 'Failed'; error: string }
  | { _tag: 'CloseNotice' }
  | { _tag: 'PageOutdated' }
  | { _tag: 'ReloadPage' }
