import test from 'node:test';
import assert from 'node:assert/strict';

import { mulberry32, encodeGenomeHash, decodeGenomeHash } from '../public/js/prng.js';
import {
  zeros, matMul, dot, norm2, frobeniusNorm, nonNormalityIndex,
  matrix2Norm, invertMatrix, matExp, realEigenvalues, complexResolventNorm2,
} from '../public/js/linalg.js';
import { SUBSTRATES, buildSimplicialOperators, hodgeDecomposition } from '../public/js/substrates.js';
import {
  createArchetypePetriNet, createTextbookMotifNet, composeOpenPetriNets, analyzePetriStructure,
} from '../public/js/petri.js';
import {
  evaluateOperatorProgram, buildEffectiveNodeOperator, computeSignalsAndPseudospectra,
  computeKoskoStochasticResonance, computeBassettNeuroMetrics,
  computeGaussianOInformation, computeCausalVsConditioning,
} from '../public/js/signals_neuro.js';
import {
  OPERATOR_LIBRARY, createFoundingPopulation, breedParents, encapsulateMacro,
  cloneGenome, evalCommutatorTerm,
} from '../public/js/genome.js';
import {
  DESCRIPTOR_DEFS, SteppingStoneArchive,
  serializeStudioPayload, parseStudioPayload,
} from '../public/js/archive.js';
import { createSimInstance, sampleOrganismField } from '../public/js/renderer.js';
import { estimateEvolvability, runEqualBudgetBenchmark } from '../public/js/benchmark.js';

test('1. Simplicial chain complex exactness (B1*B2=0) and Euler characteristic across all 6 substrates', () => {
  assert.equal(SUBSTRATES.length, 6);
  assert.ok(SUBSTRATES.some((s) => s.id === 'byssus_multiplex'), 'Expected byssus_multiplex substrate');
  for (const sub of SUBSTRATES) {
    const ops = buildSimplicialOperators(sub, null);
    const prod = matMul(ops.B1, ops.B2);
    const fn = frobeniusNorm(prod);
    assert.ok(fn < 1e-12, `${sub.id}: ||B1*B2||_F = ${fn} should be < 1e-12`);

    const eulerComb = ops.nV - ops.nE + ops.nF;
    const eulerHom = ops.betti.beta0 - ops.betti.beta1 + ops.betti.beta2;
    assert.equal(eulerComb, eulerHom, `${sub.id}: V-E+F (${eulerComb}) !== β0-β1+β2 (${eulerHom})`);
    assert.ok(ops.betti.beta0 >= 1, `${sub.id}: must have ≥1 connected component`);
    assert.ok(ops.betti.beta1 >= 1, `${sub.id}: must have ≥1 non-trivial 1-cycle (β₁=${ops.betti.beta1})`);
  }
});

test('2. Hodge–Helmholtz orthogonality and exact flow reconstruction', () => {
  const rng = mulberry32(99);
  for (const sub of SUBSTRATES) {
    const ops = buildSimplicialOperators(sub, null);
    const f = Float64Array.from({ length: ops.nE }, () => rng() * 2 - 1);
    const dec = hodgeDecomposition(ops, f);

    const gc = Math.abs(dot(dec.grad, dec.curl));
    const gh = Math.abs(dot(dec.grad, dec.harm));
    const ch = Math.abs(dot(dec.curl, dec.harm));
    assert.ok(gc < 1e-8, `${sub.id}: |<grad,curl>| = ${gc}`);
    assert.ok(gh < 1e-8, `${sub.id}: |<grad,harm>| = ${gh}`);
    assert.ok(ch < 1e-8, `${sub.id}: |<curl,harm>| = ${ch}`);

    const recon = new Float64Array(ops.nE);
    for (let i = 0; i < ops.nE; i++) recon[i] = f[i] - (dec.grad[i] + dec.curl[i] + dec.harm[i]);
    const err = norm2(recon);
    assert.ok(err < 1e-8, `${sub.id}: reconstruction error = ${err}`);
  }
});

test('3. Bianconi Dirac operator square equals block-diagonal Hodge Laplacians diag(L0, L1, L2)', () => {
  for (const sub of SUBSTRATES) {
    const ops = buildSimplicialOperators(sub, null);
    const D2 = matMul(ops.Dirac, ops.Dirac);
    const nV = ops.nV, nE = ops.nE, nF = ops.nF;
    const expected = zeros(nV + nE + nF, nV + nE + nF);
    for (let i = 0; i < nV; i++) for (let j = 0; j < nV; j++) expected[i][j] = ops.L0[i][j];
    for (let i = 0; i < nE; i++) for (let j = 0; j < nE; j++) expected[nV + i][nV + j] = ops.L1[i][j];
    for (let i = 0; i < nF; i++) for (let j = 0; j < nF; j++) expected[nV + nE + i][nV + nE + j] = ops.L2[i][j];

    const diff = zeros(nV + nE + nF, nV + nE + nF);
    for (let i = 0; i < diff.length; i++) for (let j = 0; j < diff.length; j++) diff[i][j] = D2[i][j] - expected[i][j];
    const err = frobeniusNorm(diff);
    assert.ok(err < 1e-9, `${sub.id}: ||D^2 - diag(L0,L1,L2)||_F = ${err}`);
  }
});

test('4. Ghrist SO(2) cellular sheaf obstruction detects cycle twist', () => {
  const kagome = SUBSTRATES.find((s) => s.id === 'kagome');
  const flat = buildSimplicialOperators(kagome, { angle: 0, edgePhaseSeed: 0 });
  const twisted = buildSimplicialOperators(kagome, { angle: 2.1, edgePhaseSeed: 0.3 });

  assert.ok(flat.sheaf.minEig < 1e-8, `Flat sheaf λ_min=${flat.sheaf.minEig} should be ~0`);
  assert.ok(twisted.sheaf.minEig > 1e-3, `Twisted sheaf λ_min=${twisted.sheaf.minEig} should be > 1e-3`);
});

test('5. Open Petri Net cospan composition and siphon/trap/confusion detection', () => {
  const motif = createTextbookMotifNet();
  const analysis = analyzePetriStructure(motif);

  const hasBSiphon = analysis.siphons.some((s) => s.length === 1 && s[0] === 'B');
  const hasTTrap = analysis.traps.some((s) => s.length === 1 && s[0] === 'T');
  assert.ok(hasBSiphon, `Expected autocatalytic siphon {B}, got ${JSON.stringify(analysis.siphons)}`);
  assert.ok(hasTTrap, `Expected persistent trap {T}, got ${JSON.stringify(analysis.traps)}`);
  assert.ok(analysis.confusionMotifs.length >= 1, 'Expected asymmetric-choice confusion motif at P=1,Q=1');

  const nA = createArchetypePetriNet('autocatalytic_siphon', 0);
  const nB = createArchetypePetriNet('inhibitor_oscillator', 3);
  const serial = composeOpenPetriNets(nA, nB, 'cospan_serial');
  const feedback = composeOpenPetriNets(nA, nB, 'cospan_feedback');
  const reg = composeOpenPetriNets(nA, nB, 'regulatory_gate');

  assert.ok(serial.transitions.length === nA.transitions.length + nB.transitions.length);
  assert.ok(feedback.places.length <= serial.places.length, 'Feedback should glue output boundary onto input boundary');
  assert.ok(reg.arcs.some((a) => a.kind === 'read' || a.kind === 'inhibitor'), 'Regulatory gate must add read/inhibitor arcs');
});

test('6. Signals/Bode resolvent, Trefethen non-normality, Kosko SR curve, and Bassett modal controllability', () => {
  const sym = [
    [-2, 1, 0],
    [1, -2, 1],
    [0, 1, -2],
  ];
  const sheared = [
    [-2, 3, 0],
    [0, -2, 3],
    [0, 0, -2],
  ];
  assert.equal(nonNormalityIndex(sym), 0, 'Symmetric matrix must have 0 non-normality');
  assert.ok(nonNormalityIndex(sheared) > 0.2, 'Sheared matrix must have positive non-normality');

  const sig = computeSignalsAndPseudospectra(sheared);
  assert.equal(sig.omegas.length, 20);
  assert.ok(Number.isFinite(sig.peakGain) && sig.peakGain > 0);
  assert.ok(sig.maxTransientRatio >= 1.0);

  const kosko = computeKoskoStochasticResonance(0.24, 1.0, 0.38);
  assert.ok(kosko.optimalSnr >= kosko.snrCurve[0], 'Kosko SR curve should peak above zero-noise baseline');
  assert.ok(kosko.trace.length === 96 && kosko.trace.every(Number.isFinite));

  const ops = buildSimplicialOperators(SUBSTRATES[0], null);
  const founders = createFoundingPopulation(42);
  const { A_sym } = buildEffectiveNodeOperator(founders[0], ops);
  const neuro = computeBassettNeuroMetrics(ops, A_sym, null, 0.55);
  assert.equal(neuro.modalCtrl.length, ops.nV);
  assert.ok(neuro.modalCtrl.every((v) => Number.isFinite(v) && v > 0), 'Every node modal controllability φ_i > 0');
  assert.ok(neuro.simplicialEnergyShare > 0 && neuro.simplicialEnergyShare < 1);
});

test('7. Multi-generation evolution torture test, macro encapsulation, QD archive & permalink round-trip', () => {
  assert.equal(OPERATOR_LIBRARY.length, 21);
  const rng = mulberry32(777);
  const macros = new Map();
  const archive = new SteppingStoneArchive();

  let pop = createFoundingPopulation(2026);
  const laws = ['cospan_gluing', 'commutator', 'resolvent_loop', 'triadic_gate', 'neat_homologous'];
  const policies = ['hunter', 'busybody', 'dancer'];

  // Record founders
  for (const g of pop) {
    const sim = createSimInstance(g, macros);
    archive.record(g, sim.descriptors, true);
  }

  // Encapsulate a macro-primitive at Gen 0
  const mDef = encapsulateMacro(pop[0], 'KagomeBridge', macros);
  assert.ok(mDef.id === 'macro:KagomeBridge' && macros.size === 1);

  for (let gen = 1; gen <= 8; gen++) {
    const nextPop = [];
    for (let i = 0; i < 12; i++) {
      const pA = pop[Math.floor(rng() * pop.length)];
      const pB = pop[Math.floor(rng() * pop.length)];
      const law = laws[(gen + i) % laws.length];
      const pol = policies[(gen + i) % policies.length];
      const child = breedParents([pA, pB], law, pol, rng, macros);
      const sim = createSimInstance(child, macros);
      for (const d of DESCRIPTOR_DEFS) {
        const val = sim.descriptors[d.id];
        assert.ok(Number.isFinite(val) && val >= 0 && val <= 1, `Gen ${gen} descriptor ${d.id}=${val} invalid`);
      }
      archive.record(child, sim.descriptors, gen === 8 && i === 0);
      nextPop.push(child);
    }
    pop = nextPop;
  }

  const map = archive.buildMAPElitesGrid('hodgeCurlShare', 'pseudospectralGain', 8);
  assert.ok(map.occupied >= 3, `Expected multi-cell QD coverage, got ${map.occupied}`);
  assert.ok(map.totalArchived === 12 + 8 * 12);

  // Permalink Base64URL round-trip check
  const sample = pop[0];
  const encoded = encodeGenomeHash(sample);
  const decoded = decodeGenomeHash(`#genome=${encoded}`);
  assert.equal(decoded.id, sample.id);
  assert.equal(decoded.name, sample.name);
  assert.equal(decoded.dagNodes.length, sample.dagNodes.length);
  assert.equal(decoded.petriNet.places.length, sample.petriNet.places.length);
});

test('8. Structural NEAT innovation sharing across founders & real commutator identities', () => {
  const founders = createFoundingPopulation(2026);
  let totalConns = 0;
  const innovs = new Set();
  for (const f of founders) {
    for (const c of f.dagConns) {
      totalConns++;
      innovs.add(c.innov);
    }
  }
  assert.ok(innovs.size < totalConns, `Expected shared structural innovations (${innovs.size} unique < ${totalConns} total)`);

  const selfComm = evalCommutatorTerm(founders[0], founders[0], 0.2, -0.3, Math.hypot(0.2, -0.3), Math.atan2(-0.3, 0.2), 0.4, -0.2, 0.1, 0.3, 0.5, 1.0);
  assert.ok(Math.abs(selfComm) < 1e-12, `[A,A] must be 0, got ${selfComm}`);

  const ab = evalCommutatorTerm(founders[0], founders[1], 0.2, -0.3, Math.hypot(0.2, -0.3), Math.atan2(-0.3, 0.2), 0.4, -0.2, 0.1, 0.3, 0.5, 1.0);
  const ba = evalCommutatorTerm(founders[1], founders[0], 0.2, -0.3, Math.hypot(0.2, -0.3), Math.atan2(-0.3, 0.2), 0.4, -0.2, 0.1, 0.3, 0.5, 1.0);
  assert.ok(Math.abs(ab + ba) < 1e-12, `[A,B] must equal -[B,A], got ab=${ab}, ba=${ba}`);
  assert.ok(Math.abs(ab) > 1e-4, `Expected nonzero commutator for distinct founders, got ${ab}`);
});

test('9. All 10 descriptors vary with SD > 0.03 across 100 bred children', () => {
  const rng = mulberry32(9001);
  const founders = createFoundingPopulation(2026);
  const laws = ['cospan_gluing', 'commutator', 'resolvent_loop', 'triadic_gate', 'neat_homologous'];
  const policies = ['hunter', 'busybody', 'dancer'];
  const pool = [...founders];
  const samples = [];

  for (let i = 0; i < 100; i++) {
    const pA = pool[Math.floor(rng() * pool.length)];
    let pB = pool[Math.floor(rng() * pool.length)];
    if (pB === pA) pB = pool[(pool.indexOf(pA) + 1) % pool.length];
    const child = breedParents([pA, pB], laws[i % laws.length], policies[i % policies.length], rng);
    const sim = createSimInstance(child);
    samples.push(sim.descriptors);
    if (i < 48) pool.push(child);
  }

  console.log('\nDescriptor stats (n=100 bred children, seed=9001):');
  for (const d of DESCRIPTOR_DEFS) {
    const vals = samples.map((s) => s[d.id]);
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    const variance = vals.reduce((a, b) => a + (b - mean) * (b - mean), 0) / vals.length;
    const sd = Math.sqrt(variance);
    console.log(`  ${d.id.padEnd(24)} mean=${mean.toFixed(4)}  sd=${sd.toFixed(4)}  ${sd > 0.03 ? 'OK' : 'FAIL'}`);
    assert.ok(sd > 0.03, `Descriptor ${d.id} SD=${sd.toFixed(4)} must be > 0.03`);
  }
});

test('10. Independent curl/harmonic injection, Kosko barrier variation, and Dirac matrix usage', () => {
  const founders = createFoundingPopulation(2026);
  const sims = founders.map((g) => createSimInstance(g));

  const curls = sims.map((s) => s.hodge.fractions.curl);
  assert.ok(Math.max(...curls) > 0.15, `Expected nonzero curl across founders, max=${Math.max(...curls)}`);

  // Isolate curlAmp vs harmonicAmp on the same genome
  const gHarmOnly = cloneGenome(founders[0]);
  gHarmOnly.dynamics.curlAmp = 0;
  gHarmOnly.dynamics.harmonicAmp = 0.9;
  gHarmOnly.dynamics.diracCoupling = 0;
  const sHarmOnly = createSimInstance(gHarmOnly);

  const gCurlOnly = cloneGenome(founders[0]);
  gCurlOnly.dynamics.curlAmp = 0.9;
  gCurlOnly.dynamics.harmonicAmp = 0;
  gCurlOnly.dynamics.diracCoupling = 0;
  const sCurlOnly = createSimInstance(gCurlOnly);

  assert.ok(sCurlOnly.hodge.fractions.curl > sHarmOnly.hodge.fractions.curl + 0.2,
    `curlAmp should raise curl fraction independently (curlOnly=${sCurlOnly.hodge.fractions.curl}, harmOnly=${sHarmOnly.hodge.fractions.curl})`);
  assert.ok(sHarmOnly.hodge.fractions.harm > sCurlOnly.hodge.fractions.harm + 0.2,
    `harmonicAmp should raise harmonic fraction independently (harmOnly=${sHarmOnly.hodge.fractions.harm}, curlOnly=${sCurlOnly.hodge.fractions.harm})`);

  // Distinct Kosko SR peaks from per-genome barrier height
  const peaks = new Set(sims.map((s) => s.kosko.optimalSigma.toFixed(2)));
  assert.ok(peaks.size >= 5, `Expected ≥5 distinct Kosko optimalSigma peaks, got ${peaks.size}: ${[...peaks].join(', ')}`);

  // Dirac operator measurably alters dynamics
  const gD0 = cloneGenome(founders[0]);
  gD0.dynamics.diracCoupling = 0;
  const sD0 = createSimInstance(gD0);

  const gD1 = cloneGenome(founders[0]);
  gD1.dynamics.diracCoupling = 1.2;
  const sD1 = createSimInstance(gD1);

  let diffSum = 0;
  for (let i = 0; i < sD0.x1.length; i++) diffSum += Math.abs(sD1.x1[i] - sD0.x1[i]);
  assert.ok(diffSum > 1e-3, `Expected Dirac coupling to affect x1 flow, total diff=${diffSum}`);
});

test('11. Smooth spatial field sampling without column/row seams', () => {
  const founders = createFoundingPopulation(2026);
  const sim = createSimInstance(founders[0]);
  const W = 40, H = 30;
  const field = sampleOrganismField(sim, W, H, 1.0);
  assert.equal(field.length, W * H * 3);
  let maxJump = 0;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const idx = (y * W + x) * 3;
      if (x + 1 < W) {
        const right = (y * W + x + 1) * 3;
        for (let c = 0; c < 3; c++) {
          const d = Math.abs(field[right + c] - field[idx + c]);
          if (d > maxJump) maxJump = d;
        }
      }
      if (y + 1 < H) {
        const down = ((y + 1) * W + x) * 3;
        for (let c = 0; c < 3; c++) {
          const d = Math.abs(field[down + c] - field[idx + c]);
          if (d > maxJump) maxJump = d;
        }
      }
    }
  }
  assert.ok(maxJump < 0.75, `Field contains harsh seam jump=${maxJump.toFixed(3)}`);
});

test('12. Safe studio storage serialization, compact fallback, and corruption handling', () => {
  const founders = createFoundingPopulation(2026);
  const macros = new Map([['macro:Test', { id: 'macro:Test', opA: 'sin', opB: 'hodge_curl', p1: 0.2, p2: -0.3 }]]);
  const archive = new SteppingStoneArchive();
  for (let i = 0; i < 4; i++) {
    const sim = createSimInstance(founders[i], macros);
    archive.record(founders[i], sim.descriptors, i === 0, i === 0 ? 'Keep this note' : '');
  }

  const rawFull = serializeStudioPayload({
    generation: 3,
    macroRegistry: macros,
    archive,
    populationIds: [founders[0].id, founders[1].id],
    focusedId: founders[0].id,
    compact: false,
  });
  const parsed = parseStudioPayload(rawFull);
  assert.equal(parsed.generation, 3);
  assert.equal(parsed.macros.length, 1);
  assert.equal(parsed.entries.length, 4);
  assert.equal(parsed.entries[0].note, 'Keep this note');
  assert.equal(parsed.entries[0].bookmarked, true);

  const rawCompact = serializeStudioPayload({
    generation: 3,
    macroRegistry: macros,
    archive,
    populationIds: [founders[1].id],
    focusedId: founders[1].id,
    compact: true,
  });
  const parsedCompact = parseStudioPayload(rawCompact);
  assert.equal(parsedCompact.entries.length, 2, 'Compact save should retain bookmarked + active/focused only');

  assert.equal(parseStudioPayload('{not valid json'), null);
  assert.equal(parseStudioPayload(JSON.stringify({ entries: [{ bad: true }] })), null);
  const mixed = parseStudioPayload(JSON.stringify({
    generation: 2,
    entries: [{ broken: true }, { bookmarked: true, note: 'ok', genome: founders[0] }],
  }));
  assert.equal(mixed.entries.length, 1);
  assert.equal(mixed.entries[0].note, 'ok');
});

test('13. Non-normal matrix calculus: realEigenvalues, matExp semigroup, and complexResolventNorm2', () => {
  const skew = [
    [0, -2.5],
    [2.5, 0],
  ];
  const skewEigs = realEigenvalues(skew);
  assert.equal(skewEigs.length, 2);
  for (const ev of skewEigs) {
    assert.ok(Math.abs(ev.re) < 1e-9, `Expected pure imaginary re=0, got ${ev.re}`);
    assert.ok(Math.abs(Math.abs(ev.im) - 2.5) < 1e-9, `Expected |im|=2.5, got ${ev.im}`);
  }

  const upper = [
    [-1.2, 4.0, -2.0],
    [0, -0.5, 3.0],
    [0, 0, -2.1],
  ];
  const upperEigs = realEigenvalues(upper).map((e) => e.re);
  assert.ok(Math.abs(upperEigs[0] - (-0.5)) < 1e-9);
  assert.ok(Math.abs(upperEigs[1] - (-1.2)) < 1e-9);
  assert.ok(Math.abs(upperEigs[2] - (-2.1)) < 1e-9);

  const rng = mulberry32(314159);
  const randMat = Array.from({ length: 6 }, () => Float64Array.from({ length: 6 }, () => (rng() * 2 - 1) * 2));
  let trace = 0;
  for (let i = 0; i < 6; i++) trace += randMat[i][i];
  const randEigs = realEigenvalues(randMat);
  const sumRe = randEigs.reduce((a, e) => a + e.re, 0);
  assert.ok(Math.abs(sumRe - trace) < 1e-9, `Trace mismatch: sum(re)=${sumRe}, trace=${trace}`);

  const eSum = matExp(upper, 0.35 + 0.65);
  const eProd = matMul(matExp(upper, 0.35), matExp(upper, 0.65));
  const diff = zeros(3, 3);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) diff[i][j] = eSum[i][j] - eProd[i][j];
  assert.ok(frobeniusNorm(diff) < 1e-10, `matExp semigroup error ${frobeniusNorm(diff)}`);

  // Real z resolvent norm matches matrix2Norm((zI - A)^{-1})
  const zRe = 0.7;
  const shifted = zeros(3, 3);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) shifted[i][j] = (i === j ? zRe : 0) - upper[i][j];
  }
  const exactRes = matrix2Norm(invertMatrix(shifted));
  const blkRes = complexResolventNorm2(upper, zRe, 0);
  assert.ok(Math.abs(exactRes - blkRes) < 1e-9, `Resolvent norm mismatch: ${exactRes} vs ${blkRes}`);

  // Non-normal Jordan-like shear exceeds normal bound 1 / dist(z, spec(A))
  const sheared = [
    [-2.0, 5.0, 0],
    [0, -2.0, 5.0],
    [0, 0, -2.0],
  ];
  const distSpec = 0.1; // z = -1.9, spectrum at -2.0
  const normAtZ = complexResolventNorm2(sheared, -1.9, 0);
  assert.ok(normAtZ > 5 / distSpec, `Expected strong non-normal amplification > ${5 / distSpec}, got ${normAtZ}`);
});

test('14. Forman-Ricci curvature and Sinkhorn-Knopp doubly-stochastic OT across all 6 substrates', () => {
  for (const sub of SUBSTRATES) {
    const ops = buildSimplicialOperators(sub, null);
    assert.ok(ops.ricci && ops.ricci.edgeRicci.length === ops.nE, `${sub.id}: missing Ricci curvature`);
    for (let e = 0; e < ops.nE; e++) {
      assert.ok(Number.isFinite(ops.ricci.edgeRicci[e]), `${sub.id}: non-finite Ricci edge ${e}`);
    }
    if (sub.id === 'catalytic_bridges' || sub.id === 'byssus_multiplex') {
      assert.ok(ops.ricci.minEdge < 0, `${sub.id}: expected negative-curvature bridge edge, minEdge=${ops.ricci.minEdge}`);
      assert.ok(ops.ricci.maxEdge > ops.ricci.minEdge + 1, `${sub.id}: expected higher curvature in cliques (${ops.ricci.maxEdge} vs ${ops.ricci.minEdge})`);
    }

    const P = ops.sinkhorn.P;
    assert.equal(P.length, ops.nV);
    for (let i = 0; i < ops.nV; i++) {
      let rowSum = 0;
      let colSum = 0;
      for (let j = 0; j < ops.nV; j++) {
        assert.ok(P[i][j] >= 0 && Number.isFinite(P[i][j]), `${sub.id}: invalid Sinkhorn entry`);
        rowSum += P[i][j];
        colSum += P[j][i];
      }
      assert.ok(Math.abs(rowSum - 1) < 1e-6, `${sub.id}: Sinkhorn row ${i} sum=${rowSum}`);
      assert.ok(Math.abs(colSum - 1) < 1e-6, `${sub.id}: Sinkhorn col ${i} sum=${colSum}`);
    }
  }
});

test('15. Typed operator program algebra, Hurwitz stability, and non-normal transient excess', () => {
  const ops = buildSimplicialOperators(SUBSTRATES[0], null);
  const pNode = { kind: 'prim', op: 'weak_tie_shear', param: 0.7, scale: 1.0 };
  const qNode = { kind: 'prim', op: 'ricci_flow', param: 0.5, scale: 1.0 };

  const selfComm = evaluateOperatorProgram({ kind: 'comb', comb: 'commutator', scale: 1.0, param: 0.5, left: pNode, right: pNode }, ops);
  assert.ok(frobeniusNorm(selfComm.matrix) < 1e-12, `[P,P] must be zero, got ${frobeniusNorm(selfComm.matrix)}`);

  const pq = evaluateOperatorProgram({ kind: 'comb', comb: 'commutator', scale: 1.0, param: 0.5, left: pNode, right: qNode }, ops);
  const qp = evaluateOperatorProgram({ kind: 'comb', comb: 'commutator', scale: 1.0, param: 0.5, left: qNode, right: pNode }, ops);
  const sumMat = zeros(ops.nV, ops.nV);
  for (let i = 0; i < ops.nV; i++) for (let j = 0; j < ops.nV; j++) sumMat[i][j] = pq.matrix[i][j] + qp.matrix[i][j];
  assert.ok(frobeniusNorm(sumMat) < 1e-11, `[P,Q] + [Q,P] must be zero, got ${frobeniusNorm(sumMat)}`);

  const resFb = evaluateOperatorProgram({ kind: 'comb', comb: 'resolvent_fb', scale: 1.0, param: 0.95, left: pNode, right: qNode }, ops);
  for (let i = 0; i < ops.nV; i++) {
    for (let j = 0; j < ops.nV; j++) assert.ok(Number.isFinite(resFb.matrix[i][j]), 'resolvent_fb must stay finite');
  }

  const founders = createFoundingPopulation(2026);
  for (const g of founders) {
    const fOps = buildSimplicialOperators(SUBSTRATES.find((s) => s.id === g.substrateId), g.sheafTwist);
    const eff = buildEffectiveNodeOperator(g, fOps);
    assert.ok(eff.spectralAbscissa <= -0.179, `${g.name}: spectralAbscissa=${eff.spectralAbscissa} must be <= -0.179`);
  }

  const strongShear = [
    [-0.4, 4.5, 0],
    [0, -0.4, 4.5],
    [0, 0, -0.4],
  ];
  const symDiag = [
    [-0.4, 0, 0],
    [0, -0.8, 0],
    [0, 0, -1.2],
  ];
  const sigShear = computeSignalsAndPseudospectra(strongShear);
  const sigSym = computeSignalsAndPseudospectra(symDiag);
  assert.ok(sigShear.excessTransientRatio > 1.5, `Expected shear excessTransientRatio > 1.5, got ${sigShear.excessTransientRatio}`);
  assert.ok(sigSym.excessTransientRatio <= 1.0001, `Expected symmetric excessTransientRatio <= 1.0001, got ${sigSym.excessTransientRatio}`);
});

test('16. Exact Gaussian O-information and Pearl do(x_t=1) vs E[x|x_t=1] confounding test', () => {
  const diag3 = [
    [1.2, 0, 0],
    [0, 0.8, 0],
    [0, 0, 1.5],
  ];
  const cov2 = [
    [1.0, 0.65],
    [0.65, 1.0],
  ];
  const redundant = [
    [1.0, 0.85, 0.85],
    [0.85, 1.0, 0.85],
    [0.85, 0.85, 1.0],
  ];
  const collider = [
    [1.0, 0.0, 1.0],
    [0.0, 1.0, 1.0],
    [1.0, 1.0, 2.15],
  ];
  assert.ok(Math.abs(computeGaussianOInformation(diag3, 'covariance').omega) < 1e-4);
  assert.ok(Math.abs(computeGaussianOInformation(cov2, 'covariance').omega) < 1e-4);
  assert.ok(computeGaussianOInformation(redundant, 'covariance').omega > 0.25);
  assert.ok(computeGaussianOInformation(collider, 'covariance').omega < -0.25);

  // Common-cause fork: X0 -> X1, X0 -> X2; structural covariance Σ = (-A^{-1})(-A^{-1})^T
  const A = [
    [-1, 0, 0],
    [0.9, -1, 0],
    [0.9, 0, -1],
  ];
  const invNegA = invertMatrix(A.map((row) => row.map((v) => -v)));
  const Sigma = zeros(3, 3);
  for (let i = 0; i < 3; i++) {
    for (let j = 0; j < 3; j++) {
      let s = 0;
      for (let k = 0; k < 3; k++) s += invNegA[i][k] * invNegA[j][k];
      Sigma[i][j] = s;
    }
  }
  const doX1 = computeCausalVsConditioning(A, Sigma, 1);
  assert.ok(Math.abs(doX1.doShift[2]) < 1e-9, `do(X1=1) must not shift X2, got ${doX1.doShift[2]}`);
  assert.ok(doX1.obsShift[2] > 0.4, `Observational E[X2|X1=1] should exceed 0.4, got ${doX1.obsShift[2]}`);
  assert.ok(doX1.confoundingGap > 0.2, `Expected confoundingGap > 0.2, got ${doX1.confoundingGap}`);

  const doX0 = computeCausalVsConditioning(A, Sigma, 0);
  assert.ok(doX0.confoundingGap < 1e-6, `Root intervention do(X0=1) should match conditioning, got gap=${doX0.confoundingGap}`);
});

test('17. Equal-budget QD benchmark conservation, determinism, and evolvability bounds', () => {
  const b1 = runEqualBudgetBenchmark({ seed: 2026, budget: 24 });
  const b2 = runEqualBudgetBenchmark({ seed: 2026, budget: 24 });
  assert.equal(b1.methods.length, 4);
  for (let i = 0; i < 4; i++) {
    assert.equal(b1.methods[i].evaluations, 24);
    assert.equal(b1.methods[i].occupied, b2.methods[i].occupied);
    assert.equal(b1.methods[i].peakScore, b2.methods[i].peakScore);
    assert.equal(b1.methods[i].viableCount, b2.methods[i].viableCount);
  }

  const founders = createFoundingPopulation(2026);
  const e1 = estimateEvolvability(founders[0], null, 2027, 6, 0.11);
  const e2 = estimateEvolvability(founders[0], null, 2027, 6, 0.11);
  assert.equal(e1.evolvability, e2.evolvability);
  assert.equal(e1.viableRate, e2.viableRate);
  assert.ok(e1.evolvability >= 0 && e1.evolvability <= 1);
  assert.ok(e1.viableRate >= 0 && e1.viableRate <= 1);
});
