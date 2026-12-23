// The demo statements: samples/demo/*.pdf, the copy embedded in index.html (DEMO_STATEMENTS) and a fresh run
// of tools/make-demo-statements.js must all be the same bytes, so the demo button can't drift from the files.
//   node tests/demo-embed.test.js
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const ROOT = path.resolve(__dirname, '..'), DIR = path.join(ROOT, 'samples', 'demo');
let failures = 0;
const check = (label, ok, extra) => { if (!ok) failures++; console.log(`${ok ? 'pass' : 'FAIL'} ${label}${extra ? '  [' + extra + ']' : ''}`); };

const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const block = html.slice(html.indexOf('/* DEMO-STATEMENTS:BEGIN'), html.indexOf('/* DEMO-STATEMENTS:END */'));
const embedded = [...block.matchAll(/\['([^']+\.pdf)', '([A-Za-z0-9+/=]+)'\]/g)].map(m => [m[1], m[2]]);
const files = fs.readdirSync(DIR).filter(f => f.endsWith('.pdf')).sort();

check('18 statements: three banks, six months each', files.length === 18 && embedded.length === 18, `${files.length} files, ${embedded.length} embedded`);
check('index.html embeds exactly the files in samples/demo', JSON.stringify(embedded.map(e => e[0]).sort()) === JSON.stringify(files));
const stale = embedded.filter(([n, b64]) => !fs.existsSync(path.join(DIR, n)) || fs.readFileSync(path.join(DIR, n)).toString('base64') !== b64).map(e => e[0]);
check('every embedded copy is byte-identical to its file', !stale.length, stale.join(','));

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tf-demo-'));
execFileSync(process.execPath, [path.join(ROOT, 'tools', 'make-demo-statements.js'), tmp], { stdio: 'ignore' });
const drift = files.filter(f => !fs.readFileSync(path.join(tmp, f)).equals(fs.readFileSync(path.join(DIR, f))));
check('a fresh run of tools/make-demo-statements.js reproduces the files exactly', !drift.length, drift.join(','));
fs.rmSync(tmp, { recursive: true, force: true });

console.log(failures ? `\n${failures} FAILURE(S)` : '\nALL DEMO EMBED CHECKS PASSED');
process.exit(failures ? 1 : 0);
