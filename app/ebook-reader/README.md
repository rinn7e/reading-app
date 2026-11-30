<p align="center">
  <img src="src/renderer/public/logo/variant-2.svg" alt="Ebook Reader logo" width="128" height="128">
</p>

<h1 align="center">Ebook Reader</h1>

<p align="center">
  A desktop app that reads your EPUB books in the same calm reader as the <a href="../rss-reader-web/">RSS Reader</a>.
</p>

<p align="center">
  <a href="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml"><img src="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

Most ebook apps lock your books to their store, or show them their own way with few choices. This one reads the EPUB files you own, on your computer, in the reader of the RSS Reader: panels you arrange, text you size and place, and one sentence per line if it helps you follow. Your books and the place you reached in each stay on your computer, with no account.

## Screenshot

The books of a library folder, the reader and the table of contents side by side (public domain books from [Standard Ebooks](https://standardebooks.org/)).

![Ebook Reader screenshot](doc/images/readme-screenshot.png)

## Features

- **Library Folders**: Like the library folders of a game store: your books are the EPUB files in the folders you pick (Settings, Library), in their subfolders too, read where they are, with no hidden copies. `~/Books` is the first one. Books added with the + or dropped on the window are copied into the folder marked for new books, and a book put in a library folder with Finder shows when you come back to the app.
- **Read**: Chapter by chapter, with the table of contents beside the book (numbered, with the bold and italic of the book, in the font and text size you read it in), and links inside a book that go to their chapter. Images of the book show too.
- **Where You Left Off**: Each book opens at the place you reached in it.
- **Back and Forward**: Command [ and ] (or the side buttons of a mouse) go back to the chapter and place you left, after following a link inside a book, picking a chapter or opening another book, and forward again. A reload keeps the book, the chapter and the place.
- **Read Your Way**: The Aa button sets the size of the text, the space between lines, the width of the column, its position, a sans or serif font, and one sentence per line.
- **Your Layout**: Show, hide, move and resize the panels (books, reader, table of contents), lock them in place, or focus on the reader with the others floating over it.
- **Customize**: Plain, Solarized or One, each light, dark or following your system, and the font size of the app.
- **Safe With Any Book**: A book is HTML written by anyone, so it shows only through DOMPurify (no scripts, styles or frames), in a sandboxed window.

### From Apple Books

Add the Apple Books folder (in the Books panel, or Settings, Library) opens the dialog in the folder where Apple Books keeps the books you added to it (`~/Library/Mobile Documents/iCloud~com~apple~iBooks/Documents` with Books in iCloud): pick it, and its books show where they are, the new ones too. Apple Books keeps each book as a folder, which the app reads as one book. Books bought in the Apple Books store are protected by Apple (FairPlay DRM), so only Apple Books can open them: they show greyed.

Removing a book moves its file to the Trash, where you can take it back from; in the folder of Apple Books it leaves Apple Books too. Removing a folder from the library leaves its files where they are.

---

## Development

Built with **Electron**, **React**, **Vite** (electron-vite), **TypeScript**, **Tailwind CSS**, **react-tea-cup**, **fp-ts** and **io-ts**, on the shared reader of [`package/reader-ui`](../../package/reader-ui/). See [CONTRIBUTING.md](../../CONTRIBUTING.md) for the checks to run before opening a pull request.

### Build from Source

You need [Node.js](https://nodejs.org/) 24+ and [pnpm](https://pnpm.io/). From the root of the repository:

```bash
pnpm install
pnpm --filter ebook-reader dev
```

| Command            | Output                                                                    |
| :----------------- | :------------------------------------------------------------------------ |
| `pnpm dev`         | The app with hot reload (run in this folder).                             |
| `pnpm run build`   | The app built into `out/`.                                                |
| `pnpm run package` | A macOS app in `dist/`, for this Mac (signed ad hoc, not for other Macs). |
| `pnpm test`        | The tests of the EPUB reader, the library folders and the update.         |

### How It Works

The main process (`src/main/library.ts`) keeps the library folders (`library.json` of the data folder of the app) and reads the books in them where they are. Each book is named by an id made from its path, and the main process keeps the path of each id from the last scan, so the window can never name a path of its own. The window (`src/renderer/`) reads a book itself: an EPUB is a zip, read with fflate, whose package file lists its chapters and whose table of contents is a nav page (EPUB 3) or an NCX file (EPUB 2). Each chapter goes through the sanitizer of the shared reader in its book mode, which keeps the images of the book (as `blob:` addresses of their bytes) and the anchors of its table of contents. What was read from each book (its title and author) and the place reached in it are kept in localStorage by its id (`ebook-reader:library:v1`), with the storage migration of the shared reader. The URL of the window follows where the reader is, as in the RSS Reader (`src/renderer/url.ts`): `?book=<id>&chapter=<n>`, then `&at=<progress>` for how far down the chapter, or `#<id>` for a place a link or the table of contents went to. It is read from the model after every step, never stored: following a link, picking a chapter or opening a book adds an entry to the history, and the rest (a scroll, once it stops) corrects the entry shown. On start and on back or forward the window goes to the place of its URL, and a book that is no longer in the library shows the library.
