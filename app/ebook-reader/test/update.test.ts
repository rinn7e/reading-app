/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import {
  floatingSurfaceOf,
  openFloatingOf,
  openPagesOf,
  phonePanelOf,
  slidingFloatingOf,
  slidingPagesOf,
} from 'reader-ui/layout/layout'
import { surfaceOf } from 'reader-ui/overlay/overlay'
import { ASIDE_KEY, type ProfileModel } from 'reader-ui/profile/profile'
import { profileEntryOf } from 'reader-ui/profile/sync'
import { AccountDeletedError } from 'reader-ui/sync/remote'
import { type SyncModel, readKey } from 'reader-ui/sync/sync'
import { showToast } from 'reader-ui/toast/toast'
import { Cmd } from 'tea-cup-fp'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { actionsKey, rowActionsOf } from '../src/renderer/actions'
import { LAYOUT, STORE } from '../src/renderer/app'
import { NO_BOOKMARKS, shownBookmarks } from '../src/renderer/bookmark'
import { NO_DRIVE } from '../src/renderer/drive'
import { type Epub } from '../src/renderer/epub/epub'
import { type Book, START } from '../src/renderer/library'
import { bookDetailOf, booksPanelProps } from '../src/renderer/panel/books'
import { readerPanelProps } from '../src/renderer/panel/reader'
import { tocPanelProps } from '../src/renderer/panel/toc'
import { CHAPTER_AREA } from '../src/renderer/place'
import { CURRENT_SCHEMA_VERSION } from '../src/renderer/storage/schema'
import { type Snapshot, snapshotOf } from '../src/renderer/sync/snapshot'
import {
  type Model,
  type Msg,
  dialogOf,
  openBookOf,
} from '../src/renderer/type'
import {
  backupOf,
  init,
  initWrapper,
  modelWith,
  rereadAfterMove,
  restoreBackup,
  runFailed,
  showPlace,
  startShare,
  update,
  updateWrapper,
} from '../src/renderer/update'
import {
  type UrlWrite,
  appUrlOf,
  canGoBack,
  canGoForward,
  decodeAppUrl,
  encodeAppUrl,
  loadLastOpen,
  placeTextOf,
  sharedUrlOf,
  startUrlOf,
  urlWriteOf,
} from '../src/renderer/url'
import {
  EMPTY_WEB,
  type WebLibrary,
  bookIdOf,
  copiedAbout,
  copiedLinkOf,
  webBooksOf,
  withWebBook,
  withoutWebBook,
} from '../src/renderer/web'
import {
  DEAD_LINK,
  DOWNLOAD_CANCELLED,
  type DownloadProgress,
  type LibraryState,
} from '../src/shared/api'

const step = (model: Model, msg: Msg): Model => update(msg, model)[0]

// The messages a command sends back, once its tasks have run
const messagesOf = async (cmd: Cmd<Msg>): Promise<Msg[]> => {
  const sent: Msg[] = []
  cmd.execute((msg) => sent.push(msg))
  await new Promise((done) => setTimeout(done, 0))
  return sent
}

const state = (ids: string[]): LibraryState => ({
  settings: {
    folders: ['/Users/me/Books'],
    addTo: '/Users/me/Books',
    addToDrive: true,
  },
  files: ids.map((id) => ({
    id,
    fileName: `${id}.epub`,
    folder: id.startsWith('drive:') ? '' : '/Users/me/Books',
    subfolder: '',
    modifiedAt: 0,
    source: id.startsWith('drive:') ? ('drive' as const) : ('local' as const),
    cached: true,
    imported: false,
    size: null,
  })),
  browser: null,
  drive: {
    available: false,
    connected: false,
    canImport: false,
    error: null,
  },
})

const book = (id: string): Book => ({
  id,
  title: `Title ${id}`,
  author: null,
  addedAt: 0,
  position: START,
  read: [],
  marks: {},
  chapters: [0, 1, 2, 3, 4],
  contentsScroll: { progress: 0, at: 0 },
  bookmarks: { kept: {}, removed: {} },
})

afterEach(() => {
  vi.useRealTimers()
})

describe('the library', () => {
  // The library listed once, with the book A
  const listedA = (): Model =>
    step(step(modelWith(), { _tag: 'Rescan' }), {
      _tag: 'Scanned',
      state: state(['a']),
      seq: 1,
    })

  it('looks for new books from the refresh button, and says how many it found', () => {
    const listed = listedA()
    expect(listed.toast.toast).toBeNull()
    const looking = step(listed, { _tag: 'LookForBooks' })
    expect(looking.scanSeq).toBe(2)
    const answer = (ids: string[]): Model =>
      step(looking, {
        _tag: 'LookedForBooks',
        state: state(ids),
        seq: 2,
        before: ['a'],
      })
    expect(answer(['a']).toast.toast).toMatchObject({
      text: 'No new books found',
      tone: 'Info',
    })
    const two = answer(['a', 'b', 'c'])
    expect(two.library?.files.map((file) => file.id)).toEqual(['a', 'b', 'c'])
    expect(two.toast.toast).toMatchObject({
      text: '2 new books found',
      tone: 'Done',
    })
    expect(answer(['a', 'b']).toast.toast?.text).toBe('1 new book found')
    // A scan on focus says nothing
    const after = step(step(two, { _tag: 'Rescan' }), {
      _tag: 'Scanned',
      state: state(['a', 'b', 'c', 'd']),
      seq: 3,
    })
    expect(after.toast).toEqual(two.toast)
  })

  it('answers the press even when a newer request takes the library', () => {
    // The window got the focus back before the answer of the press
    const again = step(step(listedA(), { _tag: 'LookForBooks' }), {
      _tag: 'Rescan',
    })
    const looked = step(again, {
      _tag: 'LookedForBooks',
      state: state(['a', 'b']),
      seq: 2,
      before: ['a'],
    })
    expect(looked.toast.toast?.text).toBe('1 new book found')
    // The library is the answer of the newer request
    expect(looked.library?.files.map((file) => file.id)).toEqual(['a'])
  })

  it('counts the books found also when a scan on focus showed them first', () => {
    const again = step(step(listedA(), { _tag: 'LookForBooks' }), {
      _tag: 'Rescan',
    })
    const shown = step(again, {
      _tag: 'Scanned',
      state: state(['a', 'b']),
      seq: again.scanSeq,
    })
    expect(shown.library?.files.map((file) => file.id)).toEqual(['a', 'b'])
    expect(
      step(shown, {
        _tag: 'LookedForBooks',
        state: state(['a', 'b']),
        seq: 2,
        before: ['a'],
      }).toast.toast?.text,
    ).toBe('1 new book found')
  })

  it('asks the library with no toast before it was ever read', () => {
    const asked = step(modelWith(), { _tag: 'LookForBooks' })
    expect(asked.scanSeq).toBe(1)
    expect(
      step(asked, { _tag: 'Scanned', state: state(['a']), seq: 1 }).toast.toast,
    ).toBeNull()
  })

  it('says why it could not look for new books', async () => {
    vi.stubGlobal('books', {
      library: () => Promise.reject(new Error('Offline')),
    })
    const sent = await messagesOf(
      update({ _tag: 'LookForBooks' }, listedA())[1],
    )
    vi.unstubAllGlobals()
    expect(sent).toEqual([
      {
        _tag: 'Toast',
        msg: showToast('Could not look for new books (Offline)', 'Failed'),
      },
    ])
  })

  it('says how many books were imported from Google Drive', () => {
    const imported = (count: number, failed: string[]) =>
      step(modelWith(), {
        _tag: 'ImportedFromDrive',
        imported: { count, failed },
      })
    expect(imported(3, []).toast.toast?.text).toBe(
      '3 books imported from Google Drive',
    )
    // None picked: the tab of the Picker was closed
    expect(imported(0, []).toast.toast).toBeNull()
    // The notice says it all
    expect(imported(1, ['b.pdf (not an EPUB)']).toast.toast).toBeNull()
  })

  it('says a backup was exported only once it was saved', () => {
    expect(
      step(modelWith(), { _tag: 'BackupExported', saved: true }).toast.toast
        ?.text,
    ).toBe('Backup exported')
    // The save dialog or the share sheet closed with no choice
    expect(
      step(modelWith(), { _tag: 'BackupExported', saved: false }).toast.toast,
    ).toBeNull()
  })

  it('takes the answer to the last request only', () => {
    const asked = step(step(modelWith(), { _tag: 'Rescan' }), {
      _tag: 'Rescan',
    })
    expect(asked.scanSeq).toBe(2)
    // The answer to the first rescan comes last: it is not the library
    const stale = step(asked, { _tag: 'Scanned', state: state(['a']), seq: 1 })
    expect(stale.library).toBeNull()
    const fresh = step(asked, { _tag: 'Scanned', state: state(['a']), seq: 2 })
    expect(fresh.library?.files.map((file) => file.id)).toEqual(['a'])
  })

  it('shows the books added once the dialog answers, whatever the scans asked meanwhile', () => {
    // The dialog takes the focus; when it gives it back, the window asks the
    // library again before the books picked are added
    const adding = step(modelWith(), { _tag: 'AddBooks', from: 'file' })
    const back = step(adding, { _tag: 'Rescan' })
    const before = step(back, {
      _tag: 'Scanned',
      state: state([]),
      seq: back.scanSeq,
    })
    expect(before.library?.files).toEqual([])
    const added = step(before, {
      _tag: 'DialogAnswered',
      state: state(['picked']),
    })
    expect(added.library?.files.map((file) => file.id)).toEqual(['picked'])
    // A scan asked before the answer, and answered after it, is older
    const late = step(
      step(back, { _tag: 'DialogAnswered', state: state(['picked']) }),
      {
        _tag: 'Scanned',
        state: state([]),
        seq: back.scanSeq,
      },
    )
    expect(late.library?.files.map((file) => file.id)).toEqual(['picked'])
  })

  it('closes a group of the Books panel by its chevron, and opens it again', () => {
    const closed = step(modelWith(), {
      _tag: 'ToggleGroup',
      id: '/Users/me/Books',
    })
    expect(closed.closedGroups).toEqual(['/Users/me/Books'])
    expect(
      step(closed, { _tag: 'ToggleGroup', id: '/Users/me/Books' }).closedGroups,
    ).toEqual([])
  })

  it('reads each book found once for its title', () => {
    const asked = step(modelWith([book('known')]), { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state(['known', 'new', 'locked']),
      seq: asked.scanSeq,
    })
    // The known book is not read again
    expect(scanned.readingTitles).toBe(2)
    const read = step(scanned, { _tag: 'BookRead', book: book('new') })
    const refused = step(read, {
      _tag: 'BookUnreadable',
      id: 'locked',
      error: 'DRM',
    })
    expect(refused.books.map((b) => b.id).sort()).toEqual(['known', 'new'])
    expect(refused.unreadable).toEqual({ locked: 'DRM' })
    expect(refused.readingTitles).toBe(0)
    // A book that cannot be read is not read again on the next scan
    const again = step(step(refused, { _tag: 'Rescan' }), {
      _tag: 'Scanned',
      state: state(['known', 'new', 'locked']),
      seq: refused.scanSeq + 1,
    })
    expect(again.readingTitles).toBe(0)
  })

  it('shows the books a drop added and names the ones that failed', () => {
    const [asked, cmd] = update(
      { _tag: 'DropRead', files: [], failed: [] },
      modelWith(),
    )
    // Its answer is the one taken next
    expect(asked.scanSeq).toBe(1)
    expect(cmd).not.toEqual(Cmd.none())
    const added = step(asked, {
      _tag: 'DropAdded',
      state: state(['a']),
      failed: ['Broken.epub', 'full.epub'],
      seq: 1,
    })
    expect(added.library?.files.map((file) => file.id)).toEqual(['a'])
    expect(added.notice).toBe('Broken.epub, full.epub could not be added')
    const quiet = step(asked, {
      _tag: 'DropAdded',
      state: state([]),
      failed: [],
      seq: 1,
    })
    expect(quiet.notice).toBeNull()
  })

  it('forgets the place reached in a book moved to the Trash', () => {
    const removed = step(modelWith([book('a'), book('b')]), {
      _tag: 'RemoveBook',
      id: 'a',
    })
    expect(removed.books.map((b) => b.id)).toEqual(['b'])
    // Its answer is the one taken next
    expect(removed.scanSeq).toBe(1)
  })
})

describe('the URL', () => {
  const epub = (chapters: number): Epub => ({
    title: 'A',
    author: null,
    chapters: Array.from({ length: chapters }, (_, i) => `c${i}.xhtml`),
    toc: [],
    names: [],
    mediaTypes: {},
  })

  // A step, and how the history of the window follows it
  const stepUrl = (model: Model, msg: Msg): [Model, UrlWrite | null] => {
    const after = step(model, msg)
    return [after, urlWriteOf(msg, model, after)]
  }

  const scanned = (books: string[], files: string[]): Model => {
    const asked = step(modelWith(books.map(book)), { _tag: 'Rescan' })
    return step(asked, {
      _tag: 'Scanned',
      state: state(files),
      seq: asked.scanSeq,
    })
  }

  const opened = (model: Model, id: string): Model =>
    step(step(model, { _tag: 'OpenBook', id }), {
      _tag: 'BookOpened',
      id,
      epub: epub(5),
    })

  const placeOf = (model: Model) => encodeAppUrl(appUrlOf(model))

  it('pushes an entry for each move of the reader', () => {
    const library = scanned(['a', 'b'], ['a', 'b'])
    const [opening, open] = stepUrl(library, { _tag: 'OpenBook', id: 'a' })
    expect(open).toEqual({
      _tag: 'PushUrl',
      left: '',
      place: '?book=a&chapter=0',
    })
    const [book, read] = stepUrl(opening, {
      _tag: 'BookOpened',
      id: 'a',
      epub: epub(5),
    })
    // Opened where the URL already says
    expect(read).toBeNull()
    const [next, shown] = stepUrl(book, {
      _tag: 'ShowChapter',
      chapter: 1,
      target: { _tag: 'Top' },
    })
    expect(shown).toEqual({
      _tag: 'PushUrl',
      left: '?book=a&chapter=0',
      place: '?book=a&chapter=1',
    })
    const [, linked] = stepUrl(next, {
      _tag: 'GoTo',
      path: 'c3.xhtml',
      fragment: 'note',
      via: 'link',
    })
    expect(linked).toEqual({
      _tag: 'PushUrl',
      left: '?book=a&chapter=1',
      place: '?book=a&chapter=3#note',
    })
    // A move to where the reader already is adds no entry
    expect(
      stepUrl(next, {
        _tag: 'ShowChapter',
        chapter: 1,
        target: { _tag: 'Top' },
      })[1],
    ).toBeNull()
    // Another book is a move too
    expect(stepUrl(next, { _tag: 'OpenBook', id: 'b' })[1]).toEqual({
      _tag: 'PushUrl',
      left: '?book=a&chapter=1',
      place: '?book=b&chapter=0',
    })
  })

  it('writes a scroll once it stops, replacing the entry', () => {
    const book = opened(scanned(['a'], ['a']), 'a')
    const [scrolled, during] = stepUrl(book, {
      _tag: 'Scrolled',
      progress: 0.25,
      top: 0,
      span: 0.1,
    })
    expect(during).toBeNull()
    const [later] = stepUrl(scrolled, {
      _tag: 'Scrolled',
      progress: 0.5,
      top: 0,
      span: 0.1,
    })
    // The first scroll of the burst is not the last
    expect(
      stepUrl(later, { _tag: 'PositionDue', seq: scrolled.positionSeq })[1],
    ).toBeNull()
    expect(
      stepUrl(later, { _tag: 'PositionDue', seq: later.positionSeq })[1],
    ).toEqual({ _tag: 'ReplaceUrl', place: '?book=a&chapter=0&at=0.5' })
    // A link followed before the scroll was written keeps the place left
    expect(
      stepUrl(later, {
        _tag: 'GoTo',
        path: 'c2.xhtml',
        fragment: null,
        via: 'link',
      })[1],
    ).toEqual({
      _tag: 'PushUrl',
      left: '?book=a&chapter=0&at=0.5',
      place: '?book=a&chapter=2',
    })
  })

  it('keeps the place a link went to until the reader scrolls', () => {
    const book = opened(scanned(['a'], ['a']), 'a')
    const linked = step(book, {
      _tag: 'GoTo',
      path: 'c2.xhtml',
      fragment: 'note',
      via: 'link',
    })
    // The jump of the move scrolls the chapter itself
    const [placed, during] = stepUrl(linked, {
      _tag: 'Placed',
      progress: 0.4,
      top: 0,
      span: 0.1,
    })
    expect(during).toBeNull()
    expect(placed.books[0]?.position).toMatchObject({
      chapter: 2,
      progress: 0.4,
    })
    expect(
      stepUrl(placed, { _tag: 'PositionDue', seq: placed.positionSeq })[1],
    ).toEqual({ _tag: 'ReplaceUrl', place: '?book=a&chapter=2#note' })
    // The same link again is no new entry
    expect(
      stepUrl(placed, {
        _tag: 'GoTo',
        path: 'c2.xhtml',
        fragment: 'note',
        via: 'link',
      })[1],
    ).toBeNull()
    // A scroll of the reader leaves it
    const scrolled = step(placed, {
      _tag: 'Scrolled',
      progress: 0.6,
      top: 0,
      span: 0.1,
    })
    expect(placeOf(scrolled)).toBe('?book=a&chapter=2&at=0.6')
    // But not the move the chapter went to, so the chapter stays as it is
    const moveOf = (model: Model) =>
      model.opening._tag === 'Open'
        ? [model.opening.book.moveTarget, model.opening.book.moveSeq]
        : null
    expect(moveOf(scrolled)).toEqual(moveOf(placed))
    expect(moveOf(scrolled)?.[0]).toEqual({ _tag: 'Fragment', id: 'note' })
  })

  it('replaces the entry for a change that is not a move', () => {
    const book = opened(scanned(['a', 'b'], ['a', 'b']), 'a')
    expect(stepUrl(book, { _tag: 'RemoveBook', id: 'a' })[1]).toEqual({
      _tag: 'ReplaceUrl',
      place: '',
    })
    const failing = step(scanned(['a'], ['a']), { _tag: 'OpenBook', id: 'a' })
    expect(stepUrl(failing, { _tag: 'Failed', error: 'x' })[1]).toEqual({
      _tag: 'ReplaceUrl',
      place: '',
    })
    // Nothing of the place changes
    expect(stepUrl(book, { _tag: 'CloseNotice' })[1]).toBeNull()
  })

  it('goes back to the chapter and the place left', () => {
    const book = opened(scanned(['a'], ['a']), 'a')
    const read = step(
      step(book, { _tag: 'ShowChapter', chapter: 1, target: { _tag: 'Top' } }),
      { _tag: 'Scrolled', progress: 0.5, top: 0, span: 0.1 },
    )
    const [linked, push] = stepUrl(read, {
      _tag: 'GoTo',
      path: 'c3.xhtml',
      fragment: 'note',
      via: 'link',
    })
    if (push?._tag !== 'PushUrl') {
      throw new Error('a link is a move')
    }
    const back: Msg = {
      _tag: 'UrlChanged',
      index: null,
      appUrl: decodeAppUrl(push.left),
    }
    const [returned, write] = stepUrl(linked, back)
    const open = returned.opening._tag === 'Open' ? returned.opening.book : null
    expect(open?.chapter).toBe(1)
    expect(open?.target).toEqual({ _tag: 'Progress', progress: 0.5 })
    // The reader goes to it again
    expect(open?.moveSeq).toBeGreaterThan(
      linked.opening._tag === 'Open' ? linked.opening.book.moveSeq : 0,
    )
    // The entry landed on is written again with the place shown
    expect(write).toEqual({ _tag: 'ReplaceUrl', place: push.left })
    // And forward again
    const forward: Msg = {
      _tag: 'UrlChanged',
      index: null,
      appUrl: decodeAppUrl(push.place),
    }
    expect(placeOf(step(returned, forward))).toBe('?book=a&chapter=3#note')
  })

  it('opens another book named by back or forward', () => {
    const book = opened(scanned(['a', 'b'], ['a', 'b']), 'a')
    const [opening, write] = stepUrl(book, {
      _tag: 'UrlChanged',
      index: null,
      appUrl: decodeAppUrl('?book=b&chapter=2&at=0.75'),
    })
    expect(write).toEqual({
      _tag: 'ReplaceUrl',
      place: '?book=b&chapter=2&at=0.75',
    })
    const open = step(opening, { _tag: 'BookOpened', id: 'b', epub: epub(5) })
    expect(placeOf(open)).toBe('?book=b&chapter=2&at=0.75')
    // It is kept as the place reached in it
    expect(open.books.find((each) => each.id === 'b')?.position).toMatchObject({
      chapter: 2,
      progress: 0.75,
    })
    // Back to no book open closes it
    expect(
      step(open, {
        _tag: 'UrlChanged',
        index: null,
        appUrl: { book: null, page: null },
      }).opening._tag,
    ).toBe('None')
  })

  it('follows back and forward while a book is still being opened', () => {
    const book = opened(scanned(['a', 'b'], ['a', 'b']), 'a')
    const opening = step(book, { _tag: 'OpenBook', id: 'b' })
    // Back and forward again before b is read: b opens at the place named
    const named = step(opening, {
      _tag: 'UrlChanged',
      index: null,
      appUrl: decodeAppUrl('?book=b&chapter=3'),
    })
    expect(named.opening).toEqual({
      _tag: 'Opening',
      id: 'b',
      at: { chapter: 3, target: { _tag: 'Top' } },
    })
    const open = step(named, { _tag: 'BookOpened', id: 'b', epub: epub(5) })
    expect(placeOf(open)).toBe('?book=b&chapter=3')
  })

  it('leaves the book open where it is for a URL with no place in it', () => {
    const book = step(opened(scanned(['a'], ['a']), 'a'), {
      _tag: 'ShowChapter',
      chapter: 2,
      target: { _tag: 'Top' },
    })
    const [shown, write] = stepUrl(book, {
      _tag: 'UrlChanged',
      index: null,
      appUrl: decodeAppUrl('?book=a'),
    })
    expect(shown.opening).toBe(book.opening)
    expect(write).toEqual({ _tag: 'ReplaceUrl', place: '?book=a&chapter=2' })
    // And nothing changes for no book with none open
    const none = scanned(['a'], ['a'])
    expect(showPlace(none, { book: null, page: null })[0]).toBe(none)
  })

  it('shows the library at once for a book just moved to the Trash', () => {
    const book = opened(scanned(['a', 'b'], ['a', 'b']), 'a')
    const removed = step(step(book, { _tag: 'OpenBook', id: 'b' }), {
      _tag: 'RemoveBook',
      id: 'a',
    })
    // Back to it before the next scan answers
    const back = step(removed, {
      _tag: 'UrlChanged',
      index: null,
      appUrl: decodeAppUrl('?book=a&chapter=0'),
    })
    expect(back.opening._tag).toBe('None')
  })

  it('shows the table of contents of a book picked on a phone, and the reader of a place asked', () => {
    const library = step(scanned(['a'], ['a']), {
      _tag: 'Layout',
      msg: {
        _tag: 'ScreenChanged',
        screen: { phone: true, reducedMotion: false },
      },
    })
    const picked = opened(library, 'a')
    expect(phonePanelOf(picked.layout, LAYOUT)).toBe('toc')
    // On a desktop the book shows in the reader, its page once narrowed
    expect(
      phonePanelOf(opened(scanned(['a'], ['a']), 'a').layout, LAYOUT),
    ).toBe('content')
    // Picking it again shows its contents again
    const reading = step(picked, {
      _tag: 'ShowChapter',
      chapter: 1,
      target: { _tag: 'Top' },
    })
    expect(phonePanelOf(reading.layout, LAYOUT)).toBe('content')
    expect(
      phonePanelOf(step(reading, { _tag: 'OpenBook', id: 'a' }).layout, LAYOUT),
    ).toBe('toc')
    // A place the URL names opens in the reader
    const [named] = stepUrl(library, {
      _tag: 'UrlChanged',
      index: null,
      appUrl: decodeAppUrl('?book=a&chapter=1'),
    })
    const atPlace = step(named, { _tag: 'BookOpened', id: 'a', epub: epub(5) })
    expect(phonePanelOf(atPlace.layout, LAYOUT)).toBe('content')
  })

  it('shows the library for a book that is gone, with no error', () => {
    const book = opened(scanned(['a', 'gone'], ['a']), 'a')
    const [shown, write] = stepUrl(book, {
      _tag: 'UrlChanged',
      index: null,
      appUrl: decodeAppUrl('?book=gone&chapter=1'),
    })
    expect(shown.opening._tag).toBe('None')
    expect(shown.notice).toBeNull()
    expect(phonePanelOf(shown.layout, LAYOUT)).toBe('books')
    expect(write).toEqual({ _tag: 'ReplaceUrl', place: '' })
    // A book that cannot be read, too
    const locked = step(scanned(['a'], ['a', 'locked']), {
      _tag: 'BookUnreadable',
      id: 'locked',
      error: 'DRM',
    })
    expect(
      step(locked, {
        _tag: 'UrlChanged',
        index: null,
        appUrl: decodeAppUrl('?book=locked&chapter=0'),
      }).opening._tag,
    ).toBe('None')
  })

  it('waits for the first scan to open the book of the URL', () => {
    const start = modelWith([book('a')])
    const [wanted] = showPlace(start, decodeAppUrl('?book=a&chapter=2#x'))
    expect(wanted.opening).toEqual({
      _tag: 'Wanted',
      id: 'a',
      at: { chapter: 2, target: { _tag: 'Fragment', id: 'x' } },
    })
    // The URL already says where it is
    expect(placeOf(wanted)).toBe('?book=a&chapter=2#x')
    const asked = step(wanted, { _tag: 'Rescan' })
    const found = (files: string[]) =>
      stepUrl(asked, {
        _tag: 'Scanned',
        state: state(files),
        seq: asked.scanSeq,
      })
    const [opening, write] = found(['a'])
    expect(opening.opening._tag).toBe('Opening')
    expect(write).toBeNull()
    const open = step(opening, { _tag: 'BookOpened', id: 'a', epub: epub(5) })
    expect(placeOf(open)).toBe('?book=a&chapter=2#x')
    // Another place before the scan answers waits instead
    expect(
      showPlace(wanted, decodeAppUrl('?book=b&chapter=1'))[0].opening,
    ).toEqual({
      _tag: 'Wanted',
      id: 'b',
      at: { chapter: 1, target: { _tag: 'Top' } },
    })
    // A scan that fails gives up the book
    expect(
      step(asked, { _tag: 'Failed', error: 'Could not change the library' })
        .opening._tag,
    ).toBe('None')
    // Not found: the library, and the URL says so
    const [gone, corrected] = found(['b'])
    expect(gone.opening._tag).toBe('None')
    expect(corrected).toEqual({ _tag: 'ReplaceUrl', place: '' })
  })

  it('keeps a chapter the book does not have within it', () => {
    const book = opened(scanned(['a'], ['a']), 'a')
    const [shown, write] = stepUrl(book, {
      _tag: 'UrlChanged',
      index: null,
      appUrl: decodeAppUrl('?book=a&chapter=99'),
    })
    expect(placeOf(shown)).toBe('?book=a&chapter=4')
    expect(write).toEqual({ _tag: 'ReplaceUrl', place: '?book=a&chapter=4' })
  })

  it('keeps the index of each entry, so back and forward know where to go', () => {
    // Each step through the wrapper, with the history it keeps, and back or
    // forward landing on the entry the push before gave
    const wrapped = (model: Model, msg: Msg): Model =>
      updateWrapper(msg, model)[0]
    const land = (model: Model, place: Model): Model =>
      wrapped(model, {
        _tag: 'UrlChanged',
        appUrl: appUrlOf(place),
        index: place.history.index,
      })
    const library = scanned(['a'], ['a'])
    expect(canGoBack(library.history)).toBe(false)
    const book = wrapped(wrapped(library, { _tag: 'OpenBook', id: 'a' }), {
      _tag: 'BookOpened',
      id: 'a',
      epub: epub(5),
    })
    const chapter = wrapped(book, {
      _tag: 'ShowChapter',
      chapter: 2,
      target: { _tag: 'Top' },
    })
    const linked = wrapped(chapter, {
      _tag: 'GoTo',
      path: 'c4.xhtml',
      fragment: 'note',
      via: 'link',
    })
    expect(linked.history).toMatchObject({ index: 3, last: 3 })
    expect(canGoBack(linked.history)).toBe(true)
    expect(canGoForward(linked.history)).toBe(false)
    // Back lands on each place in turn, back to the library
    const toChapter = land(linked, chapter)
    expect(placeOf(toChapter)).toBe('?book=a&chapter=2')
    expect(toChapter.history).toMatchObject({ index: 2, last: 3 })
    const toBook = land(toChapter, book)
    expect(placeOf(toBook)).toBe('?book=a&chapter=0')
    const toLibrary = land(toBook, library)
    expect(placeOf(toLibrary)).toBe('')
    expect(canGoBack(toLibrary.history)).toBe(false)
    expect(canGoForward(toLibrary.history)).toBe(true)
    // Forward again, to the link
    const forward = land(land(land(toLibrary, book), chapter), linked)
    expect(placeOf(forward)).toBe('?book=a&chapter=4#note')
    expect(canGoForward(forward.history)).toBe(false)
    // A move after going back drops the entries that were after it
    const moved = wrapped(toBook, {
      _tag: 'ShowChapter',
      chapter: 1,
      target: { _tag: 'Top' },
    })
    expect(moved.history).toMatchObject({ index: 2, last: 2 })
  })
})

describe('the chapters read', () => {
  const epub = (chapters: number): Epub => ({
    title: 'A',
    author: null,
    chapters: Array.from({ length: chapters }, (_, i) => `c${i}.xhtml`),
    toc: [],
    names: [],
    mediaTypes: {},
  })

  const opened = (books = [book('a')]): Model => {
    const asked = step(modelWith(books), { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state(books.map((each) => each.id)),
      seq: asked.scanSeq,
    })
    return step(step(scanned, { _tag: 'OpenBook', id: 'a' }), {
      _tag: 'BookOpened',
      id: 'a',
      epub: epub(5),
    })
  }

  const readOf = (model: Model) => model.books.find((b) => b.id === 'a')?.read

  it('marks a chapter read once the reader reaches its end', () => {
    const book = opened()
    expect(
      readOf(
        step(book, { _tag: 'Scrolled', progress: 0.5, top: 0, span: 0.1 }),
      ),
    ).toEqual([])
    const ended = step(book, {
      _tag: 'Scrolled',
      progress: 0.99,
      top: 0,
      span: 0.1,
    })
    expect(readOf(ended)).toEqual([0])
    // Kept with the place once the scrolling stops
    const [, cmd] = update(
      { _tag: 'PositionDue', seq: ended.positionSeq },
      ended,
    )
    expect(cmd).not.toEqual(Cmd.none())
  })

  it('does not mark a chapter a link of the book lands near the end of', () => {
    const linked = step(opened(), {
      _tag: 'GoTo',
      path: 'c2.xhtml',
      fragment: 'last',
      via: 'link',
    })
    expect(
      readOf(step(linked, { _tag: 'Placed', progress: 1, top: 0, span: 0.1 })),
    ).toEqual([])
  })

  it('marks the chapter of an entry picked in the table of contents, as the RSS reader marks an article opened', () => {
    const [picked, cmd] = update(
      { _tag: 'GoTo', path: 'c3.xhtml', fragment: null, via: 'contents' },
      opened(),
    )
    expect(readOf(picked)).toEqual([3])
    expect(cmd).not.toEqual(Cmd.none())
    // An entry with a place in its chapter reads the whole chapter too
    expect(
      readOf(
        step(opened(), {
          _tag: 'GoTo',
          path: 'c2.xhtml',
          fragment: 'last',
          via: 'contents',
        }),
      ),
    ).toEqual([2])
  })

  it('says why a reference could not be copied, with no check', async () => {
    vi.stubGlobal('books', {
      path: () => Promise.resolve({ path: '/Books/a.epub', isFolder: false }),
    })
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: {
        writeText: () => Promise.reject(new Error('Write permission denied')),
      },
    })
    const book = opened()
    const sent = await messagesOf(update({ _tag: 'CopyReference' }, book)[1])
    vi.unstubAllGlobals()
    expect(sent).toEqual([
      {
        _tag: 'Toast',
        msg: showToast(
          'Could not copy the reference (Write permission denied)',
          'Failed',
        ),
      },
    ])
    const failed = sent.reduce(step, book)
    expect(failed.copiedReference).toBeNull()
    expect(failed.notice).toBeNull()
  })

  it('copies a reference to the chapter on screen, done while the reader stays there', () => {
    const book = opened()
    const [same, cmd] = update({ _tag: 'CopyReference' }, book)
    expect(same).toBe(book)
    expect(cmd).not.toEqual(Cmd.none())
    const copied = step(book, { _tag: 'ReferenceCopied', key: 'a:0' })
    expect(copied.copiedReference).toBe('a:0')
    expect(copied.toast.toast?.text).toBe('Reference copied')
    // With no book open there is nothing to copy
    expect(update({ _tag: 'CopyReference' }, modelWith())).toEqual([
      modelWith(),
      Cmd.none(),
    ])
  })

  it('marks a chapter that fits on the screen once shown', () => {
    const [shown, cmd] = update({ _tag: 'ShownWhole' }, opened())
    expect(readOf(shown)).toEqual([0])
    expect(cmd).not.toEqual(Cmd.none())
    // Shown again: nothing more to keep
    expect(update({ _tag: 'ShownWhole' }, shown)).toEqual([shown, Cmd.none()])
  })

  it('marks the chapter left with Next, not with Previous or a link', () => {
    const book = opened()
    const next = step(book, { _tag: 'NextChapter' })
    expect(readOf(next)).toEqual([0])
    // A move of the reader, in the history
    expect(urlWriteOf({ _tag: 'NextChapter' }, book, next)).toEqual({
      _tag: 'PushUrl',
      left: '?book=a&chapter=0',
      place: '?book=a&chapter=1',
    })
    const open = next.opening._tag === 'Open' ? next.opening.book : null
    expect(open?.chapter).toBe(1)
    expect(
      readOf(
        step(next, {
          _tag: 'ShowChapter',
          chapter: 0,
          target: { _tag: 'Top' },
        }),
      ),
    ).toEqual([0])
    expect(
      readOf(
        step(next, {
          _tag: 'GoTo',
          path: 'c3.xhtml',
          fragment: null,
          via: 'link',
        }),
      ),
    ).toEqual([0])
  })

  it('stays on the last chapter with Next', () => {
    const last = step(opened(), {
      _tag: 'ShowChapter',
      chapter: 4,
      target: { _tag: 'Top' },
    })
    expect(update({ _tag: 'NextChapter' }, last)).toEqual([last, Cmd.none()])
  })

  it('keeps when each place and mark was made, for sync', () => {
    vi.useFakeTimers({ now: 1000 })
    const book = opened()
    // Opening a book where it was left is no move: its place keeps its time
    expect(book.books[0]?.position).toEqual({
      chapter: 0,
      progress: 0,
      at: 0,
    })
    vi.setSystemTime(2000)
    const scrolled = step(book, {
      _tag: 'Scrolled',
      progress: 0.99,
      top: 0,
      span: 0.1,
    })
    expect(scrolled.books[0]?.position).toEqual({
      chapter: 0,
      progress: 0.99,
      at: 2000,
    })
    expect(scrolled.books[0]?.marks).toEqual({ 0: 2000 })
    vi.setSystemTime(3000)
    const moved = step(scrolled, {
      _tag: 'ShowChapter',
      chapter: 2,
      target: { _tag: 'Top' },
    })
    expect(moved.books[0]?.position).toEqual({
      chapter: 2,
      progress: 0,
      at: 3000,
    })
    // The scroll of the move itself keeps the time of the move
    vi.setSystemTime(4000)
    const placed = step(moved, {
      _tag: 'Placed',
      progress: 0.01,
      top: 0,
      span: 0.1,
    })
    expect(placed.books[0]?.position).toEqual({
      chapter: 2,
      progress: 0.01,
      at: 3000,
    })
  })

  it('marks a chapter and the whole book by hand', () => {
    const book = opened()
    const marked = step(book, { _tag: 'MarkChapter', chapter: 3, read: true })
    expect(readOf(marked)).toEqual([3])
    expect(
      readOf(step(marked, { _tag: 'MarkChapter', chapter: 3, read: false })),
    ).toEqual([])
    const all = step(marked, { _tag: 'MarkBook', read: true })
    expect(readOf(all)).toEqual([0, 1, 2, 3, 4])
    expect(readOf(step(all, { _tag: 'MarkBook', read: false }))).toEqual([])
  })

  it('counts the chapters of a book kept before they were', () => {
    const old = { ...book('a'), chapters: null }
    // The scan reads it again for its count
    const asked = step(modelWith([old]), { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state(['a']),
      seq: asked.scanSeq,
    })
    expect(scanned.readingTitles).toBe(1)
    // Opening it counts them too
    const open = step(step(scanned, { _tag: 'OpenBook', id: 'a' }), {
      _tag: 'BookOpened',
      id: 'a',
      epub: epub(7),
    })
    // A book with no table of contents counts every chapter
    expect(open.books[0]?.chapters).toEqual([0, 1, 2, 3, 4, 5, 6])
  })

  it('counts the chapters again from the book as it is when opened', () => {
    const changed = { ...book('a'), chapters: [0, 1] }
    const asked = step(modelWith([changed]), { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state(['a']),
      seq: asked.scanSeq,
    })
    const open = step(step(scanned, { _tag: 'OpenBook', id: 'a' }), {
      _tag: 'BookOpened',
      id: 'a',
      epub: epub(3),
    })
    expect(open.books[0]?.chapters).toEqual([0, 1, 2])
  })

  it('keeps the place and the chapters read of a book read again', () => {
    const kept = {
      ...book('a'),
      addedAt: 5,
      position: { chapter: 2, progress: 0.3, at: 4 },
      read: [0, 1],
      marks: { 0: 3, 1: 4 },
      chapters: null,
    }
    const read = step(modelWith([kept]), {
      _tag: 'BookRead',
      book: { ...book('a'), title: 'New title', chapters: [0, 1, 2] },
    })
    expect(read.books).toEqual([
      { ...kept, title: 'New title', chapters: [0, 1, 2] },
    ])
  })
})

const KEY = (() => {
  const key = readKey('acid acorn abacus agent alarm album')
  if (typeof key !== 'string') {
    throw new Error('not a key')
  }
  return key
})()

describe('sync', () => {
  const keyOn = (replacing = false): SyncModel => ({
    _tag: 'KeyOn',
    key: KEY,
    showKey: false,
    copied: false,
    status: { _tag: 'Syncing', again: false },
    replacing,
    joining: false,
    leaving: { _tag: 'None' },
  })
  const drive = (change: Partial<Book> = {}): Book => ({
    ...book('drive:abc'),
    ...change,
  })
  const epub = (chapters: number): Epub => ({
    title: 'A',
    author: null,
    chapters: Array.from({ length: chapters }, (_, i) => `c${i}.xhtml`),
    toc: [],
    names: [],
    mediaTypes: {},
  })
  const opened = (model: Model, id: string): Model => {
    const asked = step(model, { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state([id]),
      seq: asked.scanSeq,
    })
    return step(step(scanned, { _tag: 'OpenBook', id }), {
      _tag: 'BookOpened',
      id,
      epub: epub(5),
    })
  }
  const pulled = (model: Model, snapshot: Snapshot | null) =>
    step(model, {
      _tag: 'SyncPulled',
      pulled: { snapshot, version: snapshot === null ? null : 3 },
      at: 1000,
    })

  it('merges what the key holds and sends the merge back when it changed', () => {
    const model = modelWith(
      [drive({ position: { chapter: 1, progress: 0.5, at: 10 } })],
      keyOn(),
    )
    const there = snapshotOf([
      drive({ read: [0], marks: { 0: 20 } }),
      drive({ id: 'drive:other', title: 'Other' }),
    ])
    const merged = pulled(model, there)
    expect(merged.books.map((each) => each.id).sort()).toEqual([
      'drive:abc',
      'drive:other',
    ])
    expect(merged.books.find((each) => each.id === 'drive:abc')).toMatchObject({
      position: { chapter: 1, progress: 0.5, at: 10 },
      read: [0],
    })
    // The merge is new to the server: it is sent, the sync not over yet
    expect(merged.sync).toMatchObject({ status: { _tag: 'Syncing' } })
    // Nothing new: the sync is over
    expect(
      pulled(
        merged,
        snapshotOf(merged.books, merged.drive, profileEntryOf(merged.profile)),
      ).sync,
    ).toMatchObject({
      status: { _tag: 'Synced', at: 1000 },
    })
  })

  it('takes the place reached on another device in the book open', () => {
    const open = opened(modelWith([drive()], keyOn()), 'drive:abc')
    const there = snapshotOf([
      drive({ position: { chapter: 3, progress: 0.25, at: 50 } }),
    ])
    const moved = pulled(open, there)
    expect(moved.opening).toMatchObject({
      _tag: 'Open',
      book: {
        chapter: 3,
        target: { _tag: 'Progress', progress: 0.25 },
      },
    })
    expect(moved.books[0]?.position).toEqual({
      chapter: 3,
      progress: 0.25,
      at: 50,
    })
  })

  it('replaces what this device keeps of synced books, once joined with Replace', () => {
    const model = modelWith(
      [drive({ read: [1, 2], marks: { 1: 5, 2: 5 } }), book('local')],
      keyOn(true),
    )
    const replaced = pulled(model, snapshotOf([drive({ read: [4] })]))
    expect(
      replaced.books.find((each) => each.id === 'drive:abc')?.read,
    ).toEqual([4])
    expect(replaced.books.find((each) => each.id === 'local')).toEqual(
      book('local'),
    )
    expect(replaced.sync).toMatchObject({ replacing: false })
    // The connection of Drive of the box replaces the one of this device,
    // and the library is asked again with it
    const connected = modelWith([drive()], keyOn(true), {
      token: 'here',
      at: 5,
    })
    const taken = pulled(connected, snapshotOf([drive()]))
    expect(taken.drive).toEqual({ token: null, at: 0 })
    expect(taken.scanSeq).toBe(connected.scanSeq + 1)
    // With nothing synced yet there is nothing to replace with: it merges
    const first = pulled(model, null)
    expect(first.books.find((each) => each.id === 'drive:abc')?.read).toEqual([
      1, 2,
    ])
  })

  const profile = (change: Partial<ProfileModel> = {}): ProfileModel => ({
    name: 'Quiet Owl',
    seed: 7,
    changedAt: 0,
    ...change,
  })
  const withProfile = (
    sync: SyncModel,
    change: Partial<ProfileModel> = {},
  ): Model => modelWith([], sync, undefined, profile(change))

  it('takes the name and picture chosen later on another device', () => {
    const model = withProfile(keyOn(), { changedAt: 10 })
    const there = snapshotOf([], undefined, {
      name: 'Swift Heron',
      seed: 3,
      at: 20,
    })
    const taken = pulled(model, there)
    expect(taken.profile).toEqual(
      profile({ name: 'Swift Heron', seed: 3, changedAt: 20 }),
    )
    // The merge holds what the server has: the sync is over
    expect(taken.sync).toMatchObject({ status: { _tag: 'Synced' } })
  })

  it('keeps the name and picture chosen here later, and sends them', () => {
    const model = withProfile(keyOn(), { changedAt: 30 })
    const there = snapshotOf([], undefined, {
      name: 'Swift Heron',
      seed: 3,
      at: 20,
    })
    const kept = pulled(model, there)
    expect(kept.profile).toEqual(model.profile)
    expect(kept.sync).toMatchObject({ status: { _tag: 'Syncing' } })
  })

  it('never sends a random name made with an account over a chosen one', () => {
    const model = withProfile(keyOn(), { name: 'Rapid Yak', changedAt: 0 })
    const there = snapshotOf([], undefined, {
      name: 'Swift Heron',
      seed: 3,
      at: 1,
    })
    expect(pulled(model, there).profile).toMatchObject({
      name: 'Swift Heron',
      seed: 3,
      changedAt: 1,
    })
  })

  it('takes the synced name and picture, once joined with Replace', () => {
    // Chosen here later, but Replace takes the box as it is
    const model = withProfile(keyOn(true), { changedAt: 50 })
    const there = snapshotOf([], undefined, {
      name: 'Swift Heron',
      seed: 3,
      at: 20,
    })
    expect(pulled(model, there).profile).toEqual(
      profile({ name: 'Swift Heron', seed: 3, changedAt: 20 }),
    )
    // A box from before the profile synced has none: this one stays
    const older = pulled(model, snapshotOf([]))
    expect(older.profile).toEqual(model.profile)
  })

  it('syncs a name or picture once chosen here', () => {
    const model = withProfile(keyOn())
    const chosen = step(model, {
      _tag: 'Profile',
      msg: { _tag: 'Stamped', at: 40 },
    })
    expect(chosen.profile?.changedAt).toBe(40)
    expect(chosen.syncSeq).toBe(model.syncSeq + 1)
    // Typing alone waits for its stamp
    const typed = step(model, {
      _tag: 'Profile',
      msg: { _tag: 'SetName', name: 'Tidy Fox' },
    })
    expect(typed.profile?.name).toBe('Tidy Fox')
    expect(typed.syncSeq).toBe(model.syncSeq)
    // With sync off nothing is due
    const off = withProfile({
      _tag: 'Off',
      joinKey: '',
      joinError: null,
      confirmReplace: false,
      leaving: { _tag: 'None' },
    })
    expect(
      step(off, { _tag: 'Profile', msg: { _tag: 'Stamped', at: 40 } }).syncSeq,
    ).toBe(off.syncSeq)
  })

  it('makes the profile with the key when an account is created', async () => {
    const [created, cmd] = update(
      { _tag: 'Sync', msg: { _tag: 'KeyCreated', key: KEY } },
      modelWith(),
    )
    expect(created.sync._tag).toBe('KeyOn')
    expect(created.profile).toBeNull()
    const made = (await messagesOf(cmd)).find(
      (msg) => msg._tag === 'Profile' && msg.msg._tag === 'Made',
    )
    expect(made).toBeDefined()
    const withMade = step(created, made as Msg)
    expect(withMade.profile).toMatchObject({ changedAt: 0 })
    // It goes to the box at the next sync
    expect(withMade.syncSeq).toBe(created.syncSeq + 1)
  })

  it('takes the profile of an account joined, or makes one when its box has none', async () => {
    const joining = { ...keyOn(), joining: true } as SyncModel
    const taken = pulled(
      modelWith([], joining),
      snapshotOf([], undefined, { name: 'Swift Heron', seed: 3, at: 20 }),
    )
    expect(taken.profile).toEqual(
      profile({ name: 'Swift Heron', seed: 3, changedAt: 20 }),
    )
    const [none, cmd] = update(
      {
        _tag: 'SyncPulled',
        pulled: { snapshot: snapshotOf([]), version: 3 },
        at: 1000,
      },
      modelWith([], joining),
    )
    expect(none.profile).toBeNull()
    const made = (await messagesOf(cmd)).find(
      (msg) => msg._tag === 'Profile' && msg.msg._tag === 'Made',
    )
    expect(step(none, made as Msg).profile).toMatchObject({ changedAt: 0 })
  })

  it('forgets the one set aside once the first sync of a join went well', async () => {
    const removed = vi.spyOn(STORE, 'remove').mockImplementation(() => {})
    const written = vi.spyOn(STORE, 'write').mockImplementation(() => {})
    const joining = { ...keyOn(), joining: true } as SyncModel
    const [taken, pullCmd] = update(
      {
        _tag: 'SyncPulled',
        pulled: {
          snapshot: snapshotOf([], undefined, {
            name: 'Swift Heron',
            seed: 3,
            at: 20,
          }),
          version: 3,
        },
        at: 1000,
      },
      modelWith([drive()], joining),
    )
    await messagesOf(pullCmd)
    // The account may yet refuse this device: kept until the join goes well
    expect(removed).not.toHaveBeenCalledWith(ASIDE_KEY)
    const [pushed, cmd] = update(
      { _tag: 'SyncPushed', pushed: { _tag: 'Stored', version: 4 }, at: 5 },
      taken,
    )
    expect(pushed.sync).toMatchObject({ _tag: 'KeyOn', joining: false })
    await messagesOf(cmd)
    expect(removed).toHaveBeenCalledWith(ASIDE_KEY)
    removed.mockRestore()
    written.mockRestore()
  })

  it('has no profile at the start with no account, whatever is kept', () => {
    localStorage.setItem('ebook-reader:schema', String(CURRENT_SCHEMA_VERSION))
    localStorage.setItem(
      'ebook-reader:profile:v1',
      JSON.stringify({ name: 'Mine', seed: 2 }),
    )
    expect(init()[0].profile).toBeNull()
    localStorage.setItem(
      'ebook-reader:sync:v1',
      JSON.stringify({ key: 'acid-acorn-abacus-agent-alarm-album' }),
    )
    expect(init()[0].profile).toEqual({ name: 'Mine', seed: 2, changedAt: 0 })
    localStorage.clear()
  })

  it('keeps the one set aside when a join over a box with no profile is refused', async () => {
    const removed = vi.spyOn(STORE, 'remove').mockImplementation(() => {})
    const written = vi.spyOn(STORE, 'write').mockImplementation(() => {})
    const joining = { ...keyOn(), joining: true } as SyncModel
    // This device has a book the box has not: the push is still due
    const [taken, pullCmd] = update(
      {
        _tag: 'SyncPulled',
        pulled: { snapshot: snapshotOf([]), version: 3 },
        at: 1000,
      },
      modelWith([drive()], joining),
    )
    const made = (await messagesOf(pullCmd)).find(
      (msg) => msg._tag === 'Profile' && msg.msg._tag === 'Made',
    )
    const [withMade, madeCmd] = update(made as Msg, taken)
    expect(withMade.profile).not.toBeNull()
    await messagesOf(madeCmd)
    // Still joining: the account may yet refuse this device
    expect(removed).not.toHaveBeenCalledWith(ASIDE_KEY)
    const refused = step(withMade, {
      _tag: 'Sync',
      msg: { _tag: 'AccountDeleted' },
    })
    expect(refused.profile).toBeNull()
    removed.mockRestore()
    written.mockRestore()
  })

  it('drops the profile when a join is refused after its first pull, the account deleted', () => {
    const joining = { ...keyOn(), joining: true } as SyncModel
    const taken = pulled(
      modelWith([drive()], joining),
      snapshotOf([], undefined, { name: 'Swift Heron', seed: 3, at: 20 }),
    )
    // This device has a book the box has not: the push is still due
    expect(taken.sync).toMatchObject({ joining: true })
    expect(taken.profile).not.toBeNull()
    const refused = step(taken, {
      _tag: 'Sync',
      msg: { _tag: 'AccountDeleted' },
    })
    expect(refused.sync).toMatchObject({
      _tag: 'Off',
      leaving: { _tag: 'None' },
    })
    expect(refused.profile).toBeNull()
  })

  it('drops the profile when sync is turned off during a join not synced yet', () => {
    const joining = { ...keyOn(), joining: true } as SyncModel
    const off = step(withProfile(joining), {
      _tag: 'Sync',
      msg: { _tag: 'TurnOff' },
    })
    expect(off.sync._tag).toBe('Off')
    expect(off.profile).toBeNull()
  })

  it('sets the profile aside when sync is turned off on this device', () => {
    const off = step(withProfile(keyOn()), {
      _tag: 'Sync',
      msg: { _tag: 'TurnOff' },
    })
    expect(off.sync._tag).toBe('Off')
    expect(off.profile).toBeNull()
  })

  it('logs out when the account was deleted on another device', () => {
    const model = modelWith([drive()], keyOn())
    const msg = runFailed(new AccountDeletedError())
    expect(msg).toEqual({ _tag: 'Sync', msg: { _tag: 'AccountDeleted' } })
    const gone = step(model, msg)
    // Logged out: this device is being cleared, and the key stays until
    // the clearing removes it
    expect(gone.sync).toEqual({
      _tag: 'Off',
      joinKey: '',
      joinError: null,
      confirmReplace: false,
      leaving: { _tag: 'Clearing', leave: 'AccountGone' },
    })
    expect(runFailed(new Error('down'))).toEqual({
      _tag: 'SyncRunFailed',
      error: 'down',
    })
  })

  describe('Log out', () => {
    const idle = (): Model =>
      modelWith([], {
        ...keyOn(),
        status: { _tag: 'Synced', at: 1 },
      } as SyncModel)
    const confirmed = (model: Model) =>
      step(
        step(model, {
          _tag: 'Sync',
          msg: { _tag: 'LeaveAsked', leave: 'LogOut' },
        }),
        { _tag: 'Sync', msg: { _tag: 'LeaveConfirmed', anyway: false } },
      )

    it('syncs once more, then clears this device', () => {
      const syncing = confirmed(idle())
      expect(syncing.sync).toMatchObject({
        leaving: { _tag: 'LastSync' },
        status: { _tag: 'Syncing', again: false },
      })
      const pushed = step(syncing, {
        _tag: 'SyncPushed',
        pushed: { _tag: 'Stored', version: 4 },
        at: 5,
      })
      expect(pushed.sync).toMatchObject({
        leaving: { _tag: 'Clearing', leave: 'LogOut' },
      })
    })

    it('clears nothing when the last sync fails', () => {
      const failed = step(confirmed(idle()), {
        _tag: 'SyncRunFailed',
        error: 'offline',
      })
      expect(failed.sync).toMatchObject({
        _tag: 'KeyOn',
        key: KEY,
        leaving: { _tag: 'LastSyncFailed', error: 'offline' },
      })
    })

    it('drops the answers of a sync a window out of date started before', () => {
      const outdated: Model = { ...modelWith([], keyOn()), outdated: true }
      for (const msg of [
        {
          _tag: 'SyncPulled',
          pulled: { snapshot: null, version: null },
          at: 5,
        },
        {
          _tag: 'SyncPushed',
          pushed: { _tag: 'Stored', version: 4 },
          at: 5,
        },
        { _tag: 'Sync', msg: { _tag: 'AccountDeleted' } },
      ] satisfies Msg[]) {
        expect(step(outdated, msg)).toEqual(outdated)
      }
    })

    it('clears with no sync in a window that is out of date', () => {
      const outdated = confirmed({ ...idle(), outdated: true })
      expect(outdated.sync).toMatchObject({
        leaving: { _tag: 'Clearing', leave: 'LogOut' },
        status: { _tag: 'Synced', at: 1 },
      })
      expect(step(outdated, { _tag: 'SyncNow' }).sync).toEqual(outdated.sync)
    })
  })

  it('pulls again when another device wrote first', () => {
    const model = modelWith([], keyOn())
    const refused = step(model, {
      _tag: 'SyncPushed',
      pushed: { _tag: 'Conflict' },
      at: 5,
    })
    // Still syncing: the pull of what the other device wrote comes next
    expect(refused.sync).toMatchObject({ status: { _tag: 'Syncing' } })
    expect(
      step(model, {
        _tag: 'SyncPushed',
        pushed: { _tag: 'Stored', version: 4 },
        at: 5,
      }).sync,
    ).toMatchObject({ status: { _tag: 'Synced', at: 5 } })
  })

  it('leaves the book open at the place a link went to when the merge keeps its place', () => {
    const open = opened(modelWith([drive()], keyOn()), 'drive:abc')
    const linked = step(open, {
      _tag: 'GoTo',
      path: 'c2.xhtml',
      fragment: 'note',
      via: 'link',
    })
    const placed = step(linked, {
      _tag: 'Placed',
      progress: 0.4,
      top: 0,
      span: 0.1,
    })
    const again = pulled(placed, snapshotOf(placed.books))
    expect(again.opening).toMatchObject({
      _tag: 'Open',
      book: { chapter: 2, target: { _tag: 'Fragment', id: 'note' } },
    })
  })

  it('asks for a sync after a change of a synced book only', () => {
    const open = opened(modelWith([drive(), book('a')], keyOn()), 'drive:abc')
    const marked = step(open, { _tag: 'MarkChapter', chapter: 1, read: true })
    expect(marked.syncSeq).toBe(open.syncSeq + 1)
    expect(
      step(marked, { _tag: 'MarkChapter', chapter: 1, read: true }).syncSeq,
    ).toBe(marked.syncSeq)
    const local = opened(modelWith([book('a')], keyOn()), 'a')
    expect(
      step(local, { _tag: 'MarkChapter', chapter: 1, read: true }).syncSeq,
    ).toBe(local.syncSeq)
  })

  it('takes the connection of Drive made on another device', () => {
    const model = modelWith([], keyOn())
    const there = snapshotOf([], { token: 'refresh', at: 30 })
    const taken = pulled(model, there)
    expect(taken.drive).toEqual({ token: 'refresh', at: 30 })
    // The app is asked for the library again, with the token
    expect(taken.scanSeq).toBe(model.scanSeq + 1)
    // A later disconnection here wins over it
    const off = step(taken, { _tag: 'DisconnectDrive' })
    expect(off.drive.token).toBeNull()
    expect(off.drive.at).toBeGreaterThan(30)
    expect(off.syncSeq).toBe(taken.syncSeq + 1)
  })
})

describe('Google Drive', () => {
  it('keeps the token of a connection, and asks for a sync of it', () => {
    const model = modelWith([], {
      _tag: 'KeyOn',
      key: KEY,
      showKey: false,
      copied: false,
      status: { _tag: 'Idle' },
      replacing: false,
      joining: false,
      leaving: { _tag: 'None' },
    })
    const busy = step(model, { _tag: 'ConnectDrive' })
    expect(busy.driveBusy).toBe(true)
    // A second press while the browser is open does nothing more
    expect(update({ _tag: 'ConnectDrive' }, busy)).toEqual([busy, Cmd.none()])
    const connected = step(busy, {
      _tag: 'DriveConnected',
      token: 'refresh',
      email: 'reader@example.com',
      at: 5,
    })
    expect(connected).toMatchObject({
      driveBusy: false,
      drive: { token: 'refresh', email: 'reader@example.com', at: 5 },
    })
    expect(connected.syncSeq).toBe(busy.syncSeq + 1)
    expect(
      step(busy, {
        _tag: 'DriveFailed',
        error: 'Google Drive was not allowed',
      }),
    ).toMatchObject({
      driveBusy: false,
      notice: 'Google Drive was not allowed',
    })
  })

  it('imports books picked in the Google Picker into the library', () => {
    const model = modelWith([], undefined, { token: 'refresh', at: 5 })
    const busy = step(model, { _tag: 'ImportFromDrive' })
    expect(busy.driveBusy).toBe(true)
    // A second press while the browser is open does nothing more
    expect(update({ _tag: 'ImportFromDrive' }, busy)).toEqual([
      busy,
      Cmd.none(),
    ])
    // The window came back while the user picked: a scan was asked and
    // answered before the books joined
    const rescanned = step(busy, { _tag: 'Rescan' })
    const imported = step(rescanned, {
      _tag: 'ImportedFromDrive',
      imported: { count: 1, failed: [] },
    })
    expect(imported.driveBusy).toBe(false)
    expect(imported.notice).toBeNull()
    // The library is asked again, and its answer is taken
    expect(imported.scanSeq).toBe(rescanned.scanSeq + 1)
    const listed = step(imported, {
      _tag: 'Scanned',
      state: state(['drive:picked']),
      seq: imported.scanSeq,
    })
    expect(listed.library?.files.map((file) => file.id)).toEqual([
      'drive:picked',
    ])
    // Cancelled: nothing to say
    expect(
      step(busy, {
        _tag: 'ImportedFromDrive',
        imported: { count: 0, failed: [] },
      }).notice,
    ).toBeNull()
    expect(
      step(busy, {
        _tag: 'ImportedFromDrive',
        imported: { count: 1, failed: ['notes.txt is not an EPUB book'] },
      }).notice,
    ).toBe(
      '1 book imported from Google Drive; not imported: notes.txt is not an EPUB book',
    )
    // Books may have joined before it failed: the library is asked again
    const failed = step(busy, {
      _tag: 'ImportFromDriveFailed',
      error: 'Could not import from Google Drive (offline)',
    })
    expect(failed).toMatchObject({
      driveBusy: false,
      notice: 'Could not import from Google Drive (offline)',
      scanSeq: busy.scanSeq + 1,
    })
  })

  it('offers the import with a connection, in a build with the Picker', () => {
    const handle = { draggable: true, title: 'Drag' }
    const dispatch = () => undefined
    const picker: LibraryState = {
      ...state([]),
      drive: { ...state([]).drive, canImport: true },
    }
    const listed = (model: Model, library: LibraryState): Model => {
      const asked = step(model, { _tag: 'Rescan' })
      return step(asked, {
        _tag: 'Scanned',
        state: library,
        seq: asked.scanSeq,
      })
    }
    const connected = modelWith([], undefined, { token: 'refresh', at: 5 })
    expect(
      booksPanelProps(listed(connected, picker), handle, dispatch).canImport,
    ).toBe(true)
    // Not without the keys of the Picker, nor without a connection
    expect(
      booksPanelProps(listed(connected, state([])), handle, dispatch).canImport,
    ).toBe(false)
    expect(
      booksPanelProps(listed(modelWith(), picker), handle, dispatch).canImport,
    ).toBe(false)
  })

  it('keeps the email of the account of its own token for a connection kept without it', () => {
    const model = modelWith([], undefined, { token: 'refresh', at: 5 })
    const read = step(model, {
      _tag: 'DriveEmailRead',
      token: 'refresh',
      email: 'reader@example.com',
    })
    expect(read.drive).toEqual({
      token: 'refresh',
      at: 5,
      email: 'reader@example.com',
    })
    // The email of another token (the connection changed meanwhile) is
    // never taken, nor one over the email kept
    expect(
      step(model, {
        _tag: 'DriveEmailRead',
        token: 'older',
        email: 'other@example.com',
      }).drive,
    ).toEqual(model.drive)
    expect(
      step(read, {
        _tag: 'DriveEmailRead',
        token: 'refresh',
        email: 'other@example.com',
      }).drive.email,
    ).toBe('reader@example.com')
  })

  it('does not read a book of Drive for its title before it is opened', () => {
    const asked = step(modelWith(), { _tag: 'Rescan' })
    const listed: LibraryState = {
      ...state(['drive:abc', 'drive:here']),
      drive: {
        available: true,
        connected: true,
        canImport: false,
        error: null,
      },
    }
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: {
        ...listed,
        files: listed.files.map((file) => ({
          ...file,
          cached: file.id === 'drive:here',
        })),
      },
      seq: asked.scanSeq,
    })
    // Only the copy kept here is read
    expect(scanned.readingTitles).toBe(1)
  })

  it('makes a book of Drive opened before it was read', () => {
    const epub: Epub = {
      title: 'From Drive',
      author: 'Someone',
      chapters: ['a.xhtml', 'b.xhtml'],
      toc: [],
      names: [],
      mediaTypes: {},
    }
    const asked = step(modelWith(), { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state(['drive:abc']),
      seq: asked.scanSeq,
    })
    const open = step(step(scanned, { _tag: 'OpenBook', id: 'drive:abc' }), {
      _tag: 'BookOpened',
      id: 'drive:abc',
      epub,
    })
    expect(open.books).toMatchObject([
      {
        id: 'drive:abc',
        title: 'From Drive',
        author: 'Someone',
        chapters: [0, 1],
      },
    ])
  })

  it('asks for the library again after a move to Drive that failed', () => {
    const asking = step(modelWith([book('a')]), {
      _tag: 'MoveToDrive',
      id: 'a',
    })
    const failed = step(asking, {
      _tag: 'MoveToDriveFailed',
      error: 'Could not move the book to Google Drive (offline)',
    })
    expect(failed).toMatchObject({
      driveBusy: false,
      notice: 'Could not move the book to Google Drive (offline)',
    })
    expect(failed.scanSeq).toBe(asking.scanSeq + 1)
  })

  it('moves the place and chapters read of a book moved to Drive', () => {
    const kept: Book = {
      ...book('a'),
      position: { chapter: 3, progress: 0.5, at: 9 },
      read: [0, 1],
      marks: { 1: 8 },
    }
    const asking = step(modelWith([kept]), { _tag: 'MoveToDrive', id: 'a' })
    expect(asking.driveBusy).toBe(true)
    const moved = step(asking, {
      _tag: 'MovedToDrive',
      state: state(['drive:new']),
      from: 'a',
      to: 'drive:new',
      trashError: null,
      seq: asking.scanSeq,
    })
    expect(moved.books).toEqual([{ ...kept, id: 'drive:new' }])
    expect(moved.notice).toBeNull()
    // The row leaves its folder: the toast says where it went
    expect(moved.toast.toast?.text).toBe('Moved to Google Drive')
    // Read for its title from a scan during the upload: the moved book wins
    const early = step(asking, {
      _tag: 'BookRead',
      book: book('drive:new'),
    })
    const after = step(early, {
      _tag: 'MovedToDrive',
      state: state(['drive:new']),
      from: 'a',
      to: 'drive:new',
      trashError: null,
      seq: asking.scanSeq,
    })
    expect(after.books).toEqual([{ ...kept, id: 'drive:new' }])
    expect(moved.library?.files.map((file) => file.id)).toEqual(['drive:new'])
    expect(moved.driveBusy).toBe(false)
  })
})

describe('the download of a book of Drive', () => {
  // The library with a book of Drive not read here yet, of 329 MB
  const SIZE = 329_000_000
  const listed = (): Model => {
    const asked = step(modelWith(), { _tag: 'Rescan' })
    const files = state(['drive:big', 'local']).files.map((file) =>
      file.id === 'drive:big' ? { ...file, cached: false, size: SIZE } : file,
    )
    return step(asked, {
      _tag: 'Scanned',
      state: { ...state([]), files },
      seq: asked.scanSeq,
    })
  }
  const downloading = (model: Model) => model.downloads['drive:big']

  it('downloads a book opened first, showing how far it is on its row', () => {
    const opened = step(listed(), { _tag: 'OpenBook', id: 'drive:big' })
    // On a computer it downloads at once, whatever its size
    expect(dialogOf(opened)).toBeNull()
    expect(opened.opening).toEqual({
      _tag: 'Opening',
      id: 'drive:big',
      at: null,
    })
    expect(downloading(opened)).toEqual({
      _tag: 'Downloading',
      received: 0,
      total: SIZE,
    })
    const moved = step(opened, {
      _tag: 'DownloadProgressed',
      id: 'drive:big',
      progress: { received: 123_000_000, total: SIZE },
    })
    expect(downloading(moved)).toEqual({
      _tag: 'Downloading',
      received: 123_000_000,
      total: SIZE,
    })
    const row = booksPanelProps(moved, { draggable: true }, () => undefined)
      .groups?.flatMap((group) => group.books)
      .find((each) => each.id === 'drive:big')
    expect(row?.download).toEqual(downloading(moved))
    // Opened again meanwhile, the same download goes on
    const again = step(moved, { _tag: 'OpenBook', id: 'drive:big' })
    expect(downloading(again)).toEqual(downloading(moved))
  })

  it('opens the book once it is here, and keeps it as read offline', () => {
    const opened = step(listed(), { _tag: 'OpenBook', id: 'drive:big' })
    const [done, cmd] = update({ _tag: 'Downloaded', id: 'drive:big' }, opened)
    expect(done.downloads).toEqual({})
    expect(
      done.library?.files.find((file) => file.id === 'drive:big')?.cached,
    ).toBe(true)
    // Reading it starts
    expect(cmd).not.toEqual(Cmd.none())
    expect(done.opening._tag).toBe('Opening')
    // A progress that comes after the end changes nothing
    expect(
      step(done, {
        _tag: 'DownloadProgressed',
        id: 'drive:big',
        progress: { received: 1, total: SIZE },
      }).downloads,
    ).toEqual({})
  })

  it('leaves a book downloaded for later when another was picked meanwhile', () => {
    const opened = step(listed(), { _tag: 'OpenBook', id: 'drive:big' })
    const other = step(opened, { _tag: 'OpenBook', id: 'local' })
    const [done, cmd] = update({ _tag: 'Downloaded', id: 'drive:big' }, other)
    expect(cmd).toEqual(Cmd.none())
    expect(done.opening).toEqual({ _tag: 'Opening', id: 'local', at: null })
  })

  it('says why a download failed, and tries it again', () => {
    const opened = step(listed(), { _tag: 'OpenBook', id: 'drive:big' })
    const failed = step(opened, {
      _tag: 'DownloadStopped',
      id: 'drive:big',
      error: 'The download stopped (connection lost)',
    })
    expect(downloading(failed)).toEqual({
      _tag: 'Failed',
      error: 'The download stopped (connection lost)',
    })
    // Still the book being opened, so the Reader says why
    expect(failed.opening._tag).toBe('Opening')
    const retried = step(failed, { _tag: 'RetryDownload', id: 'drive:big' })
    expect(downloading(retried)).toEqual({
      _tag: 'Downloading',
      received: 0,
      total: SIZE,
    })
  })

  it('shows the library again once the download is cancelled', () => {
    const opened = step(listed(), { _tag: 'OpenBook', id: 'drive:big' })
    // Asking to cancel waits for the app to stop it
    expect(step(opened, { _tag: 'CancelDownload', id: 'drive:big' })).toBe(
      opened,
    )
    const cancelled = step(opened, {
      _tag: 'DownloadStopped',
      id: 'drive:big',
      error: DOWNLOAD_CANCELLED,
    })
    expect(cancelled.downloads).toEqual({})
    expect(cancelled.opening).toEqual({ _tag: 'None' })
  })

  // The library with A open and read, and the book of Drive not read
  const reading = (): Model => {
    const opened = step(listed(), { _tag: 'OpenBook', id: 'local' })
    return step(opened, {
      _tag: 'BookOpened',
      id: 'local',
      epub: {
        title: 'Local',
        author: null,
        chapters: ['c0.xhtml', 'c1.xhtml'],
        toc: [],
        names: ['c0.xhtml', 'c1.xhtml'],
        mediaTypes: {},
      },
    })
  }

  it('leaves the book being opened alone when another download ends or stops', () => {
    // Downloading on its row, then another book picked
    const other = step(step(listed(), { _tag: 'OpenBook', id: 'drive:big' }), {
      _tag: 'OpenBook',
      id: 'local',
    })
    const cancelled = step(other, {
      _tag: 'DownloadStopped',
      id: 'drive:big',
      error: DOWNLOAD_CANCELLED,
    })
    expect(cancelled.downloads).toEqual({})
    expect(cancelled.opening).toEqual({
      _tag: 'Opening',
      id: 'local',
      at: null,
    })
    const failed = step(other, {
      _tag: 'DownloadStopped',
      id: 'drive:big',
      error: 'The download stopped (connection lost)',
    })
    expect(downloading(failed)?._tag).toBe('Failed')
    expect(failed.opening).toEqual(other.opening)
    // Retry from its row opens it, where it was left
    const retried = step(failed, { _tag: 'RetryDownload', id: 'drive:big' })
    expect(retried.opening).toEqual({
      _tag: 'Opening',
      id: 'drive:big',
      at: null,
    })
    expect(downloading(retried)?._tag).toBe('Downloading')
  })

  it('gives an entry of the history to a download asked for or tried again', () => {
    const open = reading()
    const write = (model: Model, msg: Msg) =>
      urlWriteOf(msg, model, step(model, msg))
    expect(
      write(open, { _tag: 'DownloadBook', id: 'drive:big', at: null }),
    ).toEqual({
      _tag: 'PushUrl',
      left: encodeAppUrl(appUrlOf(open)),
      place: '?book=drive%3Abig&chapter=0',
    })
    const failed = step(
      step(open, { _tag: 'DownloadBook', id: 'drive:big', at: null }),
      { _tag: 'DownloadStopped', id: 'drive:big', error: 'Lost' },
    )
    const back = step(failed, { _tag: 'OpenBook', id: 'local' })
    expect(write(back, { _tag: 'RetryDownload', id: 'drive:big' })?._tag).toBe(
      'PushUrl',
    )
  })

  it('keeps a book being downloaded open through an unrelated failure', () => {
    const opened = step(listed(), { _tag: 'OpenBook', id: 'drive:big' })
    const failed = step(opened, {
      _tag: 'Failed',
      error: 'Could not keep the library',
    })
    expect(failed.opening).toEqual(opened.opening)
    expect(failed.notice).toBe('Could not keep the library')
  })

  it('stops the download of a book removed meanwhile, and shows the library', () => {
    const opened = step(listed(), { _tag: 'OpenBook', id: 'drive:big' })
    const [removed, cmd] = update(
      { _tag: 'RemoveBook', id: 'drive:big' },
      opened,
    )
    expect(removed.downloads).toEqual({})
    expect(removed.opening).toEqual({ _tag: 'None' })
    expect(cmd).not.toEqual(Cmd.none())
    // A book not downloading is removed as before
    const [other] = update({ _tag: 'RemoveBook', id: 'local' }, opened)
    expect(other.opening).toEqual(opened.opening)
    expect(downloading(other)?._tag).toBe('Downloading')
  })

  it('says why a chapter could not be read, and reads it again on Retry', () => {
    const open = reading()
    const failed = step(open, {
      _tag: 'ChapterFailed',
      id: 'local',
      chapter: 0,
      error: 'This book is not in the library',
    })
    expect(openBookOf(failed)?.failed).toBe('This book is not in the library')
    expect(
      readerPanelProps(failed, { draggable: true }, () => undefined).shown,
    ).toMatchObject({ _tag: 'Book', chapter: null, failed: expect.any(String) })
    // A failure of a chapter left meanwhile says nothing
    expect(
      step(open, {
        _tag: 'ChapterFailed',
        id: 'local',
        chapter: 1,
        error: 'gone',
      }),
    ).toBe(open)
    const [retried, cmd] = update({ _tag: 'RetryChapter' }, failed)
    expect(openBookOf(retried)?.failed).toBeNull()
    expect(cmd).not.toEqual(Cmd.none())
    // Read at last
    const loaded = step(retried, {
      _tag: 'ChapterLoaded',
      id: 'local',
      chapter: 0,
      content: { html: '<p>One</p>', base: '' },
      images: [],
    })
    expect(openBookOf(loaded)?.content?.html).toBe('<p>One</p>')
  })

  it('forgets a download that stops after its book was removed', () => {
    const opened = step(listed(), { _tag: 'OpenBook', id: 'drive:big' })
    const removed = step(opened, { _tag: 'RemoveBook', id: 'drive:big' })
    const stopped = step(removed, {
      _tag: 'DownloadStopped',
      id: 'drive:big',
      error: 'This book is not in Google Drive',
    })
    expect(stopped.downloads).toEqual({})
  })

  it('reads a chapter in flight again from the copy of a book moved to Drive', () => {
    // Moved while its chapter is being read from the file that goes away
    const open = reading()
    const moving = step(open, { _tag: 'MoveToDrive', id: 'local' })
    const library = state(['drive:moved'])
    const [moved, cmd] = update(
      {
        _tag: 'MovedToDrive',
        state: library,
        from: 'local',
        to: 'drive:moved',
        trashError: null,
        seq: moving.scanSeq,
      },
      moving,
    )
    expect(openBookOf(moved)?.id).toBe('drive:moved')
    expect(rereadAfterMove(moved, 'drive:moved')?.chapter).toBe(0)
    expect(cmd).not.toEqual(Cmd.none())
    // A chapter already on screen is not read again
    const shown = step(moved, {
      _tag: 'ChapterLoaded',
      id: 'drive:moved',
      chapter: 0,
      content: { html: '<p>One</p>', base: '' },
      images: [],
    })
    expect(rereadAfterMove(shown, 'drive:moved')).toBeNull()
    expect(rereadAfterMove(moved, 'drive:other')).toBeNull()
    // Its copy not kept: Retry downloads it, to open at the same place
    const failed = step(
      step(moved, {
        _tag: 'Scanned',
        state: {
          ...library,
          files: library.files.map((file) => ({
            ...file,
            cached: false,
            size: 10,
          })),
        },
        seq: moved.scanSeq,
      }),
      {
        _tag: 'ChapterFailed',
        id: 'drive:moved',
        chapter: 0,
        error: 'This book of Google Drive is not downloaded yet',
      },
    )
    const retried = step(failed, { _tag: 'RetryChapter' })
    expect(retried.opening).toEqual({
      _tag: 'Opening',
      id: 'drive:moved',
      at: { chapter: 0, target: { _tag: 'Progress', progress: 0 } },
    })
    expect(retried.downloads['drive:moved']?._tag).toBe('Downloading')
  })

  it('leaves the failures of other downloads behind when a book opens', () => {
    const failed = step(step(listed(), { _tag: 'OpenBook', id: 'drive:big' }), {
      _tag: 'DownloadStopped',
      id: 'drive:big',
      error: 'Lost',
    })
    expect(downloading(failed)?._tag).toBe('Failed')
    expect(step(failed, { _tag: 'OpenBook', id: 'local' }).downloads).toEqual(
      {},
    )
  })

  it('tells the progress and the end of a download, a cancel, and a chapter not read', async () => {
    const sent: Msg[] = []
    const run = async (cmd: Cmd<Msg>) => {
      cmd.execute((msg) => {
        sent.push(msg)
      })
      // The promises of the app settle
      await new Promise((settled) => setTimeout(settled, 0))
    }
    const answers: (() => Promise<undefined>)[] = [
      () => Promise.resolve(undefined),
      () => Promise.reject(new Error('The download stopped (lost)')),
      () => Promise.reject(DOWNLOAD_CANCELLED),
    ]
    vi.stubGlobal('books', {
      download: (_id: string, onProgress: (p: DownloadProgress) => void) => {
        onProgress({ received: 1, total: SIZE })
        return (answers.shift() ?? answers[0])?.() ?? Promise.resolve()
      },
      entry: () => Promise.reject(new Error('This book is not in the library')),
    })
    try {
      for (let n = 0; n < 3; n += 1) {
        await run(update({ _tag: 'OpenBook', id: 'drive:big' }, listed())[1])
      }
      expect(sent).toEqual([
        {
          _tag: 'DownloadProgressed',
          id: 'drive:big',
          progress: { received: 1, total: SIZE },
        },
        { _tag: 'Downloaded', id: 'drive:big' },
        {
          _tag: 'DownloadProgressed',
          id: 'drive:big',
          progress: { received: 1, total: SIZE },
        },
        {
          _tag: 'DownloadStopped',
          id: 'drive:big',
          error: 'The download stopped (lost)',
        },
        {
          _tag: 'DownloadProgressed',
          id: 'drive:big',
          progress: { received: 1, total: SIZE },
        },
        { _tag: 'DownloadStopped', id: 'drive:big', error: DOWNLOAD_CANCELLED },
      ])
      sent.length = 0
      await run(update({ _tag: 'NextChapter' }, reading())[1])
      expect(sent).toContainEqual({
        _tag: 'ChapterFailed',
        id: 'local',
        chapter: 1,
        error: 'This book is not in the library',
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('reads a book of Drive kept here with no download', () => {
    const asked = step(modelWith(), { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state(['drive:here']),
      seq: asked.scanSeq,
    })
    expect(
      step(scanned, { _tag: 'OpenBook', id: 'drive:here' }).downloads,
    ).toEqual({})
  })

  it('keeps the images of the chapter on screen only', () => {
    const asked = step(modelWith(), { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state(['a']),
      seq: asked.scanSeq,
    })
    const epub: Epub = {
      title: 'A',
      author: null,
      chapters: ['c0.xhtml', 'c1.xhtml'],
      toc: [],
      names: [],
      mediaTypes: {},
    }
    const open = step(step(scanned, { _tag: 'OpenBook', id: 'a' }), {
      _tag: 'BookOpened',
      id: 'a',
      epub,
    })
    const loaded = (model: Model, chapter: number, images: string[]) =>
      update(
        {
          _tag: 'ChapterLoaded',
          id: 'a',
          chapter,
          content: { html: '', base: '' },
          images,
        },
        model,
      )
    const [first] = loaded(open, 0, ['blob:one'])
    expect(openBookOf(first)?.images).toEqual(['blob:one'])
    const moved = step(first, { _tag: 'NextChapter' })
    // A chapter left before it was read: its images are freed, not kept
    const [stale, freeStale] = loaded(moved, 0, ['blob:late'])
    expect(openBookOf(stale)?.images).toEqual(['blob:one'])
    expect(freeStale).not.toEqual(Cmd.none())
    const [second, freeFirst] = loaded(moved, 1, ['blob:two'])
    expect(openBookOf(second)?.images).toEqual(['blob:two'])
    expect(freeFirst).not.toEqual(Cmd.none())
  })
})

describe('the settings', () => {
  const settings = (model: Model) =>
    step(model, {
      _tag: 'OpenDialog',
      dialog: { _tag: 'Settings', tab: 'profile' },
    })

  it('open on the profile tab, with no profile until an account', () => {
    const model = modelWith()
    const opened = settings(model)
    expect(dialogOf(opened)).toEqual({ _tag: 'Settings', tab: 'profile' })
    expect(opened.profile).toBeNull()
  })

  it('ask the Worker its release until it answers', () => {
    const opened = settings(modelWith())
    expect(opened.workerVersion).toEqual({ _tag: 'Loading' })
    const unreachable = step(opened, {
      _tag: 'WorkerVersionLoaded',
      deployed: null,
    })
    expect(unreachable.workerVersion).toEqual({ _tag: 'Unreachable' })
    // Asked again the next time the settings open
    const again = settings(step(unreachable, { _tag: 'CloseDialog' }))
    expect(again.workerVersion).toEqual({ _tag: 'Loading' })
    const known = step(again, {
      _tag: 'WorkerVersionLoaded',
      deployed: { version: '0.2.0', commit: 'abc1234' },
    })
    expect(known.workerVersion).toEqual({
      _tag: 'Known',
      deployed: { version: '0.2.0', commit: 'abc1234' },
    })
    // Not asked again once known
    const reopened = update(
      { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'library' } },
      step(known, { _tag: 'CloseDialog' }),
    )
    expect(reopened[0].workerVersion).toEqual(known.workerVersion)
  })
})

describe('the pages of a phone', () => {
  const PHONE = { phone: true, reducedMotion: false }
  const DESKTOP_SCREEN = { phone: false, reducedMotion: false }

  const epub = (chapters: number): Epub => ({
    title: 'A',
    author: null,
    chapters: Array.from({ length: chapters }, (_, i) => `c${i}.xhtml`),
    toc: [],
    names: [],
    mediaTypes: {},
  })

  // A step through the wrapper of the URL, which moves the history, and
  // how the history follows it
  const go = (model: Model, msg: Msg): [Model, UrlWrite | null] => [
    updateWrapper(msg, model)[0],
    urlWriteOf(msg, model, update(msg, model)[0]),
  ]
  const goTo = (model: Model, msg: Msg): Model => go(model, msg)[0]

  // The library of a phone, with book a found
  const library = (): Model => {
    const asked = step(
      step(modelWith([book('a')]), {
        _tag: 'Layout',
        msg: { _tag: 'ScreenChanged', screen: PHONE },
      }),
      { _tag: 'Rescan' },
    )
    return step(asked, {
      _tag: 'Scanned',
      state: state(['a']),
      seq: asked.scanSeq,
    })
  }

  // The pages slid in, at rest
  const atRest = (model: Model): Model =>
    model.layout.pages.reduce(
      (each, page) =>
        step(
          step(each, {
            _tag: 'Layout',
            msg: {
              _tag: 'PageMsg',
              name: page.name,
              msg: {
                _tag: 'DrawerMsg',
                msg: {
                  _tag: 'MountFrame',
                  seq:
                    page.overlay.shown._tag === 'Drawer'
                      ? page.overlay.shown.drawer.seq
                      : 0,
                },
              },
            },
          }),
          {
            _tag: 'Layout',
            msg: {
              _tag: 'PageMsg',
              name: page.name,
              msg: { _tag: 'DrawerMsg', msg: { _tag: 'TransitionEnd' } },
            },
          },
        ),
      model,
    )

  // A finger from the left edge of the page on top, to the right
  const swipe = (name: 'toc' | 'content'): Msg[] =>
    [
      {
        _tag: 'PointerDown',
        press: {
          pointerType: 'touch',
          startX: 4,
          startY: 400,
          startedAt: 0,
          startDistance: 0,
          size: 390,
          viewport: 390,
          isNoDragTarget: false,
          scrollerTakesGesture: false,
          scrollerTakesOpening: false,
          isInCrossScroller: false,
          isContentScrolling: false,
        },
      } as const,
      {
        _tag: 'PointerMove',
        x: 300,
        y: 400,
        time: 120,
        hasSelection: false,
      } as const,
      { _tag: 'PointerUp', x: 300, y: 400, time: 120 } as const,
    ].map((msg) => ({
      _tag: 'Layout',
      msg: { _tag: 'PageMsg', name, msg: { _tag: 'DrawerMsg', msg } },
    }))

  // The book open in the reader of a phone, from the library: three
  // entries of the history, the library, the contents and the reader
  const reading = (): Model => {
    const contents = goTo(goTo(library(), { _tag: 'OpenBook', id: 'a' }), {
      _tag: 'BookOpened',
      id: 'a',
      epub: epub(5),
    })
    return atRest(
      goTo(contents, {
        _tag: 'GoTo',
        path: 'c2.xhtml',
        fragment: null,
        via: 'contents',
      }),
    )
  }

  it('shows the download of a share link in the reader, and leaves the link on its way back', () => {
    const url = 'https://example.org/s.epub'
    const naming: Model = { ...library(), sharing: { _tag: 'Naming', url } }
    const [adding, write] = go(naming, {
      _tag: 'SharedLinkRead',
      url,
      id: 'url:s',
    })
    // The reader page, with the link still in the URL
    expect(phonePanelOf(adding.layout, LAYOUT)).toBe('content')
    // Drawn at once, as a start from the URL is, with no slide
    expect(
      adding.layout.pages.map((page) =>
        page.overlay.shown._tag === 'Drawer'
          ? page.overlay.shown.drawer.animate._tag
          : null,
      ),
    ).toEqual(['Visible', 'Visible'])
    expect(write).toBeNull()
    // Back from the reader and the contents while it downloads
    const contents = goTo(atRest(adding), {
      _tag: 'Layout',
      msg: { _tag: 'PhoneBack' },
    })
    const [back, backWrite] = go(atRest(contents), {
      _tag: 'Layout',
      msg: { _tag: 'PhoneBack' },
    })
    // The book closes once the contents slid away: the library then
    // replaces the link, never going back past it
    expect(backWrite).toBeNull()
    expect(urlWriteOf({ _tag: 'NoOp' }, back, atRest(back))).toEqual({
      _tag: 'ReplaceUrl',
      place: '',
    })
  })

  it('slide the contents of a book picked in, then the reader of an entry, each an entry of the history', () => {
    const [contents, opened] = go(library(), { _tag: 'OpenBook', id: 'a' })
    expect(opened).toEqual({
      _tag: 'PushUrl',
      left: '',
      // The contents name no place: back to them keeps the place reached
      place: '?book=a&view=contents',
    })
    expect(slidingPagesOf(contents.layout).map((page) => page.name)).toEqual([
      'toc',
    ])
    const book = goTo(contents, { _tag: 'BookOpened', id: 'a', epub: epub(5) })
    const [reader, picked] = go(book, {
      _tag: 'GoTo',
      path: 'c2.xhtml',
      fragment: null,
      via: 'contents',
    })
    expect(picked).toEqual({
      _tag: 'PushUrl',
      left: '?book=a&view=contents',
      place: '?book=a&chapter=2&view=reader',
    })
    expect(openPagesOf(reader.layout)).toEqual(['toc', 'content'])
    expect(reader.history).toMatchObject({ index: 2, last: 2 })
  })

  it('go back one page on a swipe from the left edge, through the history, keeping the place reached', () => {
    // Read on past the chapter picked
    const further = goTo(reading(), { _tag: 'NextChapter' })
    const [, back] = swipe('content').reduce<[Model, UrlWrite | null]>(
      ([model], msg) => go(model, msg),
      [further, null],
    )
    expect(back).toMatchObject({ _tag: 'BackUrl' })
    // The page under it shows once back lands on its entry
    const swiped = swipe('content').reduce(goTo, further)
    expect(openPagesOf(swiped.layout)).toEqual(['toc'])
    const [landed, write] = go(swiped, {
      _tag: 'UrlChanged',
      index: 1,
      appUrl: decodeAppUrl('?book=a&view=contents'),
    })
    expect(openPagesOf(landed.layout)).toEqual(['toc'])
    expect(write).toEqual({
      _tag: 'ReplaceUrl',
      place: '?book=a&view=contents',
    })
    // The place reached stays, kept and synced as it was
    expect(openBookOf(landed)?.chapter).toBe(3)
    expect(landed.books.find((each) => each.id === 'a')?.position).toEqual(
      further.books.find((each) => each.id === 'a')?.position,
    )
  })

  it('keep the place reached on the entry a back leaves, so forward goes there', () => {
    const scrolled = goTo(reading(), {
      _tag: 'Scrolled',
      progress: 0.6,
      top: 0,
      span: 0.1,
    })
    const [backed, write] = go(scrolled, {
      _tag: 'Layout',
      msg: { _tag: 'PhoneBack' },
    })
    expect(write).toEqual({
      _tag: 'BackUrl',
      left: '?book=a&chapter=2&at=0.6&view=reader',
    })
    expect(backed.history.places[2]).toBe(
      '?book=a&chapter=2&at=0.6&view=reader',
    )
  })

  it('close the book on back before the contents are drawn', () => {
    const opening = goTo(library(), { _tag: 'OpenBook', id: 'a' })
    const backed = goTo(opening, { _tag: 'Layout', msg: { _tag: 'PhoneBack' } })
    expect(backed.opening._tag).toBe('None')
  })

  it('leave the reader where it is when only the motion asked for changes', () => {
    const calm = step(reading(), {
      _tag: 'Layout',
      msg: {
        _tag: 'ScreenChanged',
        screen: { phone: true, reducedMotion: true },
      },
    })
    expect(openBookOf(calm)?.moveSeq).toBe(openBookOf(reading())?.moveSeq)
  })

  it('close the book when a window made wide ends the slide of the contents', () => {
    const contents = atRest(
      goTo(goTo(library(), { _tag: 'OpenBook', id: 'a' }), {
        _tag: 'BookOpened',
        id: 'a',
        epub: epub(5),
      }),
    )
    const sliding = goTo(contents, {
      _tag: 'Layout',
      msg: { _tag: 'PhoneBack' },
    })
    expect(sliding.opening._tag).toBe('Open')
    const [wide, write] = go(sliding, {
      _tag: 'Layout',
      msg: {
        _tag: 'ScreenChanged',
        screen: { phone: false, reducedMotion: false },
      },
    })
    expect(wide.opening._tag).toBe('None')
    // The entry names the library already, never the book
    expect(write).toBeNull()
  })

  it('go back the same way from the back button of a page', () => {
    const [backed, write] = go(reading(), {
      _tag: 'Layout',
      msg: { _tag: 'PhoneBack' },
    })
    expect(write).toMatchObject({ _tag: 'BackUrl' })
    expect(openPagesOf(backed.layout)).toEqual(['toc'])
  })

  it('leave the book once its contents slid away to the library, which is pushed when no entry is before it', () => {
    const contents = atRest(
      step(
        showPlace(library(), decodeAppUrl('?book=a&view=contents'), true)[0],
        { _tag: 'BookOpened', id: 'a', epub: epub(5) },
      ),
    )
    expect(openPagesOf(contents.layout)).toEqual(['toc'])
    expect(canGoBack(contents.history)).toBe(false)
    const [leaving, write] = go(contents, {
      _tag: 'Layout',
      msg: { _tag: 'PhoneBack' },
    })
    expect(write).toEqual({
      _tag: 'PushUrl',
      left: '?book=a&view=contents',
      place: '',
    })
    // The contents show the book while they slide away
    expect(leaving.opening._tag).toBe('Open')
    expect(
      step(leaving, {
        _tag: 'Layout',
        msg: {
          _tag: 'PageMsg',
          name: 'toc',
          msg: { _tag: 'DrawerMsg', msg: { _tag: 'TransitionEnd' } },
        },
      }).opening._tag,
    ).toBe('None')
  })

  it('reach the library from a page restored on start, pushing each page under when this load wrote no entry for it', () => {
    const restored = atRest(
      goTo(
        showPlace(
          library(),
          decodeAppUrl('?book=a&chapter=3&view=reader'),
          true,
        )[0],
        { _tag: 'BookOpened', id: 'a', epub: epub(5) },
      ),
    )
    const [contents, first] = go(restored, {
      _tag: 'Layout',
      msg: { _tag: 'PhoneBack' },
    })
    expect(first).toMatchObject({
      _tag: 'PushUrl',
      place: '?book=a&view=contents',
    })
    // The entry below is the reader now, not the library
    const [library_, second] = go(atRest(contents), {
      _tag: 'Layout',
      msg: { _tag: 'PhoneBack' },
    })
    expect(second).toMatchObject({ _tag: 'PushUrl', place: '' })
    expect(phonePanelOf(library_.layout, LAYOUT)).toBe('books')
  })

  it('push the page under over entries written on a desktop', () => {
    const asked = step(modelWith([book('a')]), { _tag: 'Rescan' })
    const desktop = step(asked, {
      _tag: 'Scanned',
      state: state(['a']),
      seq: asked.scanSeq,
    })
    const read = goTo(
      goTo(goTo(desktop, { _tag: 'OpenBook', id: 'a' }), {
        _tag: 'BookOpened',
        id: 'a',
        epub: epub(5),
      }),
      { _tag: 'GoTo', path: 'c2.xhtml', fragment: null, via: 'contents' },
    )
    const narrow = atRest(
      goTo(read, {
        _tag: 'Layout',
        msg: { _tag: 'ScreenChanged', screen: PHONE },
      }),
    )
    expect(openPagesOf(narrow.layout)).toEqual(['toc', 'content'])
    const [, write] = go(narrow, { _tag: 'Layout', msg: { _tag: 'PhoneBack' } })
    expect(write).toMatchObject({
      _tag: 'PushUrl',
      place: '?book=a&view=contents',
    })
  })

  it('show the library when a book picked cannot be opened', () => {
    const opening = goTo(library(), { _tag: 'OpenBook', id: 'a' })
    const [failed, write] = go(opening, {
      _tag: 'Failed',
      error: 'Not a book',
    })
    // Back to the entry of the library under the contents
    expect(write).toMatchObject({ _tag: 'BackUrl' })
    expect(failed.opening._tag).toBe('None')
    expect(failed.notice).toBe('Not a book')
    expect(phonePanelOf(failed.layout, LAYOUT)).toBe('books')
  })

  it('move the dialog to the surface of the screen, and the reader to the place it reached, across the breakpoint', () => {
    const asked = step(reading(), {
      _tag: 'OpenDialog',
      dialog: { _tag: 'Settings', tab: 'profile' },
    })
    const scrolled = step(asked, {
      _tag: 'Scrolled',
      progress: 0.5,
      top: 0,
      span: 0.1,
    })
    const wide = step(scrolled, {
      _tag: 'Layout',
      msg: { _tag: 'ScreenChanged', screen: DESKTOP_SCREEN },
    })
    expect(surfaceOf(wide.dialog)).toBe('Dialog')
    const open = openBookOf(wide)
    expect(open?.moveTarget).toEqual({ _tag: 'Progress', progress: 0.5 })
    expect(open?.moveSeq).toBe((openBookOf(scrolled)?.moveSeq ?? 0) + 1)
  })

  it('show the library on back to an entry with no book, and close the book once the contents slid away', () => {
    const contents = atRest(
      goTo(goTo(library(), { _tag: 'OpenBook', id: 'a' }), {
        _tag: 'BookOpened',
        id: 'a',
        epub: epub(5),
      }),
    )
    const [landed, write] = go(contents, {
      _tag: 'UrlChanged',
      index: 0,
      appUrl: decodeAppUrl(''),
    })
    expect(write).toEqual({ _tag: 'ReplaceUrl', place: '' })
    expect(phonePanelOf(landed.layout, LAYOUT)).toBe('books')
    // The contents show the book while they slide away
    expect(landed.opening._tag).toBe('Open')
    expect(
      step(landed, {
        _tag: 'Layout',
        msg: {
          _tag: 'PageMsg',
          name: 'toc',
          msg: { _tag: 'DrawerMsg', msg: { _tag: 'TransitionEnd' } },
        },
      }).opening._tag,
    ).toBe('None')
  })

  it('show the reader for a URL of the reading settings of an earlier release', () => {
    const [shown] = showPlace(
      library(),
      decodeAppUrl('?book=a&chapter=1&view=reading'),
      true,
    )
    expect(openPagesOf(shown.layout)).toEqual(['toc', 'content'])
    expect(openFloatingOf(shown.layout)).toEqual([])
  })

  it('bring the reader back on forward', () => {
    const swiped = swipe('content').reduce(step, reading())
    const forward = step(swiped, {
      _tag: 'UrlChanged',
      index: 2,
      appUrl: decodeAppUrl('?book=a&chapter=2&view=reader'),
    })
    expect(openPagesOf(forward.layout)).toEqual(['toc', 'content'])
  })

  it('correct the entry of the reader for a move inside it', () => {
    const [, next] = go(reading(), { _tag: 'NextChapter' })
    expect(next).toEqual({
      _tag: 'ReplaceUrl',
      place: '?book=a&chapter=3&view=reader',
    })
  })

  it('open the reading settings as a sheet over the reader, with no entry of the history', () => {
    const [settings, write] = go(reading(), {
      _tag: 'Layout',
      msg: { _tag: 'ToggleFloating', panel: 'reading' },
    })
    expect(write).toBeNull()
    expect(floatingSurfaceOf(settings.layout, 'reading')).toBe('BottomSheet')
    expect(slidingFloatingOf(settings.layout).length).toBe(1)
    // The reader stays the page on top, under the sheet
    expect(openPagesOf(settings.layout)).toEqual(['toc', 'content'])
    // Closed, it leaves the history as it was
    const [closed, closeWrite] = go(settings, {
      _tag: 'Layout',
      msg: { _tag: 'CloseTopFloating' },
    })
    expect(closeWrite).toBeNull()
    expect(openFloatingOf(closed.layout)).toEqual([])
    // So back from the reader goes to the contents
    const [, backWrite] = go(closed, {
      _tag: 'Layout',
      msg: { _tag: 'PhoneBack' },
    })
    expect(backWrite).toEqual({
      _tag: 'BackUrl',
      left: '?book=a&chapter=2&view=reader',
    })
  })

  it('show the pages of a URL on start at once', () => {
    const [shown] = showPlace(
      library(),
      decodeAppUrl('?book=a&chapter=1&view=reader'),
      true,
    )
    expect(
      shown.layout.pages.map((page) =>
        page.overlay.shown._tag === 'Drawer'
          ? page.overlay.shown.drawer.animate._tag
          : null,
      ),
    ).toEqual(['Visible', 'Visible'])
  })

  it('open the dialogs as sheets from the bottom, which a tap above them or a swipe down closes', () => {
    const asked = step(library(), {
      _tag: 'OpenDialog',
      dialog: { _tag: 'RemoveBook', id: 'a' },
    })
    expect(surfaceOf(asked.dialog)).toBe('BottomSheet')
    expect(dialogOf(asked)).toEqual({ _tag: 'RemoveBook', id: 'a' })
    expect(
      surfaceOf(
        step(library(), {
          _tag: 'OpenDialog',
          dialog: { _tag: 'Settings', tab: 'profile' },
        }).dialog,
      ),
    ).toBe('BottomSheet')
    // The tap above it, which the drawer sends as a dismiss
    const tapped = step(asked, {
      _tag: 'DialogOverlay',
      msg: { _tag: 'DrawerMsg', msg: { _tag: 'Dismiss' } },
    })
    expect(dialogOf(tapped)).toBeNull()
    // A fast swipe down from the sheet at rest
    const mounted = step(asked, {
      _tag: 'DialogOverlay',
      msg: {
        _tag: 'DrawerMsg',
        msg: {
          _tag: 'MountFrame',
          seq:
            asked.dialog.shown._tag === 'Drawer'
              ? asked.dialog.shown.drawer.seq
              : 0,
        },
      },
    })
    const atRestSheet = step(mounted, {
      _tag: 'DialogOverlay',
      msg: { _tag: 'DrawerMsg', msg: { _tag: 'TransitionEnd' } },
    })
    const swiped = (
      [
        {
          _tag: 'PointerDown',
          press: {
            pointerType: 'touch',
            startX: 200,
            startY: 500,
            startedAt: 10_000,
            startDistance: 0,
            size: 400,
            viewport: 844,
            isNoDragTarget: false,
            scrollerTakesGesture: false,
            scrollerTakesOpening: false,
            isInCrossScroller: false,
            isContentScrolling: false,
          },
        },
        {
          _tag: 'PointerMove',
          x: 200,
          y: 800,
          time: 10_100,
          hasSelection: false,
        },
        { _tag: 'PointerUp', x: 200, y: 800, time: 10_110 },
      ] as const
    ).reduce(
      (model, msg): Model =>
        step(model, {
          _tag: 'DialogOverlay',
          msg: { _tag: 'DrawerMsg', msg },
        }),
      atRestSheet,
    )
    expect(dialogOf(swiped)).toBeNull()
    // On a desktop, a dialog
    expect(
      surfaceOf(
        step(modelWith(), {
          _tag: 'OpenDialog',
          dialog: { _tag: 'RemoveBook', id: 'a' },
        }).dialog,
      ),
    ).toBe('Dialog')
    expect(dialogOf(step(asked, { _tag: 'CloseDialog' }))).toBeNull()
  })

  it('hide the bars of the reader on a scroll down, and show them on a scroll up, a tap, or at the top', () => {
    const scroll = (model: Model, top: number): Model =>
      step(model, { _tag: 'Scrolled', progress: top / 1000, top, span: 0.1 })
    const settle = (model: Model): Model =>
      step(model, {
        _tag: 'Bars',
        page: 'content',
        msg: { _tag: 'Settled', seq: model.bars.content.seq },
      })
    const open = reading()
    expect(open.bars.content.phase).toBe('Shown')
    // A small move does not hide them
    expect(scroll(open, 10).bars.content.phase).toBe('Shown')
    const hidden = settle(scroll(scroll(open, 10), 200))
    expect(hidden.bars.content.phase).toBe('Hidden')
    expect(settle(scroll(hidden, 150)).bars.content.phase).toBe('Shown')
    expect(
      settle(
        step(hidden, { _tag: 'Bars', page: 'content', msg: { _tag: 'Show' } }),
      ).bars.content.phase,
    ).toBe('Shown')
    // A move that puts the chapter at its top shows them
    expect(
      step(hidden, {
        _tag: 'Bars',
        page: 'content',
        msg: { _tag: 'Placed', top: 0 },
      }).bars.content.phase,
    ).toBe('Showing')
    // A book opened starts with them shown
    expect(step(hidden, { _tag: 'OpenBook', id: 'a' }).bars.content.phase).toBe(
      'Showing',
    )
  })

  it('keep the bars shown while the search, a dialog, the reading settings or the actions of a row are open', () => {
    const far = (model: Model): Model =>
      [500, 900, 1300].reduce(
        (each, top) =>
          step(each, {
            _tag: 'Scrolled',
            progress: top / 2000,
            top,
            span: 0.1,
          }),
        model,
      )
    const opened: Msg[] = [
      { _tag: 'OpenSearch' },
      { _tag: 'OpenDialog', dialog: { _tag: 'Settings', tab: 'profile' } },
      { _tag: 'Layout', msg: { _tag: 'ToggleFloating', panel: 'reading' } },
      {
        _tag: 'Actions',
        msg: {
          _tag: 'Open',
          internal: {
            _tag: 'Entry',
            book: 'a',
            chapter: 0,
            label: 'One',
            read: false,
          },
        },
      },
    ]
    for (const open of opened) {
      // A scroll under it neither hides them nor slides them again
      expect({
        open: open._tag,
        phase: far(step(reading(), open)).bars.content,
      }).toEqual({
        open: open._tag,
        phase: { ...reading().bars.content, from: 1300 },
      })
    }
    // With nothing open, the same scroll hides them
    expect(far(reading()).bars.content.phase).toBe('Hiding')
  })

  it('show the bars when the reader page slides in, and keep them out of a desktop', () => {
    const hidden = step(reading(), {
      _tag: 'Scrolled',
      progress: 0.5,
      top: 500,
      span: 0.1,
    })
    expect(hidden.bars.content.phase).toBe('Hiding')
    const back = step(hidden, { _tag: 'Layout', msg: { _tag: 'PhoneBack' } })
    const again = step(atRest(back), {
      _tag: 'Layout',
      msg: { _tag: 'ShowOnPhone', panel: 'content' },
    })
    expect(again.bars.content.phase).toBe('Showing')
    // A desktop: its header stays above the chapter, and a scroll leaves
    // the bars of a phone alone; a window made narrow starts with them shown
    const desktop = step(hidden, {
      _tag: 'Layout',
      msg: { _tag: 'ScreenChanged', screen: DESKTOP_SCREEN },
    })
    expect(desktop.bars.content.phase).toBe('Shown')
    const scrolled = step(desktop, {
      _tag: 'Scrolled',
      progress: 0.9,
      top: 900,
      span: 0.1,
    })
    expect(scrolled.bars).toBe(desktop.bars)
  })

  it('show the bars over a reader with no chapter to show: one that failed, or a book being opened', () => {
    const hidden = step(reading(), {
      _tag: 'Scrolled',
      progress: 0.5,
      top: 500,
      span: 0.1,
    })
    expect(hidden.bars.content.phase).toBe('Hiding')
    // Next leaves them as they are until the next chapter shows at its top,
    // which tells them
    const next = step(hidden, { _tag: 'NextChapter' })
    expect(next.bars.content.phase).toBe('Hiding')
    const failed = step(next, {
      _tag: 'ChapterFailed',
      id: 'a',
      chapter: openBookOf(next)?.chapter ?? -1,
      error: 'gone',
    })
    expect(failed.bars.content.phase).toBe('Showing')
    // Another book being opened: picked, or named by the URL (back or
    // forward, a search result), which goes through no `OpenBook`
    expect(step(hidden, { _tag: 'OpenBook', id: 'b' }).bars.content.phase).toBe(
      'Showing',
    )
    const asked = step(hidden, { _tag: 'Rescan' })
    const two = step(asked, {
      _tag: 'Scanned',
      state: state(['a', 'b']),
      seq: asked.scanSeq,
    })
    expect(two.bars.content.phase).toBe('Hiding')
    expect(
      step(two, {
        _tag: 'UrlChanged',
        index: null,
        appUrl: decodeAppUrl('?book=b&chapter=0&view=reader'),
      }).bars.content.phase,
    ).toBe('Showing')
  })

  it('hide the bars of the library and of the contents as they scroll, each page its own', () => {
    const settled = (model: Model, page: 'books' | 'toc'): Model =>
      step(model, {
        _tag: 'Bars',
        page,
        msg: { _tag: 'Settled', seq: model.bars[page].seq },
      })
    const scrollBooks = (model: Model, top: number): Model =>
      step(model, {
        _tag: 'Bars',
        page: 'books',
        msg: { _tag: 'Scrolled', top },
      })
    // The library: a scroll down hides its bars, up or a tap shows them,
    // and the top of the list shows them
    const books = settled(scrollBooks(library(), 200), 'books')
    expect(books.bars.books.phase).toBe('Hidden')
    expect(books.bars.toc.phase).toBe('Shown')
    expect(books.bars.content.phase).toBe('Shown')
    expect(settled(scrollBooks(books, 150), 'books').bars.books.phase).toBe(
      'Shown',
    )
    expect(scrollBooks(books, 0).bars.books.phase).toBe('Showing')
    expect(
      step(books, { _tag: 'Bars', page: 'books', msg: { _tag: 'Show' } }).bars
        .books.phase,
    ).toBe('Showing')
    // The contents of a book picked: a scroll of them hides their bars
    // alone, with the scroll kept as it was
    const contents = atRest(
      goTo(goTo(library(), { _tag: 'OpenBook', id: 'a' }), {
        _tag: 'BookOpened',
        id: 'a',
        epub: epub(5),
      }),
    )
    expect(phonePanelOf(contents.layout, LAYOUT)).toBe('toc')
    const scrolled = settled(
      step(contents, {
        _tag: 'ContentsScrolled',
        id: 'a',
        progress: 0.5,
        top: 300,
      }),
      'toc',
    )
    expect(scrolled.bars.toc.phase).toBe('Hidden')
    expect(scrolled.bars.content.phase).toBe('Shown')
    expect(
      scrolled.books.find((each) => each.id === 'a')?.contentsScroll,
    ).toMatchObject({ progress: 0.5 })
    // The restore of the contents is no scroll: their bars stay shown
    expect(
      step(contents, {
        _tag: 'Bars',
        page: 'toc',
        msg: { _tag: 'Placed', top: 300 },
      }).bars.toc.phase,
    ).toBe('Shown')
    // The reader slid in over them shows its own bars, and back on the
    // contents, theirs show again
    const reader = goTo(scrolled, {
      _tag: 'GoTo',
      path: 'c1.xhtml',
      fragment: null,
      via: 'contents',
    })
    expect(phonePanelOf(reader.layout, LAYOUT)).toBe('content')
    expect(reader.bars.toc.phase).toBe('Hidden')
    const back = goTo(reader, { _tag: 'Layout', msg: { _tag: 'PhoneBack' } })
    expect(back.bars.toc.phase).toBe('Showing')
  })

  it('show the bars of the page on top when a dialog or the actions of a row open over it', () => {
    const scrollBooks = (model: Model): Model =>
      step(model, {
        _tag: 'Bars',
        page: 'books',
        msg: { _tag: 'Scrolled', top: 300 },
      })
    const hidden = scrollBooks(library())
    expect(hidden.bars.books.phase).toBe('Hiding')
    const opened: Msg[] = [
      { _tag: 'OpenSearch' },
      { _tag: 'OpenDialog', dialog: { _tag: 'RemoveBook', id: 'a' } },
      {
        _tag: 'Actions',
        msg: {
          _tag: 'Open',
          internal: {
            _tag: 'Book',
            id: 'a',
            title: 'A',
            inDrive: false,
            movable: false,
            url: null,
            note: null,
          },
        },
      },
    ]
    for (const open of opened) {
      const over = step(hidden, open)
      expect({ open: open._tag, phase: over.bars.books.phase }).toEqual({
        open: open._tag,
        phase: 'Showing',
      })
      // And a scroll under it does not hide them again
      expect(scrollBooks(over).bars.books.phase).toBe('Showing')
    }
  })

  it('leave the bars of the library alone on a desktop', () => {
    expect(
      step(modelWith(), {
        _tag: 'Bars',
        page: 'books',
        msg: { _tag: 'Scrolled', top: 300 },
      }).bars.books.phase,
    ).toBe('Shown')
  })

  it('slide the bars at once when the system asks for less motion', () => {
    const still = step(reading(), {
      _tag: 'Layout',
      msg: {
        _tag: 'ScreenChanged',
        screen: { phone: true, reducedMotion: true },
      },
    })
    const hidden = step(still, {
      _tag: 'Scrolled',
      progress: 0.5,
      top: 500,
      span: 0.1,
    })
    expect(hidden.bars.content.phase).toBe('Hidden')
    expect(
      step(hidden, { _tag: 'Bars', page: 'content', msg: { _tag: 'Show' } })
        .bars.content.phase,
    ).toBe('Shown')
  })
})

describe('where the reader left off', () => {
  const handle = { draggable: true, title: 'Drag' }
  const dispatch = () => undefined
  // Two parts, each with two chapters, as the contents of a book name them
  const entry = (label: string, path: string | null, children = []) => ({
    label,
    runs: [{ text: label, bold: false, italic: false }],
    path,
    fragment: null,
    children,
  })
  const epub: Epub = {
    title: 'A',
    author: null,
    chapters: ['c0.xhtml', 'c1.xhtml', 'c2.xhtml', 'c3.xhtml'],
    toc: [
      {
        ...entry('One', null),
        children: [entry('1', 'c0.xhtml'), entry('2', 'c1.xhtml')],
      },
      {
        ...entry('Two', null),
        children: [entry('3', 'c2.xhtml'), entry('4', 'c3.xhtml')],
      },
    ],
    names: [],
    mediaTypes: {},
  }
  const at = (id: string, chapter: number, progress: number, when: number) => ({
    ...book(id),
    position: { chapter, progress, at: when },
  })
  const phone = (model: Model): Model =>
    step(model, {
      _tag: 'Layout',
      msg: {
        _tag: 'ScreenChanged',
        screen: { phone: true, reducedMotion: false },
      },
    })
  const scanned = (model: Model, files: string[]): Model => {
    const asked = step(model, { _tag: 'Rescan' })
    return step(asked, {
      _tag: 'Scanned',
      state: state(files),
      seq: asked.scanSeq,
    })
  }
  // The window started with nothing in its URL, on what was left open
  const started = (model: Model, last: Parameters<typeof startUrlOf>[1]) =>
    showPlace(model, startUrlOf(decodeAppUrl(''), last), true)[0]
  const placeOf = (model: Model) => encodeAppUrl(appUrlOf(model))

  it('opens the book left open at its place on start, after the first scan', () => {
    const start = started(modelWith([at('a', 2, 0.4, 5), book('b')]), {
      book: 'a',
      page: null,
    })
    expect(start.opening).toEqual({ _tag: 'Wanted', id: 'a', at: null })
    const opening = scanned(start, ['a', 'b'])
    const open = step(opening, { _tag: 'BookOpened', id: 'a', epub })
    expect(openBookOf(open)?.chapter).toBe(2)
    expect(openBookOf(open)?.target).toEqual({
      _tag: 'Progress',
      progress: 0.4,
    })
    expect(placeOf(open)).toBe('?book=a&chapter=2&at=0.4')
    // Opening it there is no move: the place keeps the time it was reached
    expect(open.books.find((each) => each.id === 'a')?.position.at).toBe(5)
  })

  it('opens the pages of a phone left open', () => {
    const library = phone(modelWith([at('a', 1, 0.5, 5)]))
    const contents = scanned(
      started(library, { book: 'a', page: 'contents' }),
      ['a'],
    )
    expect(phonePanelOf(contents.layout, LAYOUT)).toBe('toc')
    const reader = step(
      scanned(started(library, { book: 'a', page: 'reader' }), ['a']),
      { _tag: 'BookOpened', id: 'a', epub },
    )
    expect(phonePanelOf(reader.layout, LAYOUT)).toBe('content')
    expect(openPagesOf(reader.layout)).toEqual(['toc', 'content'])
    expect(openBookOf(reader)?.chapter).toBe(1)
  })

  it('opens the library when the library was left, the book is gone, or the URL names a place', () => {
    const model = modelWith([at('a', 1, 0.5, 5)])
    expect(started(model, null).opening._tag).toBe('None')
    expect(
      scanned(started(model, { book: 'a', page: null }), ['b']).opening._tag,
    ).toBe('None')
    // A reload keeps the place of its URL
    expect(
      startUrlOf(decodeAppUrl('?book=b&chapter=3'), { book: 'a', page: null }),
    ).toEqual(decodeAppUrl('?book=b&chapter=3'))
  })

  // The store of the app, in memory
  const storedIn = (entries: Record<string, string> = {}) => {
    const kept = new Map(Object.entries(entries))
    const read = vi
      .spyOn(STORE, 'read')
      .mockImplementation((key) => kept.get(key) ?? null)
    const written = vi
      .spyOn(STORE, 'write')
      .mockImplementation((key, value) => {
        kept.set(key, JSON.stringify(value))
      })
    return {
      kept,
      written,
      restore: () => {
        read.mockRestore()
        written.mockRestore()
      },
    }
  }

  it('keeps the book and the page of each place written to the URL', async () => {
    const store = storedIn()
    // The pages of a phone wait for a paint as they slide (the drawer):
    // their timers run here, never after the test, with no DOM left
    vi.useFakeTimers()
    const run = async (cmd: Cmd<Msg>) => {
      cmd.execute(() => undefined)
      await vi.runAllTimersAsync()
    }
    try {
      const library = phone(scanned(modelWith([book('a')]), ['a']))
      const [picked, cmd] = updateWrapper(
        { _tag: 'OpenBook', id: 'a' },
        library,
      )
      await run(cmd)
      expect(loadLastOpen(STORE)).toEqual({ book: 'a', page: 'contents' })
      // A place in the same book and page writes nothing more
      const open = step(picked, { _tag: 'BookOpened', id: 'a', epub })
      store.written.mockClear()
      await run(
        updateWrapper(
          { _tag: 'UrlChanged', appUrl: appUrlOf(open), index: 1 },
          open,
        )[1],
      )
      expect(store.written).not.toHaveBeenCalled()
      // Back to the library: back writes no place itself, its landing does
      store.written.mockClear()
      const [back, backCmd] = updateWrapper(
        { _tag: 'Layout', msg: { _tag: 'PhoneBack' } },
        open,
      )
      await run(backCmd)
      expect(store.written).not.toHaveBeenCalled()
      await run(
        updateWrapper(
          { _tag: 'UrlChanged', appUrl: decodeAppUrl(''), index: 0 },
          back,
        )[1],
      )
      expect(loadLastOpen(STORE)).toBeNull()
    } finally {
      vi.useRealTimers()
      store.restore()
    }
  })

  it('opens the window on the book and the page kept, when its URL names none', () => {
    const store = storedIn({
      'last-open:v1': JSON.stringify({ book: 'a', page: null }),
    })
    try {
      window.history.replaceState(null, '', '/')
      expect(initWrapper()[0].opening).toEqual({
        _tag: 'Wanted',
        id: 'a',
        at: null,
      })
      // A reload follows its URL
      window.history.replaceState(null, '', '/?book=b&chapter=1')
      expect(initWrapper()[0].opening).toMatchObject({
        _tag: 'Wanted',
        id: 'b',
      })
    } finally {
      window.history.replaceState(null, '', '/')
      store.restore()
    }
  })

  it('marks the book read last in the Books panel, the place reached on another device too', () => {
    const library = scanned(
      modelWith([at('a', 1, 0.5, 5), at('b', 0, 0.2, 9), book('c')]),
      ['a', 'b', 'c'],
    )
    const marked = (model: Model) =>
      booksPanelProps(model, handle, dispatch)
        .groups?.flatMap((group) => group.books)
        .filter((row) => row.lastRead)
        .map((row) => row.id)
    expect(marked(library)).toEqual(['b'])
    // Read further in a since, here or on another device of the key
    const synced = {
      ...library,
      books: library.books.map((each) =>
        each.id === 'a'
          ? { ...each, position: { chapter: 2, progress: 0, at: 12 } }
          : each,
      ),
    }
    expect(marked(synced)).toEqual(['a'])
    // None before any place was reached
    expect(marked(scanned(modelWith([book('c')]), ['c']))).toEqual([])
    // A book gone from the library marks none of the others
    expect(marked(scanned(synced, ['b', 'c']))).toEqual(['b'])
  })

  it('marks the entry that holds the place, and goes on at the place when it is picked', () => {
    const library = phone(scanned(modelWith([at('a', 2, 0.6, 5)]), ['a']))
    const open = step(step(library, { _tag: 'OpenBook', id: 'a' }), {
      _tag: 'BookOpened',
      id: 'a',
      epub,
    })
    const labels = (model: Model) =>
      (tocPanelProps(model, handle, dispatch).contents?.nodes ?? []).flatMap(
        (node) =>
          node.children
            .filter((child) => child.item.lastRead)
            .map((child) => child.item.label),
      )
    expect(labels(open)).toEqual(['3'])
    // The reader page shows the place, and the chapter is not read by it
    const [going, cmd] = update({ _tag: 'ContinueReading' }, open)
    expect(phonePanelOf(going.layout, LAYOUT)).toBe('content')
    expect(openBookOf(going)?.moveTarget).toEqual({
      _tag: 'Progress',
      progress: 0.6,
    })
    expect(going.books.find((each) => each.id === 'a')?.read).toEqual([])
    expect(cmd).not.toEqual(Cmd.none())
    // A move of the user: an entry of the history
    expect(urlWriteOf({ _tag: 'ContinueReading' }, open, going)?._tag).toBe(
      'PushUrl',
    )
  })

  describe('the button that shows the current entry', () => {
    // A cover first, which the contents do not name
    const covered: Epub = {
      ...epub,
      chapters: ['cover.xhtml', ...epub.chapters],
    }
    const opened = (kept: ReturnType<typeof book>, shown: Epub): Model =>
      step(
        step(scanned(modelWith([kept]), [kept.id]), {
          _tag: 'OpenBook',
          id: kept.id,
        }),
        { _tag: 'BookOpened', id: kept.id, epub: shown },
      )
    const jumpOf = (model: Model) =>
      tocPanelProps(model, handle, dispatch).contents

    it('goes to the first entry of the chapter on screen', () => {
      const open = opened(at('a', 3, 0.2, 5), epub)
      expect(jumpOf(open)?.target).toEqual([1, 1])
      expect(jumpOf(open)?.jump).toBeNull()
      const pressed = step(open, { _tag: 'ShowCurrentEntry' })
      expect(pressed.contentsJump).toEqual({ book: 'a', seq: 1 })
      expect(jumpOf(pressed)?.jump).toBe(1)
      // Each press is one more scroll
      expect(
        step(pressed, { _tag: 'ShowCurrentEntry' }).contentsJump?.seq,
      ).toBe(2)
    })

    it('falls back to the Last read entry when no entry is on screen', () => {
      // The second file of the second chapter, which the contents skip:
      // no entry is current, and the place belongs to the entry before it
      const split: Epub = {
        ...epub,
        chapters: ['c0.xhtml', 'c1.xhtml', 'c1b.xhtml', 'c2.xhtml', 'c3.xhtml'],
      }
      const open = opened(at('a', 2, 0.2, 5), split)
      expect(openBookOf(open)?.chapter).toBe(2)
      expect(jumpOf(open)?.target).toEqual([0, 1])
      expect(step(open, { _tag: 'ShowCurrentEntry' }).contentsJump?.seq).toBe(1)
    })

    it('is disabled with neither, and a press changes nothing', () => {
      // On the cover of a book the reader has not moved in
      const open = opened(book('a'), covered)
      expect(openBookOf(open)?.chapter).toBe(0)
      expect(jumpOf(open)?.target).toBeNull()
      expect(step(open, { _tag: 'ShowCurrentEntry' })).toBe(open)
      // And with no book open
      const library = scanned(modelWith([book('a')]), ['a'])
      expect(step(library, { _tag: 'ShowCurrentEntry' })).toBe(library)
    })

    it('shows the bars of the contents on a phone', () => {
      const open = phone(opened(at('a', 3, 0.2, 5), epub))
      const hidden: Model = {
        ...open,
        bars: { ...open.bars, toc: { phase: 'Hidden', from: 300, seq: 1 } },
      }
      expect(step(hidden, { _tag: 'ShowCurrentEntry' }).bars.toc.phase).toBe(
        'Showing',
      )
    })

    it('belongs to the book it was pressed in', () => {
      const pressed = step(opened(at('a', 3, 0.2, 5), epub), {
        _tag: 'ShowCurrentEntry',
      })
      const other = step(
        step(scanned(pressed, ['a', 'b']), { _tag: 'OpenBook', id: 'b' }),
        { _tag: 'BookOpened', id: 'b', epub },
      )
      expect(jumpOf(other)?.book).toBe('b')
      expect(jumpOf(other)?.jump).toBeNull()
    })
  })

  it('keeps the scroll of the contents of each book once it stops', () => {
    const open = step(
      step(scanned(modelWith([book('a')]), ['a']), {
        _tag: 'OpenBook',
        id: 'a',
      }),
      { _tag: 'BookOpened', id: 'a', epub },
    )
    const scrolled = step(
      step(open, { _tag: 'ContentsScrolled', id: 'a', progress: 0.3, top: 0 }),
      { _tag: 'ContentsScrolled', id: 'a', progress: 0.7, top: 0 },
    )
    expect(
      scrolled.books.find((each) => each.id === 'a')?.contentsScroll.progress,
    ).toBe(0.7)
    expect(tocPanelProps(scrolled, handle, dispatch).contents?.scroll).toBe(0.7)
    // Kept once the last scroll is due, not before
    expect(update({ _tag: 'ContentsScrollDue', seq: 1 }, scrolled)[1]).toEqual(
      Cmd.none(),
    )
    expect(
      update(
        { _tag: 'ContentsScrollDue', seq: scrolled.contentsSeq },
        scrolled,
      )[1],
    ).not.toEqual(Cmd.none())
    // A book not kept here has nothing to keep
    expect(
      step(open, {
        _tag: 'ContentsScrolled',
        id: 'gone',
        progress: 0.5,
        top: 0,
      }),
    ).toBe(open)
  })
})

describe('the books added from a URL', () => {
  const URL_ID = 'url:0123456789abcdef'
  const ADDRESS = 'https://example.org/a.epub'
  const ref = { id: URL_ID, url: ADDRESS, size: 10 }
  const webState = (cached: boolean): LibraryState => ({
    ...state(['local']),
    files: [
      ...state(['local']).files,
      {
        id: URL_ID,
        fileName: 'a.epub',
        folder: '',
        subfolder: '',
        modifiedAt: 0,
        source: 'web',
        cached,
        imported: false,
        size: 10,
      },
    ],
  })
  const typed = (url: string, model: Model = modelWith()): Model =>
    step(step(model, { _tag: 'OpenAddFromUrl' }), {
      _tag: 'AddFromUrlChanged',
      url,
    })
  const adding = (model: Model) => {
    const dialog = dialogOf(model)
    return dialog?._tag === 'AddFromUrl' ? dialog.adding : null
  }
  const rowOf = (model: Model) =>
    booksPanelProps(model, { draggable: true }, () => undefined)
      .groups?.flatMap((group) => group.books)
      .find((each) => each.id === URL_ID)
  // Added: the app answers the book, then the library once the window
  // gave it back with its list
  const added = (): Model => {
    const kept = step(step(typed(ADDRESS), { _tag: 'AddFromUrlSubmitted' }), {
      _tag: 'AddedFromUrl',
      url: ADDRESS,
      book: ref,
      at: 100,
    })
    return step(kept, {
      _tag: 'Scanned',
      state: webState(true),
      seq: kept.scanSeq,
    })
  }

  it('says whether a book added from a URL is new or in the library already', () => {
    expect(added().toast.toast).toMatchObject({
      text: 'Book added',
      tone: 'Done',
    })
    const again = step(
      step(step(added(), { _tag: 'OpenAddFromUrl' }), {
        _tag: 'AddFromUrlChanged',
        url: ADDRESS,
      }),
      { _tag: 'AddFromUrlSubmitted' },
    )
    expect(
      step(again, { _tag: 'AddedFromUrl', url: ADDRESS, book: ref, at: 200 })
        .toast.toast,
    ).toMatchObject({
      text: 'This book is in your library already',
      tone: 'Info',
    })
  })

  it('refuses an address that is not https, or of this device, at once', () => {
    for (const refused of [
      'http://example.org/a.epub',
      'https://192.168.1.2/a.epub',
    ]) {
      const submitted = step(typed(refused), { _tag: 'AddFromUrlSubmitted' })
      // Never sent to the app
      expect(adding(submitted)?._tag).toBe('Failed')
    }
    // Typing again clears the refusal
    expect(adding(typed('https://'))).toEqual({ _tag: 'Typing' })
  })

  it('asks the app for a book, and tells why the app refused it', async () => {
    const [submitted, cmd] = update(
      { _tag: 'AddFromUrlSubmitted' },
      typed(ADDRESS),
    )
    expect(adding(submitted)).toEqual({ _tag: 'Adding', url: ADDRESS })
    vi.stubGlobal('books', {
      addFromUrl: () =>
        Promise.reject(new Error('This address does not give an EPUB book')),
    })
    try {
      const sent = await messagesOf(cmd)
      const failedMsg = sent.find((msg) => msg._tag === 'AddFromUrlFailed')
      expect(failedMsg).toEqual({
        _tag: 'AddFromUrlFailed',
        url: ADDRESS,
        error: 'This address does not give an EPUB book',
      })
      const failed = step(submitted, failedMsg as Msg)
      expect(adding(failed)).toEqual({
        _tag: 'Failed',
        error: 'This address does not give an EPUB book',
      })
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('adds the book to the From the web group, kept to sync', () => {
    const model = added()
    expect(dialogOf(model)).toBeNull()
    expect(model.web.books[URL_ID]).toEqual({
      url: ADDRESS,
      addedAt: 100,
      size: 10,
      link: { dead: false, at: 100 },
    })
    const groups = booksPanelProps(
      model,
      { draggable: true },
      () => undefined,
    ).groups
    expect(groups?.map((group) => group.name)).toEqual([
      'Books',
      'From the web',
    ])
    expect(rowOf(model)?.place).toEqual({
      _tag: 'Web',
      cached: true,
      size: 10,
      url: ADDRESS,
      dead: false,
      copied: null,
    })
    // Its copy is here: it is read for its title at once, as the book of
    // the folder found with it
    expect(model.readingTitles).toBe(2)
  })

  it('shows a dead link on the row, and a working one again', () => {
    const listed = step(added(), {
      _tag: 'Scanned',
      state: webState(false),
      seq: added().scanSeq,
    })
    const opened = step(listed, { _tag: 'OpenBook', id: URL_ID })
    expect(opened.downloads[URL_ID]?._tag).toBe('Downloading')
    const dead = step(opened, {
      _tag: 'DownloadStopped',
      id: URL_ID,
      error: `${DEAD_LINK} (the server answered 404)`,
    })
    expect(dead.web.books[URL_ID]?.link.dead).toBe(true)
    const row = rowOf(dead)
    expect(row === undefined ? null : bookDetailOf(row)).toEqual({
      _tag: 'DeadLink',
      cached: false,
    })
    // A failure that is not of the link (offline) leaves it as it was
    const offline = step(opened, {
      _tag: 'DownloadStopped',
      id: URL_ID,
      error: 'Cannot reach example.org',
    })
    expect(offline.web.books[URL_ID]?.link.dead).toBe(false)
    // Retried once the link works again
    const retried = step(dead, { _tag: 'RetryDownload', id: URL_ID })
    const done = step(retried, { _tag: 'Downloaded', id: URL_ID })
    expect(done.web.books[URL_ID]?.link.dead).toBe(false)
  })

  it('removes the book from every device of the key, nothing on the web', () => {
    const model = added()
    const removed = step(model, { _tag: 'RemoveBook', id: URL_ID })
    expect(removed.web.removed[URL_ID]).toBeGreaterThan(0)
    expect(rowOf(removed)).toBeUndefined()
  })

  it('takes the books of the web another device added', () => {
    const there = snapshotOf(
      [],
      undefined,
      null,
      undefined,
      undefined,
      withWebBook(EMPTY_WEB, ref, 50),
    )
    const model = step(
      modelWith([], {
        _tag: 'KeyOn',
        key: KEY,
        showKey: false,
        copied: false,
        status: { _tag: 'Syncing', again: false },
        replacing: false,
        joining: false,
        leaving: { _tag: 'None' },
      }),
      {
        _tag: 'SyncPulled',
        pulled: { snapshot: there, version: 3 },
        at: 1000,
      },
    )
    expect(webBooksOf(model.web)).toEqual([ref])
  })
})

describe('the books of the web given to the app', () => {
  const ID = 'url:0123456789abcdef'
  const OTHER = 'url:fedcba9876543210'
  const ref = { id: ID, url: 'https://example.org/a.epub', size: 10 }
  const other = { id: OTHER, url: 'https://example.org/b.epub', size: 20 }
  const keyOn: SyncModel = {
    _tag: 'KeyOn',
    key: KEY,
    showKey: false,
    copied: false,
    status: { _tag: 'Syncing', again: false },
    replacing: false,
    joining: false,
    leaving: { _tag: 'None' },
  }
  // The lists the commands of a step give the app
  const listsOf = async (cmd: Cmd<Msg>): Promise<unknown[]> => {
    const lists: unknown[] = []
    vi.stubGlobal('books', {
      useWebBooks: (books: unknown, adding: unknown) => {
        lists.push([books, adding])
        return Promise.resolve()
      },
      library: () => Promise.resolve(state([])),
      restoreLibrary: () => Promise.resolve(state([])),
    })
    try {
      await messagesOf(cmd)
    } finally {
      vi.unstubAllGlobals()
    }
    return lists
  }
  const box = (web: WebLibrary): Snapshot =>
    snapshotOf([], undefined, null, undefined, undefined, web)
  const pulledWith = (model: Model, there: Snapshot, replacing = false) =>
    update(
      {
        _tag: 'SyncPulled',
        pulled: { snapshot: there, version: 3 },
        at: 1000,
      },
      { ...model, sync: { ...keyOn, replacing } },
    )
  const here = withWebBook(withWebBook(EMPTY_WEB, ref, 10), other, 10)

  it('lists what another device removed, and sends nothing when nothing changed', async () => {
    const model = modelWith([], keyOn, NO_DRIVE, null, here)
    const removed = withoutWebBook(here, OTHER, 50)
    const [taken, cmd] = pulledWith(model, box(removed))
    expect(webBooksOf(taken.web)).toEqual([ref])
    expect(await listsOf(cmd)).toEqual([[[ref], []]])
    // The box as this device has it: no list
    const [, same] = pulledWith(model, box(here))
    expect(await listsOf(same)).toEqual([])
  })

  it('asks the library again when a book added was listed already', () => {
    const model = modelWith([], undefined, NO_DRIVE, null, here)
    const [added, cmd] = update(
      { _tag: 'AddedFromUrl', url: ref.url, book: ref, at: 100 },
      model,
    )
    // Its copy is here now: the next scan shows it downloaded
    expect(added.scanSeq).toBe(model.scanSeq + 1)
    expect(cmd).not.toEqual(Cmd.none())
  })

  it('removes a book through the list it gives, never through the Trash', async () => {
    const model = modelWith([], undefined, NO_DRIVE, null, here)
    const [removed, cmd] = update({ _tag: 'RemoveBook', id: OTHER }, model)
    expect(webBooksOf(removed.web)).toEqual([ref])
    const calls: unknown[] = []
    vi.stubGlobal('books', {
      useWebBooks: (books: unknown, adding: unknown) => {
        calls.push(['useWebBooks', books, adding])
        return Promise.resolve()
      },
      library: () => Promise.resolve(state([])),
      trash: (id: string) => {
        calls.push(['trash', id])
        return Promise.resolve(state([]))
      },
    })
    try {
      await messagesOf(cmd)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(calls).toEqual([['useWebBooks', [ref], []]])
  })

  it('takes the books of the box alone with a join with Replace', async () => {
    const model = modelWith([], keyOn, NO_DRIVE, null, here)
    const [taken, cmd] = pulledWith(
      model,
      box(withWebBook(EMPTY_WEB, other, 5)),
      true,
    )
    expect(webBooksOf(taken.web)).toEqual([other])
    expect(await listsOf(cmd)).toEqual([[[other], []]])
  })

  it('takes the books of a backup file, with Merge or Replace', async () => {
    const file = backupOf(
      modelWith(
        [],
        undefined,
        NO_DRIVE,
        null,
        withWebBook(EMPTY_WEB, other, 5),
      ),
      1,
    )
    const model = modelWith(
      [],
      undefined,
      NO_DRIVE,
      null,
      withWebBook(EMPTY_WEB, ref, 10),
    )
    const [merged, mergeCmd] = restoreBackup(model, file, false)
    expect(webBooksOf(merged.web)).toEqual([ref, other])
    expect(await listsOf(mergeCmd)).toEqual([[[ref, other], []]])
    const [replaced] = restoreBackup(model, file, true)
    expect(webBooksOf(replaced.web)).toEqual([other])
    // Told by a toast, which says which it was
    expect(merged.toast.toast?.text).toBe(
      'Backup imported: merged with what was here',
    )
    expect(replaced.toast.toast?.text).toBe(
      'Backup imported: it replaced what was here',
    )
    expect(replaced.notice).toBeNull()
  })

  it('gives the app the addresses being added, until each answers', async () => {
    const model = modelWith([], undefined, NO_DRIVE, null, here)
    const typed = step(step(model, { _tag: 'OpenAddFromUrl' }), {
      _tag: 'AddFromUrlChanged',
      url: 'https://example.org/c.epub',
    })
    const [adding, addCmd] = update({ _tag: 'AddFromUrlSubmitted' }, typed)
    expect(adding.addingUrls).toEqual(['https://example.org/c.epub'])
    // The app keeps its copy while it is added: its list says so
    const lists: unknown[] = []
    vi.stubGlobal('books', {
      useWebBooks: (books: unknown, urls: unknown) => {
        lists.push([books, urls])
        return Promise.resolve()
      },
      library: () => Promise.resolve(state([])),
      addFromUrl: () => new Promise(() => undefined),
    })
    try {
      await messagesOf(addCmd)
    } finally {
      vi.unstubAllGlobals()
    }
    expect(lists).toEqual([[[ref, other], ['https://example.org/c.epub']]])
    // Added: a book of the list, no longer being added
    const third = {
      id: 'url:1111111111111111',
      url: 'https://example.org/c.epub',
      size: 1,
    }
    const [added, addedCmd] = update(
      {
        _tag: 'AddedFromUrl',
        url: third.url,
        book: third,
        at: 100,
      },
      adding,
    )
    expect(added.addingUrls).toEqual([])
    expect(await listsOf(addedCmd)).toEqual([[[ref, third, other], []]])
    // Refused: no longer being added either
    const failed = step(adding, {
      _tag: 'AddFromUrlFailed',
      url: third.url,
      error: 'Gone',
    })
    expect(failed.addingUrls).toEqual([])
  })

  it('leaves a newer dialog alone when an earlier add answers', () => {
    const open = (model: Model) => step(model, { _tag: 'OpenAddFromUrl' })
    const submit = (model: Model, url: string) =>
      step(step(model, { _tag: 'AddFromUrlChanged', url }), {
        _tag: 'AddFromUrlSubmitted',
      })
    // A sent, its dialog closed, then B sent in a new one
    const first = submit(open(modelWith()), ref.url)
    const second = submit(open(step(first, { _tag: 'CloseDialog' })), other.url)
    const failed = step(second, {
      _tag: 'AddFromUrlFailed',
      url: ref.url,
      error: 'Gone',
    })
    const dialog = dialogOf(failed)
    expect(dialog?._tag === 'AddFromUrl' && dialog.adding).toEqual({
      _tag: 'Adding',
      url: other.url,
    })
    expect(failed.notice).toContain('Gone')
    const added = step(second, {
      _tag: 'AddedFromUrl',
      url: ref.url,
      book: ref,
      at: 100,
    })
    expect(dialogOf(added)?._tag).toBe('AddFromUrl')
    expect(webBooksOf(added.web)).toEqual([ref])
  })
})

describe('a share link of a book of the web', () => {
  const ADDRESS = 'https://example.org/a.epub'
  const LINK = `?url=${encodeURIComponent(ADDRESS)}`
  const ref = { id: 'url:0123456789abcdef', url: ADDRESS, size: 10 }
  const webState: LibraryState = {
    ...state([]),
    files: [
      {
        id: ref.id,
        fileName: 'a.epub',
        folder: '',
        subfolder: '',
        modifiedAt: 0,
        source: 'web',
        cached: true,
        imported: false,
        size: 10,
      },
    ],
  }
  // The window opened on the link, and the place it writes to its URL
  const opened = (search: string) => {
    window.history.replaceState(null, '', `/${search}`)
    try {
      const model = initWrapper()[0]
      return { model, url: placeTextOf(model) }
    } finally {
      window.history.replaceState(null, '', '/')
    }
  }
  // The link being taken, its id not worked out yet
  const naming = (model: Model): Model => ({
    ...model,
    sharing: { _tag: 'Naming', url: ADDRESS },
  })
  // The id of the book of the link worked out
  const read = (model: Model) =>
    step(model, { _tag: 'SharedLinkRead', url: ADDRESS, id: ref.id })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('works out the id of its book, its URL kept meanwhile', async () => {
    const { model, url } = opened(LINK)
    expect(model.sharing).toEqual({ _tag: 'Naming', url: ADDRESS })
    expect(url).toBe(LINK)
    const sent = await messagesOf(startShare(modelWith(), ADDRESS)[1])
    expect(sent).toContainEqual({
      _tag: 'SharedLinkRead',
      url: ADDRESS,
      id: await bookIdOf(ADDRESS),
    })
  })

  it('refuses a link Add from URL refuses, with its reason, adding nothing', () => {
    for (const refused of [
      'http://example.org/a.epub',
      'https://192.168.1.2/a.epub',
      'not an address',
    ]) {
      const { model, url } = opened(`?url=${encodeURIComponent(refused)}`)
      expect(model.sharing).toBeNull()
      expect(model.notice).toMatch(/^Could not add the shared book \(/)
      expect(model.addingUrls).toEqual([])
      expect(webBooksOf(model.web)).toEqual([])
      // The library, the link gone from the history
      expect(model.opening).toEqual({ _tag: 'None' })
      expect(url).toBe('')
    }
  })

  it('opens a book of the library where it was left, with no second copy', () => {
    const kept = {
      ...modelWith([
        { ...book(ref.id), position: { chapter: 2, progress: 0.5, at: 1 } },
      ]),
      web: withWebBook(EMPTY_WEB, ref, 1),
    }
    const shown = read(naming(kept))
    expect(shown.sharing).toBeNull()
    expect(shown.addingUrls).toEqual([])
    // At the place kept, once the library is scanned
    expect(shown.opening).toEqual({ _tag: 'Wanted', id: ref.id, at: null })
    expect(appUrlOf(shown).book).toEqual({
      id: ref.id,
      at: { chapter: 2, target: { _tag: 'Progress', progress: 0.5 } },
    })
    // Its place replaces the link in the history
    expect(
      urlWriteOf(
        { _tag: 'SharedLinkRead', url: ADDRESS, id: ref.id },
        naming(kept),
        shown,
      ),
    ).toEqual({
      _tag: 'ReplaceUrl',
      place: `?book=${encodeURIComponent(ref.id)}&chapter=2&at=0.5`,
    })
  })

  it('downloads a new book with its progress, adds it, and opens it at its start', async () => {
    const asked: string[] = []
    vi.stubGlobal('books', {
      addFromUrl: (url: string, onProgress: (p: DownloadProgress) => void) => {
        asked.push(url)
        onProgress({ received: 4, total: 10 })
        return Promise.resolve(ref)
      },
      useWebBooks: () => Promise.resolve(),
      library: () => Promise.resolve(webState),
    })
    const start = naming(modelWith())
    const [adding, cmd] = update(
      { _tag: 'SharedLinkRead', url: ADDRESS, id: ref.id },
      start,
    )
    // Kept by the app while it is added, its download shown in the Reader
    expect(adding.sharing).toEqual({
      _tag: 'Adding',
      url: ADDRESS,
      id: ref.id,
    })
    expect(adding.addingUrls).toEqual([ADDRESS])
    expect(adding.opening).toEqual({
      _tag: 'Opening',
      id: ref.id,
      at: { chapter: 0, target: { _tag: 'Top' } },
    })
    // The link stays in the URL while it is taken
    expect(urlWriteOf({ _tag: 'NoOp' }, start, adding)).toBeNull()
    const sent = await messagesOf(cmd)
    expect(asked).toEqual([ADDRESS])
    // The book opens on screen: no toast says it was added
    expect(
      sent.filter((msg) => msg._tag === 'AddedFromUrl').reduce(step, adding)
        .toast.toast,
    ).toBeNull()
    const progressed = sent
      .filter((msg) => msg._tag === 'DownloadProgressed')
      .reduce(step, adding)
    const reader = readerPanelProps(
      progressed,
      { draggable: true },
      () => undefined,
    ).shown
    expect(reader).toEqual({
      _tag: 'Opening',
      download: {
        id: ref.id,
        title: 'a',
        from: 'web',
        download: { _tag: 'Downloading', received: 4, total: 10 },
      },
    })
    const added = sent.find((msg) => msg._tag === 'AddedFromUrl')
    expect(added).toBeDefined()
    const done = step(progressed, added as Msg)
    expect(done.sharing).toBeNull()
    expect(done.addingUrls).toEqual([])
    expect(webBooksOf(done.web)).toEqual([ref])
    expect(done.downloads).toEqual({})
    // Its place replaces the link, never as an entry of its own
    expect(urlWriteOf(added as Msg, progressed, done)).toEqual({
      _tag: 'ReplaceUrl',
      place: `?book=${encodeURIComponent(ref.id)}&chapter=0`,
    })
    // Opened at its start once the library holds it
    expect(done.opening).toEqual({
      _tag: 'Wanted',
      id: ref.id,
      at: { chapter: 0, target: { _tag: 'Top' } },
    })
    const scanned = step(done, {
      _tag: 'Scanned',
      state: webState,
      seq: done.scanSeq,
    })
    expect(scanned.opening).toMatchObject({ _tag: 'Opening', id: ref.id })
  })

  it('gives the URL to another book opened while it downloads, and still adds it', () => {
    const library = step(naming(modelWith([book('a')])), {
      _tag: 'Scanned',
      state: state(['a']),
      seq: 0,
    })
    const adding = read(library)
    const moved = step(adding, { _tag: 'OpenBook', id: 'a' })
    // The link leaves the history, replaced by the book opened
    expect(placeTextOf(moved)).toBe('?book=a&chapter=0')
    expect(urlWriteOf({ _tag: 'OpenBook', id: 'a' }, adding, moved)).toEqual({
      _tag: 'ReplaceUrl',
      place: '?book=a&chapter=0',
    })
    const added = step(moved, {
      _tag: 'AddedFromUrl',
      url: ADDRESS,
      book: ref,
      at: 100,
    })
    expect(webBooksOf(added.web)).toEqual([ref])
    expect(added.sharing).toBeNull()
    expect(added.opening).toMatchObject({ _tag: 'Opening', id: 'a' })
  })

  it('adds nothing for a book the app refuses, and tells why', () => {
    const adding = read(naming(modelWith()))
    const failed = step(adding, {
      _tag: 'AddFromUrlFailed',
      url: ADDRESS,
      error: 'This address does not give an EPUB book',
    })
    expect(failed.sharing).toBeNull()
    expect(failed.notice).toBe(
      `Could not add the shared book of ${ADDRESS} (This address does not give an EPUB book)`,
    )
    expect(failed.addingUrls).toEqual([])
    expect(failed.downloads).toEqual({})
    expect(webBooksOf(failed.web)).toEqual([])
    expect(failed.opening).toEqual({ _tag: 'None' })
    expect(urlWriteOf({ _tag: 'NoOp' }, adding, failed)).toEqual({
      _tag: 'ReplaceUrl',
      place: '',
    })
  })

  it('leaves the book opened meanwhile open when the add fails', () => {
    const library = step(naming(modelWith([book('a')])), {
      _tag: 'Scanned',
      state: state(['a']),
      seq: 0,
    })
    const moved = step(read(library), { _tag: 'OpenBook', id: 'a' })
    for (const error of [
      'This address does not give an EPUB book',
      DOWNLOAD_CANCELLED,
    ]) {
      const failed = step(moved, {
        _tag: 'AddFromUrlFailed',
        url: ADDRESS,
        error,
      })
      expect(failed.opening).toMatchObject({ _tag: 'Opening', id: 'a' })
      expect(failed.sharing).toBeNull()
      expect(failed.addingUrls).toEqual([])
      expect(failed.downloads[ref.id]).toBeUndefined()
      expect(webBooksOf(failed.web)).toEqual([])
      expect(failed.notice === null).toBe(error === DOWNLOAD_CANCELLED)
    }
  })

  it('adds nothing when the id of its book cannot be worked out', () => {
    const failed = step(naming(modelWith()), {
      _tag: 'AddFromUrlFailed',
      url: ADDRESS,
      error: 'No digest here',
    })
    expect(failed.sharing).toBeNull()
    expect(failed.notice).toBe(
      `Could not add the shared book of ${ADDRESS} (No digest here)`,
    )
    expect(failed.downloads).toEqual({})
    expect(failed.opening).toEqual({ _tag: 'None' })
    expect(placeTextOf(failed)).toBe('')
  })

  it('drops the id of a link it no longer takes', () => {
    const naming: Model = {
      ...modelWith(),
      sharing: { _tag: 'Naming', url: 'https://example.org/b.epub' },
    }
    expect(read(naming)).toBe(naming)
    expect(read(modelWith())).toEqual(modelWith())
  })

  it('gives the Reader the URL of a book of the web open, for its share button', () => {
    const open = (web: WebLibrary): Model => ({
      ...modelWith([book(ref.id)]),
      web,
      opening: {
        _tag: 'Open',
        book: {
          id: ref.id,
          epub: {
            title: 'A',
            author: null,
            chapters: ['c0.xhtml'],
            toc: [],
            names: [],
            mediaTypes: {},
          },
          images: [],
          chapter: 0,
          content: null,
          failed: null,
          target: { _tag: 'Top' },
          moveTarget: { _tag: 'Top' },
          moveSeq: 0,
          screen: null,
        },
      },
    })
    const urlShown = (model: Model) => {
      const shown = readerPanelProps(
        model,
        { draggable: true },
        () => undefined,
      ).shown
      return shown._tag === 'Book' ? shown.book.url : 'none'
    }
    expect(urlShown(open(withWebBook(EMPTY_WEB, ref, 1)))).toBe(ADDRESS)
    expect(urlShown(open(EMPTY_WEB))).toBeNull()
  })

  it('adds nothing and tells nothing once its download is cancelled', () => {
    const adding = read(naming(modelWith()))
    const cancelled = step(adding, {
      _tag: 'AddFromUrlFailed',
      url: ADDRESS,
      error: DOWNLOAD_CANCELLED,
    })
    expect(cancelled.notice).toBeNull()
    expect(cancelled.opening).toEqual({ _tag: 'None' })
    expect(webBooksOf(cancelled.web)).toEqual([])
  })

  it('copies the link of the web release of a book of the web', async () => {
    const copied: string[] = []
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: {
        writeText: (text: string) => {
          copied.push(text)
          return Promise.resolve()
        },
      },
    })
    await messagesOf(
      update({ _tag: 'CopyShareLink', url: ADDRESS }, modelWith())[1],
    )
    expect(copied).toEqual([
      `https://reader.rinn7e.com/ebook/?url=${encodeURIComponent(ADDRESS)}`,
    ])
    // A link the window takes back
    expect(sharedUrlOf(new URL(copied[0] ?? '').search)).toBe(ADDRESS)
  })

  // The clipboard answers each write with `answer`
  const clipboardAnswering = (answer: () => Promise<void>) =>
    vi.stubGlobal('navigator', {
      ...navigator,
      clipboard: { writeText: answer },
    })

  it('answers a copy of a share link with a toast', async () => {
    clipboardAnswering(() => Promise.resolve())
    const done: Msg = {
      _tag: 'Toast',
      msg: showToast(
        'Share link copied',
        'Done',
        copiedAbout('ShareLink', ADDRESS),
      ),
    }
    expect(
      await messagesOf(
        update({ _tag: 'CopyShareLink', url: ADDRESS }, modelWith())[1],
      ),
    ).toEqual([done])
    // Its toast marks the share link copied, so its buttons show a check
    const shown = step(modelWith(), done)
    expect(shown.toast.toast?.text).toBe('Share link copied')
    expect(copiedLinkOf(shown.toast, ADDRESS)).toBe('ShareLink')
  })

  it('says why a copy failed, with no check', async () => {
    clipboardAnswering(() =>
      Promise.reject(new Error('Write permission denied')),
    )
    const [answer] = await messagesOf(
      update({ _tag: 'CopyShareLink', url: ADDRESS }, modelWith())[1],
    )
    expect(answer).toEqual({
      _tag: 'Toast',
      msg: showToast(
        'Could not copy the share link (Write permission denied)',
        'Failed',
        copiedAbout('ShareLink', ADDRESS),
      ),
    })
    const shown = answer === undefined ? modelWith() : step(modelWith(), answer)
    expect(shown.toast.toast?.tone).toBe('Failed')
    expect(copiedLinkOf(shown.toast, ADDRESS)).toBeNull()
    // Nothing goes to the notice: the toast tells it
    expect(shown.notice).toBeNull()
  })

  it('answers a copy of the link of a book with its own toast', async () => {
    clipboardAnswering(() => Promise.resolve())
    expect(
      await messagesOf(
        update({ _tag: 'CopyBookUrl', url: ADDRESS }, modelWith())[1],
      ),
    ).toEqual([
      {
        _tag: 'Toast',
        msg: showToast('Link copied', 'Done', copiedAbout('Link', ADDRESS)),
      },
    ])
  })
})

describe('bookmarks', () => {
  const epub: Epub = {
    title: 'A',
    author: null,
    chapters: ['c0.xhtml', 'c1.xhtml', 'c2.xhtml'],
    toc: [
      {
        label: 'One',
        runs: [{ text: 'One', bold: false, italic: false }],
        path: 'c0.xhtml',
        fragment: null,
        children: [],
      },
      {
        label: 'Two',
        runs: [{ text: 'Two', bold: false, italic: false }],
        path: 'c1.xhtml',
        fragment: null,
        children: [],
      },
    ],
    names: [],
    mediaTypes: {},
  }
  const SYNC: SyncModel = {
    _tag: 'KeyOn',
    key: KEY,
    showKey: false,
    copied: false,
    status: { _tag: 'Idle' },
    replacing: false,
    joining: false,
    leaving: { _tag: 'None' },
  }
  // A book of Drive open on its second chapter, measured on screen: its
  // top 40% down, a screen showing a tenth of the chapter
  const reading = (sync?: SyncModel): Model => {
    const kept = book('drive:a')
    const asked = step(modelWith([kept], sync), { _tag: 'Rescan' })
    const scanned = step(asked, {
      _tag: 'Scanned',
      state: state([kept.id]),
      seq: asked.scanSeq,
    })
    const open = step(step(scanned, { _tag: 'OpenBook', id: kept.id }), {
      _tag: 'BookOpened',
      id: kept.id,
      epub,
    })
    const moved = loaded(
      step(open, {
        _tag: 'ShowChapter',
        chapter: 1,
        target: { _tag: 'Top' },
      }),
      1,
    )
    return step(moved, { _tag: 'Scrolled', progress: 0.4, top: 400, span: 0.1 })
  }
  const loaded = (model: Model, chapter: number): Model =>
    step(model, {
      _tag: 'ChapterLoaded',
      id: 'drive:a',
      chapter,
      content: {
        html: '<p>It was a dark and stormy night.</p>',
        base: `https://book.invalid/c${chapter}.xhtml`,
      },
      images: [],
    })
  const made = (
    model: Model,
    id = 'b1',
    place = { progress: 0.4, words: 'It was a dark and stormy night' },
  ): Model =>
    step(model, {
      _tag: 'BookmarkMade',
      book: 'drive:a',
      id,
      chapter: 1,
      place,
    })
  const marksOf = (model: Model) =>
    shownBookmarks(
      model.books.find((each) => each.id === 'drive:a')?.bookmarks ??
        NO_BOOKMARKS,
    )
  const reader = (model: Model) => {
    const shown = readerPanelProps(model, handle, dispatch).shown
    return shown._tag === 'Book' ? shown.book.bookmark : null
  }
  const handle = { draggable: true, title: 'Drag' }
  const dispatch = () => undefined

  it('reads the words on screen to make one, and its button turns it off again', async () => {
    const model = reading(SYNC)
    expect(reader(model)).toBe('Absent')
    // The words at the top of the chapter on screen
    const area = document.createElement('div')
    area.setAttribute(CHAPTER_AREA, '')
    area.innerHTML =
      '<div class="article-content"><p>It was a dark and stormy night.</p></div>'
    document.body.append(area)
    // jsdom lays out nothing: each word is 10 to 20 px down
    Object.defineProperty(Range.prototype, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(0, 10, 10, 10),
    })
    try {
      const [asked, cmd] = update({ _tag: 'ToggleBookmark' }, model)
      // Nothing yet: the words come from the screen
      expect(marksOf(asked)).toEqual([])
      const [sent] = await messagesOf(cmd)
      // The progress that puts the first word at the top: the room of the
      // chapter is none in jsdom
      expect(sent).toMatchObject({
        _tag: 'BookmarkMade',
        book: 'drive:a',
        chapter: 1,
        place: { progress: 0, words: 'It was a dark and stormy night.' },
      })
    } finally {
      Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
      area.remove()
    }
    const marked = made(model)
    expect(marksOf(marked)).toEqual([
      {
        id: 'b1',
        bookmark: expect.objectContaining({
          chapter: 1,
          progress: 0.4,
          words: 'It was a dark and stormy night',
          name: null,
        }),
      },
    ])
    expect(reader(marked)).toBe('Present')
    // Kept, and synced soon for a book of Drive
    expect(marked.syncSeq).toBe(model.syncSeq + 1)
    // A scroll of more than a screen leaves it behind
    const further = step(marked, {
      _tag: 'Scrolled',
      progress: 0.6,
      top: 600,
      span: 0.1,
    })
    expect(reader(further)).toBe('Absent')
    // Back on its place, the button takes it away, its removal kept
    const removed = step(marked, { _tag: 'ToggleBookmark' })
    expect(marksOf(removed)).toEqual([])
    expect(
      Object.keys(
        removed.books.find((each) => each.id === 'drive:a')?.bookmarks
          .removed ?? {},
      ),
    ).toEqual(['b1'])
  })

  it('is disabled until the chapter is measured, and makes none from an empty screen', () => {
    const model = reading()
    const fresh = loaded(step(model, { _tag: 'NextChapter' }), 2)
    expect(reader(fresh)).toBe('Unavailable')
    expect(update({ _tag: 'ToggleBookmark' }, fresh)[1]).toEqual(Cmd.none())
    expect(
      marksOf(
        step(model, {
          _tag: 'BookmarkMade',
          book: 'drive:a',
          id: 'b1',
          chapter: 1,
          place: null,
        }),
      ),
    ).toEqual([])
    // Measured with no scroll, as when it shows
    expect(
      reader(step(fresh, { _tag: 'Measured', progress: 0, span: 0.3 })),
    ).toBe('Absent')
  })

  it('makes no second bookmark at one place, and says why it makes none with no text on screen', () => {
    const once = made(reading())
    expect(made(once, 'b2')).toBe(once)
    expect(
      made(once, 'b2', { progress: 0.4, words: 'Other words' }).books,
    ).toBe(once.books)
    const none = step(reading(), {
      _tag: 'BookmarkMade',
      book: 'drive:a',
      id: 'b1',
      chapter: 1,
      place: null,
    })
    expect(marksOf(none)).toEqual([])
    expect(none.toast.toast).toMatchObject({
      text: 'No text on screen to keep a bookmark at',
      tone: 'Failed',
    })
  })

  it('shows the bookmark gone to as the one on screen, though a bigger text moved its progress', () => {
    const model = step(made(reading()), {
      _tag: 'ShowChapter',
      chapter: 2,
      target: { _tag: 'Top' },
    })
    const gone = step(model, { _tag: 'GoToBookmark', id: 'b1' })
    // The chapter lands on its words, far from the progress kept
    const landed = step(
      step(gone, {
        _tag: 'ChapterLoaded',
        id: 'drive:a',
        chapter: 1,
        content: {
          html: '<p>Text.</p>',
          base: 'https://book.invalid/c1.xhtml',
        },
        images: [],
      }),
      { _tag: 'Placed', progress: 0.7, top: 700, span: 0.1 },
    )
    expect(reader(landed)).toBe('Present')
    // Pressed there, it goes, and is not made again
    expect(marksOf(step(landed, { _tag: 'ToggleBookmark' }))).toEqual([])
    // Until the reader scrolls away
    expect(
      reader(
        step(landed, { _tag: 'Scrolled', progress: 0.9, top: 900, span: 0.1 }),
      ),
    ).toBe('Absent')
  })

  it('lists them in reading order beside the contents, with the entry of their chapter', () => {
    const inFirst = step(made(reading()), {
      _tag: 'ShowChapter',
      chapter: 0,
      target: { _tag: 'Top' },
    })
    const steps = [
      {
        _tag: 'BookmarkMade',
        book: 'drive:a',
        id: 'b0',
        chapter: 0,
        place: { progress: 0.9, words: 'Earlier' },
      },
      { _tag: 'ShowChapter', chapter: 1, target: { _tag: 'Top' } },
      { _tag: 'Scrolled', progress: 0.4, top: 400, span: 0.1 },
    ] satisfies Msg[]
    const model = steps.reduce(step, inFirst)
    expect(model.tocTab).toBe('contents')
    const tabbed = step(model, { _tag: 'ShowTocTab', tab: 'bookmarks' })
    const props = tocPanelProps(tabbed, handle, dispatch)
    expect(props.tab).toBe('bookmarks')
    expect(props.contents?.bookmarks).toEqual([
      {
        id: 'b0',
        title: 'Earlier',
        named: false,
        entry: 'One',
        percent: 90,
        current: false,
      },
      {
        id: 'b1',
        title: 'It was a dark and stormy night',
        named: false,
        entry: 'Two',
        percent: 40,
        current: true,
      },
    ])
  })

  it('goes to one as a move of the user, to its words whatever the text size', () => {
    const model = step(made(reading()), {
      _tag: 'ShowChapter',
      chapter: 2,
      target: { _tag: 'Top' },
    })
    const [gone] = update({ _tag: 'GoToBookmark', id: 'b1' }, model)
    expect(openBookOf(gone)?.chapter).toBe(1)
    expect(openBookOf(gone)?.moveTarget).toEqual({
      _tag: 'Text',
      progress: 0.4,
      words: 'It was a dark and stormy night',
    })
    expect(gone.books[0]?.position).toMatchObject({ chapter: 1, progress: 0.4 })
    expect(
      urlWriteOf({ _tag: 'GoToBookmark', id: 'b1' }, model, gone)?._tag,
    ).toBe('PushUrl')
    // One that is gone goes nowhere
    expect(step(model, { _tag: 'GoToBookmark', id: 'none' })).toBe(model)
  })

  it('renames one in a dialog, an empty name showing its words again', () => {
    const model = made(reading(SYNC))
    const asked = step(model, { _tag: 'RenameBookmark', id: 'b1' })
    expect(dialogOf(asked)).toEqual({
      _tag: 'RenameBookmark',
      book: 'drive:a',
      id: 'b1',
      name: '',
    })
    const typed = step(asked, {
      _tag: 'BookmarkNameChanged',
      name: '  The storm ',
    })
    const renamed = step(typed, { _tag: 'BookmarkRenamed' })
    expect(dialogOf(renamed)).toBeNull()
    expect(marksOf(renamed)[0]?.bookmark.name).toBe('The storm')
    expect(renamed.syncSeq).toBe(typed.syncSeq + 1)
    const cleared = step(
      step(step(renamed, { _tag: 'RenameBookmark', id: 'b1' }), {
        _tag: 'BookmarkNameChanged',
        name: '',
      }),
      { _tag: 'BookmarkRenamed' },
    )
    expect(marksOf(cleared)[0]?.bookmark.name).toBeNull()
  })

  it('removes one from its row, or from the drawer of its actions while its book is open', () => {
    const model = made(made(reading()), 'b2', {
      progress: 0.8,
      words: 'Later on',
    })
    expect(marksOf(step(model, { _tag: 'RemoveBookmark', id: 'b1' }))).toEqual(
      marksOf(model).filter(({ id }) => id !== 'b1'),
    )
    const row = {
      _tag: 'Bookmark',
      book: 'drive:a',
      id: 'b2',
      title: 'B',
    } as const
    const open = step(model, {
      _tag: 'Actions',
      msg: { _tag: 'Open', internal: row },
    })
    const actions = rowActionsOf(row)
    expect(actions.map((action) => action.label)).toEqual([
      'Rename',
      'Remove bookmark',
    ])
    const picked = (index: number) =>
      step(open, {
        _tag: 'Actions',
        msg: {
          _tag: 'ContentMsg',
          key: actionsKey(row),
          msg: actions[index]?.msg ?? { _tag: 'CopyBookUrl', url: '' },
        },
      })
    expect(marksOf(picked(1)).map(({ id }) => id)).toEqual(['b1'])
    expect(dialogOf(picked(0))).toMatchObject({
      _tag: 'RenameBookmark',
      id: 'b2',
    })
  })
})
