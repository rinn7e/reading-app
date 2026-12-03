# Glossary

The names we use for the parts of the apps, so a person, an AI agent, the code and the docs all say the same thing. Use the term of the first column in chat, issues, commit messages, docs and code comments. The second column is what the app shows, the third the name in the code.

This file holds what the apps share (the layout, the overlays, the reading settings, sync). Each app has its own glossary for its own parts:

- [`app/ebook-reader/doc/glossary.md`](../app/ebook-reader/doc/glossary.md): the Books panel, the Table of contents panel, Swipe mode, the library
- [`app/rss-reader-web/doc/glossary.md`](../app/rss-reader-web/doc/glossary.md): the Feeds panel, the Articles panel, feeds and folders

When the code and the screen disagree (the Reader panel is `content` in the code), the term here wins in writing, and the code keeps its name. A new part of the interface gets its row in the glossary of where it lives, in the same change that adds it.

## The apps

| Term          | Shown as         | In the code             | What it is                                                         |
| ------------- | ---------------- | ----------------------- | ------------------------------------------------------------------ |
| RSS reader    | R7E RSS Reader   | `app/rss-reader-web`    | The RSS app, on the web at `/rss/`                                 |
| Ebook reader  | R7E Ebook Reader | `app/ebook-reader`      | The ebook app: the desktop app, the iPhone app and the web release |
| Worker        |                  | `app/rss-reader-worker` | The Cloudflare Worker: feed proxy, book route and sync server      |
| Shared reader |                  | `package/reader-ui`     | The UI and logic both apps share                                   |
| Landing page  |                  | `app/landing-page`      | The page at the root of `reader.rinn7e.com`                        |

## Screen sizes

| Term           | In the code                        | What it is                                                          |
| -------------- | ---------------------------------- | ------------------------------------------------------------------- |
| Phone layout   | `PHONE_QUERY`, `max-md:`           | A window narrower than 48rem: one panel at a time, as pages         |
| Desktop layout |                                    | Anything wider: the panels side by side                             |
| Kind of device | `DeviceKind` (`phone`, `computer`) | What a device counts as for the reading settings and their defaults |

## The layout

| Term           | Shown as | In the code                          | What it is                                                                                                        |
| -------------- | -------- | ------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| Top bar        |          | `TopBarMemo`                         | The bar at the top of the window on a desktop: back and forward, panel icons, logo, focus, lock, search, settings |
| Panel          |          | `Panel`, `NormalPanel`               | A column of the layout on a desktop, a page on a phone                                                            |
| Reader panel   | Reader   | `content`                            | The text being read: a chapter in the ebook reader, an article in the RSS reader                                  |
| Panel header   |          | `PANEL_HEADER`                       | The bar at the top of a panel on a desktop, where it is dragged from                                              |
| Divider        |          |                                      | The edge between two panels, dragged to resize them                                                               |
| Focus mode     | Focus    | `focus`, `ToggleFocus`               | The Reader panel takes the window, the other panels float over it from their side                                 |
| Lock           | Lock     | `locked`, `ToggleLock`               | Stops moving and resizing the panels                                                                              |
| Floating panel |          | `FloatingPanel`                      | A panel that drops over the others; today only the reading settings                                               |
| Page (phone)   |          | `Page`, `pages` of `LayoutModel`     | One panel on a phone, slid in from the right over the one before                                                  |
| Bars (phone)   |          | `reader-ui/layout/bars`, `BarsModel` | The bar of a page and the header under it, which hide while reading and come back on scroll up or a tap           |
| Back swipe     |          | `dragEdge`, `BACK_EDGE_PX`           | A swipe from the left edge that closes the page on top                                                            |

## Overlays and messages

| Term            | Shown as                 | In the code                           | What it is                                                                                                       |
| --------------- | ------------------------ | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Dialog          |                          | `Dialog`, `dialogOf`                  | A box over the window on a desktop; a sheet on a phone                                                           |
| Sheet           |                          | `BottomSheet`                         | A panel from the bottom of a phone, closed by a swipe down                                                       |
| Settings dialog | Settings, or the profile | `Settings`, `SettingsTab`             | The settings of the app, with its tabs                                                                           |
| Profile tab     | Profile                  | `profile`                             | Who this reader is, Import and export, Sync, About                                                               |
| Customize tab   | Customize                | `customize`                           | Theme, darker text, font size of the app; in the ebook reader, Add chapters missing from the contents            |
| Actions drawer  |                          | `ActionsDrawerMemo`, `RowActions`     | The drawer of the actions of a row on a touch screen, opened by its `...` button or a long press                 |
| Hover buttons   |                          |                                       | The buttons a row shows under the mouse on a desktop                                                             |
| Toast           |                          | `reader-ui/toast`, `showToastCmd`     | The short message at the bottom centre that answers a press                                                      |
| Tooltip         |                          | `reader-ui/tooltip`, `TooltipTrigger` | The label a mouse resting on an icon button of a desktop shows: what it does, and a line more where it needs one |
| Notice          |                          |                                       | A message in the panel that stays, such as why a drop failed                                                     |
| Search dialog   | Search                   | `reader-ui/search`                    | The search of the top bar                                                                                        |

## Reading

| Term                  | Shown as         | In the code                       | What it is                                                                                                                                                  |
| --------------------- | ---------------- | --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Reading settings      | Reading settings | `reader-ui/reading`, `Reading`    | Text size, line spacing, column width, position, font, one sentence per line (and the mode in the ebook reader); opened from the header of the Reader panel |
| Text column           |                  | `READING_WIDTH`                   | The column the text is set in, as wide as Column width                                                                                                      |
| Position              | Position         | `position`, `focusPosition`       | Where the text column sits, from the left edge (0) to the right (1)                                                                                         |
| One sentence per line |                  | `sentenceLines`, `breakSentences` | Each sentence on a line of its own behind a hanging dot                                                                                                     |

## Sync and data

| Term             | Shown as                     | In the code                         | What it is                                                                                                                                   |
| ---------------- | ---------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Sync key         |                              | `SyncKey`                           | The 6 words that are the account                                                                                                             |
| Sync account     | Create sync account          |                                     | What a sync key holds; there is no login                                                                                                     |
| Box              |                              |                                     | The encrypted data of an account on the Worker                                                                                               |
| Snapshot         |                              | `snapshot.ts`, `SNAPSHOT_VERSION`   | What a box holds, with its own format                                                                                                        |
| App data format  |                              | `CURRENT_SCHEMA_VERSION`            | The format of what an app keeps on the device                                                                                                |
| Step             |                              | `MIGRATION_STEPS`, `SNAPSHOT_STEPS` | One change of a format; a shipped step is never edited                                                                                       |
| Profile          |                              | `reader-ui/profile`                 | The name and picture of a sync account                                                                                                       |
| Device           |                              | `devices`                           | One browser or app of a sync key, with its name and kind                                                                                     |
| Account settings |                              | `account`                           | The settings the same on every device: theme, scheme, font size, darker text, and in the ebook reader the chapters missing from the contents |
| Backup file      | Export backup, Import backup | `reader-ui/sync/backup`             | The offline way to what a box carries                                                                                                        |
