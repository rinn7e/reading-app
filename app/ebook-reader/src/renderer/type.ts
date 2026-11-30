/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type LayoutModel, type LayoutMsg } from 'reader-ui/layout/layout'
import { type Reading, type ReadingMsg } from 'reader-ui/reading/reading'
import { type ThemeModel, type ThemeMsg } from 'reader-ui/theme/theme'

import { type AddedFile } from '../shared/api'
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

export type SettingsTab = 'customize' | 'about'

export type Dialog =
  { _tag: 'Settings'; tab: SettingsTab } | { _tag: 'RemoveBook'; id: string }

export interface Model {
  layout: LayoutModel<Panel>
  reading: Reading
  theme: ThemeModel
  books: Book[]
  opening: Opening
  dialog: Dialog | null
  // Books being read from their file to be added
  adding: number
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
  | { _tag: 'FilesAdded'; files: AddedFile[] }
  | { _tag: 'BookRead'; book: Book }
  | { _tag: 'BookUnreadable'; fileName: string; error: string }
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
