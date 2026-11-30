<h1 align="center">Ebook Reader</h1>

<p align="center">
  A desktop app that reads your EPUB books in the same calm reader as the <a href="../rss-reader-web/">RSS Reader</a>.
</p>

<p align="center">
  <a href="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml"><img src="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="../../LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
</p>

Most ebook apps lock your books to their store, or show them their own way with few choices. This one reads the EPUB files you own, on your computer, in the reader of the RSS Reader: panels you arrange, text you size and place, and one sentence per line if it helps you follow. Your books and the place you reached in each stay on your computer, with no account.

## Features

- **Your Library**: Add EPUB books with the +, drop them on the window, or import them from Apple Books. Each one is copied into the folder of the app, so the original can move or go.
- **Read**: Chapter by chapter, with the table of contents beside the book, and links inside a book that go to their chapter. Images of the book show too.
- **Where You Left Off**: Each book opens at the place you reached in it.
- **Read Your Way**: The Aa button sets the size of the text, the space between lines, the width of the column, its position, a sans or serif font, and one sentence per line.
- **Your Layout**: Show, hide, move and resize the panels (books, reader, contents), lock them in place, or focus on the reader with the others floating over it.
- **Customize**: Plain, Solarized or One, each light, dark or following your system, and the font size of the app.
- **Safe With Any Book**: A book is HTML written by anyone, so it shows only through DOMPurify (no scripts, styles or frames), in a sandboxed window.

### From Apple Books

Import from Apple Books opens the dialog in the folder where Apple Books keeps the books you added to it: select them there (Command A for all). Apple Books keeps each book as a folder, which the app turns back into one EPUB file. Books bought in the Apple Books store are protected by Apple (FairPlay DRM), so only Apple Books can open them.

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
| `pnpm test`        | The tests of the EPUB reader and of the book files.                       |

### How It Works

The main process (`src/main/`) only keeps the files of the books, in the `books/` folder of the data folder of the app, each named by an id it makes, so the window can never name a path of its own. The window (`src/renderer/`) reads a book itself: an EPUB is a zip, read with fflate, whose package file lists its chapters and whose table of contents is a nav page (EPUB 3) or an NCX file (EPUB 2). Each chapter goes through the sanitizer of the shared reader in its book mode, which keeps the images of the book (as `blob:` addresses of their bytes) and the anchors of its table of contents. The library and the place reached in each book are kept in localStorage (`ebook-reader:library:v1`), with the storage migration of the shared reader.
