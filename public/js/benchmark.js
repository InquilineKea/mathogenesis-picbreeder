// Minimal Criterion Coevolution (MCC) viability gating, empirical evolvability probing E_ε(O),
// and seeded equal-budget search benchmarks (Random Viable vs Greedy Scalar vs Novelty k-NN vs Polychromic QD).

import { mulberry32, clamp } from './prng.js';
import { createFoundingPopulation, mutateGenome, breedParents } from './genome.js';
import {
  DESCRIPTOR_DEFS, descriptorDistance, computeParetoFront,
} from './archive.js';
import { createSimInstance, sampleOrganismField } from './renderer.js';

export function checkMinimalCriteria(sim) {
  if (!sim || !sim.signals || !sim.descriptors) {
    return { viable: false, reason: 'missing_sim' };
  }
  if (!Number.isFinite(sim.signals.spectralAbscissa) || sim.signals.spectralAbscissa >= -0.02) {
    return { viable: false, reason: 'unstable_spectrum' };
  }
  for (let i = 0; i < sim.x0.length; i++) {
    if (!Number.isFinite(sim.x0[i])) return { viable: false, reason: 'non_finite_x0' };
  }
  for (let i = 0; i < sim.x1.length; i++) {
    if (!Number.isFinite(sim.x1[i])) return { viable: false, reason: 'non_finite_x1' };
  }
  for (const d of DESCRIPTOR_DEFS) {
    const val = sim.descriptors[d.id];
    if (!Number.isFinite(val) || val < 0 || val > 1) {
      return { viable: false, reason: `invalid_desc:${d.id}` };
    }
  }
  const field = sampleOrganismField(sim, 12, 9, 1.0);
  let mean = 0;
  for (let i = 0; i < field.length; i++) mean += field[i];
  mean /= Math.max(1, field.length);
  let varSum = 0;
  for (let i = 0; i < field.length; i++) {
    const diff = field[i] - mean;
    varSum += diff * diff;
  }
  const sd = Math.sqrt(varSum / Math.max(1, field.length));
  if (!Number.isFinite(sd) || sd <= 0.012) {
    return { viable: false, reason: 'flat_field' };
  }
  return { viable: true, reason: 'ok', fieldSd: sd };
}

export function estimateEvolvability(genome, macroRegistry = null, seed = 2027, numMutants = 8, eps = 0.11) {
  const rng = mulberry32(seed);
  const parentSim = createSimInstance(genome, macroRegistry);
  const policies = ['hunter', 'busybody', 'dancer', 'polychromic'];
  let viableCount = 0;
  let novelViableCount = 0;
  let sumDist = 0;
  let bestMutant = null;
  let bestDist = -1;

  for (let i = 0; i < numMutants; i++) {
    const mGenome = mutateGenome(genome, policies[i % policies.length], rng, macroRegistry, 2);
    const mSim = createSimInstance(mGenome, macroRegistry);
    const mc = checkMinimalCriteria(mSim);
    const dist = descriptorDistance(parentSim.descriptors, mSim.descriptors);
    sumDist += dist;
    if (mc.viable) {
      viableCount++;
      if (dist > eps) novelViableCount++;
      if (dist > bestDist) {
        bestDist = dist;
        bestMutant = { genome: mGenome, sim: mSim, dist };
      }
    }
  }

  return {
    evolvability: numMutants > 0 ? novelViableCount / numMutants : 0,
    viableRate: numMutants > 0 ? viableCount / numMutants : 0,
    novelViableCount,
    viableCount,
    numMutants,
    eps,
    meanDist: numMutants > 0 ? sumDist / numMutants : 0,
    bestMutant,
  };
}

function scalarObjective(desc) {
  return 0.5 * (desc.pseudospectralGain ?? 0) + 0.5 * (desc.koskoResonanceSNR ?? 0);
}

function gridKey(desc, axisX, axisY, gridSize = 8) {
  const ix = Math.min(gridSize - 1, Math.max(0, Math.floor((desc[axisX] ?? 0) * gridSize)));
  const iy = Math.min(gridSize - 1, Math.max(0, Math.floor((desc[axisY] ?? 0) * gridSize)));
  return `${ix}:${iy}`;
}

function computeMeanPairwiseDist(items) {
  if (items.length < 2) return 0;
  const sample = items.length > 36 ? items.slice(-36) : items;
  let sum = 0;
  let cnt = 0;
  for (let i = 0; i < sample.length; i++) {
    for (let j = i + 1; j < sample.length; j++) {
      sum += descriptorDistance(sample[i].descriptors, sample[j].descriptors);
      cnt++;
    }
  }
  return cnt > 0 ? sum / cnt : 0;
}

function computeNovelty(desc, archive, k = 5) {
  if (archive.length === 0) return 1.0;
  const dists = archive.map((a) => descriptorDistance(desc, a.descriptors)).sort((a, b) => a - b);
  const m = Math.min(k, dists.length);
  let s = 0;
  for (let i = 0; i < m; i++) s += dists[i];
  return s / m;
}

export function runEqualBudgetBenchmark({
  seed = 2026,
  budget = 48,
  axisX = 'hodgeCurlShare',
  axisY = 'pseudospectralGain',
  macroRegistry = null,
} = {}) {
  const safeBudget = clamp(Math.floor(Number(budget) || 48), 16, 96);
  const baseFounders = createFoundingPopulation(seed).slice(0, 6);
  const laws = ['cospan_gluing', 'commutator', 'resolvent_loop', 'triadic_gate', 'neat_homologous'];
  const policies = ['hunter', 'busybody', 'dancer', 'polychromic'];

  // Evaluate shared 6 founding specimens once (counted toward every method's exact budget)
  const sharedInit = baseFounders.map((g) => {
    const sim = createSimInstance(g, macroRegistry);
    const mc = checkMinimalCriteria(sim);
    return {
      genome: g,
      descriptors: sim.descriptors,
      viable: mc.viable,
      score: scalarObjective(sim.descriptors),
    };
  });

  const runMethod = (id, label) => {
    const rng = mulberry32((seed * 7919 + id.length * 101 + id.charCodeAt(0) * 31) >>> 0);
    const evaluated = [];
    const grid = new Map();
    const coverageCurve = [];
    let viableCount = 0;
    let rejectedCount = 0;
    let peakScore = 0;

    const record = (rec) => {
      evaluated.push(rec);
      if (rec.viable) {
        viableCount++;
        if (rec.score > peakScore) peakScore = rec.score;
        const gk = gridKey(rec.descriptors, axisX, axisY, 8);
        const cur = grid.get(gk);
        if (!cur || rec.score > cur.score) grid.set(gk, rec);
      } else {
        rejectedCount++;
      }
      coverageCurve.push((grid.size / 64) * 100);
    };

    const seedLimit = Math.min(sharedInit.length, safeBudget);
    for (let i = 0; i < seedLimit; i++) record({ ...sharedInit[i] });

    const remaining = safeBudget - seedLimit;
    for (let step = 0; step < remaining; step++) {
      let candGenome;
      if (id === 'random_viable') {
        const base = baseFounders[Math.floor(rng() * baseFounders.length)];
        candGenome = mutateGenome(base, 'busybody', rng, macroRegistry, 5);
      } else if (id === 'greedy_scalar') {
        const viable = evaluated.filter((e) => e.viable);
        const pool = viable.length ? viable : evaluated;
        const best = pool.reduce((a, b) => (b.score > a.score ? b : a), pool[0]);
        candGenome = mutateGenome(best.genome, 'hunter', rng, macroRegistry, 2);
      } else if (id === 'novelty_knn') {
        const viable = evaluated.filter((e) => e.viable);
        const pool = viable.length ? viable : evaluated;
        const scored = pool.map((e) => ({ e, nov: computeNovelty(e.descriptors, pool, 5) }));
        scored.sort((a, b) => b.nov - a.nov);
        const topSlice = scored.slice(0, Math.min(6, scored.length));
        const picked = topSlice[Math.floor(rng() * topSlice.length)].e;
        candGenome = mutateGenome(picked.genome, policies[step % policies.length], rng, macroRegistry, 3);
      } else {
        // Polychromic MAP-Elites: sparse-niche weighting + alternating curiosity mutation and distant-elite crossover
        const elites = [...grid.entries()];
        const pool = elites.length >= 2 ? elites.map(([, v]) => v) : evaluated;
        let pA = pool[0];
        if (elites.length >= 2) {
          const weights = elites.map(([k]) => {
            const [ix, iy] = k.split(':').map(Number);
            let nb = 0;
            for (let dx = -1; dx <= 1; dx++) {
              for (let dy = -1; dy <= 1; dy++) {
                if ((dx !== 0 || dy !== 0) && grid.has(`${ix + dx}:${iy + dy}`)) nb++;
              }
            }
            return 1 / (1 + nb);
          });
          let totalW = 0;
          for (let i = 0; i < weights.length; i++) totalW += weights[i];
          let r = rng() * totalW;
          for (let i = 0; i < elites.length; i++) {
            r -= weights[i];
            if (r <= 0) { pA = elites[i][1]; break; }
          }
        } else {
          pA = pool[Math.floor(rng() * pool.length)];
        }
        const law = laws[step % laws.length];
        const pol = policies[step % policies.length];
        if (step % 2 === 0 || pool.length < 2) {
          candGenome = mutateGenome(pA.genome, pol, rng, macroRegistry, 4);
        } else {
          let pB = pool[0];
          let maxD = -1;
          for (let t = 0; t < Math.min(6, pool.length); t++) {
            const cand = pool[Math.floor(rng() * pool.length)];
            if (cand === pA) continue;
            const d = descriptorDistance(pA.descriptors, cand.descriptors);
            if (d > maxD) { maxD = d; pB = cand; }
          }
          const crossed = breedParents([pA.genome, pB.genome], law, pol, rng, macroRegistry);
          candGenome = mutateGenome(crossed, pol, rng, macroRegistry, 2, true);
        }
      }

      const sim = createSimInstance(candGenome, macroRegistry);
      const mc = checkMinimalCriteria(sim);
      record({
        genome: candGenome,
        descriptors: sim.descriptors,
        viable: mc.viable,
        score: scalarObjective(sim.descriptors),
      });
    }

    const viableItems = evaluated.filter((e) => e.viable);
    const paretoFront = computeParetoFront(
      viableItems.map((e, idx) => ({ id: String(idx), descriptors: e.descriptors })),
      axisX,
      axisY
    );

    return {
      id,
      label,
      evaluations: evaluated.length,
      occupied: grid.size,
      coveragePct: (grid.size / 64) * 100,
      coverageCurve,
      dispersion10D: computeMeanPairwiseDist(viableItems),
      paretoCount: paretoFront.size,
      peakScore,
      viableCount,
      rejectedCount,
      viableRate: evaluated.length ? viableCount / evaluated.length : 0,
      elites: [...grid.values()].sort((a, b) => b.score - a.score).slice(0, 12).map((e) => e.genome),
    };
  };

  const methods = [
    runMethod('random_viable', 'Random Viable'),
    runMethod('greedy_scalar', 'Greedy Scalar'),
    runMethod('novelty_knn', 'Novelty k-NN'),
    runMethod('polychromic_qd', 'Polychromic QD + Crossover'),
  ];

  return {
    seed,
    budget: safeBudget,
    axisX,
    axisY,
    methods,
    qdElites: methods[3].elites,
  };
}
