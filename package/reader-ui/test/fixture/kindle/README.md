# Kindle books of the tests

Small Kindle books made for the tests of the converter (`src/mobi/`), from
an original short text written for them, with no DRM:

- `keeper-mobi6.mobi`: MOBI 6, its text compressed with PalmDOC.
- `quarry-mobi6.mobi`: MOBI 6 of another text, its text not compressed.
- `keeper-kf8.azw3`: KF8 (AZW3).
- `keeper-both.mobi`: a MOBI that holds both, its MOBI 6 part then its KF8
  part.

`keeper-mobi6.epub` and `keeper-kf8.epub` are the EPUB books the converter
writes for the first and the third: the tests of the apps read them as the
converted copies (the search of the app, the reader of the window), and
`test/mobi.test.ts` holds the converter to them.

`make-source.py` writes the source EPUB of each text; Calibre
(`ebook-convert`, only to make the files) turns it into the Kindle formats:

```bash
python3 make-source.py keeper.epub keeper
python3 make-source.py quarry.epub quarry
ebook-convert keeper.epub keeper-mobi6.mobi --mobi-file-type old
ebook-convert quarry.epub quarry-mobi6.mobi --mobi-file-type old --dont-compress
ebook-convert keeper.epub keeper-kf8.azw3
ebook-convert keeper.epub keeper-both.mobi --mobi-file-type both
```

Calibre writes the time of the conversion into each file, so a file made
again differs from the one kept: the tests pin the EPUB bytes of the files
kept here.
