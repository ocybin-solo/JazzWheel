#!/usr/bin/env python3
"""bundle.py - make a single-file copy of an HTML page by inlining its local <script src="..."> files.

    python bundle.py index.html            ->  index-standalone.html
    python bundle.py index.html example-host.html

Why: a phone often can't load the .js files that sit beside a page (a file opened from the Files app,
a chat attachment, a download preview...). The -standalone copy has everything inside, so it opens anywhere.
Re-run it whenever you change index.html or any .js file.
"""
import re
import sys
import pathlib


def bundle(path):
    p = pathlib.Path(path)
    html = p.read_text(encoding='utf-8')

    def inline(m):
        src = m.group(1)
        if re.match(r'^[a-zA-Z][a-zA-Z0-9+.-]*:|^//', src):      # http(s):// links stay as they are
            return m.group(0)
        f = p.parent / src
        if not f.exists():
            print('  missing, left as a link:', src)
            return m.group(0)
        js = f.read_text(encoding='utf-8').replace('</script', '<\\/script')
        print('  inlined', src)
        return '<script>\n' + js + '\n</script>'

    out = re.sub(r'<script\s+src="([^"]+)"\s*>\s*</script>', inline, html)
    dest = p.with_name(p.stem + '-standalone.html')
    dest.write_text(out, encoding='utf-8')
    print('wrote', dest)


if __name__ == '__main__':
    for a in (sys.argv[1:] or ['index.html']):
        bundle(a)
