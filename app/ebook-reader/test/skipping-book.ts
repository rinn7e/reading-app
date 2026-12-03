/*
 * Copyright (C) 2026 Moremi Vannak
 * SPDX-License-Identifier: MIT
 */
import { strToU8, zipSync } from 'fflate'

const CONTAINER = `<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles>
</container>`

const chapter = (title: string, body: string) =>
  `<?xml version="1.0" encoding="utf-8"?>
<html xmlns="http://www.w3.org/1999/xhtml"><head><title>${title}</title></head>
<body>${body}</body></html>`

// A book whose contents skip chapters of its spine: a cover before every
// entry, "The Opener" between "Opening" and "Rambling", whose heading names
// it, and a last page with no heading at all
export const skippingBook = (nav = true) =>
  zipSync({
    mimetype: strToU8('application/epub+zip'),
    'META-INF/container.xml': strToU8(CONTAINER),
    'OEBPS/content.opf': strToU8(`<?xml version="1.0"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Gaps</dc:title></metadata>
  <manifest>
    ${nav ? '<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>' : ''}
    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>
    <item id="c1" href="opening.xhtml" media-type="application/xhtml+xml"/>
    <item id="c2" href="opener.xhtml" media-type="application/xhtml+xml"/>
    <item id="c3" href="rambling.xhtml" media-type="application/xhtml+xml"/>
    <item id="end" href="end.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine><itemref idref="cover"/><itemref idref="c1"/><itemref idref="c2"/><itemref idref="c3"/><itemref idref="end"/></spine>
</package>`),
    'OEBPS/nav.xhtml': strToU8(`<?xml version="1.0"?>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><body>
  <nav epub:type="toc"><ol>
    <li><a href="opening.xhtml">Opening</a></li>
    <li><a href="rambling.xhtml">Rambling</a></li>
  </ol></nav>
</body></html>`),
    'OEBPS/cover.xhtml': strToU8(
      chapter('Cover', '<div><img src="cover.png" alt="A picture"/></div>'),
    ),
    'OEBPS/opening.xhtml': strToU8(
      chapter('Gaps', '<h1>Opening</h1><p>One.</p>'),
    ),
    'OEBPS/opener.xhtml': strToU8(
      chapter('Gaps', '<p>Before</p><h2> The <i>Opener</i> </h2><p>Two.</p>'),
    ),
    'OEBPS/rambling.xhtml': strToU8(
      chapter('Gaps', '<h1>Rambling</h1><p>Three.</p>'),
    ),
    'OEBPS/end.xhtml': strToU8(chapter('Gaps', '<p>The end.</p>')),
  })
