#!/usr/bin/env node
// Wrap data/*.json as JS files inside the APK (assets/www/data/*.js) so the game can fall back
// to a bundled copy of the question bank when GitHub is unreachable (WebView blocks fetch() on file://).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const OUT = path.join(ROOT, 'app', 'assets', 'www', 'data');

fs.mkdirSync(OUT, { recursive: true });
for (const f of fs.readdirSync(OUT)) fs.unlinkSync(path.join(OUT, f));

const cats = JSON.parse(fs.readFileSync(path.join(DATA, 'categories.json'), 'utf8'));
const head = 'window.TM_BUNDLE = window.TM_BUNDLE || {};\n';

fs.writeFileSync(path.join(OUT, 'categories.js'), head + 'window.TM_BUNDLE["categories"] = ' + JSON.stringify(cats) + ';\n');

let total = 0;
for (const c of cats.categories) {
  if (!c.file) continue;
  const list = JSON.parse(fs.readFileSync(path.join(DATA, c.file), 'utf8'));
  if (!Array.isArray(list) || list.length < 6) throw new Error('Bad data file: ' + c.file);
  total += list.length;
  fs.writeFileSync(path.join(OUT, c.id + '.js'), head + 'window.TM_BUNDLE[' + JSON.stringify(c.id) + '] = ' + JSON.stringify(list) + ';\n');
}
console.log('bundled', cats.categories.filter((c) => c.file).length, 'categories,', total, 'questions into', path.relative(ROOT, OUT));
