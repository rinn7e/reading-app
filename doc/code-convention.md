# R7E Reading App Bundle Code Convention

The rules every change to R7E Reading App Bundle follows, for humans and agents. Paths are those of the reader, `app/rss-reader-web`, unless they say otherwise. Sections 2 to 5 say how the model is shaped and how the components talk: their point is that a state the app never reaches cannot be written at all.

## 1. Architecture (Elm Architecture with `react-tea-cup`)

- The page is a tree of TEA components, each with its own `Model`, `Msg` and `update`: the page (`src/type.ts`, `src/update.ts`, `src/view.tsx`, `src/subscription.ts`) and its children, the layout (`src/layout/`), the reading settings (`src/reading/`), the sync key (`package/reader-ui/src/sync/sync.ts`, wrapped by `src/sync/sync.ts` of each app) and the theme (`src/theme/`).
- Side effects (fetching, saving, downloading, the clipboard) are `Cmd`s. State changes go through small pure sub-updaters (`mergeFetched`, `withRead`), so they can be tested without a browser.
- The model is immutable: every update returns a new `[Model, Cmd<Msg>]`.

## 2. One source of truth: make impossible states impossible

Every fact lives in one place in the model, and the types allow only the states that can really happen. Do not keep a second copy of something the model already holds, and do not store a field whose value can be worked out from another one.

Signs that a model holds the same state twice, or allows a state that never happens:

- a field that "follows" another, or a step that copies one field into another after updates;
- a boolean or a nullable field that only says whether something else is open, shown or set;
- a field that means something only while another field has one value (an error of a form that is closed, a "queued" flag while nothing runs);
- combinations the types allow but the app never reaches.

How to get to one source:

- **Let the state that already exists carry it.** What a dialog shows is the payload of its case of `Dialog`: the form that adds a feed is `{ _tag: 'AddFeed'; url; adding }`, and goes when the dialog closes. The message that opens a dialog names only which one (`OpenDialog` with a `DialogRequest`), so no caller can open the form half filled: `update` opens it empty (`ADD_FEED_DIALOG`).
- **Put a fact where it is true.** Whether an article was just copied belongs to the article shown: `selectedArticle` is `{ id, copied }`, so a copy of one article cannot show on another.
- **Encode the states as a sum type** (`{ _tag: 'A'; ... } | { _tag: 'B'; ... }`), and put the data of a state in its case. The library of the device (`Library`: feeds, articles, folders, read marks, removals) exists only in `Load` `Ready`, so no step can change feeds that are not read yet. A step that changes it starts from `onLibrary`, which hands it the library of `Ready` (and runs `notReady` before), `Loaded` alone makes the first one, and views read it with `libraryOf`.
- **Reading a default is fine.** `libraryOf` gives an empty library to a view while the feeds load: that is how nothing is shown, not a second state.

```ts
// Bad: the form of the dialog next to the dialog, kept empty by hand
interface Model {
  dialog: Dialog | null
  addUrl: string
  adding: AddState
}

// Good: the form is the payload of its dialog
type Dialog =
  | { _tag: 'AddFeed'; url: string; adding: AddState }
  | { _tag: 'RemoveFeed'; url: string }
  | { _tag: 'Sync' }
```

```ts
// Bad: `again` means something only while a sync runs
type SyncStatus = { _tag: 'Idle' } | { _tag: 'Syncing' } | ...
interface KeyOn { status: SyncStatus; again: boolean }

// Good: it lives in the case where it is true
type SyncStatus = { _tag: 'Idle' } | { _tag: 'Syncing'; again: boolean } | ...
```

Two fields that look alike are not always a copy. Keep them when each says something the other cannot, and say why in one line next to the field:

- `Article.read` is the state of an article kept here; `Library.readMarks` is the log of the changes, for sync: forgotten after `KEEP_MARKS_MS`, and also for articles not read from the web on this device yet.
- `leaving` of `SyncModel` (a `Leaving`: Log out or Delete account asked, its last sync, the delete of the box, the clearing, or why it failed) is apart from `status`, not one of its cases: a sync that started before still runs, and its status counts, a sync queued after it included.

### When a component gains a capability, reshape its model

A new mode or surface (focus, a second way to show the same thing) reshapes the existing state so the new capability fits it, even when that touches every caller. Do not add a field next to the old one and keep the two in line. When focus came to the layout, the panels floating over the reader meant something only in focus, so focus is one sum type with them inside:

```ts
// Bad: `floatingSides` is cleared by hand each time focus ends
interface LayoutModel {
  focused: boolean
  floatingSides: NormalPanel[]
}

// Good
type Focus =
  { _tag: 'Unfocused' } | { _tag: 'Focused'; floatingSides: NormalPanel[] }
```

The same goes for a drag: the panel under the drag exists only while a panel is dragged, so `dragging` is `{ panel, over } | null`, not `dragging` and `dragOver` side by side.

## 3. Make impossible updates impossible

One source of truth says where a fact lives. This says who may make it: a value that must have passed a check gets a type only its owner makes, so a value that skipped the check does not type check. Reading it stays free (it is a subtype of the plain type); making one needs the owner.

It is a branded type: the plain type with a `declare class` that has one private method, declared next to the type by its owner and never exported. The class has no value at runtime, so its name starts with `_`. The owner file is the one place that casts to its type.

```ts
// package/reader-ui/src/sync/sync.ts, the owner
declare class _SyncKeyBrand {
  private _syncKeyBrand(): void
}
export type SyncKey = string & _SyncKeyBrand

// The only ways in: a key read from what was typed or kept, and a new key
export const readKey = (typed: string): SyncKey | { error: string } => ...
export const createKey = (randomIndex: (count: number) => number): SyncKey => ...
```

```ts
// Anywhere else
pullSnapshot(url, model.sync.key)                  // fine: a key is a string
{ _tag: 'KeyCreated', key: 'acid-acorn' }          // type error: not a SyncKey
```

- Add a brand only where a wrong write is easy and costly: a sync key that skipped `readKey` would sync to an address of its own. A component writing its own private state needs none.
- Tests make the value through the owner too (`keyOf` in `test/sync-key.ts` calls `readKey`), and pin the guard with a `@ts-expect-error` (`test/sync.test.ts`), so the check fails once a bypass type checks.
- A cast to a branded type outside its owner (`as SyncKey`) is refused in review.

## 4. The component tree and its messages

### Follow the component tree

A parent talks only to its direct children. It changes a child only by sending it one of its own messages (`layoutStep(model, { _tag: 'ShowOnPhone', panel: 'articles' })`), never by writing into the model of the child. It may read the state of a child, and where the child gives a reader for a sum type of its own (`isFocused` and `floatingSidesOf` of `src/layout/layout.ts`, `isSyncing`, `isSyncQueued` and `lastSyncedAt` of `src/sync/sync.ts`), it uses that reader instead of opening the type, so a reshape of the child stays inside the child. A parent never builds a message for a grandchild: it sends its child the change, and the child passes it on to the children it decides should follow. When a child must react to something new, add the step where the change already reaches it, in the component that owns the child, not as a second pass from higher up.

```ts
// Bad: the page reads the inside of the layout model
model.layout.focus._tag === 'Focused' &&
  !model.layout.focus.floatingSides.includes('articles')

// Good: the readers of the layout
isFocused(shown.layout) && !floatingSidesOf(shown.layout).includes('articles')
```

### No recursive `update`

Inside `update`, never call `update` again to run another message. Call the sub-updater of that message instead (extract it from the `switch` first if it is inline), so sending a message and calling its sub-updater stay the same thing. A sync that ends with another one queued calls `startSync`, the same function `SyncNow` runs:

```ts
// Bad
return update({ _tag: 'SyncNow' }, done)

// Good (`syncFinished`)
return queued ? startSync(done) : [done, Cmd.none()]
```

### No shortcut `Msg` for a child message

When what a message does is one of the messages of a child, send the child message through its wrapper (`{ _tag: 'Layout', msg }`), and do not add a page `Msg` that only builds that child message and forwards it. The header of the reader opens its settings with `{ _tag: 'Layout', msg: { _tag: 'ToggleFloating', panel: 'reading' } }`, not with an `OpenReadingSettings` of the page. A page `Msg` is right when it does more than the child message: `SyncNow` runs the sync with the library, which the sync child does not hold.

```ts
// Bad: a page message that only forwards one of the layout
| { _tag: 'OpenReadingSettings' }
case 'OpenReadingSettings':
  return layoutStep(model, { _tag: 'ToggleFloating', panel: 'reading' })

// Good: the view sends the message of the layout itself
dispatch({ _tag: 'Layout', msg: { _tag: 'ToggleFloating', panel: 'reading' } })
```

### One dispatch per user action

A click, a pick or a key press sends one message. Never dispatch twice in one handler: the second message runs on a model the first one has already changed, and the two cannot be read or tested as one step. Do the rest in `update`. Picking a feed in focus is one `Select`: its case also floats the articles out (`TogglePanel`), and picking an article is one `SelectArticle`, which also closes the floating panels.

```tsx
// Bad
onClick={() => {
  dispatch({ _tag: 'Select', selection })
  dispatch({ _tag: 'Layout', msg: { _tag: 'TogglePanel', panel: 'articles' } })
}}

// Good
onClick={() => dispatch({ _tag: 'Select', selection })}
```

### A parent intercepts the message of its child

When a parent must react to a message of its child, run the update of the child first, then look at what it did, in the case of the wrapper. Do not add a page message for it, nor make the view send one more. When the sync key is turned on or joined (`Off` before, `KeyOn` after), the page starts the first sync:

```ts
// Bad: a page message the view sends next to the message of the child
| { _tag: 'SyncKeyTurnedOn' }

// Good: the case of the wrapper sees the child turn on
case 'Sync': {
  const [sync, cmd] = syncUpdate(msg.msg, model.sync)
  const childCmd = cmd.map((syncMsg): Msg => ({ _tag: 'Sync', msg: syncMsg }))
  if (model.sync._tag === 'Off' && sync._tag === 'KeyOn') {
    const [started, syncCmd] = startSync({ ...model, sync })
    return [started, Cmd.batch([childCmd, syncCmd])]
  }
  return [{ ...model, sync }, childCmd]
}
```

### A toast from any component: the toast port

A component that does not hold the toast (`reader-ui/toast`) raises one with `showToastCmd`, a command that sends through a port the page subscribes to (`toastRequests`), and the page shows it with its own `Toast` message. It is the one exception to the rule that a child talks only to its parent: a toast says what a press did, wherever the press was, and threading a message for it up through every parent (the sync key, the settings of the sync account) would make each of them handle a message that is not theirs. Keep it to toasts: anything else a child must cause at the page goes through the case of its wrapper, as above. The page itself, which holds the toast, sends its `Toast` message instead of the command.

### No `update` wrapper, with one exception: the URL

Nothing wraps `update` to run a step after every message: put the step in the case of the messages that change its state. A wrapper hides the step from whoever reads the case.

```ts
// Bad: a pass after every message, to start a sync after any change
export const syncAfterEveryStep = (msg: Msg, model: Model) =>
  syncSoon(update(msg, model))

// Good: in the cases that change what is synced
case 'ReadStamped':
  return onLibrary(model, (library) => syncSoon([withLibrary(model, ...), Cmd.none()]))
```

The one exception is the URL. `withUrl` wraps the root update (`updateWrapper`, mounted in `src/program.tsx`) and writes the URL from the model (`appUrlOf`), the way the view is drawn from it. It is fine because the URL is not state: it decides from the place before and after the step (`urlWriteOf`), whichever case changed it, and its command answers only `NoOp`, so it never writes twice. Never store where the reader is a second time (the book and page kept with the URL, below, are written by the URL itself), and never write the URL from a case of `update`: a step that moves the reader only changes the model, and the URL follows. A new step that must run after every message is a sign that its state is stored twice. The ebook reader adds two things to it, and nothing else may join them: where the window is in its history (`history`, the index of the entry shown and of the last one, for its back and forward buttons, and the place of each entry this load wrote, `places`, since the window cannot tell the place of the entry below, which a page of a phone closed goes back to only when it holds the page under), since only `urlWriteOf` knows whether a step pushed an entry, so `withUrl` moves it on a push (`historyAfter`). Its command also keeps the book and the page of a phone of each place it writes (`keepLastOpen`, `last-open:v1`), the only copy of where the reader is kept apart from the URL, since a start of the app has no URL of its own: written with the URL, from the same place, never by a case of `update`.

## 5. Small rules of TEA code

- **`switch` on `_tag`** for a sum type with more than one case to handle (`emptyText` on `Load`, `urlCmd` on `UrlWrite`), not a chain of `if` or of ternaries. A check of one case (`model.load._tag === 'Ready'`) stays an `if` or a ternary.
- **No `let`** in `init`, `update`, subscriptions and views: build the next value with `const`, `map` and `filter` (`withRead`). Imperative code outside them (storage, crypto, parsing) may use it.
- **No type assertions** (`as T`): use a declaration or `satisfies`, and decode what comes from outside (section 8). The owner of a branded type is the one place that casts to it (section 3); `as const` is fine, and so is the one cast of a generic memo component, since `memo` forgets the type parameter (`TopBarMemo`). Inline CSS variables are typed in `src/css-variables.d.ts`, so a `style` needs no cast.

```ts
// Bad: a chain of checks of one tag, and a cast to pass CSS variables
if (write._tag === 'PushUrl') {
  window.history.pushState(null, '', url)
} else {
  window.history.replaceState(null, '', url)
}
style={{ '--panel-width': width } as React.CSSProperties}

// Good (`urlCmd`, `panelsView`)
switch (write._tag) {
  case 'PushUrl':
    window.history.pushState(null, '', url)
    break
  case 'ReplaceUrl':
    window.history.replaceState(null, '', url)
    break
}
style={{ '--panel-width': width }}
```

- **Comments say why**: the reason, a trade-off, an invariant, or "this looks wrong but is right because". Never restate the next line. A field kept next to one that looks like it says why in one line (section 2). Make the code clear first: a better name, a sum type or a smaller function often removes the need for a comment.

```ts
// Bad: says what the next line does
// Sort the feeds by title
feeds.sort((a, b) => a.title.localeCompare(b.title))

// Good: says what the code cannot (`SYNC_DELAY_MS`)
// A sync starts this long after the last change, so a burst of changes
// (reading one article after another) makes one sync
export const SYNC_DELAY_MS = 15 * 1000
```

## 6. Views

Every message redraws the page from the model, so a view that is not a memo component redraws on a scroll, a key typed in a dialog or a sync tick, whatever it shows. The views that hold much (the panels, the rows of their lists, the article, the top bar, the open dialog) are memo components that compare their props with an fp-ts `Eq`, and redraw only when what they show changed.

- Two kinds of view code:
  - A component is rendered as JSX (`<FeedRowMemo ... />`): PascalCase and memoized, with its `XxxProps` and `XxxPropsEq` beside it. The memo is what it is for.
  - A view helper is a plain function called inline (`xxxView({ ... })`), camelCase and ending with `View`, with no memo, no hooks and no `Eq`: a button, the frame of a row or a section of the settings has nothing for a memo to skip. It may call memo components (`panelsView` renders the panels of the app).
- A memoized view is `XxxView`, not exported, and its module exports `XxxMemo = memo(XxxView, XxxPropsEq.equals)` (`src/panel/feeds.tsx`, `package/reader-ui/src/article-content.tsx`).
- Every `Eq` is built with `EqClass.struct<T>` from `fp-ts/Eq`, always with the type: without it, an `Eq` that leaves out a field still type checks. It is built from the `Eq`s of the fields: the `XxxEq` next to each type of the model (`FeedEq`, `ArticleEq` and `FolderEq` in `src/common/type/feed.ts`, `SelectionEq` in `src/type.ts`, `ReadingEq`, `ThemeModelEq`, `ProfileModelEq`, `SyncModelEq` in the shared package), `S.Eq`, `N.Eq`, `B.Eq`, `A.getEq`, `R.getEq`, and for the `T | null` and `field?: T` of the models `NullableEq` and `UndefinableEq` of `@rinn7e/tea-cup-prelude`.
- A union gets a hand written `Eq` (`EqClass.fromEquals`) that compares the tag, then the fields of each variant, `switch` on `_tag` as everywhere (`SelectionEq`, `DialogShownEq`).
- `dispatch` is compared with `EqAlways` (`{ equals: () => true }`, of `@rinn7e/tea-cup-prelude`): tea-cup builds a new one on each render, and every one sends to the same program. A dispatcher wrapped for a child (`(msg) => dispatch({ _tag: 'Reading', msg })`) is the same, and is compared the same way. Comparing it any other way makes every memo redraw.
- A value built afresh on each render (a list filtered from the model, the rows of a panel with their counts, the handle of a panel header) is compared by its contents, never by reference. Only a React element made once, at the top of a module (the icons of the panels, the logo), is compared as it is (`EqSame`, `package/reader-ui/src/layout/view.tsx`), since no `Eq` can look into it.
- The props hold exactly what the view reads, worked out from the model by a function beside the component (`feedsPanelProps`, `articlesPanelProps`, `readerPanelProps`, `dialogShown`), called from `appView`. A view that would read the whole model (the top bar, the dialogs) takes what it shows (labels, flags, counts, the name of the feed a dialog asks about), so a message for one part does not redraw the others: the top bar takes `topBarStateOf` of the layout, without its widths, so resizing a panel leaves it alone. A field of the model that changes often while a view reads only its value at one moment gets a field of its own for that view, never an `Eq` that skips it: the ebook reader keeps the target of a move (`moveTarget`) apart from the place a scroll follows (`target`), so scrolling does not redraw the chapter.
- A component that cannot be memoized soundly (its props hold `children`, a render function, or a callback that closes over state that changes) stays a view helper, with a comment saying why (`panelsView`, whose `render` reads the whole model; `topBarView`, whose slots are React nodes, while `TopBarMemo` draws the same bar from data, the back and forward buttons as a `Navigation`).
- A view reads nothing but its props: no clock, no `window`. What depends on them is worked out with the props (the date of an article, `articleItemOf`, which reads the year of today; whether the system is dark, `systemIsDark`), so the next message shows a change.
- `test/props-eq.test.ts` of each app and `test/props-eq.test.tsx` of the shared package name a change for every field of every memoized view, and one per field of each variant of a union `Eq` (`checkPropsEq` and `checkVariantsDiffer` of `package/reader-ui/test/check-props-eq.ts`, which the apps import as `reader-ui/test/check-props-eq`), so a field left out of an `Eq` fails a test. It gets one with every new field, variant or view. `test/redraw.test.tsx` of each app renders the page with a count of the renders of each memo view and checks which ones a message redraws (in the RSS reader selecting an article, scrolling the reader, resizing a panel, typing in a dialog, a sync tick; in the ebook reader scrolling the reader, a saved position, a sync tick, typing in the settings, the reading settings, the next chapter): add a case there for a message that must leave a view alone.
- Icons come from `@tabler/icons-react`, never emoji.
- Every clickable element shows the hand cursor (base rule in `src/asset/index.css`).

## 7. Layout and style

- No margin utilities (`m-`, `mt-`, `mx-`, ...): spacing comes from padding of the parent and `gap-`.
- Font sizes in `rem` (Tailwind text sizes or `text-[..rem]`), never `px`.
- No `backdrop-filter`, blur, large shadows or looping animations (no `animate-spin`).
- The page fills the window and never scrolls: `html`, `body` and `#root` are `height: 100%`, and each column scrolls inside itself.
- Colors come from the CSS variables of `src/asset/index.css`, with a light and a dark set (`prefers-color-scheme`); never hard-code a color that differs between themes.

## 8. Data and safety

- Anything read from the network or from storage is decoded: feeds by `parseFeed`, stored records with the io-ts codecs of `src/common/type/feed.ts`. A record that cannot be read is skipped.
- Feed content is written by strangers: show titles and summaries as text, and the content of an article only through `sanitizeHtml` (DOMPurify), the one place that may use `dangerouslySetInnerHTML` (`ArticleContentMemo`). Keep only http and https links (`safeUrl`).
- Requests send no cookies (`credentials: 'omit'`) and no personal data.

## 9. Tests

- New or changed sub-updaters, parsers and codecs get Vitest tests in `test/` (jsdom, `fake-indexeddb` for the storage). A model in a test is built from `modelWith` and the cases of its types, and a branded value through its owner.
- Before calling a change done: `pnpm run check`, `pnpm run lint`, `pnpm run format:check` and `pnpm test`.
