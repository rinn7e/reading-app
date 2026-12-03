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
- The navigation bar at the top is 44 pt tall, with the back button on its left and the title in its middle.
- A secondary task opens as a sheet from the bottom, and a page pushed in a stack slides in from the right and goes back with a swipe from the left edge (done in #51).
- Actions that a desktop shows on hover are reached by a visible button or a long press (done in #45).

## How the apps apply it

A phone is told apart as the layout already does it, by the width of the window (`PHONE_QUERY`, `width < 48rem`, the `max-md` of Tailwind, which shows one panel at a time, `phoneView`). The phone section of `package/reader-ui/src/reader.css` does most of it, so the views keep their classes and the desktop renders as before; a view adds a `max-md:` class only where that section leaves something out. On a phone only:

1. The root font size of the interface follows Dynamic Type: `font: -apple-system-body` on `<html>` inside `@supports (font: -apple-system-body)`, so the rem sizes of the interface start at 17 px and grow or shrink with the setting of the user, also while the app is open; 17 px in a browser that does not know it, and on a screen whose pointer is not coarse (no `pointer: coarse`), as on macOS `-apple-system-body` is the 13 px body of a desktop app, which a narrow window would take. Elsewhere the root is the font size of the Customize tab, which `injectTheme` gives the stylesheet as `--app-font-size` (an inline size would win over the size of the system). The Customize tab hides the font size of the app on a phone, and says that on an iPhone the app follows the text size of the system.
2. Text styles map to the iOS ones through the sizes of Tailwind: `text-sm`, the title of a row and of a bar on a desktop, is 1rem, Body, 17 pt (the title of a bar, `font-semibold`, is Headline); `text-xs`, a second line, a count or a date, is 0.875rem, Subheadline, 15 pt. Nothing goes under 11 pt: the letter that stands for the icon of a feed grows to 0.6875rem.
3. Every control taps on at least 44 x 44 pt: a default of `min-width` and `min-height` of 44 px on every button, select, summary, element of role `button` and field, with no specificity (`:where`) in the base layer of Tailwind, so a class of a view that sets a minimum wins. Every row of a list (a book, a feed, an article, an entry of the table of contents, a group) is a button, so it is at least 44 pt tall too, and has the room of a list of iOS around its text (`max-md:py-3`, about 12 pt above and below, as the article rows have everywhere; 0.75em in the table of contents, sized from the text of the book, whose rows are 17/18 of the text of the book there, 17 pt for a book read at 18 px, and its headings 15/18): a row of one line is about 50 pt, a row of two lines about 70 pt, as the lists of the Claude app for iPhone. A book row of the ebook reader, two lines, is 68 pt: its icon 24 pt with 16 pt to the text, about 20 pt from the side of the screen, the books right in a library folder or in Google Drive starting at the edge of the panel and the books of a subfolder under its icon, past its wider chevron, and its `...` and Cancel or Retry 44 pt each, centred on the line of the title, as its count. A control keeps the look of its smaller shape where the bigger box would change it: the switch draws its track inside its button, the `...` button of a row of the Feeds panel keeps its small square in the middle of its box (`bg-clip-content`), the rows of the table of contents keep their text in the middle of the row with a padding that grows with the text of the book, and a link drawn as a button (Open the original) is 44 pt tall. The wider chevron of a folder moves the feeds of the folder to start under its icon, and a row with a `...` button ends before it, so its count shows beside it.
4. The margins of the panels on a phone are 16 pt (the `px-4` of the panels is 17 px there), and the content stays inside the safe area (`env(safe-area-inset-*)`) but for the bottom one: `#root` and the pages of a phone (`SURFACE_UI` of `overlay/look.tsx`) leave it to the panels, whose areas that scroll end with a space as tall as the home indicator (`phone-bottom`, part of `SCROLLBAR` of `style.ts`), so they reach the bottom edge of the screen and their last row ends above the home indicator. Sheets keep their own padding above it.
5. The icons are about 22 pt, as the icons of iOS in a bar or a row: the icons the views size for a desktop at 0.875rem or 1rem become 1.375rem, and those at 0.75rem 1.125rem (Tabler sets the `size` as the `width` of the SVG, which the phone section reads), while an icon a view sizes itself keeps its size (the book icon, 24 pt, and the icons of the table of contents, sized from the text of the book).
6. The top bar and the bar of a page are 44 pt tall (their buttons with no padding around them), with Back on the left and the title centred, as the navigation bar of iOS. The title of a sheet is as tall as its X, so the two stay on one line.
7. Sizes and spacing only, not the look: the lists keep their layout, icons, groups and buttons, and take the sizes of the lists of the system and of the Slack app for iPhone, the reference for how large a comfortable list of reading is on a phone: text at about 17 to 19 pt, rows of about 44 to 50 pt, and room between a row and the next. The structure of the panels (the top bar, the panel headers, the groups, the rows and their buttons) stays as on the desktop.
8. The reading settings of the ebook reader open as a sheet from the bottom over the chapter, not a page: as tall as their controls, scrolling inside past about half the screen, so the chapter above shows each change while the reader adjusts it; closed by a drag down, a tap above it or Escape, with no entry of the history, so Back from the reader goes to the table of contents.
9. The text of a book or an article keeps its own size, set in the reading settings in pixels, so a phone changes only the interface around it; the table of contents is sized from the text of the book too: a step smaller on a desktop, and on a phone 17/18 of it, a row at 17 pt and a heading at 15 pt for a book read at 18 px.
10. The reader of the ebook reader reads in pages by default (Swipe mode), as Apple Books does: a swipe across the page turns it, and the page of the reader goes back to the table of contents only from a strip of 30 pt at the left edge of the screen, the back swipe of iOS (`dragEdge` of the drawer), so the two never compete; the side quarters of a page turn it on a tap, the middle shows or hides the bars, and the ribbon of a bookmark at the top corner of the page taps on 44 pt. The text of a page keeps clear of the bars at its top and of the home indicator under its footer.

The desktop, the RSS reader in a desktop browser and the ebook reader on a Mac keep the sizes they have today.

## Sources

- Human Interface Guidelines, Typography: https://developer.apple.com/design/human-interface-guidelines/typography
- Human Interface Guidelines, Layout: https://developer.apple.com/design/human-interface-guidelines/layout
- Design tips, Formatting Content (44 x 44 pt targets): https://developer.apple.com/design/tips
- The Claude app for iPhone, its list of recent chats: the reference for the room of a two-line row (68 pt, a 17 pt title over a 15 pt line, a 24 pt icon)
- Using Dynamic Type with web views: https://useyourloaf.com/blog/using-dynamic-type-with-web-views/
- WebKit bug 260880, rem units and the system font size: https://bugs.webkit.org/show_bug.cgi?id=260880
