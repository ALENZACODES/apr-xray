// Checks every external link in the README, the app and the legal sources. Needs the network.
import { readFileSync } from 'node:fs';
const files = ['README.md', 'index.html', 'src/legal/sources.js', ...(process.argv[2] ? process.argv.slice(2) : [])];
const urls = new Set(files.flatMap((f) => [...readFileSync(f, 'utf8').matchAll(/https?:\/\/[^\s)"'<>`]+/g)].map((m) => m[0].replace(/[.,]$/, ''))));
let bad = 0;
for (const u of urls) {
  if (/^http:\/\/localhost/.test(u)) continue;
  let code = 0;
  for (let attempt = 0; attempt < 3 && code !== 200; attempt++) {
    try { code = (await fetch(u, { redirect: 'follow', headers: { 'user-agent': 'Mozilla/5.0 link-check' } })).status; } catch (e) { code = String(e.cause?.code || e.message); }
  }
  const ok = code === 200;
  bad += !ok;
  console.log(`${ok ? 'OK ' : 'BAD'} ${code} ${u}`);
}
process.exit(bad ? 1 : 0);
