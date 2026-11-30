# Reading App

A monorepo of apps for reading: RSS feeds, ebooks and any web page. They share one design philosophy: a calm, customizable reader, your data kept on your device, no account, and free for everyone.

| App                                         | What                           | State               |
| ------------------------------------------- | ------------------------------ | ------------------- |
| [RSS Reader](app/rss-reader-web/)           | Read your feeds in the browser | Ready               |
| [RSS Reader Worker](app/rss-reader-worker/) | Its feed proxy and sync server | Ready, not deployed |
| Ebook reader (`app/ebook-reader/`)          | Read books on your desktop     | Planned             |
| Reader mode (`app/reader-mode-extension/`)  | Open any page in the reader    | Planned             |

## Run it

```bash
pnpm install
pnpm dev
```

Each app has its own README with the details.

## License

[MIT](LICENSE): use, change and share the code however you like.
