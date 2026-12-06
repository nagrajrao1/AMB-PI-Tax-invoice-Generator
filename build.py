"""Build outputs from index.html + assets:  python3 build.py

1. Ambadnya-Invoice-Generator.html  one self-contained file (works offline)
2. web/index.html                    the page published as the online version
                                     (scripts and logo are published beside it)
"""
import re, base64

src = open('index.html').read()
css = open('assets/styles.css').read()
mark = 'data:image/png;base64,' + base64.b64encode(open('assets/logo-mark.png', 'rb').read()).decode()

# 1. single file
h = src.replace('<link rel="stylesheet" href="assets/styles.css" />', '<style>\n' + css + '\n</style>')
h = h.replace('assets/logo-mark.png', mark)
h = re.sub(r'<script src="(?!https?:)([^"]+)"></script>',
           lambda m: '<script>\n' + open(m.group(1)).read().replace('</script', '<\\/script') + '\n</script>', h)
assert 'src="assets' not in h and 'href="assets' not in h
open('Ambadnya-Invoice-Generator.html', 'w').write(h)
print('Built Ambadnya-Invoice-Generator.html', len(h) // 1024, 'KB')

# 2. hosted page: content only (the host adds doctype/head/body)
title = '<title>Ambadnya Invoice Generator</title>'
body = re.search(r'<body>(.*)</body>', src, re.S).group(1)
page = title + '\n<style>\n' + css + '\n</style>\n' + body
import os; os.makedirs('web', exist_ok=True)
open('web/index.html', 'w').write(page)
print('Built web/index.html', len(page) // 1024, 'KB')
