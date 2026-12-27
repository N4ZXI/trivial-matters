#!/usr/bin/env node
// Merge data/parts/<slug>-NN.json (10 x 100) into data/<slug>.json (1,000),
// validate everything, and write data/categories.json.
//
//   node scripts/build-data.mjs            merge + validate + write
//   node scripts/build-data.mjs --validate validate existing data/<slug>.json only
//
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DATA = path.join(ROOT, 'data');
const PARTS = path.join(DATA, 'parts');
const VALIDATE_ONLY = process.argv.includes('--validate');
const PER_CATEGORY = 1000;

export const CATEGORIES = [
  { id: 'music-60s', name: "60's Music", icon: '\u{1F3B8}', color: '#ff6b6b', tagline: 'Rock, Motown & the British Invasion' },
  { id: 'music-70s', name: "70's Music", icon: '\u{1F57A}', color: '#ffa94d', tagline: 'Disco, classic rock & punk' },
  { id: 'music-80s', name: "80's Music", icon: '\u{1F3B9}', color: '#c77dff', tagline: 'New wave, synth-pop & hair metal' },
  { id: 'music-90s', name: "90's Music", icon: '\u{1F4BF}', color: '#4dabf7', tagline: 'Grunge, hip-hop & boy bands' },
  { id: 'genx-tv', name: 'Gen-X TV Shows', icon: '\u{1F4FA}', color: '#38d9a9', tagline: 'Sitcoms, cartoons & prime time' },
  { id: 'politics', name: 'Politics', icon: '\u{1F3DB}\uFE0F', color: '#91a7ff', tagline: 'Civics, leaders & history' },
  { id: 'strange-words', name: 'Strange English Words', icon: '\u{1F524}', color: '#ffe066', tagline: 'Obscure words & weird meanings' },
  { id: 'random', name: 'Random', icon: '\u{1F3B2}', color: '#ff6bd6', tagline: 'Six from every category', mixOf: CATEGORIES_MIX() },
];
CATEGORIES[7].mixOf = CATEGORIES.slice(0, 7).map((c) => c.id);

function CATEGORIES_MIX() { return []; }

const BANNED = [/all of the above/i, /none of the above/i];

function norm(s) {
  return String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function isAscii(s) {
  return /^[\x20-\x7E]+$/.test(s);
}

function validateItems(items, label, seen, errors) {
  if (!Array.isArray(items)) {
    errors.push(`${label}: not an array`);
    return;
  }
  items.forEach((it, i) => {
    const where = `${label}[${i}]`;
    if (!it || typeof it !== 'object') { errors.push(`${where}: not an object`); return; }
    const keys = Object.keys(it).sort().join(',');
    if (keys !== 'answer,question,wrong') errors.push(`${where}: keys are ${keys}`);
    const { question, answer, wrong } = it;
    if (typeof question !== 'string' || question.trim().length < 8) errors.push(`${where}: bad question`);
    if (typeof answer !== 'string' || !answer.trim()) errors.push(`${where}: bad answer`);
    if (!Array.isArray(wrong) || wrong.length !== 3) { errors.push(`${where}: wrong must have 3 items`); return; }
    for (const w of wrong) if (typeof w !== 'string' || !w.trim()) errors.push(`${where}: bad wrong option`);
    const opts = [answer, ...wrong].map((o) => norm(o));
    if (new Set(opts).size !== 4) errors.push(`${where}: options not distinct: ${JSON.stringify([answer, ...wrong])}`);
    for (const s of [question, answer, ...wrong]) {
      if (typeof s === 'string' && !isAscii(s)) errors.push(`${where}: non-ASCII text: ${JSON.stringify(s)}`);
    }
    if (typeof question === 'string' && question.length > 160) errors.push(`${where}: question too long (${question.length})`);
    for (const s of [question, answer, ...wrong]) {
      if (typeof s === 'string' && BANNED.some((re) => re.test(s))) errors.push(`${where}: banned option text: ${s}`);
    }
    if (typeof question === 'string') {
      const nq = norm(question);
      if (seen.has(nq)) errors.push(`${where}: duplicate question (also in ${seen.get(nq)}): ${question}`);
      else seen.set(nq, where);
    }
  });
}

function main() {
  const errors = [];
  const seen = new Map();
  const summary = {};

  for (const cat of CATEGORIES) {
    if (cat.mixOf) continue;
    const outFile = path.join(DATA, cat.id + '.json');
    let items;
    if (VALIDATE_ONLY) {
      items = JSON.parse(fs.readFileSync(outFile, 'utf8'));
    } else {
      items = [];
      for (let n = 1; n <= 10; n++) {
        const part = path.join(PARTS, `${cat.id}-${String(n).padStart(2, '0')}.json`);
        const chunk = JSON.parse(fs.readFileSync(part, 'utf8'));
        if (chunk.length !== 100) errors.push(`${path.basename(part)}: ${chunk.length} items (expected 100)`);
        items.push(...chunk);
      }
      // Validate the merged list before writing.
      const before = errors.length;
      validateItems(items, cat.id, new Map(), errors);
      if (errors.length > before) continue;
      if (items.length !== PER_CATEGORY) errors.push(`${cat.id}: ${items.length} items (expected ${PER_CATEGORY})`);
      const body = '[\n' + items.map((it) => JSON.stringify(it)).join(',\n') + '\n]\n';
      fs.writeFileSync(outFile, body);
    }
    if (VALIDATE_ONLY) validateItems(items, cat.id, seen, errors);
    else {
      for (const it of items) seen.set(norm(it.question), cat.id);
    }
    if (items.length !== PER_CATEGORY) errors.push(`${cat.id}: ${items.length} items (expected ${PER_CATEGORY})`);
    summary[cat.id] = items.length;
  }

  if (!VALIDATE_ONLY) {
    const doc = {
      title: 'Trivial Matters',
      version: 1,
      questionsPerGame: 6,
      secondsPerQuestion: 20,
      updated: new Date().toISOString().slice(0, 10),
      categories: CATEGORIES.map((c) => {
        const o = { id: c.id, name: c.name, icon: c.icon, color: c.color, tagline: c.tagline };
        if (c.mixOf) { o.file = null; o.mixOf = c.mixOf; }
        else o.file = c.id + '.json';
        return o;
      }),
    };
    fs.writeFileSync(path.join(DATA, 'categories.json'), JSON.stringify(doc, null, 2) + '\n');
  }

  console.log('counts:', JSON.stringify(summary));
  console.log('total questions:', Object.values(summary).reduce((a, b) => a + b, 0));
  console.log('errors:', errors.length);
  for (const e of errors.slice(0, 60)) console.log('  -', e);
  process.exit(errors.length ? 1 : 0);
}

main();
