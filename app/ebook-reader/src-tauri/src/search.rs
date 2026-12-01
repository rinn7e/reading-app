// Copyright (C) 2026 Moremi Vannak
// SPDX-License-Identifier: MIT

//! The search of the text of a book, in the app: its chapters read one after
//! the other from its file, each turned into plain text, searched and
//! dropped, so neither the window nor the app ever holds the whole book (an
//! iPhone keeps little memory for an app). The window gives the chapters in
//! reading order and the words, and gets back the chapters found, each with
//! a piece of its text around the first word found, which it marks itself.
//!
//! The matching is the one of the window (`reader-ui/search/match`): case
//! and accents are ignored, and every word must be in the chapter, in any
//! order, a word found inside a longer one.

use std::io;

use serde::Serialize;
use unicode_normalization::char::is_combining_mark;
use unicode_normalization::UnicodeNormalization;

/// A chapter found: its index in the chapters given, and a piece of its text
/// around the first word found
#[derive(Serialize, Debug, Clone, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct ChapterFound {
    pub chapter: usize,
    pub excerpt: String,
}

/// So much text around the first word found, in characters: more than the
/// window shows, which cuts it again at spaces
const EXCERPT_BEFORE: usize = 120;
const EXCERPT_AFTER: usize = 300;

/// The soft hyphen (a word a book hyphenates, `&shy;`) and the zero-width
/// marks of a text: not letters, they go when a text is folded, so a word
/// they part is found whole, as in the window
const INVISIBLE: [char; 6] = [
    '\u{ad}', '\u{200b}', '\u{200c}', '\u{200d}', '\u{2060}', '\u{feff}',
];

/// One character folded: in lower case, with the marks of its letters taken
/// off. The final sigma, which lower case makes only at the end of a word,
/// is the plain sigma, so a word folds the same alone and in a sentence
fn fold_char(c: char, into: &mut String) {
    if INVISIBLE.contains(&c) {
        return;
    }
    for lower in c.to_lowercase() {
        for part in lower.nfd() {
            if !is_combining_mark(part) {
                into.push(if part == 'ς' { 'σ' } else { part });
            }
        }
    }
}

/// A text folded (`fold_char`)
pub fn fold(text: &str) -> String {
    let mut folded = String::with_capacity(text.len());
    for c in text.chars() {
        fold_char(c, &mut folded);
    }
    folded
}

/// The place in a text of a byte of the text folded (`fold`), found by
/// folding the text again up to it: each character folds on its own, so
/// the folded text is its characters folded one after the other, and a
/// search keeps no table of places, which would take 8 bytes a byte
fn place_in_text(text: &str, folded_at: usize) -> usize {
    let mut folded = String::new();
    for (at, c) in text.char_indices() {
        fold_char(c, &mut folded);
        if folded.len() > folded_at {
            return at;
        }
    }
    text.len()
}

/// The elements whose text is not read: the head of the page (its title
/// repeats the book), and scripts and styles
const SKIPPED: [&str; 3] = ["head", "script", "style"];

/// The elements that part their text from the text around them, as a block
/// does on screen; other tags (`<em>`, `<a>`) leave a word whole
const BLOCKS: [&str; 24] = [
    "p",
    "div",
    "br",
    "hr",
    "h1",
    "h2",
    "h3",
    "h4",
    "h5",
    "h6",
    "li",
    "ul",
    "ol",
    "tr",
    "td",
    "th",
    "blockquote",
    "pre",
    "section",
    "article",
    "aside",
    "figcaption",
    "dt",
    "dd",
];

/// Where a tag ends: its first `>` outside a quoted value of an attribute
/// (`<img alt="a > b">`); a quote never closed (`<img alt=don't>`, not
/// XHTML) leaves the first `>`, so the rest of the chapter is still read;
/// the end of the text for a tag never closed
fn tag_end(tag: &str) -> usize {
    let mut quote: Option<char> = None;
    for (at, c) in tag.char_indices() {
        match (quote, c) {
            (None, '>') => return at,
            (None, '"' | '\'') => quote = Some(c),
            (Some(open), _) if c == open => quote = None,
            _ => {}
        }
    }
    tag.find('>').unwrap_or(tag.len())
}

/// The name of a tag, in lower case, with no `/` and no namespace
fn tag_name(tag: &str) -> String {
    let name = tag
        .trim_start_matches('/')
        .split(|c: char| c.is_whitespace() || c == '/' || c == '>')
        .next()
        .unwrap_or("");
    name.rsplit(':').next().unwrap_or("").to_ascii_lowercase()
}

/// The text of the XHTML of a chapter: the text of its body, its entities
/// read as the window reads them (`html-escape`, the named entities of HTML
/// too), spaces collapsed as it is made, with a space where a block ends
pub fn html_text(html: &str) -> String {
    let mut text = Text::with_capacity(html.len() / 2);
    let mut skipping: Option<String> = None;
    let mut rest = html;
    while !rest.is_empty() {
        if let Some(after) = rest.strip_prefix("<!--") {
            rest = after.find("-->").map_or("", |end| &after[end + 3..]);
            continue;
        }
        if let Some(after) = rest.strip_prefix('<') {
            let end = tag_end(after);
            let tag = &after[..end];
            rest = after.get(end + 1..).unwrap_or("");
            let name = tag_name(tag);
            let closing = tag.starts_with('/');
            let self_closing = tag.ends_with('/');
            match &skipping {
                Some(skipped) if closing && *skipped == name => skipping = None,
                Some(_) => {}
                None if !closing && !self_closing && SKIPPED.contains(&name.as_str()) => {
                    skipping = Some(name)
                }
                None if BLOCKS.contains(&name.as_str()) => text.push(' '),
                None => {}
            }
            continue;
        }
        let end = rest.find('<').unwrap_or(rest.len());
        if skipping.is_none() {
            for c in html_escape::decode_html_entities(&rest[..end]).chars() {
                text.push(c);
            }
        }
        rest = &rest[end..];
    }
    text.done()
}

/// Text made with its spaces collapsed as it goes: one space between words,
/// none at the ends
struct Text {
    text: String,
    space: bool,
}

impl Text {
    fn with_capacity(capacity: usize) -> Text {
        Text {
            text: String::with_capacity(capacity),
            space: false,
        }
    }

    fn push(&mut self, c: char) {
        if c.is_whitespace() {
            self.space = !self.text.is_empty();
        } else {
            if self.space {
                self.text.push(' ');
                self.space = false;
            }
            self.text.push(c);
        }
    }

    fn done(self) -> String {
        self.text
    }
}

/// The piece of a text around a byte of it, on characters
fn excerpt_around(text: &str, at: usize) -> String {
    let start = text[..at]
        .char_indices()
        .rev()
        .nth(EXCERPT_BEFORE - 1)
        .map_or(0, |(i, _)| i);
    let end = text[at..]
        .char_indices()
        .nth(EXCERPT_AFTER)
        .map_or(text.len(), |(i, _)| at + i);
    text[start..end].to_owned()
}

/// One chapter searched, as its text: found when every word is in it, with
/// a piece of it around the first word found. It holds the text and the
/// text folded, about twice the text
pub fn search_text(text: &str, words: &[String]) -> Option<String> {
    let folded = fold(text);
    let first = words
        .iter()
        .map(|word| folded.find(word.as_str()))
        .collect::<Option<Vec<usize>>>()?
        .into_iter()
        .min()?;
    Some(excerpt_around(text, place_in_text(text, first)))
}

/// The chapters of a book (their files, in reading order) searched in
/// order, each read by `read`, made text and dropped before it is searched,
/// so a chapter takes about three times its text at most; a chapter that
/// cannot be read is left out. The words are folded by the window already
/// (`queryWords`), and folded again here, so a word sent some other way
/// matches all the same
pub fn search_chapters(
    mut read: impl FnMut(&str) -> io::Result<Vec<u8>>,
    chapters: &[String],
    words: &[String],
) -> Vec<ChapterFound> {
    let words: Vec<String> = words
        .iter()
        .map(|word| fold(word))
        .filter(|word| !word.is_empty())
        .collect();
    if words.is_empty() {
        return Vec::new();
    }
    chapters
        .iter()
        .enumerate()
        .filter_map(|(chapter, path)| {
            let text = {
                let bytes = read(path).ok()?;
                html_text(&String::from_utf8_lossy(&bytes))
            };
            search_text(&text, &words).map(|excerpt| ChapterFound { chapter, excerpt })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashMap;

    /// One chapter searched, as its XHTML
    fn search_chapter(html: &str, words: &[String]) -> Option<String> {
        search_text(&html_text(html), words)
    }

    fn words(typed: &[&str]) -> Vec<String> {
        typed.iter().map(|word| (*word).to_owned()).collect()
    }

    #[test]
    fn folds_case_and_accents_as_the_window_does() {
        assert_eq!(fold("Crème BRÛLÉE à Zürich"), "creme brulee a zurich");
        assert_eq!(fold("İstanbul"), "istanbul");
        // The final sigma folds as the sigma, alone or in a sentence
        assert_eq!(fold("ΛΌΓΟΣ"), fold("λόγος"));
        assert_eq!(fold("λόγος"), "λογοσ");
        // A soft hyphen and the zero-width marks go, so a word is found whole
        assert_eq!(fold("hy\u{ad}phen\u{200b}ated\u{feff}"), "hyphenated");
        assert_eq!(
            search_chapter("<p>a hy&shy;phen here</p>", &words(&["hyphen"])),
            Some("a hy\u{ad}phen here".to_owned())
        );
    }

    #[test]
    fn reads_the_text_of_the_body_with_its_entities() {
        let html = "<?xml version='1.0'?><html><head><title>Book</title>\
            <style>p { color: red }</style></head><body>\
            <h1>One</h1><p>Caf&eacute; &amp; cr&#232;me &#xE9;t&#233;</p>\
            <!-- a note --><p>dat<i>ing</i> <br/>perfect</p>\
            <script>var x = 1</script></body></html>";
        assert_eq!(html_text(html), "One Café & crème été dating perfect");
        // A `>` in a value of an attribute does not end its tag
        assert_eq!(
            html_text(r#"<p>A <img alt="a > b" src='x>.png'/> picture</p>"#),
            "A picture"
        );
        // A quote never closed in a tag that is not XHTML ends at its `>`
        assert_eq!(html_text("<p>A <img alt=don't> picture</p>"), "A picture");
        // An entity the window knows, written in a book of EPUB 2, is found
        assert!(search_chapter("<p>Caf&eacute; &rsquo;</p>", &words(&["cafe"])).is_some());
        // Its name is not a word of the text
        assert!(search_chapter("<p>it&rsquo;s</p>", &words(&["rsquo"])).is_none());
    }

    #[test]
    fn finds_a_chapter_with_every_word_in_any_order() {
        let html = "<p>Some text. Dating someone perfect is hard.</p>";
        assert!(search_chapter(html, &words(&["perfect", "dating"])).is_some());
        assert!(search_chapter(html, &words(&["perfect", "wedding"])).is_none());
        // Inside a longer word
        assert!(search_chapter(html, &words(&["dat"])).is_some());
        // Nothing typed finds nothing
        assert!(search_chapter(html, &[]).is_none());
    }

    #[test]
    fn cuts_a_piece_around_the_first_word_found() {
        let before = "word ".repeat(100);
        let after = "more ".repeat(100);
        let html = format!("<p>{before}Perfect, the end of it {after}</p>");
        let excerpt = search_chapter(&html, &words(&["perfect"])).unwrap();
        assert!(excerpt.contains("Perfect, the end"));
        assert_eq!(excerpt.chars().count(), EXCERPT_BEFORE + EXCERPT_AFTER);
        let start = excerpt.find("Perfect").unwrap();
        assert_eq!(excerpt[..start].chars().count(), EXCERPT_BEFORE);
    }

    #[test]
    fn keeps_the_place_of_a_word_where_folding_changes_the_length() {
        // Each ǆ folds to two letters
        let html = format!("<p>{} the Wörd here</p>", "ǆ".repeat(50));
        let excerpt = search_chapter(&html, &words(&["word"])).unwrap();
        assert!(excerpt.ends_with("the Wörd here"));
    }

    #[test]
    fn reads_each_chapter_once_in_order_and_leaves_out_one_that_fails() {
        let files: HashMap<&str, &str> = HashMap::from([
            ("c1.xhtml", "<p>nothing here</p>"),
            ("c3.xhtml", "<p>the perfect word</p>"),
        ]);
        let mut asked = Vec::new();
        let found = search_chapters(
            |name| {
                asked.push(name.to_owned());
                files
                    .get(name)
                    .map(|text| text.as_bytes().to_vec())
                    .ok_or_else(|| io::Error::other("gone"))
            },
            &words(&["c1.xhtml", "c2.xhtml", "c3.xhtml"]),
            &words(&["Perfect"]),
        );
        assert_eq!(asked, ["c1.xhtml", "c2.xhtml", "c3.xhtml"]);
        assert_eq!(
            found,
            [ChapterFound {
                chapter: 2,
                excerpt: "the perfect word".to_owned(),
            }]
        );
    }
}
