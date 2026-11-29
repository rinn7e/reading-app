# RSS Reader Code Convention

The rules every change to RSS Reader follows, for humans and agents.

## 1. Architecture (Elm Architecture with `react-tea-cup`)

- The page is a tree of TEA components, each with its own `Model`, `Msg` and `update`, talking only to its direct children. For now it is one program: `src/type.ts`, `src/update.ts`, `src/view.tsx`.
- Side effects (fetching, saving, downloading) are `Cmd`s. State changes go through small pure sub-updaters (`mergeFetched`, `withRead`), so they can be tested without a browser.
- The model is immutable: every update returns a new `[Model, Cmd<Msg>]`.
- Nothing wraps `update` to run a step after every message, with one exception: the URL. `withUrl` wraps the root update and writes the URL from the model (`appUrlOf`), the way the view is drawn from it. Never store where the reader is a second time, and never write the URL from a branch of `update`: a step that moves the reader only changes the model, and the URL follows.

## 2. Views

- A dumb view (no hooks, no state) is a camelCase helper called inline and ends with `View` (`appView`, `articleRowView`). PascalCase JSX only for memo components or ones that need hooks.
- Icons come from `@tabler/icons-react`, never emoji.
- Every clickable element shows the hand cursor (base rule in `src/asset/index.css`).

## 3. Layout and style

- No margin utilities (`m-`, `mt-`, `mx-`, ...): spacing comes from padding of the parent and `gap-`.
- Font sizes in `rem` (Tailwind text sizes or `text-[..rem]`), never `px`.
- No `backdrop-filter`, blur, large shadows or looping animations (no `animate-spin`).
- The page fills the window and never scrolls: `html`, `body` and `#root` are `height: 100%`, and each column scrolls inside itself.
- Colors come from the CSS variables of `src/asset/index.css`, with a light and a dark set (`prefers-color-scheme`); never hard-code a color that differs between themes.

## 4. Data and safety

- Anything read from the network or from storage is decoded: feeds by `parseFeed`, stored records with the io-ts codecs of `src/common/type/feed.ts`. A record that cannot be read is skipped.
- Feed content is written by strangers: show titles and summaries as text, and the content of an article only through `sanitizeHtml` (DOMPurify), the one place that may use `dangerouslySetInnerHTML` (`ArticleContentMemo`). Keep only http and https links (`safeUrl`).
- Requests send no cookies (`credentials: 'omit'`) and no personal data.

## 5. Tests

- New or changed sub-updaters, parsers and codecs get Vitest tests in `test/` (jsdom, `fake-indexeddb` for the storage).
- Before calling a change done: `pnpm run check`, `pnpm run lint`, `pnpm run format:check` and `pnpm test`.
