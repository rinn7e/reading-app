/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { htmlToParagraphs } from 'reader-ui/html/text'
import {
  excerptOf,
  foldText,
  hasEveryWord,
  markWords,
} from 'reader-ui/search/match'
import {
  type SearchEnv,
  type SearchHit,
  type SearchRequest,
} from 'reader-ui/search/search'

import { type Article, articleContent, articleTime } from './common/type/feed'
import { type Library } from './type'

// The search of the RSS reader: the articles kept on this device, in
// memory, newest first, a few hundred at a time so the page stays
// responsive. A result opens its article, by its id

// The text of an article as plain text, and folded, made once for each
// article: the HTML of its content (its summary when its feed gives none)
// read as text in paragraphs, as when it is copied. The article is a value
// that is never changed (marking it read makes a new one), so it keys its
// text as long as it is kept
interface ArticleText {
  title: string
  text: string
  folded: string
}

const TEXTS = new WeakMap<Article, ArticleText>()

const textOf = (article: Article): ArticleText => {
  const kept = TEXTS.get(article)
  if (kept !== undefined) {
    return kept
  }
  const content = articleContent(article)
  const text = content === '' ? article.summary : htmlToParagraphs(content)
  const made = {
    title: foldText(article.title),
    text,
    folded: foldText(text),
  }
  TEXTS.set(article, made)
  return made
}

// The articles a search goes through: of one feed, or of every feed
export const searchedArticles = (
  library: Library,
  scope: string | null,
): Article[] =>
  library.articles
    .filter((article) => scope === null || article.feedUrl === scope)
    .sort((a, b) => articleTime(b) - articleTime(a))

// An article as a result, when every word is in what is searched of it:
// its title, its content, or both together
export const articleHit = (
  article: Article,
  request: SearchRequest,
  feedTitle: string,
): SearchHit<string> | null => {
  const text = textOf(article)
  const inTitle = request.field !== 'content'
  const inContent = request.field !== 'title'
  const searched = `${inTitle ? text.title : ''}\n${inContent ? text.folded : ''}`
  return hasEveryWord(searched, request.words)
    ? {
        key: article.id,
        title: markWords(article.title, request.words),
        where: feedTitle,
        excerpt: inContent ? excerptOf(text.text, request.words) : null,
        target: article.id,
      }
    : null
}

// So many articles in a step at most, and about so long, before the page
// gets its turn
const PER_STEP = 400
const STEP_BUDGET_MS = 30

// The articles of the library by id, and the titles of their feeds, made
// once for an env, when a step first asks
const lookupsOf = (library: Library) => {
  const made: {
    articles?: Map<string, Article>
    titles?: Map<string, string>
  } = {}
  return () => {
    made.articles ??= new Map(library.articles.map((each) => [each.id, each]))
    made.titles ??= new Map(library.feeds.map((feed) => [feed.url, feed.title]))
    return { articles: made.articles, titles: made.titles }
  }
}

// The search goes through the ids of the articles of its scope, taken when
// it starts; an article gone meanwhile (its feed removed) is left out
export const searchEnvOf = (library: Library): SearchEnv<string> => {
  const lookups = lookupsOf(library)
  return {
    sources: (request) =>
      searchedArticles(library, request.scope).map((article) => article.id),
    search: (id, request) => {
      const { articles, titles } = lookups()
      const article = articles.get(id)
      if (article === undefined) {
        return Promise.resolve({ hits: [], skipped: true })
      }
      const hit = articleHit(
        article,
        request,
        titles.get(article.feedUrl) ?? article.feedUrl,
      )
      return Promise.resolve({
        hits: hit === null ? [] : [hit],
        skipped: false,
      })
    },
    per: PER_STEP,
    budgetMs: STEP_BUDGET_MS,
  }
}
