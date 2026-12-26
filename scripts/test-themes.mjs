#!/usr/bin/env node
// Part of `npm test`: home-page research themes ("What I work on") come only from each paper's
// explicit `themes:` in publications.yaml, never from topics or title words. Pins the audited
// classification (September 2026, extended with the papers accepted in December 2026).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parse } from 'yaml';
import { loadPublications } from '../src/lib/pubs/index.mjs';

const read = (f) => readFileSync(new URL(`../src/data/${f}`, import.meta.url), 'utf8');
const profile = parse(read('profile.yaml'));
const themeIds = profile.themes.map((t) => t.id);
const pubs = loadPublications(read('publications.yaml'), { topics: Object.keys(profile.topics), themes: themeIds });
const inTheme = (id) => pubs.filter((p) => p.themes.includes(id)).map((p) => p.id);
const byId = (id) => pubs.find((p) => p.id === id);
const step = (name) => console.log(`  ✔ ${name}`);

console.log('Research themes');
for (const t of profile.themes) assert.equal(t.topics, undefined, `theme "${t.id}" must not infer membership from topics`);
step('themes are explicit per paper (no topic-based inference in profile.yaml)');

// Online clustering is not fair allocation (nor any other theme).
assert.deepEqual(byId('delayed-assignments-online-non-centroid-clustering').themes, []);
step('the online clustering paper supports no home-page theme');

// Fair allocation, paper by paper, as audited: each of these is (or is not) allocation / fair-division
// work. Papers added later are classified when they are added and need no change here; a co-author
// or a title word never decides the theme.
const FAIR = [
  'near-optimal-online-resource-allocation-random-order',
  'near-optimal-online-resource-allocation-random-order-extended-abstract',
  'online-fair-division-budget-constraints',
  'online-fair-division-oblivious-adversary',
  'online-house-allocation-subsidy',
];
const NOT_FAIR = [
  'attacker-in-the-mirror-anchored-bipolicy-self-play',
  'coalition-formation-sequential-decision-making-doctoral-consortium',
  'convexified-graph-neural-networks-robotic-swarms',
  'convexified-message-passing-graph-neural-networks',
  'decentralized-online-learning-selfish-agents-coalition-formation',
  'delayed-assignments-online-non-centroid-clustering',
  'egalitarian-welfare-maximization-online-coalition-formation',
  'egalitarianism-online-coalition-formation',
  'fairness-efficiency-online-coalition-formation-partial-information',
  'hierarchical-graph-probabilistic-recursive-reasoning',
  'information-theoretic-query-complexity-llm-ensemble-selection', // with Nicholas Teh, but not fair division
  'leading-swarm-desired-consensus',
  'offline-learning-nash-stable-overlapping-coalitions',
  'online-coalitional-skill-formation',
  'online-friends-partitioning-under-uncertainty',
  'online-learning-coalition-structures-selfish-agents',
  'online-learning-fair-coalition-structures',
  'online-learning-partitions-additively-separable-hedonic-games',
  'online-learning-social-distance-games-migration-costs',
  'probabilistic-inference-random-dichotomous-hedonic-games',
  'recent-advances-formations-multiple-robots',
  'reflections-fragments-securing-llms-against-sequential-mosaic',
  'spatial-consensus-prevention-robotic-swarms',
  'stability-accuracy-tradeoffs-decentralized-online-learning',
];
const fair = inTheme('fair-allocation');
for (const id of [...FAIR, ...NOT_FAIR]) assert.ok(byId(id), `audited paper ${id} is still in publications.yaml`);
for (const id of FAIR) assert.ok(fair.includes(id), `${id} should support Fair allocation over time`);
for (const id of NOT_FAIR) assert.ok(!fair.includes(id), `${id} is not fair-allocation work`);
step(`Fair allocation over time: ${FAIR.length} audited papers in, ${NOT_FAIR.length} audited papers out`);

// The LLM ensemble-selection paper is learning theory: several LLMs are not a multi-agent system,
// and it makes no AI-safety claim.
const ensemble = byId('information-theoretic-query-complexity-llm-ensemble-selection');
assert.ok(!ensemble.themes.includes('multiagent-learning') && !ensemble.topics.includes('ai-safety'));
step('LLM ensemble selection is not classified as multi-agent learning or tagged AI safety');

// Keyword false positives fixed in the audit.
assert.ok(!byId('hierarchical-graph-probabilistic-recursive-reasoning').themes.includes('safe-principled-ai'), 'graph-based MARL is not principled & safe AI');
for (const id of ['leading-swarm-desired-consensus', 'spatial-consensus-prevention-robotic-swarms']) assert.ok(!byId(id).themes.includes('multiagent-learning'), `${id} involves no learning`);
step('no "graph" or "robot" keyword false positives');
