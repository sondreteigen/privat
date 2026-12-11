'use strict';
// Bundle the browser sources into a single offline document.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');

const root = path.resolve(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, 'src', file), 'utf8').replace(/^\uFEFF/, '');
const scripts = [];
const logo = 'data:image/svg+xml;base64,' + Buffer.from(read('logo.svg')).toString('base64');
const html = read('index.html')
  .replaceAll('logo.svg', logo)
  .replace('<link rel="stylesheet" href="style.css">', () => '<style>\n' + read('style.css') + '\n</style>')
  .replace(/<script defer src="([a-z]+\.js)"><\/script>/g, (_, file) => {
    const code = read(file);
    assert(!/<\/script>/i.test(code), file + ' contains a closing script tag');
    scripts.push('<script>\n' + code + '\n</script>');
    return '';
  })
  .replace('</body>', () => scripts.join('\n') + '\n</body>');

assert.equal(scripts.length, 5);
assert(!/<script[^>]*\bsrc=|<link rel="stylesheet"/i.test(html));
assert(!html.includes('\uFFFD'));
const file = path.join(root, 'Parallax-Monte-Carlo.html');
if (process.argv.includes('--check')) {
  const lf = text => text.replace(/\r\n/g, '\n');
  assert.equal(lf(fs.readFileSync(file, 'utf8')), lf(html), 'Run node scripts/build.cjs to update the bundle.');
  console.log('The offline document matches the source files.');
} else {
  fs.writeFileSync(file, html, 'utf8');
  console.log('Wrote Parallax-Monte-Carlo.html (' + Buffer.byteLength(html) + ' bytes).');
}
