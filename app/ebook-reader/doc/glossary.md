# Glossary of the ebook reader

The names of the parts of the ebook reader. The parts both apps share (the layout, the overlays, the reading settings, sync) are in [`doc/glossary.md`](../../../doc/glossary.md).

## The app

| Term        | Shown as | In the code                 | What it is                                              |
| ----------- | -------- | --------------------------- | ------------------------------------------------------- |
| Desktop app |          | `src-tauri`, `cfg(desktop)` | The ebook reader on macOS (Windows and Linux build too) |
| iPhone app  |          | `ON_PHONE`, `cfg(mobile)`   | The ebook reader on an iPhone                           |
| Web release |          | `ON_WEB`, `--mode web`      | The ebook reader in a browser, at `/ebook/`             |

## Panels

| Term                                | Shown as          | In the code | What it is                                                          |
| ----------------------------------- | ----------------- | ----------- | ------------------------------------------------------------------- |
| Books panel                         | Books             | `books`     | The library of the ebook reader, grouped by where each book is kept |
| Table of contents panel (TOC panel) | Table of contents | `toc`       | The contents of the open book, with its Contents and Bookmarks tabs |
| Reader panel                        | Reader            | `content`   | The chapter being read                                              |

## Overlays

| Term        | Shown as | In the code | What it is                      |
| ----------- | -------- | ----------- | ------------------------------- |
| Library tab | Library  | `library`   | Local Library and Cloud Library |

## Reading

| Term              | Shown as                                                                                       | In the code                                                  | What it is                                                                                                                                                                                               |
| ----------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Swipe mode        | Swipe                                                                                          | `mode` `swipe`, `PagedChapterMemo`                           | The chapter in pages, turned like a book; the default                                                                                                                                                    |
| Scroll mode       | Scroll                                                                                         | `mode` `scroll`, `ChapterMemo`                               | The chapter as one long scroll                                                                                                                                                                           |
| Page (Swipe mode) |                                                                                                | `Pagination`, `pages` of `OpenBook`                          | One screen of a chapter in Swipe mode                                                                                                                                                                    |
| Page turn         |                                                                                                | `TurnPage`                                                   | Moving to the next or previous page, by a swipe, a tap or click on a side, a key or the wheel                                                                                                            |
| Side              |                                                                                                | `sidesOf`, `sideAt`                                          | The margin beside the text column; a click there turns the page, and a mouse over it shows an arrow                                                                                                      |
| Page number       | `Page 123 of 456 · 3 pages left in chapter`, `3 pages left in chapter`, `Last page of chapter` | the footer of `paged.tsx`, `bookPageText`, `chapterLeftText` | The footer under the text column in Swipe mode: the page of the whole book once its chapters are counted, else only the pages left in the chapter                                                        |
| Big book          |                                                                                                | `BIG_BOOK_CHAPTERS`, `isBigBook`                             | A book of more than 200 chapters (an archive of articles): its pages are never counted, so its page number says only the pages left in the chapter                                                       |
| Way on            | Previous, Next                                                                                 | `chapterNavView`, `chapterNameOf`                            | The Previous and Next buttons at the end of a chapter in Scroll mode, each with the name of its chapter as the Table of contents panel names it, the place in the book between them                      |
| Chapter           |                                                                                                | `chapter`, the spine                                         | One file of the book, read in order                                                                                                                                                                      |
| Entry             |                                                                                                | `TocNode`, `TocItem`                                         | A row of the Contents tab; several entries may share one chapter                                                                                                                                         |
| Heading           |                                                                                                |                                                              | An entry with entries under it                                                                                                                                                                           |
| Added entry       | Untitled section, when it has no label                                                         | `added` of `TocEntry`, `fillContents`, `sectionLabelOf`      | A muted entry the app adds for a chapter the contents of the book skip, labelled by its first heading, else its first line when it reads as a title, else its title unless that is the title of the book |
| Place             |                                                                                                | `Position`                                                   | Where the reader is in a book: its chapter and the progress in it, synced                                                                                                                                |
| Last read         | Last read                                                                                      | `lastReadOf`, `lastReadEntryOf`                              | The book read last on the Books panel, and the entry of the place in the Contents tab                                                                                                                    |
| Read, not read    | the dot                                                                                        | `read`, `MarkChapter`, `MarkBook`                            | Whether a chapter counts as read; the dot marks what is not                                                                                                                                              |
| Contents tab      | Contents                                                                                       | `tocTab` `contents`                                          | The entries of the book                                                                                                                                                                                  |
| Bookmarks tab     | Bookmarks                                                                                      | `tocTab` `bookmarks`                                         | The bookmarks of the book, in Swipe mode and in Scroll mode                                                                                                                                              |
| Bookmark          |                                                                                                | `src/renderer/bookmark.ts`                                   | A place marked by its words: a page in Swipe mode, the first line at the top in Scroll mode                                                                                                              |
| Ribbon            |                                                                                                |                                                              | The bookmark button at the top corner of a page                                                                                                                                                          |
| Copy reference    | Copy reference                                                                                 | `CopyReference`                                              | Copies the book, chapter and file paths for an AI agent                                                                                                                                                  |

## The library

| Term                 | Shown as                 | In the code                        | What it is                                                |
| -------------------- | ------------------------ | ---------------------------------- | --------------------------------------------------------- |
| Book                 |                          | `Book`, `LibraryFile`              | An EPUB or Kindle book, named by its id                   |
| Book row             |                          | `BookRow`                          | A Books panel row: title, then detail line with bookmarks |
| Group                |                          | `BookGroup`, `bookGroupsOf`        | A heading of the Books panel that holds books             |
| Library folder       |                          | `library.json`, `folders`          | A folder on the computer whose books the app lists        |
| Google Drive group   | Google Drive             | `DRIVE_GROUP`                      | The books of Google Drive                                 |
| From the web group   | From the web             | `WEB_GROUP`                        | The books added from a URL                                |
| On My iPhone group   | On My iPhone             | `PHONE_FOLDER`                     | The books of the iPhone app                               |
| Book of the web      |                          | `WebLibrary`, `Web` of `BookPlace` | A book added from a URL, synced by its address            |
| Add from URL         | Add from URL             | `AddFromUrl`                       | The dialog that adds a book of the web                    |
| Share link           | Copy share link          | `shareLinkOf`                      | A link to the web release that opens a book of the web    |
| Dead link            | The link no longer works | `DEAD_LINK`                        | A book of the web whose link no longer gives the book     |
| Kindle book          |                          | `src/renderer/kindle.ts`, `mobi/`  | A MOBI or AZW3 book, read through its EPUB copy           |
| Local Library        | Local Library            |                                    | The library folders, in the Library tab                   |
| Cloud Library        | Cloud Library            | `cloudLibraryView`                 | Google Drive and the books of the web, in the Library tab |
| Folder for new books | Folder for new books     | `addTo`, `addToDrive`              | Where the books added go                                  |

## Sync and data

| Term            | Shown as | In the code    | What it is                                                                                                           |
| --------------- | -------- | -------------- | -------------------------------------------------------------------------------------------------------------------- |
| App data format |          | `EBOOK_SCHEMA` | The format of what the ebook reader keeps on the device                                                              |
| Synced book     |          | `isSyncedId`   | A book named the same on every device (of Google Drive or of the web), whose place, chapters read and bookmarks sync |
