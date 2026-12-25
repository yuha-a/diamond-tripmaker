from pathlib import Path
root=Path(__file__).resolve().parent
web=root/'web'
scripts='\n'.join((web/n).read_text(encoding='utf-8') for n in ['planner.js','photos.js','routes.js','route-ui.js','app.js'])
assert '</script>' not in scripts.lower()
(root/'index.html').write_text((web/'template.html').read_text(encoding='utf-8').replace('/* APP_SOURCE */',scripts),encoding='utf-8')
