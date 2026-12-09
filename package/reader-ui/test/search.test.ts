/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { type Cmd } from 'tea-cup-fp'
import { describe, expect, it, vi } from 'vitest'

import {
  excerptOf,
  firstMatchOf,
  foldText,
  hasEveryWord,
  highlightRanges,
  markWords,
  matchRanges,
  queryWords,
} from '../src/search/match'
import {
  MAX_HITS,
  type SearchBatch,
  type SearchEnv,
  type SearchHit,
  type SearchModel,
  type SearchMsg,
  type SearchRequest,
  foundWordsOf,
  hitsOf,
  initSearch,
  reopenSearch,
  requestOf,
  searchUpdate,
  stepOver,
} from '../src/search/search'
import { searchStatusText } from '../src/search/view'

const marked = (text: string, words: string[]) =>
  markWords(text, words)
    .filter((segment) => segment.marked)
    .map((segment) => segment.text)

describe('matching ignores case and accents', () => {
  it('folds case and the marks of letters', () => {
    expect(foldText('Crème BRÛLÉE à Zürich')).toBe('creme brulee a zurich')
    // The dotted capital I lowers to an i with a dot, which goes too
    expect(foldText('İstanbul')).toBe('istanbul')
    // The final sigma folds as the sigma, as in the search of the ebook
    // reader (`src-tauri/src/search.rs`)
    expect(foldText('ΛΌΓΟΣ')).toBe(foldText('λόγος'))
    expect(foldText('λόγος')).toBe('λογοσ')
    // A soft hyphen (a word a book hyphenates) and the zero-width marks of
    // a text are not letters: they go, so the word is found whole
    expect(foldText('hy\u00adphen\u200bated\ufeff')).toBe('hyphenated')
    expect(markWords('a hy\u00adphen', ['hyphen'])).toEqual([
      { text: 'a ', marked: false },
      { text: 'hy\u00adphen', marked: true },
    ])
  })

  it('reads the words typed, folded, each once, parted by anything else', () => {
    expect(queryWords('  Perfect,  dating  perfect ')).toEqual([
      'perfect',
      'dating',
    ])
    expect(queryWords('Café-crème')).toEqual(['cafe', 'creme'])
    expect(queryWords(' , ! ')).toEqual([])
  })

  it('finds a text only when every word is in it, in any order', () => {
    const title = foldText('Dating Perfect 10s')
    expect(hasEveryWord(title, queryWords('perfect dating'))).toBe(true)
    expect(hasEveryWord(title, queryWords('perfect dat'))).toBe(true)
    expect(hasEveryWord(title, queryWords('perfect wedding'))).toBe(false)
    // Nothing typed finds nothing
    expect(hasEveryWord(title, [])).toBe(false)
  })

  it('marks every word found, whatever its case and accents', () => {
    expect(marked('Le Café de la Gare, café noir', ['cafe'])).toEqual([
      'Café',
      'café',
    ])
    // Words that overlap make one mark
    expect(marked('perfection', ['perfect', 'fection'])).toEqual(['perfection'])
    expect(markWords('', ['a'])).toEqual([{ text: '', marked: false }])
  })

  it('keeps the marks on the right letters where folding changes the length', () => {
    // NFD makes two units of each of these, and a ligature stays one
    expect(marked('ǅ İzmir ﬁne', ['izmir'])).toEqual(['İzmir'])
  })
})

describe('an excerpt shows the first word found with some text around it', () => {
  const long = `${'Before the words. '.repeat(10)}Here the Perfect match is. ${'After the words. '.repeat(20)}`

  it('cuts at spaces, with an ellipsis where it cut', () => {
    const excerpt = excerptOf(long, ['perfect'])
    const text = excerpt?.map((segment) => segment.text).join('') ?? ''
    expect(text.startsWith('…')).toBe(true)
    expect(text.endsWith('…')).toBe(true)
    expect(text).toContain('Perfect match')
    expect(excerpt?.filter((s) => s.marked).map((s) => s.text)).toEqual([
      'Perfect',
    ])
    // Cut at spaces: no word cut in two
    expect(text.slice(1, -1).startsWith(' ')).toBe(false)
  })

  it('shows a short text whole', () => {
    expect(
      excerptOf('A perfect day', ['perfect'])
        ?.map((segment) => segment.text)
        .join(''),
    ).toBe('A perfect day')
  })

  it('keeps a word whole that an invisible mark parts', () => {
    expect(
      excerptOf('a hyphen\ufeffated word', ['hyphenated'])
        ?.filter((segment) => segment.marked)
        .map((segment) => segment.text),
    ).toEqual(['hyphenated'])
  })

  it('is none when no word is in the text', () => {
    expect(excerptOf(long, ['missing'])).toBeNull()
  })

  it('finds the place letter by letter when folding moved it', () => {
    // Each ǆ folds to two letters, so the whole text folded is longer
    const text = `${'ǆ'.repeat(200)} the word here`
    expect(
      excerptOf(text, ['word'])
        ?.filter((segment) => segment.marked)
        .map((segment) => segment.text),
    ).toEqual(['word'])
  })
})

describe('the words found in an article on screen', () => {
  it('start in its text, not in what the reader shows around it', () => {
    const area = document.createElement('div')
    area.innerHTML =
      '<header>Rust Blog · <h1>Rust news</h1></header>' +
      '<div class="article-content"><p>Some news about rust.</p></div>' +
      '<nav>Next</nav>'
    expect(firstMatchOf(area, ['rust'])?.toString()).toBe('rust')
    expect(
      firstMatchOf(area, ['rust'])?.startContainer.parentElement?.localName,
    ).toBe('p')
    expect(firstMatchOf(area, ['next'])).toBeUndefined()
  })

  it('are marked on screen while shown, and the marks taken away after', () => {
    const highlights = new Map<string, unknown>()
    class FakeHighlight {
      ranges: Range[]
      constructor(...ranges: Range[]) {
        this.ranges = ranges
      }
    }
    vi.stubGlobal('CSS', { highlights })
    vi.stubGlobal('Highlight', FakeHighlight)
    try {
      const root = document.createElement('div')
      root.innerHTML = '<p>A perfect day, perfect.</p>'
      const clear = highlightRanges(matchRanges(root, ['perfect']))
      const set = highlights.get('search-match')
      expect(set instanceof FakeHighlight && set.ranges.length).toBe(2)
      clear()
      expect(highlights.has('search-match')).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('are ranges of its text, in order', () => {
    const root = document.createElement('div')
    root.innerHTML =
      '<p>A <em>Perfect</em> day</p><p>Dating perfectly: crème</p>'
    const ranges = matchRanges(root, ['perfect', 'creme'])
    expect(ranges.map((range) => range.toString())).toEqual([
      'Perfect',
      'perfect',
      'crème',
    ])
  })
})

// The search, run step by step: each command is run, and the messages it
// sends are given back to the search, as tea-cup would
const hit = (key: string): SearchHit<string> => ({
  key,
  title: [{ text: key, marked: false }],
  where: 'Feed',
  excerpt: null,
  target: key,
})

const runCmd = async <M>(cmd: Cmd<M>): Promise<M[]> => {
  const sent: M[] = []
  cmd.execute((msg) => sent.push(msg))
  // The tasks of the command answer once their promises do
  for (let turn = 0; turn < 5; turn++) {
    await Promise.resolve()
  }
  return sent
}

// An env over a library of sources, each with its id and the keys of its
// results; the library can change, as feeds are read again
const envOf = (library: {
  sources: [string, string[]][]
}): SearchEnv<string> & { asked: [string, SearchRequest][] } => {
  const asked: [string, SearchRequest][] = []
  return {
    asked,
    sources: () => library.sources.map(([id]) => id),
    search: (source, request) => {
      asked.push([source, request])
      const keys = library.sources.find(([id]) => id === source)?.[1]
      return keys === undefined
        ? Promise.resolve({ hits: [], skipped: true })
        : Promise.resolve({ hits: keys.map(hit), skipped: false })
    },
    per: 1,
    budgetMs: 1000,
    turn: () => Promise.resolve(),
  }
}

// Runs a message and every message its commands send, until none is left,
// as long as the messages are not the pause after typing
const settle = async (
  msg: SearchMsg<string>,
  model: SearchModel<string>,
  env: SearchEnv<string>,
): Promise<SearchModel<string>> => {
  const [next, cmd] = searchUpdate(msg, model, env)
  const sent = (await runCmd(cmd)).filter((each) => each._tag !== 'Due')
  return sent.reduce<Promise<SearchModel<string>>>(
    async (done, each) => settle(each, await done, env),
    Promise.resolve(next),
  )
}

const typedIn = (env: SearchEnv<string>, query: string) =>
  searchUpdate(
    { _tag: 'QueryChanged', query },
    initSearch<string>(null),
    env,
  )[0]

const PERFECT: SearchRequest = {
  words: ['perfect'],
  scope: null,
  field: 'both',
}

describe('the search', () => {
  it('opens on the source on screen, or on everything', () => {
    expect(initSearch('feed-a').scope).toBe('feed-a')
    expect(initSearch(null)).toMatchObject({
      query: '',
      field: 'both',
      run: { _tag: 'Idle' },
    })
  })

  it('waits for a pause in the typing, then searches every source in steps', async () => {
    const env = envOf({
      sources: [
        ['s0', ['a1', 'a2']],
        ['s1', []],
        ['s2', ['c1']],
      ],
    })
    const typed = typedIn(env, 'Perfect')
    expect(typed.run._tag).toBe('Waiting')
    expect(env.asked).toEqual([])
    const done = await settle({ _tag: 'Due', seq: typed.seq }, typed, env)
    expect(env.asked).toEqual([
      ['s0', PERFECT],
      ['s1', PERFECT],
      ['s2', PERFECT],
    ])
    expect(done.run).toEqual({
      _tag: 'Done',
      request: PERFECT,
      hits: [hit('a1'), hit('a2'), hit('c1')],
      total: 3,
      skipped: 0,
    })
  })

  it('goes through the sources it took when it started, whatever changes meanwhile', async () => {
    const library: { sources: [string, string[]][] } = {
      sources: [
        ['s0', ['a1']],
        ['s1', ['b1']],
        ['s2', ['c1']],
      ],
    }
    const env = envOf(library)
    const typed = typedIn(env, 'x')
    const [searching, first] = searchUpdate(
      { _tag: 'Due', seq: typed.seq },
      typed,
      env,
    )
    const [answer] = await runCmd(first)
    // A source comes in at the front, as a feed read again adds newer
    // articles, after the first step
    library.sources = [['new', ['n1']], ...library.sources]
    const done =
      answer === undefined ? searching : await settle(answer, searching, env)
    expect(env.asked.map(([source]) => source)).toEqual(['s0', 's1', 's2'])
    expect(done.run._tag === 'Done' && done.run.total).toBe(3)
    // Each source once: no result twice, none skipped
    expect(hitsOf(done.run).map((each) => each.key)).toEqual(['a1', 'b1', 'c1'])
  })

  it('drops the answers of a search asked before the last one', async () => {
    const env = envOf({ sources: [['s0', ['a1']]] })
    const first = typedIn(env, 'one')
    const [second] = searchUpdate(
      { _tag: 'QueryChanged', query: 'one two' },
      first,
      env,
    )
    // The pause of the first word is over, after the second was typed
    const [late] = searchUpdate({ _tag: 'Due', seq: first.seq }, second, env)
    expect(late).toBe(second)
    const batch: SearchBatch<string> = {
      hits: [hit('old')],
      searched: 1,
      skipped: 0,
      next: null,
    }
    const [stale] = searchUpdate(
      {
        _tag: 'Found',
        seq: first.seq,
        request: requestOf(first),
        from: 0,
        batch,
      },
      second,
      env,
    )
    expect(stale).toBe(second)
  })

  it('drops a step of another search at the same count', async () => {
    const env = envOf({
      sources: [
        ['s0', ['a1']],
        ['s1', ['b1']],
        ['s2', ['c1']],
      ],
    })
    // A search for "one" took its first step, with its second step on its
    // way
    const one = typedIn(env, 'one')
    const [oneRun] = searchUpdate({ _tag: 'Due', seq: one.seq }, one, env)
    // Another search, "two", at the same count
    const two = typedIn(env, 'two')
    const [twoRun] = searchUpdate({ _tag: 'Due', seq: two.seq }, two, env)
    expect(twoRun.seq).toBe(oneRun.seq)
    const late: SearchMsg<string> = {
      _tag: 'Found',
      seq: oneRun.seq,
      request: requestOf(oneRun),
      from: 1,
      batch: { hits: [hit('old')], searched: 2, skipped: 0, next: 2 },
    }
    expect(searchUpdate(late, twoRun, env)[0]).toBe(twoRun)
    // Nor a step of the same words at another place than the one expected
    expect(
      searchUpdate({ ...late, request: requestOf(twoRun) }, twoRun, env)[0],
    ).toBe(twoRun)
  })

  it('keeps the words of the results shown while it waits for the next ones', async () => {
    const env = envOf({ sources: [['s0', ['a1']]] })
    const typed = typedIn(env, 'perfect')
    const done = await settle({ _tag: 'Due', seq: typed.seq }, typed, env)
    const [waiting] = searchUpdate(
      { _tag: 'QueryChanged', query: 'perfect cake' },
      done,
      env,
    )
    expect(hitsOf(waiting.run)).toEqual([hit('a1')])
    // A result picked now is a result of "perfect", and marks it alone
    expect(foundWordsOf(waiting.run)).toEqual(['perfect'])
    expect(requestOf(waiting).words).toEqual(['perfect', 'cake'])
  })

  it('searches again at once in another source or field', async () => {
    const env = envOf({ sources: [['s0', ['a1']]] })
    const typed = typedIn(env, 'word')
    const done = await settle(
      { _tag: 'FieldChanged', field: 'title' },
      typed,
      env,
    )
    expect(requestOf(done)).toEqual({
      words: ['word'],
      scope: null,
      field: 'title',
    })
    const narrowed = await settle(
      { _tag: 'ScopeChanged', scope: 'feed-a' },
      done,
      env,
    )
    expect(env.asked.at(-1)?.[1].scope).toBe('feed-a')
    expect(narrowed.run._tag).toBe('Done')
  })

  it('clears the results when the words are erased', () => {
    const env = envOf({ sources: [] })
    const [cleared] = searchUpdate(
      { _tag: 'QueryChanged', query: ' ' },
      typedIn(env, 'x'),
      env,
    )
    expect(cleared.run).toEqual({ _tag: 'Idle' })
  })

  it('stops at the most results it shows', async () => {
    const many = Array.from(
      { length: MAX_HITS + 50 },
      (_, n): [string, string[]] => [`s${n}`, [`h${n}`]],
    )
    const env = envOf({ sources: many })
    const typed = typedIn(env, 'h')
    const done = await settle({ _tag: 'Due', seq: typed.seq }, typed, env)
    expect(done.run._tag).toBe('Done')
    expect(hitsOf(done.run).length).toBe(MAX_HITS)
    expect(env.asked.length).toBe(MAX_HITS)
  })
})

// Every source and result still here
const allHere = { isSource: () => true, isFound: () => true }

describe('the search kept when its dialog closes', () => {
  const searched = async (env: SearchEnv<string>) => {
    const typed = typedIn(env, 'perfect')
    return settle({ _tag: 'Due', seq: typed.seq }, typed, env)
  }

  it('marks the result picked, and where the list was scrolled', async () => {
    const env = envOf({ sources: [['s0', ['a1', 'a2']]] })
    const done = await searched(env)
    const [picked] = searchUpdate({ _tag: 'Pick', hit: hit('a2') }, done, env)
    expect(picked.picked).toBe('a2')
    const [scrolled] = searchUpdate(
      { _tag: 'Scrolled', top: 300, request: PERFECT },
      picked,
      env,
    )
    expect(scrolled.scroll).toBe(300)
    // A scroll of a list of other results is not this one
    expect(
      searchUpdate(
        { _tag: 'Scrolled', top: 10, request: { ...PERFECT, field: 'title' } },
        scrolled,
        env,
      )[0],
    ).toBe(scrolled)
  })

  it('opens again as it was left, with no new search', async () => {
    const env = envOf({ sources: [['s0', ['a1', 'a2']]] })
    const done = await searched(env)
    const left = {
      ...searchUpdate({ _tag: 'Pick', hit: hit('a2') }, done, env)[0],
      scroll: 300,
    }
    const asked = env.asked.length
    const [opened, cmd] = reopenSearch(left, 'feed-on-screen', allHere, env)
    expect(opened).toBe(left)
    expect(await runCmd(cmd)).toEqual([])
    expect(env.asked.length).toBe(asked)
  })

  it('opens a new search on the source on screen, and one with no words there too, keeping its field', () => {
    const env = envOf({ sources: [] })
    expect(reopenSearch(initSearch(null), 'feed-a', allHere, env)[0]).toEqual(
      initSearch('feed-a'),
    )
    const empty = { ...initSearch<string>(null), field: 'title' as const }
    expect(reopenSearch(empty, 'feed-a', allHere, env)[0]).toMatchObject({
      scope: 'feed-a',
      field: 'title',
    })
  })

  it('searches everything again when the source searched is gone', async () => {
    const env = envOf({ sources: [['s0', ['a1']]] })
    const typed = typedIn(env, 'perfect')
    const narrowed = await settle(
      { _tag: 'ScopeChanged', scope: 'gone' },
      typed,
      env,
    )
    const [opened, cmd] = reopenSearch(
      narrowed,
      null,
      { isSource: (id) => id !== 'gone', isFound: () => true },
      env,
    )
    expect(opened.scope).toBeNull()
    expect(opened.run._tag).toBe('Searching')
    expect((await runCmd(cmd)).map((each) => each._tag)).toEqual(['Found'])
  })

  it('searches again when a result leads to a target gone meanwhile', async () => {
    const env = envOf({ sources: [['s0', ['a1', 'a2']]] })
    const done = await searched(env)
    const asked = env.asked.length
    const [opened, cmd] = reopenSearch(
      done,
      null,
      { isSource: () => true, isFound: (target) => target !== 'a2' },
      env,
    )
    expect(opened.run._tag).toBe('Searching')
    expect(opened.seq).toBe(done.seq + 1)
    await runCmd(cmd)
    expect(env.asked.length).toBe(asked + 1)
  })

  it('goes on with a search still running while its dialog is closed', async () => {
    const env = envOf({
      sources: [
        ['s0', ['a1']],
        ['s1', ['b1']],
      ],
    })
    const typed = typedIn(env, 'perfect')
    // The first step on its way when the dialog closed: it lands in the
    // search kept, and the next steps follow
    const [running, cmd] = searchUpdate(
      { _tag: 'Due', seq: typed.seq },
      typed,
      env,
    )
    const [first] = await runCmd(cmd)
    if (first === undefined) {
      throw new Error('no step')
    }
    const done = await settle(first, running, env)
    expect(done.run).toMatchObject({
      _tag: 'Done',
      hits: [hit('a1'), hit('b1')],
    })
    expect(reopenSearch(done, null, allHere, env)[0]).toBe(done)
  })

  it('starts afresh, forgetting the result picked and the scroll, on new words or a cleared field', async () => {
    const env = envOf({ sources: [['s0', ['a1']]] })
    const left = {
      ...searchUpdate(
        { _tag: 'Pick', hit: hit('a1') },
        await searched(env),
        env,
      )[0],
      scroll: 300,
    }
    const [cleared] = searchUpdate(
      { _tag: 'QueryChanged', query: '' },
      left,
      env,
    )
    expect(cleared).toMatchObject({
      run: { _tag: 'Idle' },
      picked: null,
      scroll: 0,
    })
    const [typed] = searchUpdate(
      { _tag: 'QueryChanged', query: 'cake' },
      left,
      env,
    )
    // The results shown stay, picked, until the new search starts
    expect(typed.picked).toBe('a1')
    const [started] = searchUpdate({ _tag: 'Due', seq: typed.seq }, typed, env)
    expect(started).toMatchObject({
      run: { _tag: 'Searching' },
      picked: null,
      scroll: 0,
    })
  })
})

describe('a step of the search', () => {
  it('searches up to its count of sources, and counts the ones left out', async () => {
    const batch = await stepOver(
      ['a', 'skip', 'fail', 'b', 'c'],
      0,
      (source) =>
        source === 'skip'
          ? Promise.resolve({ hits: [hit('title')], skipped: true })
          : source === 'fail'
            ? Promise.reject(new Error('gone'))
            : Promise.resolve({ hits: [hit(source)], skipped: false }),
      { per: 4, budgetMs: 1000, turn: () => Promise.resolve() },
    )
    expect(batch).toEqual({
      hits: [hit('a'), hit('title'), hit('b')],
      searched: 4,
      skipped: 2,
      next: 4,
    })
  })

  it('ends early once its time is spent, after one source at least', async () => {
    const clock = { now: 0 }
    const batch = await stepOver(
      ['a', 'b', 'c'],
      1,
      (source) => {
        clock.now += 100
        return Promise.resolve({ hits: [hit(source)], skipped: false })
      },
      {
        per: 10,
        budgetMs: 50,
        now: () => clock.now,
        turn: () => Promise.resolve(),
      },
    )
    expect(batch.hits).toEqual([hit('b')])
    expect(batch.next).toBe(2)
  })
})

describe('the line on how far the search is', () => {
  const texts = {
    everything: 'Every book',
    sourceOne: 'book',
    sourceMany: 'books',
    skippedOne: 'book of Google Drive not downloaded here',
    skippedMany: 'books of Google Drive not downloaded here',
  }

  it('says how many sources are searched, and the ones left out', () => {
    expect(
      searchStatusText(
        {
          _tag: 'Searching',
          request: PERFECT,
          sources: Array.from({ length: 10 }, (_, n) => `s${n}`),
          hits: [],
          searched: 3,
          skipped: 1,
        },
        texts,
      ),
    ).toBe(
      'Searching: 3 of 10 books (1 book of Google Drive not downloaded here)',
    )
    expect(
      searchStatusText(
        {
          _tag: 'Done',
          request: PERFECT,
          hits: [hit('a')],
          total: 1,
          skipped: 0,
        },
        texts,
      ),
    ).toBe('1 result in 1 book')
    expect(
      searchStatusText(
        { _tag: 'Done', request: PERFECT, hits: [], total: 4, skipped: 0 },
        texts,
      ),
    ).toBe('No results in 4 books')
    expect(
      searchStatusText(
        {
          _tag: 'Done',
          request: PERFECT,
          hits: Array.from({ length: MAX_HITS }, (_, n) => hit(`h${n}`)),
          total: 900,
          skipped: 0,
        },
        texts,
      ),
    ).toBe(`The first ${MAX_HITS} results`)
  })
})
