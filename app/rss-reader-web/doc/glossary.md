# Glossary of the RSS reader

The names of the parts of the RSS reader. The parts both apps share (the layout, the overlays, the reading settings, sync) are in [`doc/glossary.md`](../../../doc/glossary.md).

## Panels

| Term           | Shown as | In the code | What it is                                        |
| -------------- | -------- | ----------- | ------------------------------------------------- |
| Feeds panel    | Feeds    | `feeds`     | The feeds and folders, with their unread counts   |
| Articles panel | Articles | `articles`  | The articles of what is picked in the Feeds panel |
| Reader panel   | Reader   | `content`   | The article being read                            |

## Feeds and articles

| Term         | Shown as                      | In the code                 | What it is                                                                                     |
| ------------ | ----------------------------- | --------------------------- | ---------------------------------------------------------------------------------------------- |
| Feed         |                               | `Feed`                      | An RSS, Atom or JSON feed followed                                                             |
| Folder       |                               | `Folder`, `FeedFolder`      | A folder of feeds, one level deep                                                              |
| Selection    | All, Unread, a folder, a feed | `Selection`                 | What the Feeds panel has picked, which the Articles panel lists                                |
| Article      |                               | `Article`                   | One item of a feed; a feed keeps its 200 newest                                                |
| Article row  |                               | `ArticleItem`               | A row of the Articles panel: the source line, the title, the summary                           |
| Source line  |                               | `sourceView`                | The favicon and name of the feed and the date, at the top of an article row and of the article |
| Read mark    | the dot                       | `ReadMark`, `readMarks`     | Whether an article was read, synced                                                            |
| Add a feed   | Add a feed                    | `AddFeed`                   | The dialog that follows a feed or a site                                                       |
| Refresh      | Refresh every feed            | `RefreshAll`, `refreshing`  | Reads every feed again                                                                         |
| Copy article |                               | `CopyArticle`               | Copies the article as text                                                                     |
| OPML         |                               | `ImportOpml`, `ExportOpml`  | The file that moves the feeds and their folders between readers                                |
| Proxy        |                               | `/proxy?url=` of the Worker | Reads a feed a page cannot read itself (CORS)                                                  |

## Sync and data

| Term            | Shown as | In the code                                         | What it is                                                                |
| --------------- | -------- | --------------------------------------------------- | ------------------------------------------------------------------------- |
| App data format |          | `CURRENT_SCHEMA_VERSION` of `src/storage/schema.ts` | The format of what the RSS reader keeps on the device, IndexedDB included |
| Removal         |          | `FeedRemoval`, `FolderRemoval`                      | A feed or folder removed, kept so the removal syncs                       |
