# The phone design: following the iOS guidelines

The apps share one interface, sized for a desktop window with a mouse: the root font size is 16 px (`FONT_SIZE_PX` of `package/reader-ui/src/theme/theme.ts`), most text of the panels is `text-sm` (14 px), and most buttons and rows are 32 px tall (`h-8`, `py-1.5`). On an iPhone, next to the apps of the system, that reads small and leaves targets too small for a finger. This document gathers what the Human Interface Guidelines of Apple ask for an iOS app, and how the apps apply it on a phone. The desktop keeps its own sizes.

## What the guidelines ask

Typography:

- The default size of body text on iOS and iPadOS is 17 pt, and the smallest size for any text is 11 pt (on macOS the default is 13 pt, which is why the desktop sizes feel right there and small on a phone).
- Text follows Dynamic Type: the user picks a text size in Settings (seven sizes, five more with the larger accessibility sizes), and every text style of an app scales with it. Large, the default setting, gives the sizes below.
- The text styles at the default setting: Large Title 34 pt, Title 1 28 pt, Title 2 22 pt, Title 3 20 pt, Headline 17 pt semibold, Body 17 pt, Callout 16 pt, Subheadline 15 pt, Footnote 13 pt, Caption 1 12 pt, Caption 2 11 pt.
- The interface uses the system font (San Francisco), so it matches the rest of the system; the text of a book or an article keeps the font the reader picked.

Touch and layout:

- Every control has a tappable area of at least 44 x 44 pt, even when its visible shape is smaller.
- A row of a list is at least 44 pt tall.
- Content keeps the standard margins of the system from the edges of the screen (16 pt on a phone, 20 pt on a larger one) and stays inside the safe area, clear of the notch, the Dynamic Island and the home indicator.
- The navigation bar at the top is 44 pt tall, with the back button on its left and the title in its middle; a screen at the top of a stack may show a large title (34 pt) below it.
- A secondary task opens as a sheet from the bottom, and a page pushed in a stack slides in from the right and goes back with a swipe from the left edge (done in #51).
- Actions that a desktop shows on hover are reached by a visible button or a long press (done in #45).
- Lists use the inset grouped style of the system (as the Settings app): each group of rows is a card with rounded corners (about 10 pt), on a background a step apart from the page, inset by the margins, with a header in small capitals above it; rows of about 44 to 52 pt, a separator between rows that starts where the text starts (after the icon), and on the right of a row its value, a chevron for a row that opens a page, or a switch.
- The first page of a stack shows a large title (34 pt bold, on the left, under the navigation bar) that shrinks into the navigation bar as the page scrolls; pushed pages show their title in the navigation bar.

## How the apps apply it

A phone is told apart as the layout already does it (`phoneView`, one panel at a time). On a phone only:

1. The root font size of the interface follows Dynamic Type: `font: -apple-system-body` on `<html>` inside `@supports (font: -apple-system-body)`, so the rem sizes of the interface start at 17 px and grow or shrink with the setting of the user; elsewhere the root stays the font size of the Customize tab. The font size of the app in the Customize tab is then hidden on a phone, or moves the interface by steps around the system size.
2. Text styles map to the iOS ones: the title of a page (the top bar) is Headline, 17 pt semibold; the title of a row is Body, 17 pt; the second line of a row (an author, a feed, a date) is Subheadline, 15 pt, or Footnote, 13 pt; nothing goes under 11 pt.
3. Every button, chevron and control has a tappable area of at least 44 x 44 pt (padding or a larger box around a smaller icon), and every row of a list (a book, a feed, an article, an entry of the table of contents, a group) is at least 44 pt tall.
4. The margins of the panels on a phone are 16 pt, and the content stays inside the safe area (`env(safe-area-inset-*)`), down to the bottom edge with no empty strip.
5. The top bar is 44 pt tall, with Back on its left and the title centred, as the navigation bar of iOS.
6. The lists of reading (the books and their groups, the feeds and their folders, the articles, the entries of the table of contents) follow the lists of the Slack app for iPhone, which show the same kind of content (collapsible sections of channels, unread in bold): flat rows of about 50 pt with the text at about 19 pt (Body or larger) and an icon on the left, no cards and no separators; a section header in bold with a chevron that folds it, its count or its action on the right; what is not read yet in bold, as today. The header of a panel that repeats the title of the page (the panel header "Books" under the bar "Books") is dropped on a phone, its buttons moving into the navigation bar, and the main action of a page (add a book, add a feed) may be a floating round button at the bottom right. The settings, a list of choices rather than of reading, use the inset grouped style of the Settings app of iOS (cards with rounded corners, separators inset after the icon, a chevron on a row that opens a page, a switch for a choice).
7. The first page (the library, the feeds) shows a large title that shrinks into the navigation bar on scroll.
8. The text of a book or an article keeps its own size, set in the reading settings, so a phone changes only the interface around it.

The desktop, the RSS reader in a desktop browser and the ebook reader on a Mac keep the sizes they have today.

## Sources

- Human Interface Guidelines, Typography: https://developer.apple.com/design/human-interface-guidelines/typography
- Human Interface Guidelines, Layout: https://developer.apple.com/design/human-interface-guidelines/layout
- Design tips, Formatting Content (44 x 44 pt targets): https://developer.apple.com/design/tips
- Using Dynamic Type with web views: https://useyourloaf.com/blog/using-dynamic-type-with-web-views/
- WebKit bug 260880, rem units and the system font size: https://bugs.webkit.org/show_bug.cgi?id=260880
