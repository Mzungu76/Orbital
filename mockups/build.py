# Incorpora i font (base64) nel template e scrive orbit-mockups.html
# Uso: python3 build.py <cartella con node_modules/@fontsource>
import base64, sys
root = sys.argv[1]
fonts = [
    ('Fraunces', 400, 'normal', 'fraunces'), ('Fraunces', 500, 'normal', 'fraunces'),
    ('Fraunces', 600, 'normal', 'fraunces'), ('Fraunces', 400, 'italic', 'fraunces'),
    ('Unbounded', 500, 'normal', 'unbounded'), ('Unbounded', 600, 'normal', 'unbounded'),
    ('Unbounded', 700, 'normal', 'unbounded'), ('Unbounded', 900, 'normal', 'unbounded'),
    ('Syne', 700, 'normal', 'syne'), ('Syne', 800, 'normal', 'syne'),
    ('Space Grotesk', 400, 'normal', 'space-grotesk'), ('Space Grotesk', 600, 'normal', 'space-grotesk'),
    ('Space Grotesk', 700, 'normal', 'space-grotesk'),
]
css = []
for fam, w, st, pkg in fonts:
    path = f"{root}/node_modules/@fontsource/{pkg}/files/{pkg}-latin-{w}-{st}.woff2"
    b = base64.b64encode(open(path, 'rb').read()).decode()
    css.append(f'@font-face{{font-family:"{fam}";font-weight:{w};font-style:{st};font-display:block;src:url(data:font/woff2;base64,{b}) format("woff2")}}')
t = open('template.html', encoding='utf8').read().replace('/*FONTS*/', '\n'.join(css))
open('orbit-mockups.html', 'w', encoding='utf8').write(t)
print(len(t) // 1024, 'KB')
