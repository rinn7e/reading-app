# Book sources

Which free book sites give EPUB files to the ebook reader, and why the others refuse. A book added from a URL is downloaded in two ways:

1. The desktop and iPhone apps download it themselves (`app/ebook-reader/src-tauri/src/web.rs`), from the connection of the user, with the user agent `ebook-reader/<version> (+https://github.com/rinn7e/reading-app)`.
2. The web release downloads it through the book route of the Worker (`/book?url=`, `app/rss-reader-worker/src/book.ts`), from the data centres of Cloudflare, with the user agent `ebook-reader-proxy (+https://github.com/rinn7e/reading-app)`.

Neither sends a browser user agent or browser headers: the Worker adds only an `Accept` header for EPUB files, the apps only the defaults of their HTTP client (ureq), and both follow each redirect themselves.

## What works

Tested on 2 Dec 2026, a few requests per site, some seconds apart, after reading the `robots.txt` and the rules of each site (those of Project Gutenberg through a web search, as its website was down).

| Link                                                        | Desktop and iPhone apps                | Web release (Worker) |
| ----------------------------------------------------------- | -------------------------------------- | -------------------- |
| Project Gutenberg, `www.gutenberg.org` (as given)           | 503, the site was down for maintenance | 503, the same        |
| Project Gutenberg, through its mirror `gutenberg.pglaf.org` | works                                  | works                |
| Standard Ebooks, link with `?source=download`               | works                                  | 403, refused         |
| Standard Ebooks, link without `?source=download`            | an HTML page, so "not an EPUB"         | 403, refused         |
| archive.org, `archive.org/download/<item>/<file>.epub`      | works                                  | works                |
| Google Drive, share link of a file shared with everyone     | works (see below)                      | works (see below)    |

Both ways download a link of Gutenberg from its mirror and add `?source=download` to a file of Standard Ebooks (see "Where a book is downloaded from" below), so the apps get the book from every site above, and the web release from every one but Standard Ebooks.

## Project Gutenberg

- The website says it is for people: its robot access policy (`https://www.gutenberg.org/policy/robot_access.html`) blocks the address of any automated client, temporarily or for good, and its 403 page (`https://www.gutenberg.org/gutenberg/error403.html`, as a web search shows it) asks not to reach it from hosted servers, which the Worker is. Its terms send automated use to its mirrors, offline catalogs and OPDS instead.
- On 2 Dec 2026 every page of `www.gutenberg.org`, `robots.txt` included, answered 503 "Temporarily Down for Maintenance" with `Retry-After: 21600`, to a script on a home connection and to the Worker alike. The 503 of the first live test was this maintenance, not a block. Once it ends, the Worker would still meet the block of hosted servers.
- The mirror list (`MIRRORS.ALL`, copy read at `https://dev.gutenberg.org/dirs/MIRRORS.ALL`) lists `https://gutenberg.pglaf.org/`, the mirror of the Project Gutenberg Literary Archive Foundation, as a "High-speed mirror" that includes the generated files (EPUB, MOBI). It keeps them at the same paths as the website (`/cache/epub/84/` holds `pg84-images-3.epub`, `pg84-images.epub` and `pg84.epub`, the files of the three EPUB links of the page of the book), has no `robots.txt`, and gave the book to the apps and to the Worker.
- `aleph.gutenberg.org`, the other mirror often named, answers https with a certificate that does not name it, so a download there fails before any byte (the apps and the Worker take only https).
- The OPDS catalog (`/ebooks.opds/`) could not be read during the maintenance.

## Standard Ebooks

- Its `robots.txt` disallows the downloads (`/ebooks/*/downloads/*`) only to the SEO crawlers and the AI user agents it names; the reader is neither.
- The link of a file, as the address bar shows it, gives a page ("Your Download Has Started!") that refreshes to the same address with `?source=download`, which gives the EPUB. A link without it used to end in "not an EPUB", marking the link dead on every device of the sync key.
- The Worker is refused with 403, while the same request with the same user agent from a home connection gives the book: the site refuses the network of the Worker (the data centres of Cloudflare), not the user agent.
- Its feeds (`https://standardebooks.org/feeds`): the New Releases feeds are open to everyone; the other feeds, the whole OPDS catalog among them, are for members of its Patrons Circle (401 without).

## archive.org

- Its `robots.txt` disallows only `/control/` and `/report/`. Its page for automated clients (`https://archive.org/developers/bots.html`) asks every automated request for a descriptive user agent, which the reader sends, and to honour `429` and `Retry-After`.
- A download (`https://archive.org/download/<item>/<file>`) redirects to a data node (`dnXXXXXX.ca.archive.org`); the apps and the Worker both got the book. The 503 of the first live test did not come again: the reader takes a 503 as a server busy for a while, never as a dead link.

## Google Drive

- The link Drive copies for a file (Share, Copy link) is `https://drive.google.com/file/d/<id>/view?usp=sharing` (or `?usp=drive_link`): it gives the page of Drive around the file, not the file, so it used to be refused as "not an EPUB". The direct download of the same file, `https://drive.google.com/uc?export=download&id=<id>`, redirects to `drive.usercontent.google.com/download` and gives the file.
- On 2 Dec 2026 a public EPUB of 3 MB, shared as "Anyone with the link", came whole through the Worker from its direct download. A made-up id answers 404 at `drive.usercontent.google.com`, which is a dead link, as a file deleted is.
- A file not shared with everyone sends a program to the sign in page of Google (`accounts.google.com`, as Drive is known to answer; not tried here with a private file), which the reader never follows: it says the file is not shared publicly. A 401 or 403 of Drive itself may be that, or a limit of its downloads, so the reader names both.
- A file too big for Drive to scan for viruses (about 100 MB, near the limit of the reader of 100 MB anyway) gives a warning page ("Google Drive can't scan this file for viruses") with a form to download it anyway. The reader does not post that form: it says why.
- Any other page Drive gives in place of the file (as its page of a file downloaded too often) says Drive gave a page instead of the file; try again later, and check that the file is an EPUB book. None of these is a dead link: only a file gone (404) or a file of Drive that is no page and no EPUB is. These reasons are given only for a link of a file of Drive: another link of Drive (its home, a shared list) gives a page that is no book, a dead link as on any site.
- A link of a folder (`/drive/folders/<id>`) is refused before any request, as a folder is not a book.

## Where a book is downloaded from

A book keeps the address the user gave: its id (`url:<the start of its SHA-256>`) and the address synced to the other devices stay as they were. Only the address asked changes, the same way in the apps (`download_url_of` of `web.rs`) and in the Worker (`downloadUrlOf` of `package/reader-ui/src/web/source.ts`, which the Worker and the window import), both held to the cases of `package/reader-ui/test/fixture/book-sources.json`:

- `https://www.gutenberg.org/cache/epub/<n>/<file>` (or `gutenberg.org`) is asked at `https://gutenberg.pglaf.org/cache/epub/<n>/<file>`.
- The links of the page of a book of Gutenberg are asked as the files they redirect to on the mirror: `/ebooks/<n>.epub3.images` as `pg<n>-images-3.epub`, `/ebooks/<n>.epub.images` as `pg<n>-images.epub`, `/ebooks/<n>.epub.noimages` as `pg<n>.epub`. Any other link of Gutenberg is asked as it is.
- `https://standardebooks.org/ebooks/<...>/downloads/<file>` with no `source` is asked with `?source=download`, as the download button of the site asks it. It is added after the query the link has, which stays as written.
- A link of a file of Google Drive, `https://drive.google.com/file/d/<id>` (with or without `/view`, `/edit` or `/preview`, with any query, also `/file/u/<n>/d/<id>` of an account picked), `/open?id=<id>` or `/uc?id=<id>` (with or without `export=download`), is asked at `https://drive.google.com/uc?export=download&id=<id>`, with the `resourcekey` of the link when it has one (an older file shared by link needs it). Its book is named Google Drive file until it is read, as the link names no file.

A link asked at another file (the mirror of Gutenberg) is never marked dead by what that file answers: a 404 of the mirror says nothing of the address the user gave, so it is taken as a site that cannot give the book now. A dead link is told only by the address the user gave (or the redirects from it), by the same file with a query added, as for Standard Ebooks, and by the direct download of the same file of Google Drive.

## What the reader says when a site refuses

Each refusal names the site that answered: the host of the address asked, or of the end of its redirects (a mirror, a data node of archive.org).

| Answer                        | Shown                                                                                                                                                                                         | A dead link |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| 404, 410, 451                 | the server of `<host>` answered `<status>`                                                                                                                                                    | yes         |
| 401, 403, in the apps         | `<host>` refused the download (`<status>`); try again later, or from another network                                                                                                          | no          |
| 401, 403, in the web release  | `<host>` refused the download (`<status>`), with a line saying some sites refuse downloads that come through a server, and that the desktop and iPhone apps download from your own connection | no          |
| 429                           | `<host>` asks to slow down (429); try again later                                                                                                                                             | no          |
| any other                     | `<host>` cannot give the book now (`<status>`); try again later                                                                                                                               | no          |
| a folder of Google Drive      | this is a link to a Google Drive folder, and a folder is not a book, before any request                                                                                                       | no          |
| Google Drive, sign in page    | this Google Drive file is not shared publicly: share it as Anyone with the link, or ask its owner to                                                                                          | no          |
| Google Drive, 401, 403        | Google Drive refused the file (`<status>`): it may not be shared publicly, or Drive limits its downloads for now                                                                              | no          |
| Google Drive, virus scan page | Google Drive gave its page "cannot scan this file for viruses" instead of the file, as it does for a file over about 100 MB                                                                   | no          |
| Google Drive, another page    | Google Drive gave a page instead of the file, as it does while a file is downloaded too often; try again later, and check that the file is an EPUB book                                       | no          |

## Why the Worker never pretends to be a browser

The sites above refuse automated clients from data centres on purpose: they pay for the traffic, and a browser user agent or browser headers sent by a server is the evasion their blocks are made for. The Worker and the apps say who they are, the name of the tool and the address of this repository, and take a refusal as an answer. A book a site gives only to people is read in the apps, from the connection of the user, or downloaded by the user and added as a file.

## Kindle books

A link of a Kindle book with no DRM (MOBI 6, KF8: `.mobi`, `.azw3`) is taken as an EPUB is, with the same limit of 100 MB: the apps keep the file when its first bytes are a Palm database of type `BOOKMOBI` (offset 60, `is_kindle_file` of `src-tauri/src/kindle.rs`), and the book route of the Worker passes it on for the same bytes (`bookStart` of `app/rss-reader-worker/src/book.ts`), with the type `application/x-mobipocket-ebook`. Each device converts it to EPUB the first time it is read (`mobiToEpub` of `package/reader-ui/src/mobi/convert.ts`) and keeps the copy; a book with DRM is kept as it is and shows as locked. Project Gutenberg also generates Kindle files (`pg<n>-images-kf8.azw3`, `pg<n>.mobi` on its mirror), but the rules of a link of Gutenberg ask for its EPUB, which reads with no conversion.

## Open questions

1. Standard Ebooks refuses the Worker. Options: ask Standard Ebooks whether they would allow the book route (a named user agent, low volume, one book per user action); or, in the web release, say before the download that this site works in the apps only; or leave it to the refusal message above.
2. A Gutenberg link the rules above do not know (for example `/ebooks/<n>.epub3` with no `.images`, or a link of another mirror) is asked as it is. More forms can join the table of cases when they are met.
3. The catalogs meant for apps (the OPDS of Gutenberg, and the New Releases feed of Standard Ebooks) could give a way to browse and add books without copying a link. That is a feature of its own, not part of this fix.
