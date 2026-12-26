#!/usr/bin/env node
// Part of `npm test`: one synthetic paper is taken through its whole life — working paper → under
// review → accepted with minor revisions → accepted (to appear) → published — and the site is
// rebuilt from a temporary copy of the data at each stage (the real data file is never changed).
// One more stage is an accepted paper with nothing public yet: no abstract, PDF, arXiv id, DOI or link.
// The paper's year is one past the newest year in the real data, so every run also checks that a
// brand-new year is introduced correctly (year group, ordering, filter chip). All expectations are
// derived from the data, never from today's publication counts.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from 'yaml';
import { loadPublications, filterYearsOf, typeCounts } from '../src/lib/pubs/index.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const tmp = mkdtempSync(join(tmpdir(), 'lifecycle-render-'));
const real = readFileSync(join(root, 'src/data/publications.yaml'), 'utf8');
const profile = parse(readFileSync(join(root, 'src/data/profile.yaml'), 'utf8'));
const load = (text) => loadPublications(text, { topics: Object.keys(profile.topics), themes: profile.themes.map((t) => t.id) });
const NEW = String(Math.max(...filterYearsOf(load(real))) + 1);
const ID = 'fixture-lifecycle-paper';
const VENUE = { name: 'Proceedings of the Test Conference on Artificial Intelligence', acronym: 'TCAI' };
const JOURNAL = { name: 'Journal of Artificial Intelligence Research', acronym: 'JAIR' };
const head = `- id: ${ID}\n  title: A Paper Through Its Whole Life (Test Fixture)\n  authors: [Saar Cohen, Noa Agmon]\n  themes: [fair-allocation]\n`;
const venue = (v) => `  venue:\n    name: ${v.name}\n    acronym: ${v.acronym}\n`;
const arxiv = `  links:\n    arxiv: "2601.99999"\n`;
const step = (name) => console.log(`  ✔ ${name}`);

// section: the listing group the paper belongs in; tag: the bracketed status after the venue.
const STAGES = [
  { name: 'Working paper', yaml: `  type: working-paper\n  date: ${NEW}-01-15\n${arxiv}`, stage: 'working', section: 'wp-h', types: ['working-paper'], year: NEW, tag: null },
  { name: 'Under review', yaml: `  status: under-review\n`, stage: 'review', section: 'ur-h', types: [], year: '', tag: null },
  { name: 'Accepted with Minor Revisions', yaml: `  type: journal\n  status: accepted-minor-revisions\n  year: ${NEW}\n${venue(JOURNAL)}`, stage: 'conditional', section: 'pub-h', types: ['journal'], year: NEW, tag: 'Accepted with Minor Revisions', venue: JOURNAL },
  { name: 'Accepted / To Appear', yaml: `  type: conference\n  status: to-appear\n  year: ${NEW}\n  date: ${NEW}-01-15\n${venue(VENUE)}${arxiv}`, stage: 'accepted', section: 'pub-h', types: ['conference'], year: NEW, tag: 'To Appear', venue: VENUE },
  { name: 'Accepted, nothing public yet', yaml: `  type: conference\n  status: to-appear\n  presentation: oral\n  year: ${NEW}\n${venue(VENUE)}`, stage: 'accepted', section: 'pub-h', types: ['conference'], year: NEW, tag: 'To Appear', venue: VENUE, bare: true },
  { name: 'Published', yaml: `  type: conference\n  year: ${NEW}\n  date: ${NEW}-01-15\n${venue(VENUE)}${arxiv}`, stage: 'accepted', section: 'pub-h', types: ['conference'], year: NEW, tag: null, venue: VENUE },
];

const openTag = (a) => a.slice(0, a.indexOf('>'));
const attr = (a, name) => {
  const m = openTag(a).match(new RegExp(`\\s${name}(?:="([^"]*)")?(?=[\\s>]|$)`));
  return m ? (m[1] ?? '') : undefined;
};

try {
  console.log(`Publication lifecycle (synthetic paper, new year ${NEW})`);
  for (const s of STAGES) {
    const text = real.trimEnd() + '\n\n' + head + s.yaml;
    const pubs = load(text);
    const file = join(tmp, 'publications.yaml');
    const out = join(tmp, 'site');
    writeFileSync(file, text);
    rmSync(out, { recursive: true, force: true });
    execFileSync(join(root, 'node_modules/.bin/astro'), ['build', '--outDir', out], { cwd: root, stdio: 'pipe', env: { ...process.env, PUBS_FILE: file } });
    const list = readFileSync(join(out, 'publications/index.html'), 'utf8');
    const entries = list.split('<article').slice(1).map((a) => a.slice(0, a.indexOf('</article>')));
    const idOf = (a) => a.match(/href="\/publications\/([^/"]+)\/"/)?.[1];

    // The paper: one entry, in the right group, with its stage, types and year.
    const mine = entries.filter((a) => idOf(a) === ID);
    assert.equal(mine.length, 1, `${s.name}: listed exactly once`);
    const article = mine[0];
    const at = list.indexOf(`href="/publications/${ID}/"`);
    const section = list.slice(list.lastIndexOf('<section', at), list.lastIndexOf('<section', at) + 200);
    assert.match(section, new RegExp(`aria-labelledby="${s.section}"`), `${s.name}: listed under ${s.section}`);
    assert.equal(attr(article, 'data-stage'), s.stage);
    assert.deepEqual(attr(article, 'data-types').split(' ').filter(Boolean), s.types);
    assert.equal(attr(article, 'data-year'), s.year, `${s.name}: exposes year "${s.year}"`);

    // Year groups: accepted and conditional work sits under its year; groups run newest first.
    const groups = [...list.matchAll(/data-year-group="(\d+)"/g)].map((m) => Number(m[1]));
    assert.deepEqual(groups, [...groups].sort((a, b) => b - a), `${s.name}: year groups newest first`);
    const group = list.slice(0, at).match(/data-year-group="(\d+)"(?![\s\S]*data-year-group=)/)?.[1];
    if (s.section === 'pub-h') {
      assert.equal(group, NEW, `${s.name}: under the ${NEW} heading`);
      assert.equal(String(groups[0]), NEW, `${s.name}: the new year ${NEW} is the first year group`);
    } else {
      assert.ok(!groups.includes(Number(NEW)), `${s.name}: no ${NEW} year group for a paper that is not accepted`);
    }

    // Venue line and status tag.
    if (s.venue) {
      assert.ok(article.includes(s.venue.name), `${s.name}: venue name`);
      assert.match(article, new RegExp(`<strong class="vacr"[^>]*>${s.venue.acronym}</strong>\\s*<span class="vyear"[^>]*>${NEW}</span>`), `${s.name}: ${s.venue.acronym} ${NEW}`);
    } else {
      assert.ok(!article.includes('class="venue-line'), `${s.name}: no venue line`);
    }
    const tags = [...article.matchAll(/<span class="appear"[^>]*> \[([^\]]+)\]<\/span>/g)].map((m) => m[1]);
    assert.deepEqual(tags, s.tag ? [s.tag] : [], `${s.name}: status tag ${s.tag ?? '(none)'}`);

    // Filters (type AND year, as the page script applies them) and the year and type chips.
    const items = entries.map((a) => ({ id: idOf(a), types: attr(a, 'data-types').split(' ').filter(Boolean), year: attr(a, 'data-year') }));
    const pick = (type, year) => items.filter((x) => (!type || x.types.includes(type)) && (!year || x.year === year)).map((x) => x.id);
    for (const t of ['working-paper', 'conference', 'journal']) {
      assert.equal(pick(t, NEW).includes(ID), s.types.includes(t) && s.year === NEW, `${s.name}: ${t} + ${NEW} filter`);
    }
    const yearFacet = list.slice(list.indexOf('data-facet="year"'), list.indexOf('</div>', list.indexOf('data-facet="year"')));
    const chips = [...yearFacet.matchAll(/data-value="([^"]*)"/g)].map((m) => m[1]);
    assert.deepEqual(chips, filterYearsOf(pubs).map(String), `${s.name}: year chips match the data, newest first`);
    assert.equal(chips.includes(NEW), s.year === NEW, `${s.name}: ${NEW} chip ${s.year ? 'offered' : 'absent'}`);
    const typeFacet = list.slice(list.indexOf('data-facet="type"'), list.indexOf('</fieldset>', list.indexOf('data-facet="type"')));
    const typeChips = [...typeFacet.matchAll(/data-value="([^"]+)"[\s\S]*?data-count[^>]*>\s*(\d+)\s*</g)].map((m) => ({ type: m[1], count: Number(m[2]) }));
    assert.deepEqual(typeChips, typeCounts(pubs).map(({ type, count }) => ({ type, count })), `${s.name}: type chip counts match the data`);
    for (const t of typeChips) assert.equal(t.count, items.filter((x) => x.types.includes(t.type)).length, `${s.name}: ${t.type} count matches the listing`);

    // Paper page: exists; Google Scholar tags only once the paper is final.
    const detail = readFileSync(join(out, `publications/${ID}/index.html`), 'utf8');
    assert.ok(detail.includes('A Paper Through Its Whole Life (Test Fixture)'), `${s.name}: paper page`);
    if (s.stage === 'conditional') assert.ok(!/citation_title/.test(detail), `${s.name}: no Scholar tags before final acceptance`);
    if (s.bare) {
      // No link chips, abstract section or toggle, empty targets or placeholders; still citable.
      const main = detail.slice(detail.indexOf('<article'), detail.indexOf('</article>'));
      for (const [where, html] of [['listing', article], ['paper page', main]]) {
        assert.ok(!/class="chip|class="links/.test(html), `${s.name}: ${where} has no link chips`);
        assert.ok(!/href=""|href="#"|href(?=[\s>])|undefined|null|\bTBA\b/.test(html), `${s.name}: ${where} has no broken link or placeholder`);
        assert.ok(!/id="abs-|aria-controls="abs-/.test(html), `${s.name}: ${where} has no empty abstract`);
        assert.match(html, /data-presentation="oral"/, `${s.name}: ${where} shows Oral`);
        assert.ok(html.includes(`(${VENUE.acronym}), ${NEW}. To appear.`), `${s.name}: ${where} citation`);
        const bib = html.match(/@inproceedings\{[\s\S]*?\n\}/)[0];
        assert.match(bib, /note\s+= \{To appear\}/);
        assert.ok(!/\b(doi|url|eprint|pages)\s+=/.test(bib), `${s.name}: BibTeX invents nothing`);
      }
      assert.ok(!/citation_(pdf_url|doi|arxiv_id)/.test(detail), `${s.name}: no Scholar tags for missing files`);
    }
    if (s.name === 'Published') assert.match(detail, /<meta name="citation_conference_title" content="Proceedings of the Test Conference/);
    step(`${s.name}: ${s.section}, stage ${s.stage}, year "${s.year}"${s.tag ? `, [${s.tag}]` : ''}; filters and chips follow the data`);
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}
