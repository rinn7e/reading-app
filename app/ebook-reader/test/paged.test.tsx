/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { act } from 'react'
import { type Root, createRoot } from 'react-dom/client'
import { READING_DEFAULTS } from 'reader-ui/reading/reading'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  IMAGES_WAIT_MS,
  PageCounterMemo,
  PagedChapterMemo,
  type PagedChapterProps,
} from '../src/renderer/paged'
import { PAGE_COLUMNS, findText, wordsAtTop } from '../src/renderer/pages'
import { type Msg } from '../src/renderer/type'

// The chapter in pages as a user handles it: jsdom lays nothing out, so a
// page is as wide as its margins, and a swipe of a finger is told as the
// pointer events of a touch screen

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean
}

let root: Root
let container: HTMLElement
let sent: Msg[]

const content = {
  html: '<p>It was a dark and stormy night. The rain fell.</p>',
  base: 'https://book.invalid/c0.xhtml',
}

const props = (): PagedChapterProps => ({
  book: 'a',
  content,
  moveTarget: { _tag: 'Top' },
  moveSeq: 1,
  reading: READING_DEFAULTS.computer,
  focused: false,
  title: 'A',
  author: null,
  chapter: 0,
  page: 0,
  count: 3,
  bookPage: null,
  bookmarks: [],
  marked: false,
  backEdge: 0,
  controls: null,
  neighbours: [],
  dispatch: (msg) => {
    sent.push(msg)
  },
})

// A pointer event of a finger at `x`
const pointer = (type: string, x: number): Event => {
  const event = new MouseEvent(type, { bubbles: true, clientX: x, clientY: 0 })
  Object.defineProperties(event, {
    pointerType: { value: 'touch' },
    pointerId: { value: 1 },
    isPrimary: { value: true },
  })
  return event
}

beforeEach(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      disconnect() {}
    },
  )
  // jsdom has no capture of a pointer
  HTMLElement.prototype.setPointerCapture = () => {}
  sent = []
  container = document.createElement('div')
  document.body.append(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

const area = (): HTMLElement => {
  const found = container.querySelector('[data-chapter-area]')
  if (!(found instanceof HTMLElement)) {
    throw new Error('No chapter area')
  }
  return found
}

describe('a chapter in pages', () => {
  it('turns a page on a swipe across it, and takes the next tap as a tap', () => {
    act(() => root.render(<PagedChapterMemo {...props()} />))
    act(() => {
      area().dispatchEvent(pointer('pointerdown', 300))
      area().dispatchEvent(pointer('pointermove', 200))
      area().dispatchEvent(pointer('pointermove', 100))
      area().dispatchEvent(pointer('pointerup', 100))
    })
    expect(sent).toEqual([{ _tag: 'TurnPage', by: 1 }])
    // A browser sends no click after a pan: the next tap is a tap, here
    // on the side before (jsdom lays nothing out: a page as wide as its
    // margins, the reader given a width)
    sent = []
    area().getBoundingClientRect = () => new DOMRect(0, 0, 48, 100)
    act(() => area().dispatchEvent(pointer('pointerdown', 0)))
    act(() => area().click())
    expect(sent).toEqual([{ _tag: 'TurnPage', by: -1 }])
  })

  it('shows or hides the page controls on a tap in the middle of a page', () => {
    act(() => root.render(<PagedChapterMemo {...props()} />))
    area().getBoundingClientRect = () => new DOMRect(0, 0, 48, 100)
    act(() =>
      area().dispatchEvent(
        new MouseEvent('click', { bubbles: true, clientX: 24 }),
      ),
    )
    expect(sent).toEqual([
      { _tag: 'Bars', page: 'content', msg: { _tag: 'Toggle' } },
    ])
  })

  it('draws the page controls of a phone: back, and the reading settings beside the ribbon', () => {
    const button = (label: string) =>
      container.querySelector(`button[aria-label="${label}"]`)
    const shown = (settings: 'Closed' | 'Open') =>
      ({ settings, bars: 'Shown' }) as const
    // A desktop: none, not even the ribbon, whose bookmark button is in
    // the header of the reader, also on a page with a bookmark
    act(() => root.render(<PagedChapterMemo {...props()} />))
    expect(button('Reading settings')).toBeNull()
    expect(button('Back to the table of contents')).toBeNull()
    expect(button('Bookmark this page')).toBeNull()
    act(() => root.render(<PagedChapterMemo {...props()} marked />))
    expect(button('Remove the bookmark of this page')).toBeNull()
    act(() =>
      root.render(<PagedChapterMemo {...props()} controls={shown('Closed')} />),
    )
    const settings = button('Reading settings')
    expect(settings?.getAttribute('aria-pressed')).toBe('false')
    // Beside the ribbon, in the same place at the top right
    expect(
      settings?.parentElement?.nextElementSibling
        ?.querySelector('button')
        ?.getAttribute('aria-label'),
    ).toBe('Bookmark this page')
    // Their presses open the settings and go back, and turn no page
    act(() => (settings as HTMLElement).click())
    act(() => (button('Back to the table of contents') as HTMLElement).click())
    expect(sent).toEqual([
      { _tag: 'Layout', msg: { _tag: 'ToggleFloating', panel: 'reading' } },
      { _tag: 'Layout', msg: { _tag: 'PhoneBack' } },
    ])
    act(() =>
      root.render(<PagedChapterMemo {...props()} controls={shown('Open')} />),
    )
    expect(button('Reading settings')?.getAttribute('aria-pressed')).toBe(
      'true',
    )
  })

  it('takes the page controls away once hidden, but the ribbon of a page with a bookmark', () => {
    const button = (label: string) =>
      container.querySelector(`button[aria-label="${label}"]`)
    const labels = [
      'Back to the table of contents',
      'Reading settings',
      'Bookmark this page',
    ]
    // Fading out: still drawn, out of reach
    act(() =>
      root.render(
        <PagedChapterMemo
          {...props()}
          controls={{ settings: 'Closed', bars: 'Hiding' }}
        />,
      ),
    )
    for (const label of labels) {
      expect(button(label)?.parentElement?.hasAttribute('inert')).toBe(true)
    }
    // Hidden: not drawn at all
    const hidden = { settings: 'Closed', bars: 'Hidden' } as const
    act(() => root.render(<PagedChapterMemo {...props()} controls={hidden} />))
    for (const label of labels) {
      expect(button(label)).toBeNull()
    }
    // The ribbon of a page with a bookmark stays, in reach
    act(() =>
      root.render(
        <PagedChapterMemo {...props()} controls={hidden} marked={true} />,
      ),
    )
    const ribbon = button('Remove the bookmark of this page')
    expect(ribbon?.parentElement?.hasAttribute('inert')).toBe(false)
    expect(button('Reading settings')).toBeNull()
  })

  it('leaves a swipe from the back edge of a phone to the page behind', () => {
    act(() => root.render(<PagedChapterMemo {...props()} backEdge={30} />))
    act(() => {
      area().dispatchEvent(pointer('pointerdown', 10))
      area().dispatchEvent(pointer('pointermove', 100))
      area().dispatchEvent(pointer('pointermove', 200))
      area().dispatchEvent(pointer('pointerup', 200))
    })
    expect(sent).toEqual([])
  })
})

describe('the chapters beside the one on screen', () => {
  // A reader given room: a page 300 px wide, its text 252 px and its
  // margins; jsdom lays no text out, so a chapter is one page
  beforeEach(() => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300)
    vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(500)
    // jsdom measures no range of the text
    Range.prototype.getBoundingClientRect = () => new DOMRect()
  })

  const chapterOf = (chapter: number) => ({
    chapter,
    content: { html: `<p>Chapter ${chapter}.</p>`, base: content.base },
  })

  // The columns of each chapter laid out, in the order of the pages
  const slots = (): HTMLElement[] =>
    Array.from(container.querySelectorAll(`[${PAGE_COLUMNS}]`)).map(
      (columns) => columns.parentElement as HTMLElement,
    )

  const placed = () =>
    slots().map((slot) => ({
      left: slot.style.left,
      hidden: slot.hasAttribute('inert'),
      shown: slot.hasAttribute('data-page-shown'),
    }))

  // The pages, moved as one
  const track = (): HTMLElement => {
    const found = slots()[0]?.parentElement
    if (!(found instanceof HTMLElement)) {
      throw new Error('No pages')
    }
    return found
  }

  // Every place the pages were moved to while `act` ran
  const movesDuring = (act: () => void): string[] => {
    const pages = track()
    const moves = new MutationObserver(() => {})
    moves.observe(pages, {
      attributeFilter: ['style'],
      attributeOldValue: true,
    })
    act()
    return [
      ...moves.takeRecords().map((record) => record.oldValue ?? ''),
      pages.getAttribute('style') ?? '',
    ].flatMap((style) => /transform: ([^;]+)/.exec(style)?.[1] ?? [])
  }

  it('are laid out beside its pages, out of reach, and a turn onto the next one slides from where the pages are', () => {
    act(() =>
      root.render(
        <PagedChapterMemo {...props()} neighbours={[chapterOf(1)]} />,
      ),
    )
    expect(placed()).toEqual([
      { left: '0px', hidden: false, shown: true },
      { left: '300px', hidden: true, shown: false },
    ])
    expect(track().style.transform).toBe('translateX(0px)')
    // Its images load ahead, though far out of sight, so it is laid out
    // with their heights before a turn shows it
    act(() =>
      root.render(
        <PagedChapterMemo
          {...props()}
          neighbours={[
            {
              chapter: 1,
              content: {
                html: '<p>One.</p><img src="blob:https://book.invalid/1" alt="">',
                base: content.base,
              },
            },
          ]}
        />,
      ),
    )
    expect(slots()[1]?.querySelector('img')?.getAttribute('loading')).toBe(
      'eager',
    )
    // The turn: the next chapter on screen, the one left beside it
    const moves = movesDuring(() =>
      act(() =>
        root.render(
          <PagedChapterMemo
            {...props()}
            content={chapterOf(1).content}
            chapter={1}
            moveSeq={2}
            count={null}
            neighbours={[chapterOf(0)]}
          />,
        ),
      ),
    )
    // It starts where the next chapter was, a page to the right, and
    // slides to its first page
    expect(moves).toContain('translateX(300px)')
    expect(track().style.transform).toBe('translateX(0px)')
    expect(placed()).toEqual([
      { left: '-300px', hidden: true, shown: false },
      { left: '0px', hidden: false, shown: true },
    ])
    expect(sent).toContainEqual(
      expect.objectContaining({ _tag: 'Paginated', chapter: 1, page: 0 }),
    )
  })

  it('slide back onto the last page of the chapter before, which ends right before the first page', () => {
    const second = { ...props(), content: chapterOf(1).content, chapter: 1 }
    act(() =>
      root.render(<PagedChapterMemo {...second} neighbours={[chapterOf(0)]} />),
    )
    expect(placed()[0]).toEqual({ left: '-300px', hidden: true, shown: false })
    const moves = movesDuring(() =>
      act(() =>
        root.render(
          <PagedChapterMemo
            {...props()}
            moveTarget={{ _tag: 'Progress', progress: 1 }}
            moveSeq={2}
            count={null}
            neighbours={[chapterOf(1)]}
          />,
        ),
      ),
    )
    // From a page to the left of its last page, the only one here
    expect(moves).toContain('translateX(-300px)')
    expect(track().style.transform).toBe('translateX(0px)')
  })

  it('leave the pages under the finger when a swipe turns them, and take them back when the turn is refused', async () => {
    act(() =>
      root.render(
        <PagedChapterMemo {...props()} neighbours={[chapterOf(1)]} />,
      ),
    )
    act(() => {
      area().dispatchEvent(pointer('pointerdown', 300))
      area().dispatchEvent(pointer('pointermove', 200))
      area().dispatchEvent(pointer('pointermove', 100))
      area().dispatchEvent(pointer('pointerup', 100))
    })
    expect(sent.filter((msg) => msg._tag === 'TurnPage')).toEqual([
      { _tag: 'TurnPage', by: 1 },
    ])
    // Where the finger let go, for the turn to slide on from
    expect(track().style.transform).toBe('translateX(-200px)')
    // The turn never came: back to the page shown
    await act(() => new Promise((done) => setTimeout(done, 0)))
    expect(track().style.transform).toBe('translateX(0px)')
  })
})

describe('the footer of a page', () => {
  const footer = () => container.querySelector('footer')?.textContent

  it('says the pages left in the chapter until the pages of the book are counted, never the page of the chapter alone', () => {
    const at = (page: number) => {
      act(() => root.render(<PagedChapterMemo {...props()} page={page} />))
      return footer()
    }
    // A chapter of 3 pages
    expect(at(0)).toBe('2 pages left in chapter')
    expect(at(1)).toBe('1 page left in chapter')
    expect(at(2)).toBe('Last page of chapter')
  })

  it('says the page of the book and the pages left in the chapter once counted', () => {
    const at = (page: number, left: number) => {
      act(() =>
        root.render(
          <PagedChapterMemo
            {...props()}
            bookPage={{ page, count: 456, left }}
          />,
        ),
      )
      return footer()
    }
    expect(at(123, 3)).toBe('Page 123 of 456 · 3 pages left in chapter')
    expect(at(124, 1)).toBe('Page 124 of 456 · 1 page left in chapter')
    // None on the last page of a chapter
    expect(at(125, 0)).toBe('Page 125 of 456')
    // On one line whatever the width of the column, cut at its end, so its
    // text never changes the box of a page and the page always shows
    expect(container.querySelector('footer span')?.className).toContain(
      'truncate',
    )
  })
})

describe('the counter of the pages of a chapter', () => {
  const counter = (html: string) => (
    <PageCounterMemo
      book='a'
      chapter={1}
      layout='[1]'
      box={{ width: 300, height: 500 }}
      content={{ html, base: 'https://book.invalid/c1.xhtml' }}
      reading={READING_DEFAULTS.computer}
      focused={false}
      title='A'
      author={null}
      dispatch={(msg) => {
        sent.push(msg)
      }}
    />
  )

  it('lays the chapter out with the rules of the page of the reader, out of reach, and counts it once', () => {
    act(() => root.render(counter('<p>Some text.</p>')))
    const columns = container.querySelector(`[${PAGE_COLUMNS}]`)
    expect(columns).not.toBeNull()
    expect(columns?.closest('[aria-hidden="true"]')).not.toBeNull()
    // Not the chapter on screen, which the bookmarks are read from
    expect(container.querySelector('[data-chapter-area]')).toBeNull()
    // jsdom lays nothing out: the text is on one page
    expect(sent).toEqual([
      { _tag: 'PagesCounted', id: 'a', chapter: 1, layout: '[1]', count: 1 },
    ])
    act(() => root.render(counter('<p>Some text.</p>')))
    expect(sent).toHaveLength(1)
  })

  it('loads every image of the chapter, also on pages far out of sight, so none is counted with no height', () => {
    act(() =>
      root.render(counter('<p>Text.</p><p><img src="blob:x" alt=""></p>')),
    )
    expect(container.querySelector('img')?.getAttribute('loading')).toBe(
      'eager',
    )
    act(() => root.unmount())
    root = createRoot(container)
    act(() =>
      root.render(
        <PagedChapterMemo
          {...props()}
          content={{ ...content, html: '<p><img src="blob:x" alt=""></p>' }}
        />,
      ),
    )
    expect(container.querySelector('img')?.getAttribute('loading')).toBe(
      'eager',
    )
  })

  it('waits for its images, and counts with what loaded when one never does', () => {
    vi.useFakeTimers()
    try {
      const complete = vi
        .spyOn(HTMLImageElement.prototype, 'complete', 'get')
        .mockReturnValue(false)
      act(() => root.render(counter('<p><img src="blob:x" alt=""></p>')))
      expect(sent).toEqual([])
      act(() => vi.advanceTimersByTime(IMAGES_WAIT_MS))
      expect(sent).toMatchObject([{ _tag: 'PagesCounted', chapter: 1 }])
      complete.mockRestore()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the words of a bookmark', () => {
  const text = (html: string) => {
    const columns = document.createElement('div')
    columns.innerHTML = `<div class="article-content">${html}</div>`
    return columns
  }

  it('are found again whatever their case, accents and punctuation', () => {
    const found = findText(
      text('<p>“It was a dark,</p><p>and stormy night.”</p>'),
      'it was a DARK and stormy',
      0,
    )
    expect(found?.toString()).toBe('“It')
  })

  it('are found nearest the progress of the bookmark when they come back', () => {
    const columns = text(
      `<p>Once more. ${'word '.repeat(50)} Once more. ${'word '.repeat(50)}</p>`,
    )
    const first = findText(columns, 'Once more', 0)
    const last = findText(columns, 'Once more', 1)
    expect(first).not.toBeNull()
    expect(last).not.toBeNull()
    expect(first?.startOffset).toBeLessThan(last?.startOffset ?? 0)
  })

  it('are not found once the text changed, so the progress is taken', () => {
    expect(findText(text('<p>Another text.</p>'), 'It was', 0.5)).toBeNull()
  })
})

describe('the words at the top of a scroll', () => {
  // Three words a line, each line 20 pixels tall
  const area = () => {
    const element = document.createElement('div')
    element.innerHTML = `<div class="article-content"><p>${Array.from(
      { length: 30 },
      (_, index) => `w${index}`,
    ).join(' ')}</p></div>`
    Range.prototype.getBoundingClientRect = function (this: Range) {
      const index = Number(this.toString().slice(1))
      const top = Math.floor(index / 3) * 20
      return new DOMRect(0, top, 10, 20)
    }
    return element
  }

  it('are the first words of the first line shown, most of it below the top', () => {
    // The second line starts at 20: cut a little, it is still read there
    expect(wordsAtTop(area(), { top: 25, bottom: 500 })).toBe(
      'w3 w4 w5 w6 w7 w8 w9 w10 w11 w12 w13 w14',
    )
    // Cut more than half, the next line is the first one shown
    expect(wordsAtTop(area(), { top: 31, bottom: 500 })?.split(' ')[0]).toBe(
      'w6',
    )
  })

  it('are none with no text shown', () => {
    expect(wordsAtTop(area(), { top: 1000, bottom: 1500 })).toBeNull()
  })
})
