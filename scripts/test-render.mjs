#!/usr/bin/env node
// Part of `npm test`: builds the site into a temporary folder and checks how publication metadata
// renders: equal-contribution markers and their note, clean author names in every export, and the
// year every paper exposes to the year filter.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { loadPublications, filterYearsOf } from '../src/lib/pubs/index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const out = mkdtempSync(join(tmpdir(), 'render-test-'));
const SLUG = 'reflections-fragments-securing-llms-against-sequential-mosaic';
const EQUAL = ['Emanuele La Malfa', 'Saar Cohen', 'Gabriele La Malfa'];
const OTHERS = ['Mickel Liu', 'Christian Schroeder de Witt', 'Natasha Jaques', 'Michael J. Wooldridge'];
const NOTE = 'These authors contributed equally to this work.';
const step = (name) => console.log(`  ✔ ${name}`);
const read = (f) => readFileSync(join(root, 'src/data', f), 'utf8');
const profile = parse(read('profile.yaml'));
const pubs = loadPublications(read('publications.yaml'), { topics: Object.keys(profile.topics), themes: profile.themes.map((t) => t.id) });

try {
  execFileSync(join(root, 'node_modules/.bin/astro'), ['build', '--outDir', out], { cwd: root, stdio: 'pipe' });
  const page = (p) => readFileSync(join(out, p), 'utf8');
  const articles = (html) => html.split('<article').slice(1).map((a) => a.slice(0, a.indexOf('</article>')));
  /** Names followed by a superscript mark, in order (markup: <span class="an"><span>Name</span><sup class="mark">*</sup></span>). */
  const marked = (html) => [...html.matchAll(/<span[^>]*>([^<]+)<\/span>\s*<sup class="mark[^"]*"[^>]*>\s*\*\s*<\/sup>/g)].map((m) => m[1].trim());

  console.log('Rendering');
  // Listing.
  const list = page('publications/index.html');
  const entries = articles(list);
  const entry = entries.find((a) => a.includes(`href="/publications/${SLUG}/"`));
  assert.deepEqual(marked(entry), EQUAL, 'listing: exactly the three equal authors are marked, in order');
  assert.ok(entry.includes(NOTE), 'listing: the explanatory note is real text in the entry');
  for (const name of OTHERS) assert.ok(!marked(entry).includes(name));
  // Every other entry shows exactly the marks its own record defines: none, unless it has its own
  // equal-contribution note (so adding such a paper later needs no change here).
  for (const a of entries) {
    if (a === entry) continue;
    const id = a.match(/href="\/publications\/([^/"]+)\/"/)?.[1];
    const p = pubs.find((x) => x.id === id);
    const expected = p.authors.filter((au) => au.marks.includes('*')).map((au) => au.name);
    assert.deepEqual(marked(a), expected, `${id}: marked authors match its record`);
    if (expected.length === 0) assert.ok(!/class="mark|class="author-note/.test(a), `${id}: shows no marker or note`);
    else assert.ok(a.includes(NOTE), `${id}: shows the note for its own marked authors`);
  }
  step('listing: * on the three equal authors only, with the note; other papers show only what their records define');

  // Detail page.
  const detail = page(`publications/${SLUG}/index.html`);
  const head = detail.slice(detail.indexOf('<main'), detail.indexOf('ABSTRACT') > 0 ? detail.indexOf('ABSTRACT') : undefined);
  assert.deepEqual(marked(head), EQUAL, 'detail: exactly the three equal authors are marked');
  assert.ok(head.includes(NOTE), 'detail: the note is shown');
  assert.ok(head.includes('Emanuele La Malfa, Saar Cohen and Gabriele La Malfa contributed equally to this work.'), 'detail: one spoken note names the authors');
  assert.ok(/<sup class="mark[^"]*" aria-hidden="true"/.test(head), 'the symbol itself is hidden from assistive technology');
  step('detail page: markers, the note, and one spoken sentence naming the equal authors');

  // Exports and structured data keep names clean.
  const ld = [...detail.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
  const ldAuthors = JSON.stringify(ld).match(/"name":"[^"]*"/g) ?? [];
  assert.ok(ldAuthors.length > 0 && ldAuthors.every((n) => !n.includes('*')), 'JSON-LD names are clean');
  assert.ok(!/citation_author"[^>]*\*/.test(detail), 'citation meta names are clean');
  const bib = page('publications.bib');
  const authorLine = bib.split('\n').find((l) => l.includes('Emanuele La Malfa and Saar Cohen'));
  assert.equal(authorLine.trim(), `author        = {${[...EQUAL, ...OTHERS].join(' and ')}},`);
  assert.ok(!bib.includes('*'), 'BibTeX has no asterisks');
  // The Cite drawer's plain citation lists the names contiguously, with no symbols.
  const cite = entry.match(/Emanuele La Malfa, Saar Cohen, Gabriele La Malfa, Mickel Liu, Christian Schroeder de Witt, Natasha Jaques and Michael J\. Wooldridge\. Reflections and Fragments/);
  assert.ok(cite, 'the citation text lists all seven names, clean and in order');
  step('BibTeX, citation text and JSON-LD keep the author names clean and in order');

  // Every paper page: exactly the authors its record designates are marked and named in the spoken
  // note, and the marks never reach citation tags, JSON-LD or BibTeX. Any number of papers may have notes.
  let withNotes = 0;
  for (const p of pubs) {
    const html = page(`publications/${p.id}/index.html`);
    const top = html.slice(html.indexOf('<header class="head"'), html.indexOf('</header>', html.indexOf('<header class="head"')));
    const names = p.authors.map((a) => a.name);
    const expected = p.authorNotes.flatMap((n) => n.authors);
    assert.deepEqual(marked(top), expected, `${p.id}: paper page marks exactly the designated authors`);
    assert.equal(top.includes(NOTE), expected.length > 0, `${p.id}: the note appears only with marks`);
    for (const n of p.authorNotes) assert.ok(top.includes(n.spoken), `${p.id}: spoken note names the authors`);
    const article = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).find((x) => x['@type'] === 'ScholarlyArticle');
    assert.deepEqual(article.author.map((a) => a.name), names, `${p.id}: JSON-LD authors, clean and in order`);
    if (p.isAccepted) assert.deepEqual([...html.matchAll(/name="citation_author" content="([^"]*)"/g)].map((m) => m[1]), names, `${p.id}: Scholar authors, clean and in order`);
    if (!p.bibtex) assert.ok(bib.includes(`{${names.join(' and ')}}`), `${p.id}: BibTeX authors, clean and in order`);
    if (expected.length) withNotes++;
  }
  step(`all paper pages: marks, notes and exported author names match the records (${withNotes} with equal contribution)`);

  // Year filter: every paper with a year exposes it, including working papers (from their date).
  // Expectations come from the canonical data, so adding, accepting or publishing papers through
  // the CLI never requires editing this test; only a wrong or missing rendered year fails it.
  const byId = new Map(pubs.map((p) => [p.id, p]));
  const idOf = (a) => a.match(/href="\/publications\/([^/"]+)\/"/)?.[1];
  // The value the filter script reads (el.dataset.year); Astro writes an empty value as a bare attribute.
  const yearAttr = (a) => {
    const m = a.slice(0, a.indexOf('>')).match(/\sdata-year(?:="([^"]*)")?(?=[\s>]|$)/);
    return m ? (m[1] ?? '') : undefined;
  };
  assert.equal(entries.length, pubs.length, 'the listing renders one entry per publication');
  for (const a of entries) {
    const p = byId.get(idOf(a));
    assert.ok(p, `listing entry ${idOf(a)} corresponds to a publication record`);
    assert.equal(yearAttr(a), p.displayYear == null ? '' : String(p.displayYear), `${p.id}: data-year matches its record`);
  }
  const workingIds = pubs.filter((p) => p.isWorkingPaper).map((p) => p.id).sort();
  const renderedWorking = entries.filter((a) => /data-types="[^"]*\bworking-paper\b/.test(a));
  assert.deepEqual(renderedWorking.map(idOf).sort(), workingIds, 'exactly the working papers in the data are rendered as working papers');
  for (const a of renderedWorking) {
    const p = byId.get(idOf(a));
    assert.ok(p.date, `${p.id}: a working paper needs a date to have a year`);
    assert.equal(yearAttr(a), p.date.slice(0, 4), `${p.id}: working paper carries the year of its date`);
  }
  // The year chips are exactly the years papers expose, newest first.
  const facet = list.slice(list.indexOf('data-facet="year"'), list.indexOf('</div>', list.indexOf('data-facet="year"')));
  const chips = [...facet.matchAll(/data-value="([^"]*)"/g)].map((m) => m[1]);
  assert.deepEqual(chips, filterYearsOf(pubs).map(String), 'year filter offers every year a paper exposes, newest first');
  for (const a of entries) if (yearAttr(a)) assert.ok(chips.includes(yearAttr(a)), `${idOf(a)}: its year ${yearAttr(a)} has a filter chip`);
  step(`all ${entries.length} papers expose their year (${renderedWorking.length} working papers from their date); year chips ${chips.join(', ')}`);
} finally {
  rmSync(out, { recursive: true, force: true });
}
