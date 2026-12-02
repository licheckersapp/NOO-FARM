// All app scripts share one page, so a name declared twice in two files breaks the whole app.
// This joins them in the order index.html loads them and asks Node to parse the result.
const fs = require('fs'), path = require('path'), { execFileSync } = require('child_process');
const root = path.join(__dirname, '..');
const files = [...fs.readFileSync(path.join(root, 'index.html'), 'utf8').matchAll(/src="(js\/(?!vendor)[^"]+)"/g)].map(m => m[1]);
const out = path.join(require('os').tmpdir(), 'noo-all-scripts.js');
fs.writeFileSync(out, files.map(f => `// ${f}\n${fs.readFileSync(path.join(root, f), 'utf8')}`).join('\n'));
try { execFileSync(process.execPath, ['--check', out], { stdio: 'pipe' }); console.log(`OK: ${files.length} scripts load together.`); }
catch (e) { console.error(String(e.stderr)); process.exit(1); }
