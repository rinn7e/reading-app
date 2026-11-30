/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { initLayout, layoutUpdate } from 'reader-ui/layout/layout'
import { initReading, readingUpdate } from 'reader-ui/reading/reading'
import { loadTheme, themeUpdate } from 'reader-ui/theme/theme'
import { Cmd, Task, Time } from 'tea-cup-fp'

import { type AddedFile } from '../shared/api'
import { LAYOUT, STORE } from './app'
import {
  type Epub,
  chapterContent,
  chapterOf,
  imageUrls,
  openEpub,
} from './epub/epub'
import {
  type Book,
  type Position,
  START,
  loadLibrary,
  saveLibrary,
} from './library'
import { type Model, type Msg, type OpenBook, type Target } from './type'

// The ebook reader: the library on the left, the book open in the middle,
// its contents on the right. Side effects are `Cmd`s

// The place reached in a book is kept once the scrolling stops for this long
export const POSITION_DELAY_MS = 1000

export const modelWith = (books: Book[] = []): Model => ({
  layout: initLayout(LAYOUT, STORE),
  reading: initReading(STORE),
  theme: loadTheme(STORE),
  books,
  opening: { _tag: 'None' },
  dialog: null,
  adding: 0,
  notice: null,
  positionSeq: 0,
  outdated: false,
})

export const init = (): [Model, Cmd<Msg>] => [
  modelWith(loadLibrary(STORE)),
  Cmd.none(),
]

const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)

const failed =
  (what: string) =>
  (error: unknown): Msg => ({
    _tag: 'Failed',
    error: `${what} (${errorText(error)})`,
  })

const doneOrFailed =
  (what: string) =>
  (result: { match: <R>(ok: () => R, err: (e: unknown) => R) => R }): Msg =>
    result.match<Msg>(() => ({ _tag: 'NoOp' }), failed(what))

const saveLibraryCmd = (books: Book[]): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => saveLibrary(STORE, books)),
    doneOrFailed('Could not keep the library'),
  )

// Copies in the books the user picks, through the main process
const addBooksCmd = (pick: () => Promise<AddedFile[]>): Cmd<Msg> =>
  Task.attempt(Task.fromPromise(pick), (result) =>
    result.match<Msg>(
      (files) => ({ _tag: 'FilesAdded', files }),
      failed('Could not add the books'),
    ),
  )

// Reads the title and the author of a file just copied in; a file that is
// not a book is removed again
const readBookCmd = (file: AddedFile, at: number): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(async (): Promise<Book> => {
      const bytes = await window.books.read(file.id)
      try {
        const epub = openEpub(bytes)
        return {
          id: file.id,
          title: epub.title,
          author: epub.author,
          addedAt: at,
          position: START,
        }
      } catch (error) {
        await window.books.remove(file.id)
        throw error
      }
    }),
    (result) =>
      result.match<Msg>(
        (book) => ({ _tag: 'BookRead', book }),
        (error) => ({
          _tag: 'BookUnreadable',
          fileName: file.fileName,
          error: errorText(error),
        }),
      ),
  )

const openBookCmd = (id: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(async () => openEpub(await window.books.read(id))),
    (result) =>
      result.match<Msg>(
        (epub) => ({ _tag: 'BookOpened', id, epub }),
        failed('Could not open the book'),
      ),
  )

// Reads a chapter out of the book: its HTML and its images
const chapterCmd = (book: OpenBook, chapter: number): Cmd<Msg> =>
  Task.attempt(
    Task.fromLambda(() => chapterContent(book.epub, chapter, book.images.url)),
    (result) =>
      result.match<Msg>(
        (content) => ({ _tag: 'ChapterLoaded', id: book.id, chapter, content }),
        failed('Could not read the chapter'),
      ),
  )

const removeFileCmd = (id: string): Cmd<Msg> =>
  Task.attempt(
    Task.fromPromise(() => window.books.remove(id)),
    doneOrFailed('Could not remove the file of the book'),
  )

const withPosition = (model: Model, id: string, position: Position): Model => ({
  ...model,
  books: model.books.map((book) =>
    book.id === id ? { ...book, position } : book,
  ),
})

const openBookOf = (model: Model): OpenBook | null =>
  model.opening._tag === 'Open' ? model.opening.book : null

// A move to another chapter, or to another place: the chapter is read
// again only when it changes
const moveTo = (
  model: Model,
  book: OpenBook,
  chapter: number,
  target: Target,
): [Model, Cmd<Msg>] => {
  const index = Math.min(book.epub.chapters.length - 1, Math.max(0, chapter))
  const sameChapter = index === book.chapter && book.content !== null
  const moved: OpenBook = {
    ...book,
    chapter: index,
    content: sameChapter ? book.content : null,
    target,
    moveSeq: book.moveSeq + 1,
  }
  const placed = withPosition(
    {
      ...model,
      opening: { _tag: 'Open', book: moved },
      // On a phone the reader shows the place picked
      layout: { ...model.layout, phoneView: 'content' },
    },
    book.id,
    {
      chapter: index,
      progress: target._tag === 'Progress' ? target.progress : 0,
    },
  )
  return [
    placed,
    Cmd.batch([
      sameChapter ? Cmd.none() : chapterCmd(moved, index),
      saveLibraryCmd(placed.books),
    ]),
  ]
}

const freeImages = (model: Model) =>
  Task.attempt(
    Task.fromLambda(() => openBookOf(model)?.images.free()),
    (): Msg => ({ _tag: 'NoOp' }),
  )

export const update = (msg: Msg, model: Model): [Model, Cmd<Msg>] => {
  switch (msg._tag) {
    case 'NoOp':
      return [model, Cmd.none()]
    case 'Layout': {
      const [layout, cmd] = layoutUpdate(msg.msg, model.layout, LAYOUT, STORE)
      return [
        { ...model, layout },
        cmd.map((layoutMsg): Msg => ({ _tag: 'Layout', msg: layoutMsg })),
      ]
    }
    case 'Reading': {
      const [reading, cmd] = readingUpdate(msg.msg, model.reading, STORE)
      return [
        { ...model, reading },
        cmd.map((readingMsg): Msg => ({ _tag: 'Reading', msg: readingMsg })),
      ]
    }
    case 'Theme': {
      const [theme, cmd] = themeUpdate(msg.msg, model.theme, STORE)
      return [
        { ...model, theme },
        cmd.map((themeMsg): Msg => ({ _tag: 'Theme', msg: themeMsg })),
      ]
    }
    case 'AddBooks':
      return [
        model,
        addBooksCmd(() =>
          window.books.add(
            msg.from === 'apple-books' ? 'apple-books' : undefined,
          ),
        ),
      ]
    case 'FilesDropped':
      return [model, addBooksCmd(() => window.books.addFiles(msg.files))]
    case 'FilesAdded': {
      const at = Date.now()
      return [
        { ...model, adding: model.adding + msg.files.length },
        Cmd.batch(msg.files.map((file) => readBookCmd(file, at))),
      ]
    }
    case 'BookRead': {
      const books = [...model.books, msg.book]
      return [
        { ...model, books, adding: Math.max(0, model.adding - 1) },
        saveLibraryCmd(books),
      ]
    }
    case 'BookUnreadable':
      return [
        {
          ...model,
          adding: Math.max(0, model.adding - 1),
          notice: `${msg.fileName} could not be read: ${msg.error}`,
        },
        Cmd.none(),
      ]
    case 'OpenBook': {
      const open = openBookOf(model)
      if (open?.id === msg.id) {
        return [
          { ...model, layout: { ...model.layout, phoneView: 'content' } },
          Cmd.none(),
        ]
      }
      return [
        { ...model, opening: { _tag: 'Opening', id: msg.id } },
        Cmd.batch([freeImages(model), openBookCmd(msg.id)]),
      ]
    }
    case 'BookOpened': {
      // Another book was picked meanwhile
      if (model.opening._tag !== 'Opening' || model.opening.id !== msg.id) {
        return [model, Cmd.none()]
      }
      const position =
        model.books.find((book) => book.id === msg.id)?.position ?? START
      const book: OpenBook = {
        id: msg.id,
        epub: msg.epub,
        images: imageUrls(msg.epub),
        chapter: -1,
        content: null,
        target: { _tag: 'Top' },
        moveSeq: 0,
      }
      return moveTo(model, book, position.chapter, {
        _tag: 'Progress',
        progress: position.progress,
      })
    }
    case 'ShowChapter': {
      const book = openBookOf(model)
      return book === null
        ? [model, Cmd.none()]
        : moveTo(model, book, msg.chapter, msg.target)
    }
    case 'GoTo': {
      const book = openBookOf(model)
      if (book === null) {
        return [model, Cmd.none()]
      }
      const chapter = chapterOf(book.epub, msg.path)
      return chapter < 0
        ? [model, Cmd.none()]
        : moveTo(
            model,
            book,
            chapter,
            msg.fragment === null
              ? { _tag: 'Top' }
              : { _tag: 'Fragment', id: msg.fragment },
          )
    }
    case 'ChapterLoaded': {
      const book = openBookOf(model)
      if (book === null || book.id !== msg.id || book.chapter !== msg.chapter) {
        return [model, Cmd.none()]
      }
      return [
        {
          ...model,
          opening: { _tag: 'Open', book: { ...book, content: msg.content } },
        },
        Cmd.none(),
      ]
    }
    case 'Scrolled': {
      const book = openBookOf(model)
      if (book === null) {
        return [model, Cmd.none()]
      }
      const seq = model.positionSeq + 1
      return [
        {
          ...withPosition(model, book.id, {
            chapter: book.chapter,
            progress: msg.progress,
          }),
          positionSeq: seq,
        },
        Task.perform(Time.in(POSITION_DELAY_MS), (): Msg => ({
          _tag: 'PositionDue',
          seq,
        })),
      ]
    }
    case 'PositionDue':
      return msg.seq === model.positionSeq
        ? [model, saveLibraryCmd(model.books)]
        : [model, Cmd.none()]
    case 'OpenDialog':
      return [{ ...model, dialog: msg.dialog }, Cmd.none()]
    case 'CloseDialog':
      return [{ ...model, dialog: null }, Cmd.none()]
    case 'ShowSettingsTab':
      return model.dialog?._tag === 'Settings'
        ? [{ ...model, dialog: { _tag: 'Settings', tab: msg.tab } }, Cmd.none()]
        : [model, Cmd.none()]
    case 'RemoveBook': {
      const books = model.books.filter((book) => book.id !== msg.id)
      const closing = openBookOf(model)?.id === msg.id
      return [
        {
          ...model,
          books,
          dialog: null,
          opening: closing ? { _tag: 'None' } : model.opening,
        },
        Cmd.batch([
          closing ? freeImages(model) : Cmd.none(),
          saveLibraryCmd(books),
          removeFileCmd(msg.id),
        ]),
      ]
    }
    case 'Failed':
      return [
        {
          ...model,
          notice: msg.error,
          opening:
            model.opening._tag === 'Opening' ? { _tag: 'None' } : model.opening,
        },
        Cmd.none(),
      ]
    case 'CloseNotice':
      return [{ ...model, notice: null }, Cmd.none()]
    case 'PageOutdated':
      return [{ ...model, outdated: true }, Cmd.none()]
    case 'ReloadPage':
      return [
        model,
        Task.attempt(
          Task.fromLambda(() => window.location.reload()),
          (): Msg => ({ _tag: 'NoOp' }),
        ),
      ]
  }
}

// The epub of the book open, for the views
export const openEpubOf = (model: Model): Epub | null =>
  openBookOf(model)?.epub ?? null
