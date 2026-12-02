# Writes the source EPUB of a Kindle fixture of the tests: an original
# short text, two images made here, a nested table of contents and a link
# between chapters. See README.md for how the Kindle files are made from it.
import sys, zipfile, zlib, struct

def png(w, h, rgb):
    raw = b''.join(b'\x00' + bytes(rgb) * w for _ in range(h))
    def chunk(t, d):
        return struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d) & 0xffffffff)
    return (b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', w, h, 8, 2, 0, 0, 0))
            + chunk(b'IDAT', zlib.compress(raw, 9)) + chunk(b'IEND', b''))

def page(title, body):
    return f'''<?xml version="1.0" encoding="utf-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" lang="en">
<head><title>{title}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>
<body>{body}</body></html>'''

KEEPER = [
  ('c1.xhtml', 'The Harbour', '''<h1 id="harbour">The Harbour</h1>
<p>The ferry came in at dawn, slow as a <i>thought</i>, and the keeper of the lighthouse counted the gulls on its rail.</p>
<p class="pic"><img src="map.png" alt="A map of the bay"/></p>
<p>She wrote the count in a blue book, as she had every morning for eleven years.</p>
<h2 id="tide">The Tide Table</h2>
<p>High water at seven, low water at one. The table hung by the door, its corners soft with damp.</p>'''),
  ('c2.xhtml', 'The Storm', '''<h1 id="storm">The Storm</h1>
<p>By noon the sky had gone the colour of slate. See <a href="c1.xhtml#tide">the tide table</a> for why nobody sailed.</p>
<p>The wind took the washing, three shirts and a flag, and carried them over the point toward the quarry.</p>'''),
  ('c3.xhtml', 'The Letter', '''<h1 id="letter">The Letter</h1>
<p>A letter came with the evening boat, addressed in a hand she had not seen since the winter of the long frost.</p>
<blockquote><p>Keep the light burning. I am coming home by the northern road.</p></blockquote>
<p>Caf&#233; on the quay closed early; the na&#239;ve tourists went back to their rooms.</p>'''),
]
QUARRY = [
  ('c1.xhtml', 'Stone', '''<h1 id="harbour">Stone</h1>
<p>The quarry men cut granite in blocks the size of a cart, and the dust of it settled on every sill in the village.</p>
<h2 id="tide">The Foreman</h2>
<p>The foreman whistled twice for a blast and once for the end of the day.</p>'''),
  ('c2.xhtml', 'Water', '''<h1 id="storm">Water</h1>
<p>When the pit flooded in spring, the children sailed paper boats across it and called it the inland sea.</p>'''),
  ('c3.xhtml', 'Dust', '''<h1 id="letter">Dust</h1>
<p>Nobody remembers who first said the quarry was haunted; everybody remembers the sound of the bell.</p>'''),
]

BOOKS = {
    'keeper': (KEEPER, 'The Keeper of the Light', 'Ada Tester',
               ['The Harbour', 'The Tide Table', 'The Storm', 'The Letter']),
    'quarry': (QUARRY, 'Notes from the Quarry', 'Bo Sample',
               ['Stone', 'The Foreman', 'Water', 'Dust']),
}


def build(out, book):
    chapters, title, author, toc = BOOKS[book]
    z = zipfile.ZipFile(out, 'w')
    z.writestr(zipfile.ZipInfo('mimetype'), 'application/epub+zip')
    z.writestr('META-INF/container.xml', '''<?xml version="1.0"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
<rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>''')
    items = ''.join(f'<item id="{f[:-6]}" href="{f}" media-type="application/xhtml+xml"/>' for f, _, _ in chapters)
    spine = ''.join(f'<itemref idref="{f[:-6]}"/>' for f, _, _ in chapters)
    z.writestr('OEBPS/content.opf', f'''<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
<metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
<dc:identifier id="id">urn:uuid:7f3c2a10-5b1e-4c8d-9a61-2e0f4b7c9d01</dc:identifier>
<dc:title>{title}</dc:title>
<dc:creator>{author}</dc:creator>
<dc:language>en</dc:language>
<dc:publisher>R7E Test Press</dc:publisher>
<meta property="dcterms:modified">2026-01-01T00:00:00Z</meta>
<meta name="cover" content="cover"/>
</metadata>
<manifest>
<item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
<item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
<item id="style" href="style.css" media-type="text/css"/>
<item id="cover" href="cover.png" media-type="image/png" properties="cover-image"/>
<item id="map" href="map.png" media-type="image/png"/>
{items}
</manifest>
<spine toc="ncx">{spine}</spine>
</package>''')
    z.writestr('OEBPS/nav.xhtml', page('Contents', f'''<nav epub:type="toc"><ol>
<li><a href="c1.xhtml#harbour">{toc[0]}</a><ol><li><a href="c1.xhtml#tide">{toc[1]}</a></li></ol></li>
<li><a href="c2.xhtml#storm">{toc[2]}</a></li>
<li><a href="c3.xhtml#letter">{toc[3]}</a></li></ol></nav>'''))
    z.writestr('OEBPS/toc.ncx', f'''<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1"><head></head><docTitle><text>{title}</text></docTitle><navMap>
<navPoint id="n1" playOrder="1"><navLabel><text>{toc[0]}</text></navLabel><content src="c1.xhtml#harbour"/>
<navPoint id="n2" playOrder="2"><navLabel><text>{toc[1]}</text></navLabel><content src="c1.xhtml#tide"/></navPoint></navPoint>
<navPoint id="n3" playOrder="3"><navLabel><text>{toc[2]}</text></navLabel><content src="c2.xhtml#storm"/></navPoint>
<navPoint id="n4" playOrder="4"><navLabel><text>{toc[3]}</text></navLabel><content src="c3.xhtml#letter"/></navPoint>
</navMap></ncx>''')
    z.writestr('OEBPS/style.css', 'body { margin: 0 } p.pic { text-align: center } blockquote { font-style: italic }')
    z.writestr('OEBPS/cover.png', png(60, 90, (40, 90, 70)))
    z.writestr('OEBPS/map.png', png(40, 24, (200, 160, 60)))
    for f, t, b in chapters:
        z.writestr('OEBPS/' + f, page(t, b))
    z.close()


build(sys.argv[1], sys.argv[2])
