/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Epub, type TocEntry } from './epub/epub'
import { type OpenBook, type Target } from './type'

// A reference to the chapter on screen, to paste to an AI agent that can
// read the files of this computer (Copy reference): the book, the chapter,
// the file of the book and the file of the chapter inside it, and how to
// read that chapter. An EPUB is a zip, read with `unzip -p`; a book Apple
// Books keeps as a folder is read where it is. The path of the book comes
// from the app (`book_path`), only for this

// The place a reference is copied for: the book and its chapter
export const referenceKey = (book: Pick<OpenBook, 'id' | 'chapter'>): string =>
  `${book.id}:${book.chapter}`

// The label of the first entry of the table of contents that opens a
// chapter, or none
const entryOf = (toc: TocEntry[], path: string): string | null => {
  for (const entry of toc) {
    if (entry.path === path) {
      return entry.label
    }
    const inside = entryOf(entry.children, path)
    if (inside !== null) {
      return inside
    }
  }
  return null
}

// A path quoted for a POSIX shell
const quoted = (text: string): string => `'${text.replaceAll("'", "'\\''")}'`

export const referenceText = ({
  epub,
  chapter,
  target,
  path,
  isFolder,
}: {
  epub: Epub
  chapter: number
  target: Target
  // The book on this computer: an EPUB file, or a folder of one
  path: string
  isFolder: boolean
}): string => {
  const inside = epub.chapters[chapter] ?? ''
  const label = entryOf(epub.toc, inside)
  const fragment = target._tag === 'Fragment' ? `#${target.id}` : ''
  const progress =
    (target._tag === 'Progress' || target._tag === 'Text') &&
    target.progress > 0
      ? `, about ${Math.round(target.progress * 100)}% down`
      : ''
  const by = epub.author === null ? '' : ` by ${epub.author}`
  return [
    `Book: ${epub.title}${by}`,
    `Chapter ${chapter + 1} of ${epub.chapters.length}${label === null ? '' : `: ${label}`}${progress}`,
    `Book file: ${path}${isFolder ? ' (an EPUB kept as a folder)' : ' (an EPUB, a zip)'}`,
    `Chapter file in the book: ${inside}${fragment}`,
    `Read it with: ${isFolder ? `cat ${quoted(`${path}/${inside}`)}` : `unzip -p ${quoted(path)} ${quoted(inside)}`}`,
  ].join('\n')
}
