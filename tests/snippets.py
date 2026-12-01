"""Writes the README's Service snippets into a site: snippets.py <README> <site> [--js]
Each ```ts block whose first line is `// <path>` goes to <site>/<path>. With --js, as .js, the imports and the types dropped,
as the README tells a JavaScript app to."""
import re, sys
from pathlib import Path
readme, site = Path(sys.argv[1]).read_text(), Path(sys.argv[2])
js = '--js' in sys.argv
for block in re.findall(r"```ts\n(// (src/\S+)\n.*?)```", readme, re.S):
    code, rel = block
    if js:
        rel = rel[:-3] + '.js'
        code = '\n'.join(l for l in code.split('\n') if not l.startswith('import type'))
        code = code.replace('({ strapi }: { strapi: Core.Strapi }): Core.Controller =>', '({ strapi }) =>').replace(' as DatacircleService', '')
        code = code.replace('export default ', 'module.exports = ')
    out = site / rel
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(code)
    print('wrote', out)
