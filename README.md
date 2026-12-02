<h1 align="center">R7E Reading App Bundle</h1>

<p align="center">
  A monorepo of free apps for reading, made by R7E: R7E RSS Reader for your feeds, R7E Ebook Reader for your EPUB books, and R7E Reading Extension for any web page.
</p>

<p align="center">
  <a href="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml"><img src="https://github.com/rinn7e/reading-app/actions/workflows/ci.yml/badge.svg" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue" alt="License: MIT"></a>
  <a href="AI-DECLARATION.md"><img src="https://img.shields.io/badge/䷼%20AI--DECLARATION-assist-fef9c3?labelColor=fef9c3" alt="AI-DECLARATION: assist"></a>
</p>

Every reading app has its own reader, its own settings and its own place where your data lives. These apps share one design philosophy instead: a calm, customizable reader (panels you arrange, text sized and placed the way you like, one sentence per line if it helps), your data kept on your device, no login, and free for everyone. Syncing between your devices needs no login either: a key of six words is the account, and what it carries is encrypted on your device, so the server cannot read it ([how it works](doc/account-model.md)).

## Apps

| App                                                  | What it does                                               | State                                                                                                  |
| :--------------------------------------------------- | :--------------------------------------------------------- | :----------------------------------------------------------------------------------------------------- |
| [R7E RSS Reader](app/rss-reader-web/)                | Read your feeds in the browser                             | [Try it](https://reader.rinn7e.com/rss/)                                                               |
| [R7E Ebook Reader](app/ebook-reader/)                | Read EPUB books on your desktop, iPhone and in the browser | [Try it](https://reader.rinn7e.com/ebook/) in the browser (books from a URL); the apps run from source |
| R7E Reading Extension (`app/reader-mode-extension/`) | Open any web page in the reader                            | Planned                                                                                                |

## Screenshots

The R7E RSS Reader, with its feeds, articles and reader side by side. [Try it in your browser](https://reader.rinn7e.com/rss/), or see all the apps at [reader.rinn7e.com](https://reader.rinn7e.com/).

![R7E RSS Reader screenshot](app/rss-reader-web/doc/images/readme-screenshot.png)

The R7E Ebook Reader, with the books of a library folder, the reader and the table of contents (public domain books from [Standard Ebooks](https://standardebooks.org/)).

![R7E Ebook Reader screenshot](app/ebook-reader/doc/images/readme-screenshot.png)

## Supporting Services

Services that run behind an app, which you never open yourself.

| Service                                         | Supports                         | What it does                                                                                                                                                | State                           |
| :---------------------------------------------- | :------------------------------- | :---------------------------------------------------------------------------------------------------------------------------------------------------------- | :------------------------------ |
| [R7E RSS Reader Worker](app/rss-reader-worker/) | R7E RSS Reader, R7E Ebook Reader | Reads the feeds that block other sites, streams EPUB books to the web release of the ebook reader (keeping none), and keeps the encrypted sync of both apps | Live at `reader-api.rinn7e.com` |

---

## Development

Built with **React**, **Vite**, **TypeScript**, **Tailwind CSS**, **react-tea-cup** and **fp-ts**, in a **pnpm** workspace. You need [Node.js](https://nodejs.org/) 24+ and [pnpm](https://pnpm.io/).

```bash
pnpm install
pnpm dev
```

The `@rinn7e/*` packages come from GitHub Packages, which needs a GitHub token with the `read:packages` scope even for a public package: [CONTRIBUTING.md](CONTRIBUTING.md#installing) says how to set it up.

Each app has its own README, [doc/account-model.md](doc/account-model.md) describes the accounts without login and the encrypted sync, and [CONTRIBUTING.md](CONTRIBUTING.md) has the layout of the repository and the checks to run before opening a pull request.

## AI Declaration

This project declares its AI usage in [AI-DECLARATION.md](AI-DECLARATION.md), following the [AI-DECLARATION.md](https://ai-declaration.md) standard (level: `assist`).

## License

This project is licensed under the MIT License: use, change and share the code however you like. See the [LICENSE](LICENSE) file for details.
