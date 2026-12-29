// Heredity test: breeds 8 generations of 24 two-parent children (and 24 one-parent controls)
// with a fixed seed, samples the 3 rendered field channels on a 40x30 grid at fixed time t=1.0,
// and verifies mean |child - nearest parent| / mean |child - nearest of 2 random non-parents| is in [0.20, 0.70].

import assert from 'node:assert/strict';
import { mulberry32 } from '../public/js/prng.js';
import { createFoundingPopulation, breedParents } from '../public/js/genome.js';
import { createSimInstance, sampleOrganismField } from '../public/js/renderer.js';

const GRID_W = 40;
const GRID_H = 30;
const FIXED_TIME = 1.0;
const GENERATIONS = 8;
const CHILDREN_PER_GEN = 24;
const MAX_RATIO = 0.70;
const MIN_RATIO = 0.20;

function mad(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += Math.abs(a[i] - b[i]);
  return sum / a.length;
}

function runHeredityExperiment(seed, twoParent) {
  const rng = mulberry32(seed);
  let pop = createFoundingPopulation(2026).map((g) => {
    const sim = createSimInstance(g);
    return { genome: g, field: sampleOrganismField(sim, GRID_W, GRID_H, FIXED_TIME) };
  });

  const rows = [];
  for (let gen = 1; gen <= GENERATIONS; gen++) {
    const nextPop = [];
    let sumNearParent = 0;
    let sumNearNonParent = 0;

    for (let c = 0; c < CHILDREN_PER_GEN; c++) {
      const iA = Math.floor(rng() * pop.length);
      let iB = Math.floor(rng() * (pop.length - 1));
      if (iB >= iA) iB++;

      const parents = twoParent ? [pop[iA].genome, pop[iB].genome] : [pop[iA].genome];
      const childGenome = breedParents(parents, 'auto', 'polychromic', rng);
      const childSim = createSimInstance(childGenome);
      const childField = sampleOrganismField(childSim, GRID_W, GRID_H, FIXED_TIME);

      const dParent = twoParent
        ? Math.min(mad(childField, pop[iA].field), mad(childField, pop[iB].field))
        : mad(childField, pop[iA].field);

      const nonPool = pop.filter((_, idx) => idx !== iA && (!twoParent || idx !== iB));
      const idx1 = Math.floor(rng() * nonPool.length);
      let idx2 = Math.floor(rng() * (nonPool.length - 1));
      if (idx2 >= idx1) idx2++;
      const dNonParent = Math.min(
        mad(childField, nonPool[idx1].field),
        mad(childField, nonPool[idx2].field),
      );

      sumNearParent += dParent;
      sumNearNonParent += dNonParent;
      nextPop.push({ genome: childGenome, field: childField });
    }

    const meanParent = sumNearParent / CHILDREN_PER_GEN;
    const meanNonParent = sumNearNonParent / CHILDREN_PER_GEN;
    const ratio = meanParent / meanNonParent;
    rows.push({ gen, meanParent, meanNonParent, ratio });
    pop = nextPop;
  }
  return rows;
}

function printTable(title, rows) {
  console.log(`\n${title}`);
  console.log('Gen | d_parent | d_nonparent | ratio  | status');
  console.log('----+----------+-------------+--------+-------');
  for (const r of rows) {
    const ok = r.ratio <= MAX_RATIO && r.ratio >= MIN_RATIO;
    console.log(
      `  ${r.gen} | ${r.meanParent.toFixed(4)}   | ${r.meanNonParent.toFixed(4)}      | ${r.ratio.toFixed(4)} | ${ok ? 'PASS' : 'FAIL'}`
    );
  }
}

const twoRows = runHeredityExperiment(20261227, true);
printTable('TWO-PARENT HEREDITY (8 gens x 24 children, 40x30x3 @ t=1.0)', twoRows);

const oneRows = runHeredityExperiment(20261227, false);
printTable('ONE-PARENT HEREDITY (8 gens x 24 children, 40x30x3 @ t=1.0)', oneRows);

for (const r of twoRows) {
  assert.ok(r.ratio <= MAX_RATIO, `Two-parent Gen ${r.gen}: ratio ${r.ratio.toFixed(4)} > ${MAX_RATIO}`);
  assert.ok(r.ratio >= MIN_RATIO, `Two-parent Gen ${r.gen}: ratio ${r.ratio.toFixed(4)} < ${MIN_RATIO} (near-copy)`);
}
for (const r of oneRows) {
  assert.ok(r.ratio <= MAX_RATIO, `One-parent Gen ${r.gen}: ratio ${r.ratio.toFixed(4)} > ${MAX_RATIO}`);
  assert.ok(r.ratio >= MIN_RATIO, `One-parent Gen ${r.gen}: ratio ${r.ratio.toFixed(4)} < ${MIN_RATIO} (near-copy)`);
}

console.log('\nPASS: All 8 generations satisfy 0.20 <= ratio <= 0.70 for both two-parent and one-parent breeding.');
