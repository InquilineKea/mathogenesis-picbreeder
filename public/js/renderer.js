// Fast 60fps SimInstance engine with Dirac spinor coupling and independent Hodge curl/harmonic injection,
// smooth precomputed Gaussian spatial interpolation for Canvas rendering,
// and 4 pure-SVG scientific diagnostic panel renderers (Hodge, Signals/Kosko, Open Petri Cospan, Bassett Neuro).

import { mulberry32, clamp } from './prng.js';
import { matVec } from './linalg.js';
import { SUBSTRATE_MAP, buildSimplicialOperators, hodgeDecomposition } from './substrates.js';
import { analyzePetriStructure, stepPetriNet } from './petri.js';
import {
  buildEffectiveNodeOperator, computeSignalsAndPseudospectra,
  computePseudospectrumGrid, computeCausalVsConditioning,
  computeKoskoStochasticResonance, computeAperiodicExponent, computeBassettNeuroMetrics,
} from './signals_neuro.js';
import { compileDagEvaluator } from './genome.js';
import { evaluateOrganismPhenotype } from './archive.js';

function hslToRgb(h, s, l) {
  const hn = ((h % 360) + 360) % 360;
  const c = (1 - Math.abs(2 * l - 1)) * s;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = l - c / 2;
  let r = 0, g = 0, b = 0;
  if (hn < 60) { r = c; g = x; }
  else if (hn < 120) { r = x; g = c; }
  else if (hn < 180) { g = c; b = x; }
  else if (hn < 240) { g = x; b = c; }
  else if (hn < 300) { r = x; b = c; }
  else { r = c; b = x; }
  return [Math.round((r + m) * 255), Math.round((g + m) * 255), Math.round((b + m) * 255)];
}

// Precomputed smooth Gaussian spatial interpolation weights, edge unit tangents, and local Ricci field.
const spatialGridCache = new Map();

export function getSpatialInterpGrid(substrateOps, bufW, bufH) {
  const key = `${substrateOps.substrate.id}:${bufW}x${bufH}`;
  const cached = spatialGridCache.get(key);
  if (cached) return cached;

  const nPix = bufW * bufH;
  const nV = substrateOps.nV;
  const nE = substrateOps.nE;
  const nodes = substrateOps.substrate.nodes;
  const edges = substrateOps.substrate.edges;
  const edgeMid = substrateOps.edgeMidpoints;
  const edgeRicci = substrateOps.ricci?.edgeRicci;

  const edgeTx = new Float32Array(nE);
  const edgeTy = new Float32Array(nE);
  for (let e = 0; e < nE; e++) {
    const [u, v] = edges[e];
    const dx = nodes[v].x - nodes[u].x;
    const dy = nodes[v].y - nodes[u].y;
    const len = Math.hypot(dx, dy) || 1;
    edgeTx[e] = dx / len;
    edgeTy[e] = dy / len;
  }

  const nxArr = new Float32Array(nPix);
  const nyArr = new Float32Array(nPix);
  const rArr = new Float32Array(nPix);
  const thArr = new Float32Array(nPix);
  const nodeW = new Float32Array(nPix * nV);
  const edgeW = new Float32Array(nPix * nE);
  const vigArr = new Float32Array(nPix);
  const ricciField = new Float32Array(nPix);

  const inv2SigV2 = 1 / (2 * 0.36 * 0.36);
  const inv2SigE2 = 1 / (2 * 0.32 * 0.32);

  let p = 0;
  for (let py = 0; py < bufH; py++) {
    const ny = bufH > 1 ? 1 - (py / (bufH - 1)) * 2 : 0;
    for (let px = 0; px < bufW; px++, p++) {
      const nx = bufW > 1 ? (px / (bufW - 1)) * 2 - 1 : 0;
      const r = Math.hypot(nx, ny);
      nxArr[p] = nx;
      nyArr[p] = ny;
      rArr[p] = r;
      thArr[p] = Math.atan2(ny, nx);
      vigArr[p] = clamp(1.06 - 0.38 * r * r, 0.35, 1.0);

      let sumN = 0;
      const nOff = p * nV;
      for (let i = 0; i < nV; i++) {
        const dx = nx - nodes[i].x;
        const dy = ny - nodes[i].y;
        const w = Math.exp(-(dx * dx + dy * dy) * inv2SigV2);
        nodeW[nOff + i] = w;
        sumN += w;
      }
      const invSumN = sumN > 1e-12 ? 1 / sumN : 0;
      for (let i = 0; i < nV; i++) nodeW[nOff + i] *= invSumN;

      let sumE = 0;
      let rAcc = 0;
      const eOff = p * nE;
      for (let e = 0; e < nE; e++) {
        const dx = nx - edgeMid[e][0];
        const dy = ny - edgeMid[e][1];
        const w = Math.exp(-(dx * dx + dy * dy) * inv2SigE2);
        edgeW[eOff + e] = w;
        sumE += w;
      }
      const invSumE = sumE > 1e-12 ? 1 / sumE : 0;
      for (let e = 0; e < nE; e++) {
        const wn = edgeW[eOff + e] * invSumE;
        edgeW[eOff + e] = wn;
        if (edgeRicci) rAcc += wn * edgeRicci[e];
      }
      ricciField[p] = rAcc;
    }
  }

  const grid = { bufW, bufH, nPix, nV, nE, nxArr, nyArr, rArr, thArr, nodeW, edgeW, edgeTx, edgeTy, ricciField, vigArr };
  spatialGridCache.set(key, grid);
  return grid;
}

// Compute stacked spinor coupling dPsi = D * [x0, x1, x2] using Bianconi's discrete Dirac operator.
function applyDiracSpinor(substrateOps, x0, x1, x2, psiBuf) {
  const { nV, nE, nF, Dirac } = substrateOps;
  for (let i = 0; i < nV; i++) psiBuf[i] = x0[i];
  for (let e = 0; e < nE; e++) psiBuf[nV + e] = x1[e];
  for (let f = 0; f < nF; f++) psiBuf[nV + nE + f] = x2[f];
  return matVec(Dirac, psiBuf);
}

// Inject independent harmonic (ker L1) and curl (im B2, nonzero L1Up) modal components into edge flow.
function addIndependentHodgeModes(targetEdgeFlow, substrateOps, harmAmp, curlAmp, t = 0) {
  const nE = substrateOps.nE;
  const scaleE = Math.sqrt(Math.max(1, nE / 10));
  const hVecs = substrateOps.harmonicVectors || [];
  const cVecs = substrateOps.curlVectors || [];
  for (let k = 0; k < Math.min(3, hVecs.length); k++) {
    const v = hVecs[k];
    const osc = t === 0 ? 1 : Math.cos(t * (0.75 + 0.25 * k));
    const amp = harmAmp * scaleE * (0.8 / (1 + 0.35 * k)) * osc;
    for (let e = 0; e < nE; e++) targetEdgeFlow[e] += amp * v[e];
  }
  for (let k = 0; k < Math.min(3, cVecs.length); k++) {
    const v = cVecs[k];
    const osc = t === 0 ? 1 : Math.sin(t * (1.05 + 0.3 * k));
    const amp = curlAmp * scaleE * (0.9 / (1 + 0.35 * k)) * osc;
    for (let e = 0; e < nE; e++) targetEdgeFlow[e] += amp * v[e];
  }
}

export function createSimInstance(genome, macroRegistry = null) {
  const substrate = SUBSTRATE_MAP[genome.substrateId] || SUBSTRATE_MAP.connectome;
  const substrateOps = buildSimplicialOperators(substrate, genome.sheafTwist);
  const opOut = buildEffectiveNodeOperator(genome, substrateOps);
  const { A_eff, A_sym, nonNormality, eigenvalues, spectralAbscissa, commutatorMetric } = opOut;

  const nV = substrateOps.nV;
  const nE = substrateOps.nE;
  const nF = substrateOps.nF;
  const seedInt = Number.isFinite(Number(genome.simSeed))
    ? Number(genome.simSeed)
    : genome.id.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 17);
  const rng = mulberry32(seedInt);

  const x0 = new Float64Array(nV);
  const zMem = new Float64Array(nV);
  for (let i = 0; i < nV; i++) x0[i] = 0.35 * Math.sin(i * 1.13 + rng() * 3.1);
  zMem.set(x0);

  const memTau = clamp(genome.memoryKernel?.tau ?? 0.85, 0.15, 4.0);
  const memGain = clamp(genome.memoryKernel?.gain ?? 0.18, 0.0, 0.9);

  const x1 = matVec(substrateOps.B1T, x0);
  const harmAmp = genome.dynamics?.harmonicAmp ?? 0.50;
  const curlAmp = genome.dynamics?.curlAmp ?? 0.55;
  const diracCoupling = genome.dynamics?.diracCoupling ?? 0.35;
  addIndependentHodgeModes(x1, substrateOps, harmAmp * 0.75, curlAmp * 0.85, 0);
  const x2 = nF > 0 ? matVec(substrateOps.B2T, x1) : new Float64Array(0);
  const psiBuf = new Float64Array(nV + nE + nF);

  const petriTokens = Float64Array.from(genome.petriNet.places.map((p) => p.tokens ?? p.initialTokens ?? 1));
  const firingHistory = [];

  const histLen = 64;
  const nodeTraj = Array.from({ length: nV }, () => new Float64Array(histLen));
  const meanSeries = new Float64Array(histLen);
  let simTime = 0;
  let burstiness = 0;

  for (let s = 0; s < histLen; s++) {
    simTime += 0.04;
    const dPsi = applyDiracSpinor(substrateOps, x0, x1, x2, psiBuf);
    const drive = matVec(A_eff, x0);
    for (let i = 0; i < nV; i++) {
      const wave = 0.28 * Math.sin(simTime * (1.8 + 0.35 * (i % 5)) + i * 0.7);
      const noise = (genome.koskoNoise ?? 0.35) * 0.14 * (rng() * 2 - 1);
      const dirac0 = diracCoupling * 0.18 * dPsi[i];
      const memForce = memGain * (zMem[i] - x0[i]);
      x0[i] = clamp(x0[i] + 0.04 * (drive[i] + wave + dirac0 + memForce) + noise, -2.5, 2.5);
      zMem[i] += (0.04 / memTau) * (x0[i] - zMem[i]);
      nodeTraj[i][s] = x0[i];
    }
    const avg = x0.reduce((a, b) => a + b, 0) / nV;
    meanSeries[s] = avg;

    for (let e = 0; e < nE; e++) {
      x1[e] = clamp(0.75 * x1[e] + 0.25 * (dPsi[nV + e] * (0.35 + 0.35 * diracCoupling)), -3.0, 3.0);
    }
    addIndependentHodgeModes(x1, substrateOps, harmAmp * 0.22, curlAmp * 0.25, simTime);
    for (let f = 0; f < nF; f++) {
      x2[f] = clamp(0.75 * x2[f] + 0.25 * dPsi[nV + nE + f], -3.0, 3.0);
    }

    const pRes = stepPetriNet(genome.petriNet, petriTokens, x0, 0.06, rng, simTime, firingHistory);
    petriTokens.set(pRes.tokens);
    if (firingHistory.length >= 3) burstiness = pRes.burstiness;
    for (let i = 0; i < nV; i++) x0[i] = clamp(x0[i] + 0.22 * pRes.impulseVector[i], -2.8, 2.8);
  }

  const dPsiFinal = applyDiracSpinor(substrateOps, x0, x1, x2, psiBuf);
  const edgeFlow = new Float64Array(nE);
  for (let e = 0; e < nE; e++) {
    edgeFlow[e] = (0.24 + 0.31 * diracCoupling) * dPsiFinal[nV + e] + 0.25 * x1[e];
  }
  addIndependentHodgeModes(edgeFlow, substrateOps, harmAmp, curlAmp, 0);

  const hodge = hodgeDecomposition(substrateOps, edgeFlow);
  const signals = computeSignalsAndPseudospectra(A_eff, null, null, substrateOps, eigenvalues);
  signals.nonNormality = nonNormality;
  signals.spectralAbscissa = spectralAbscissa;
  signals.commutatorMetric = commutatorMetric;
  const koskoBarrier = clamp(genome.koskoBarrier ?? 1.0, 0.25, 2.4);
  const kosko = computeKoskoStochasticResonance(
    0.24 + 0.08 * Math.abs(genome.dynamics?.curlAdvection ?? 0.4),
    koskoBarrier,
    genome.koskoNoise ?? 0.36
  );
  const neuro = computeBassettNeuroMetrics(substrateOps, A_sym, nodeTraj, genome.simplexCouplingK ?? 0.45);
  const petriAnalysis = analyzePetriStructure(genome.petriNet, petriTokens);
  const aperiodicChi = computeAperiodicExponent(meanSeries);
  const evalDag = compileDagEvaluator(genome, macroRegistry);

  const sim = {
    genome,
    substrateOps,
    A_eff,
    A_sym,
    x0,
    x1: edgeFlow,
    x2: nF > 0 ? matVec(substrateOps.B2T, edgeFlow) : new Float64Array(0),
    zMem,
    psiBuf,
    petriTokens,
    firingHistory,
    lastFiredIds: [],
    nodeTraj,
    trajCursor: 0,
    meanSeries,
    simTime,
    burstiness,
    hodge,
    signals,
    kosko,
    neuro,
    petriAnalysis,
    aperiodicChi,
    evalDag,
    rng,
    tokenPulse: 0,
    lastImpulseNode: -1,
    impulseFlash: 0,
    _psGrid: null,
    descriptors: null,
  };
  sim.descriptors = evaluateOrganismPhenotype(genome, sim);
  return sim;
}

export function stepSimInstance(sim, dt = 0.032) {
  const { substrateOps, A_eff, x0, x1, x2, zMem, genome, psiBuf } = sim;
  const nV = substrateOps.nV;
  const nE = substrateOps.nE;
  const nF = substrateOps.nF;
  sim.simTime += dt;
  const t = sim.simTime;

  const dPsi = applyDiracSpinor(substrateOps, x0, x1, x2, psiBuf);
  const diracCoupling = genome.dynamics?.diracCoupling ?? 0.35;
  const memTau = clamp(genome.memoryKernel?.tau ?? 0.85, 0.15, 4.0);
  const memGain = clamp(genome.memoryKernel?.gain ?? 0.18, 0.0, 0.9);
  const dx = matVec(A_eff, x0);
  const kNoise = genome.koskoNoise ?? 0.36;
  let sum = 0;
  for (let i = 0; i < nV; i++) {
    const drive = 0.25 * Math.sin(t * (1.6 + 0.32 * (i % 5)) + i * 0.72);
    const dirac0 = diracCoupling * 0.18 * dPsi[i];
    const memForce = zMem ? memGain * (zMem[i] - x0[i]) : 0;
    const n = kNoise * 0.12 * (sim.rng() * 2 - 1);
    x0[i] = clamp(x0[i] + dt * (dx[i] + drive + dirac0 + memForce) + n, -2.8, 2.8);
    if (zMem) zMem[i] += (dt / memTau) * (x0[i] - zMem[i]);
    sum += x0[i];
  }

  const pRes = stepPetriNet(genome.petriNet, sim.petriTokens, x0, dt, sim.rng, t, sim.firingHistory);
  sim.petriTokens.set(pRes.tokens);
  sim.lastFiredIds = pRes.firedIds;
  if (pRes.firedIds.length > 0) {
    sim.tokenPulse = 1.0;
    sim.burstiness = pRes.burstiness;
    for (let i = 0; i < nV; i++) x0[i] = clamp(x0[i] + 0.32 * pRes.impulseVector[i], -3.0, 3.0);
  } else {
    sim.tokenPulse *= 0.9;
  }
  sim.impulseFlash = Math.max(0, sim.impulseFlash - dt * 1.4);

  const harmAmp = genome.dynamics?.harmonicAmp ?? 0.50;
  const curlAmp = genome.dynamics?.curlAmp ?? 0.55;
  const nextX1 = new Float64Array(nE);
  for (let e = 0; e < nE; e++) {
    nextX1[e] = dPsi[nV + e] * (0.45 + 0.25 * diracCoupling);
  }
  addIndependentHodgeModes(nextX1, substrateOps, harmAmp, curlAmp, t * (0.85 + Math.min(2.2, sim.signals.peakOmega * 0.2)));
  for (let e = 0; e < nE; e++) {
    x1[e] = 0.78 * x1[e] + 0.22 * clamp(nextX1[e], -3.2, 3.2);
  }
  for (let f = 0; f < nF; f++) {
    x2[f] = 0.75 * x2[f] + 0.25 * clamp(dPsi[nV + nE + f], -3.2, 3.2);
  }

  sim.trajCursor = (sim.trajCursor + 1) % sim.meanSeries.length;
  sim.meanSeries[sim.trajCursor] = sum / nV;
}

// Deterministic 3-channel field sampler with smooth edge-tangent advection shared by tests/heredity.mjs and checks.
export function sampleOrganismField(sim, W = 40, H = 30, fixedTime = 1.0) {
  const { substrateOps, x0, x1, x2, evalDag } = sim;
  const grid = getSpatialInterpGrid(substrateOps, W, H);
  const { nPix, nV, nE, nxArr, nyArr, nodeW, edgeW, edgeTx, edgeTy } = grid;

  let uMean = 0;
  let wMean = 0;
  for (let i = 0; i < x0.length; i++) uMean += x0[i];
  uMean /= Math.max(1, x0.length);
  for (let i = 0; i < x2.length; i++) wMean += Math.abs(x2[i]);
  wMean = x2.length ? wMean / x2.length : 0.25;
  const hMean = sim.hodge.fractions.harm;
  const sheafMean = substrateOps.sheaf.obstructionIndex;
  const pTokenField = 0.25;

  const out = new Float64Array(nPix * 3);
  for (let p = 0, k = 0; p < nPix; p++) {
    let uInterp = 0;
    const nOff = p * nV;
    for (let i = 0; i < nV; i++) uInterp += nodeW[nOff + i] * x0[i];
    let wInterp = 0;
    let vx = 0, vy = 0;
    const eOff = p * nE;
    for (let e = 0; e < nE; e++) {
      const we = edgeW[eOff + e] * x1[e];
      wInterp += we;
      vx += we * edgeTx[e];
      vy += we * edgeTy[e];
    }

    const ax = clamp(nxArr[p] + 0.045 * vx, -1.25, 1.25);
    const ay = clamp(nyArr[p] + 0.045 * vy, -1.25, 1.25);
    const ar = Math.hypot(ax, ay);
    const ath = Math.atan2(ay, ax);
    const localU = uMean * 0.35 + uInterp * 0.65;
    const localW = wMean * 0.35 + wInterp * 0.65;
    const [f0, f1, f2] = evalDag(ax, ay, ar, ath, localU, localW, hMean, sheafMean, pTokenField, fixedTime);
    out[k++] = 0.5 + 0.5 * Math.tanh(f0 * 1.15);
    out[k++] = 0.5 + 0.5 * Math.tanh(f1 * 1.25);
    out[k++] = 0.5 + 0.5 * Math.tanh(f2 * 1.1);
  }
  return out;
}

export function runCausalDoComparison(sim, nodeIdx = -1) {
  const nbc = sim.substrateOps.betweenness.nodeBC;
  let target = nodeIdx;
  if (target < 0 || target >= sim.substrateOps.nV) {
    target = 0;
    for (let i = 1; i < nbc.length; i++) if (nbc[i] > nbc[target]) target = i;
  }
  const Sigma = sim.neuro?.oInfo?.Sigma;
  const res = computeCausalVsConditioning(sim.A_eff, Sigma, target);
  const label = sim.substrateOps.substrate.nodes[target]?.label || `V${target}`;
  return { ...res, label };
}

export function injectBridgeImpulse(sim) {
  const modal = sim.neuro.modalCtrl;
  let best = 0;
  for (let i = 1; i < modal.length; i++) if (modal[i] > modal[best]) best = i;
  sim.x0[best] = clamp(sim.x0[best] + 2.6, -3.5, 3.5);
  sim.lastImpulseNode = best;
  sim.impulseFlash = 1.0;
  for (let e = 0; e < sim.substrateOps.nE; e++) {
    const [u, v] = sim.substrateOps.substrate.edges[e];
    if (u === best) sim.x0[v] = clamp(sim.x0[v] + 0.9, -3.2, 3.2);
    if (v === best) sim.x0[u] = clamp(sim.x0[u] + 0.9, -3.2, 3.2);
  }
  sim.hodge = hodgeDecomposition(sim.substrateOps, sim.x1);
  return { nodeIndex: best, label: sim.substrateOps.substrate.nodes[best].label };
}

export function toggleDrainRescueSiphon(sim) {
  sim.petriAnalysis = analyzePetriStructure(sim.genome.petriNet, sim.petriTokens);
  const sPlaces = sim.petriAnalysis.siphonPlaceIds;
  const targets = sPlaces.length ? sPlaces : sim.genome.petriNet.places.map((p) => p.id).slice(0, 2);
  const curSum = targets.reduce((acc, pid) => {
    const idx = sim.genome.petriNet.places.findIndex((p) => p.id === pid);
    return acc + (idx >= 0 ? sim.petriTokens[idx] : 0);
  }, 0);
  const shouldDrain = curSum > 0;
  targets.forEach((pid) => {
    const idx = sim.genome.petriNet.places.findIndex((p) => p.id === pid);
    if (idx >= 0) sim.petriTokens[idx] = shouldDrain ? 0 : 2;
  });
  sim.petriAnalysis = analyzePetriStructure(sim.genome.petriNet, sim.petriTokens);
  return shouldDrain ? 'drained' : 'rescued';
}

const offscreenPool = new WeakMap();

export function renderFieldCanvas(sim, canvas, isHero = false, isLight = false) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const cw = canvas.width;
  const ch = canvas.height;
  const bufW = isHero ? 200 : 120;
  const bufH = isHero ? 150 : 90;

  let pool = offscreenPool.get(canvas);
  if (!pool || pool.w !== bufW || pool.h !== bufH) {
    const oc = document.createElement('canvas');
    oc.width = bufW;
    oc.height = bufH;
    const octx = oc.getContext('2d');
    pool = { w: bufW, h: bufH, oc, octx, img: octx.createImageData(bufW, bufH) };
    offscreenPool.set(canvas, pool);
  }

  const { img, oc, octx } = pool;
  const data = img.data;
  const { substrateOps, x0, x1, x2, genome, evalDag, simTime, tokenPulse } = sim;
  const nodes = substrateOps.substrate.nodes;
  const grid = getSpatialInterpGrid(substrateOps, bufW, bufH);
  const { nPix, nV, nE, nxArr, nyArr, nodeW, edgeW, edgeTx, edgeTy, vigArr } = grid;

  let uMean = 0;
  let wMean = 0;
  for (let i = 0; i < x0.length; i++) uMean += x0[i];
  uMean /= Math.max(1, x0.length);
  for (let i = 0; i < x2.length; i++) wMean += Math.abs(x2[i]);
  wMean = x2.length ? wMean / x2.length : 0.25;
  const hMean = sim.hodge.fractions.harm;
  const sheafMean = substrateOps.sheaf.obstructionIndex;

  const pal = genome.palette || { hueA: 38, hueB: 168, hueC: 18 };
  const rgbA = hslToRgb(pal.hueA, 0.72, isLight ? 0.56 : 0.58);
  const rgbB = hslToRgb(pal.hueB, 0.68, isLight ? 0.50 : 0.54);
  const rgbC = hslToRgb(pal.hueC, 0.74, isLight ? 0.48 : 0.56);
  const bgR = isLight ? 242 : 13;
  const bgG = isLight ? 236 : 19;
  const bgB = isLight ? 224 : 27;

  const tScaled = simTime * 0.68;
  const pTokenField = 0.25 + tokenPulse * 0.85;
  const baseShade = isLight ? 0.48 : 0.62;

  for (let p = 0; p < nPix; p++) {
    let uInterp = 0;
    const nOff = p * nV;
    for (let i = 0; i < nV; i++) uInterp += nodeW[nOff + i] * x0[i];
    let wInterp = 0;
    let vx = 0, vy = 0;
    const eOff = p * nE;
    for (let e = 0; e < nE; e++) {
      const we = edgeW[eOff + e] * x1[e];
      wInterp += we;
      vx += we * edgeTx[e];
      vy += we * edgeTy[e];
    }

    const ax = clamp(nxArr[p] + 0.045 * vx, -1.25, 1.25);
    const ay = clamp(nyArr[p] + 0.045 * vy, -1.25, 1.25);
    const ar = Math.hypot(ax, ay);
    const ath = Math.atan2(ay, ax);
    const localU = uMean * 0.35 + uInterp * 0.65;
    const localW = wMean * 0.35 + wInterp * 0.65;

    const [f0, f1, f2] = evalDag(ax, ay, ar, ath, localU, localW, hMean, sheafMean, pTokenField, tScaled);
    const a = 0.5 + 0.5 * Math.tanh(f0 * 1.15);
    const b = 0.5 + 0.5 * Math.tanh(f1 * 1.25);
    const c = 0.5 + 0.5 * Math.tanh(f2 * 1.1);

    const mixW = clamp(a * 0.72 + b * 0.42 + c * 0.25, 0, 1);
    const denom = a + b + c * 0.55 + 1e-6;
    const cr = (rgbA[0] * a + rgbB[0] * b + rgbC[0] * (c * 0.55)) / denom;
    const cg = (rgbA[1] * a + rgbB[1] * b + rgbC[1] * (c * 0.55)) / denom;
    const cb = (rgbA[2] * a + rgbB[2] * b + rgbC[2] * (c * 0.55)) / denom;

    const shade = baseShade * mixW * vigArr[p];
    const idx = p * 4;
    data[idx] = Math.round(bgR * (1 - shade) + cr * shade);
    data[idx + 1] = Math.round(bgG * (1 - shade) + cg * shade);
    data[idx + 2] = Math.round(bgB * (1 - shade) + cb * shade);
    data[idx + 3] = 255;
  }
  octx.putImageData(img, 0, 0);

  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(oc, 0, 0, cw, ch);

  const padX = isHero ? 38 : 22;
  const padY = isHero ? 30 : 18;
  const sx = (nx) => padX + ((nx + 1) * 0.5) * (cw - padX * 2);
  const sy = (ny) => padY + ((1 - ny) * 0.5) * (ch - padY * 2);

  // 1. 2-simplex triangles (glowing translucent plaques driven by curl x2)
  const tris = substrateOps.substrate.triangles;
  for (let f = 0; f < tris.length; f++) {
    const [a, b, c] = tris[f];
    const curlMag = clamp(Math.abs(sim.x2[f] || 0) * 0.35, 0.05, 0.5);
    ctx.beginPath();
    ctx.moveTo(sx(nodes[a].x), sy(nodes[a].y));
    ctx.lineTo(sx(nodes[b].x), sy(nodes[b].y));
    ctx.lineTo(sx(nodes[c].x), sy(nodes[c].y));
    ctx.closePath();
    ctx.fillStyle = (sim.x2[f] || 0) >= 0
      ? `rgba(106, 216, 195, ${(curlMag * 0.55).toFixed(3)})`
      : `rgba(232, 186, 98, ${(curlMag * 0.55).toFixed(3)})`;
    ctx.fill();
  }

  // 2. Edges (Hodge flow intensity + high-betweenness catalytic bridge highlight)
  const edges = substrateOps.substrate.edges;
  const topBridges = substrateOps.betweenness.topBridgeSet;
  for (let e = 0; e < edges.length; e++) {
    const [u, v] = edges[e];
    const ux = sx(nodes[u].x), uy = sy(nodes[u].y);
    const vx = sx(nodes[v].x), vy = sy(nodes[v].y);
    const flow = sim.x1[e] || 0;
    const isBridge = topBridges.has(e);
    ctx.beginPath();
    ctx.moveTo(ux, uy);
    ctx.lineTo(vx, vy);
    ctx.lineWidth = (isHero ? 1.8 : 1.1) + Math.min(2.6, Math.abs(flow) * (isHero ? 1.4 : 0.8));
    if (isBridge) {
      ctx.strokeStyle = isLight ? 'rgba(185, 67, 39, 0.78)' : 'rgba(223, 115, 86, 0.82)';
    } else {
      ctx.strokeStyle = isLight ? 'rgba(30, 29, 24, 0.42)' : 'rgba(243, 236, 222, 0.36)';
    }
    ctx.stroke();

    if (isHero || isBridge || Math.abs(flow) > 0.45) {
      const dir = flow >= 0 ? 1 : -1;
      const uFrac = ((simTime * (0.45 + 0.35 * Math.min(2, Math.abs(flow))) * dir) + e * 0.29) % 1;
      const frac = uFrac < 0 ? uFrac + 1 : uFrac;
      const px = ux + (vx - ux) * frac;
      const py = uy + (vy - uy) * frac;
      ctx.beginPath();
      ctx.arc(px, py, isHero ? 2.8 : 1.9, 0, Math.PI * 2);
      ctx.fillStyle = isBridge ? '#df7356' : '#6ad8c3';
      ctx.fill();
    }
  }

  // 3. Vertices
  for (let i = 0; i < nodes.length; i++) {
    const cx = sx(nodes[i].x);
    const cy = sy(nodes[i].y);
    const val = x0[i] || 0;
    const baseR = isHero ? 6.5 : 3.6;
    const modal = sim.neuro.modalCtrl[i] || 0.5;
    const r = baseR + Math.min(4, Math.abs(val) * 1.4) + (sim.lastImpulseNode === i ? sim.impulseFlash * 9 : 0);

    if (sim.lastImpulseNode === i && sim.impulseFlash > 0.05) {
      ctx.beginPath();
      ctx.arc(cx, cy, r + (1 - sim.impulseFlash) * 26, 0, Math.PI * 2);
      ctx.strokeStyle = `rgba(232, 186, 98, ${sim.impulseFlash.toFixed(2)})`;
      ctx.lineWidth = 2.4;
      ctx.stroke();
    }

    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fillStyle = val >= 0
      ? (isLight ? '#9e6b14' : '#e8ba62')
      : (isLight ? '#157564' : '#6ad8c3');
    ctx.fill();
    ctx.lineWidth = isHero ? 1.8 : 1.0;
    ctx.strokeStyle = isLight ? '#ffffff' : '#12130f';
    ctx.stroke();

    if (isHero && modal > 0.65) {
      ctx.beginPath();
      ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(143, 180, 248, 0.72)';
      ctx.lineWidth = 1.3;
      ctx.stroke();
    }

    if (isHero) {
      ctx.font = '600 12px ui-monospace, monospace';
      ctx.fillStyle = isLight ? '#1e1d18' : '#f3ecde';
      ctx.textAlign = 'center';
      ctx.fillText(nodes[i].label, cx, cy - r - 5);
    }
  }

  if (sim.tokenPulse > 0.12) {
    const cx = cw * 0.5;
    const cy = ch * 0.5;
    ctx.beginPath();
    ctx.arc(cx, cy, (1 - sim.tokenPulse) * Math.min(cw, ch) * 0.48 + 14, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(232, 186, 98, ${(sim.tokenPulse * 0.45).toFixed(3)})`;
    ctx.lineWidth = isHero ? 2.5 : 1.6;
    ctx.stroke();
  }
}

export function hitTestHeroNode(sim, canvas, clientX, clientY) {
  const rect = canvas.getBoundingClientRect();
  const px = ((clientX - rect.left) / rect.width) * canvas.width;
  const py = ((clientY - rect.top) / rect.height) * canvas.height;
  const padX = 38, padY = 30;
  const nodes = sim.substrateOps.substrate.nodes;
  for (let i = 0; i < nodes.length; i++) {
    const cx = padX + ((nodes[i].x + 1) * 0.5) * (canvas.width - padX * 2);
    const cy = padY + ((1 - nodes[i].y) * 0.5) * (canvas.height - padY * 2);
    if (Math.hypot(px - cx, py - cy) < 18) {
      return {
        index: i,
        label: nodes[i].label,
        x0: sim.x0[i],
        modal: sim.neuro.modalCtrl[i],
        avg: sim.neuro.avgCtrl[i],
        bc: sim.substrateOps.betweenness.nodeBC[i],
      };
    }
  }
  return null;
}

// ==================== 4 Pure-SVG Scientific Diagnostic Panels ====================

function esc(s) {
  return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderHodgePanelSVG(sim) {
  const { hodge, substrateOps } = sim;
  const fr = hodge.fractions;
  const e0 = Array.from(substrateOps.eigen0.values).slice(0, 14);
  const e1 = Array.from(substrateOps.eigen1.values).slice(0, 14);
  const eF = Array.from(substrateOps.sheaf.eigenF.values).slice(0, 14);
  const maxLam = Math.max(2, ...e0, ...e1, ...eF);

  let s = '';
  s += `<text x="18" y="24" style="fill:var(--muted)">HELMHOLTZ ENERGY</text>`;
  const bx = 24, bw = 112;
  const items = [
    { label: 'Grad', val: fr.grad, col: 'var(--slate)', y: 50 },
    { label: 'Curl', val: fr.curl, col: 'var(--teal)', y: 95 },
    { label: 'Harm', val: fr.harm, col: 'var(--amber)', y: 140 },
  ];
  for (const it of items) {
    s += `<text x="${bx}" y="${it.y - 6}">${it.label} ${(it.val * 100).toFixed(0)}%</text>`;
    s += `<rect x="${bx}" y="${it.y}" width="${bw}" height="16" rx="4" fill="var(--card)" stroke="var(--line-subtle)"/>`;
    s += `<rect x="${bx}" y="${it.y}" width="${Math.max(2, bw * it.val).toFixed(1)}" height="16" rx="4" fill="${it.col}"/>`;
  }
  s += `<text x="24" y="192" style="fill:var(--amber)">β₀=${substrateOps.betti.beta0} β₁=${substrateOps.betti.beta1} β₂=${substrateOps.betti.beta2}</text>`;
  s += `<text x="24" y="212" style="fill:var(--coral)">H⁰ λₘᵢₙ=${substrateOps.sheaf.minEig.toFixed(3)}</text>`;
  if (substrateOps.ricci) {
    s += `<text x="24" y="232" style="fill:var(--slate)">κ̄_F=${substrateOps.ricci.meanEdge.toFixed(1)} · κₘᵢₙ=${substrateOps.ricci.minEdge.toFixed(0)}</text>`;
  }

  const px0 = 175, px1 = 518, py0 = 42, py1 = 198;
  s += `<text x="${px0}" y="24" style="fill:var(--muted)">SPECTRA: L₀ (slate) · L₁ (teal) · L_ℱ (amber)</text>`;
  s += `<line x1="${px0}" y1="${py1}" x2="${px1}" y2="${py1}" stroke="var(--line)"/>`;
  s += `<line x1="${px0}" y1="${py0}" x2="${px0}" y2="${py1}" stroke="var(--line)"/>`;

  const nPlot = 12;
  const groupW = (px1 - px0 - 16) / nPlot;
  for (let i = 0; i < nPlot; i++) {
    const gx = px0 + 10 + i * groupW;
    const drawStem = (arr, dx, col) => {
      if (i >= arr.length) return;
      const v = clamp(arr[i] / maxLam, 0, 1);
      const yTop = py1 - v * (py1 - py0 - 8);
      s += `<line x1="${gx + dx}" y1="${py1}" x2="${gx + dx}" y2="${yTop.toFixed(1)}" stroke="${col}" stroke-width="2.2"/>`;
      s += `<circle cx="${gx + dx}" cy="${yTop.toFixed(1)}" r="2.7" fill="${col}"/>`;
    };
    drawStem(e0, 0, 'var(--slate)');
    drawStem(e1, 6, 'var(--teal)');
    drawStem(eF, 12, 'var(--amber)');
  }
  s += `<text x="${(px0 + px1) / 2}" y="220" text-anchor="middle" style="fill:var(--muted)">Eigenmode index (sorted ascending) · α(A)=${(sim.signals?.spectralAbscissa ?? -0.2).toFixed(2)}</text>`;
  return s;
}

export function renderSignalsPanelSVG(sim) {
  const { signals, kosko } = sim;
  if (!sim._psGrid) {
    sim._psGrid = computePseudospectrumGrid(sim.A_eff, signals.eigenvalues, 15, 11);
  }
  const ps = sim._psGrid;
  let s = '';

  // Panel 1: Complex Pseudospectrum Λ_ε(A) & Spectrum (x: 16..166)
  const gx0 = 16, gx1 = 166, gy0 = 40, gy1 = 190;
  const cw = (gx1 - gx0) / ps.nx;
  const ch = (gy1 - gy0) / ps.ny;
  s += `<text x="${gx0}" y="22" style="fill:var(--muted)">Λ_ε(A) &amp; SPECTRUM</text>`;
  const spanLog = Math.max(0.5, ps.maxLog - ps.minLog);
  for (let iy = 0; iy < ps.ny; iy++) {
    for (let ix = 0; ix < ps.nx; ix++) {
      const q = clamp((ps.grid[iy][ix] - ps.minLog) / spanLog, 0, 1);
      const y = gy1 - (iy + 1) * ch;
      const x = gx0 + ix * cw;
      const hue = 195 - q * 165; // slate-teal low -> warm gold-coral high resolvent norm
      const light = 18 + q * 46;
      s += `<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${(cw + 0.4).toFixed(1)}" height="${(ch + 0.4).toFixed(1)}" fill="hsl(${hue.toFixed(0)},62%,${light.toFixed(0)}%)"/>`;
    }
  }
  s += `<rect x="${gx0}" y="${gy0}" width="${gx1 - gx0}" height="${gy1 - gy0}" fill="none" stroke="var(--line)"/>`;
  // Imaginary axis Re(z) = 0
  if (ps.reMin < 0 && ps.reMax > 0) {
    const zx = gx0 + ((0 - ps.reMin) / (ps.reMax - ps.reMin)) * (gx1 - gx0);
    s += `<line x1="${zx.toFixed(1)}" y1="${gy0}" x2="${zx.toFixed(1)}" y2="${gy1}" stroke="#ffffff" stroke-width="1" stroke-dasharray="3 3" opacity="0.7"/>`;
  }
  for (const ev of ps.eigenvalues) {
    const ex = gx0 + clamp((ev.re - ps.reMin) / (ps.reMax - ps.reMin), 0, 1) * (gx1 - gx0);
    const ey = gy1 - clamp((ev.im - ps.imMin) / (ps.imMax - ps.imMin), 0, 1) * (gy1 - gy0);
    s += `<circle cx="${ex.toFixed(1)}" cy="${ey.toFixed(1)}" r="2.7" fill="#fff" stroke="#0d131b" stroke-width="0.9"/>`;
  }
  s += `<text x="${(gx0 + gx1) / 2}" y="214" text-anchor="middle" style="fill:var(--muted)">α=${signals.spectralAbscissa.toFixed(2)} · ν_nn=${signals.nonNormality.toFixed(2)}</text>`;
  s += `<text x="${(gx0 + gx1) / 2}" y="232" text-anchor="middle" style="fill:var(--amber)">log₁₀‖(zI−A)⁻¹‖₂</text>`;

  // Panel 2: Exact ||e^{At}||_2 vs Equal-Spectrum Normal Control e^{αt} (x: 196..348)
  const mx0 = 196, mx1 = 348, my0 = 40, my1 = 190;
  s += `<text x="${mx0}" y="22" style="fill:var(--muted)">‖eᴬᵗ‖₂ VS NORMAL</text>`;
  s += `<line x1="${mx0}" y1="${my1}" x2="${mx1}" y2="${my1}" stroke="var(--line)"/>`;
  s += `<line x1="${mx0}" y1="${my0}" x2="${mx0}" y2="${my1}" stroke="var(--line)"/>`;
  const tCurve = signals.transientCurve || [1];
  const nCurve = signals.normalCurve || [1];
  const maxG = Math.max(1.25, ...tCurve, ...nCurve);
  const tPts = tCurve.map((val, i) => {
    const x = mx0 + (i / Math.max(1, tCurve.length - 1)) * (mx1 - mx0);
    const y = my1 - clamp(val / (maxG * 1.1), 0, 1) * (my1 - my0);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  const nPts = nCurve.map((val, i) => {
    const x = mx0 + (i / Math.max(1, nCurve.length - 1)) * (mx1 - mx0);
    const y = my1 - clamp(val / (maxG * 1.1), 0, 1) * (my1 - my0);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  s += `<polyline points="${nPts}" fill="none" stroke="var(--slate)" stroke-width="2" stroke-dasharray="4 3"/>`;
  s += `<polyline points="${tPts}" fill="none" stroke="var(--amber)" stroke-width="2.4"/>`;
  s += `<text x="${mx1}" y="${my0 + 10}" text-anchor="end" style="fill:var(--amber)">×${(signals.excessTransientRatio ?? 1).toFixed(2)}</text>`;
  s += `<text x="${(mx0 + mx1) / 2}" y="214" text-anchor="middle" style="fill:var(--muted)">S_pk=${(signals.peakSelectivity ?? 0).toFixed(2)} · ω=${signals.peakOmega.toFixed(2)}</text>`;
  s += `<text x="${(mx0 + mx1) / 2}" y="232" text-anchor="middle" style="fill:var(--slate)">dashed: e^(αt) ctrl</text>`;

  // Panel 3: Kosko SR Analytic Approx (x: 378..524)
  const rx0 = 378, rx1 = 524, ry0 = 40, ry1 = 190;
  s += `<text x="${rx0}" y="22" style="fill:var(--muted)">KOSKO SR (approx)</text>`;
  s += `<text x="${rx1}" y="${ry0 - 5}" text-anchor="end" style="fill:var(--teal)">σ*=${kosko.optimalSigma.toFixed(2)}</text>`;
  s += `<line x1="${rx0}" y1="${ry1}" x2="${rx1}" y2="${ry1}" stroke="var(--line)"/>`;
  s += `<line x1="${rx0}" y1="${ry0}" x2="${rx0}" y2="${ry1}" stroke="var(--line)"/>`;

  const maxSnr = Math.max(0.5, ...kosko.snrCurve);
  const srPts = kosko.snrCurve.map((val, i) => {
    const x = rx0 + (i / (kosko.snrCurve.length - 1)) * (rx1 - rx0);
    const y = ry1 - clamp(val / (maxSnr * 1.12), 0, 1) * (ry1 - ry0);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  s += `<polyline points="${srPts}" fill="none" stroke="var(--teal)" stroke-width="2.4"/>`;

  const curX = rx0 + clamp((kosko.currentNoiseSigma - 0.05) / 1.45, 0, 1) * (rx1 - rx0);
  const curY = ry1 - clamp(kosko.currentSnr / (maxSnr * 1.12), 0, 1) * (ry1 - ry0);
  s += `<line x1="${curX.toFixed(1)}" y1="${ry0}" x2="${curX.toFixed(1)}" y2="${ry1}" stroke="var(--coral)" stroke-dasharray="3 3"/>`;
  s += `<circle cx="${curX.toFixed(1)}" cy="${curY.toFixed(1)}" r="4.5" fill="var(--coral)"/>`;
  s += `<text x="${(rx0 + rx1) / 2}" y="214" text-anchor="middle" style="fill:var(--muted)">σ=${kosko.currentNoiseSigma.toFixed(2)} · ΔU=${(sim.genome.koskoBarrier ?? 1.0).toFixed(2)}</text>`;
  s += `<text x="${(rx0 + rx1) / 2}" y="232" text-anchor="middle" style="fill:var(--teal)">SNR=${kosko.currentSnr.toFixed(2)} (Kramers)</text>`;

  return s;
}

export function renderPetriCospanSVG(sim) {
  const net = sim.genome.petriNet;
  const pa = sim.petriAnalysis;
  const siphonSet = new Set(pa.siphonPlaceIds);
  const trapSet = new Set(pa.trapPlaceIds);
  const enabledSet = new Set(pa.enabledTransitions);
  const firedSet = new Set(sim.lastFiredIds || []);

  const pPos = new Map();
  const inP = net.places.filter((p) => p.role === 'in');
  const outP = net.places.filter((p) => p.role === 'out');
  const intP = net.places.filter((p) => p.role !== 'in' && p.role !== 'out');

  const placeCol = (arr, x, yStart = 50, ySpan = 192) => {
    arr.forEach((p, idx) => {
      const y = yStart + ((idx + 0.5) / Math.max(1, arr.length)) * ySpan;
      pPos.set(p.id, { x, y, place: p });
    });
  };
  placeCol(inP, 68);
  if (intP.length > 3) {
    const leftInt = intP.filter((_, i) => i % 2 === 0);
    const rightInt = intP.filter((_, i) => i % 2 === 1);
    placeCol(leftInt, 228, 48, 196);
    placeCol(rightInt, 312, 62, 180);
  } else {
    placeCol(intP, 270);
  }
  placeCol(outP, 472);

  const tPos = new Map();
  net.transitions.forEach((t, idx) => {
    const col = idx % 2 === 0 ? 150 : 390;
    const rowCount = Math.ceil(net.transitions.length / 2);
    const rowIdx = Math.floor(idx / 2);
    const y = 46 + ((rowIdx + 0.5) / Math.max(1, rowCount)) * 194;
    tPos.set(t.id, { x: col, y, tr: t });
  });

  const haloStyle = 'paint-order:stroke;stroke:var(--bg-elev);stroke-width:3.5px;stroke-linejoin:round;';

  let s = `<defs>
    <marker id="arr-norm" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" fill="var(--muted)"/>
    </marker>
    <marker id="arr-read" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <circle cx="5" cy="5" r="3.5" fill="var(--teal)"/>
    </marker>
    <marker id="arr-inhib" viewBox="0 0 10 10" refX="6" refY="5" markerWidth="6" markerHeight="6" orient="auto">
      <circle cx="5" cy="5" r="3.5" fill="var(--bg-elev)" stroke="var(--coral)" stroke-width="2"/>
    </marker>
  </defs>`;

  s += `<rect x="28" y="26" width="80" height="226" rx="8" fill="none" stroke="var(--teal)" stroke-dasharray="5 4" opacity="0.55"/>`;
  s += `<text x="68" y="19" text-anchor="middle" style="fill:var(--teal)">IN ∂A</text>`;
  s += `<rect x="432" y="26" width="80" height="226" rx="8" fill="none" stroke="var(--amber)" stroke-dasharray="5 4" opacity="0.55"/>`;
  s += `<text x="472" y="19" text-anchor="middle" style="fill:var(--amber)">OUT ∂B</text>`;

  for (const a of net.arcs) {
    const src = a.dir === 'p2t' ? pPos.get(a.from) : tPos.get(a.from);
    const dst = a.dir === 'p2t' ? tPos.get(a.to) : pPos.get(a.to);
    if (!src || !dst) continue;
    const dx = dst.x - src.x, dy = dst.y - src.y;
    const dist = Math.hypot(dx, dy) || 1;
    const sx = src.x + (dx / dist) * 16;
    const sy = src.y + (dy / dist) * 16;
    const ex = dst.x - (dx / dist) * 16;
    const ey = dst.y - (dy / dist) * 16;
    const stroke = a.kind === 'inhibitor' ? 'var(--coral)' : a.kind === 'read' ? 'var(--teal)' : 'var(--muted)';
    const dash = a.kind === 'read' ? 'stroke-dasharray="4 3"' : '';
    const mk = a.kind === 'inhibitor' ? 'url(#arr-inhib)' : a.kind === 'read' ? 'url(#arr-read)' : 'url(#arr-norm)';
    s += `<line x1="${sx.toFixed(1)}" y1="${sy.toFixed(1)}" x2="${ex.toFixed(1)}" y2="${ey.toFixed(1)}" stroke="${stroke}" stroke-width="1.5" ${dash} marker-end="${mk}" opacity="0.82"/>`;
  }

  for (const [tid, { x, y, tr }] of tPos.entries()) {
    const isEn = enabledSet.has(tid);
    const fired = firedSet.has(tid);
    const fill = fired ? 'var(--amber)' : isEn ? 'var(--teal)' : 'var(--card)';
    s += `<g>`;
    s += `<rect x="${x - 7}" y="${y - 16}" width="14" height="32" rx="3" fill="${fill}" stroke="var(--ink)" stroke-width="1.3"/>`;
    s += `<text x="${x}" y="${y + 29}" text-anchor="middle" style="fill:var(--muted);${haloStyle}">${esc(tr.label.slice(0, 9))}</text>`;
    s += `</g>`;
  }

  net.places.forEach((p, idx) => {
    const pos = pPos.get(p.id);
    if (!pos) return;
    const toks = Math.round(sim.petriTokens[idx] ?? 0);
    const isSiph = siphonSet.has(p.id);
    const isTrap = trapSet.has(p.id);
    const ring = isSiph ? 'var(--amber)' : isTrap ? 'var(--teal)' : 'var(--ink)';
    const dash = isSiph ? 'stroke-dasharray="4 2"' : '';
    s += `<g class="petri-place-node" data-place-idx="${idx}" transform="translate(${pos.x.toFixed(1)},${pos.y.toFixed(1)})">`;
    s += `<circle r="15" fill="var(--card)" stroke="${ring}" stroke-width="${isSiph || isTrap ? 2.4 : 1.6}" ${dash}/>`;
    s += `<text y="4" text-anchor="middle" style="font-weight:700">${toks}</text>`;
    s += `<text y="28" text-anchor="middle" style="fill:var(--ink);${haloStyle}">${esc(p.label.slice(0, 8))}</text>`;
    s += `</g>`;
  });

  const badge = `Siphons:${pa.siphons.length} · Traps:${pa.traps.length} · Confusion:${pa.confusionMotifs.length} · B=${sim.burstiness.toFixed(2)}`;
  s += `<text x="270" y="274" text-anchor="middle" style="fill:${pa.hasEmptySiphon ? 'var(--coral)' : 'var(--amber)'}">${badge}</text>`;
  return s;
}

export function renderBassettNeuroSVG(sim) {
  const { neuro, substrateOps } = sim;
  const nV = substrateOps.nV;
  let s = '';

  s += `<text x="16" y="22" style="fill:var(--muted)">MODAL φᵢ (teal) vs AVG CTRL (amber)</text>`;
  const bx0 = 18, bx1 = 278, by0 = 36, by1 = 122;
  const maxAvg = Math.max(2, ...neuro.avgCtrl);
  const bw = (bx1 - bx0) / nV;
  for (let i = 0; i < nV; i++) {
    const x = bx0 + i * bw;
    const hm = clamp(neuro.modalCtrl[i], 0, 1) * (by1 - by0);
    const ha = clamp(neuro.avgCtrl[i] / maxAvg, 0, 1) * (by1 - by0);
    s += `<rect x="${(x + 1).toFixed(1)}" y="${(by1 - hm).toFixed(1)}" width="${Math.max(2, bw * 0.44).toFixed(1)}" height="${hm.toFixed(1)}" fill="var(--teal)"/>`;
    s += `<rect x="${(x + bw * 0.48).toFixed(1)}" y="${(by1 - ha).toFixed(1)}" width="${Math.max(2, bw * 0.42).toFixed(1)}" height="${ha.toFixed(1)}" fill="var(--amber)" opacity="0.88"/>`;
  }
  s += `<line x1="${bx0}" y1="${by1}" x2="${bx1}" y2="${by1}" stroke="var(--line)"/>`;

  const fx0 = 34, fx1 = 276, fy0 = 148, fy1 = 216;
  s += `<text x="16" y="142" style="fill:var(--muted)">CLIQUE FILTRATION β₀ / β₁</text>`;
  const maxB = Math.max(4, ...neuro.filtration.beta0, ...neuro.filtration.beta1);
  const mkPts = (arr) => arr.map((v, i) => {
    const x = fx0 + (i / (arr.length - 1)) * (fx1 - fx0);
    const y = fy1 - (v / maxB) * (fy1 - fy0);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  }).join(' ');
  s += `<line x1="${fx0}" y1="${fy1}" x2="${fx1}" y2="${fy1}" stroke="var(--line)"/>`;
  s += `<polyline points="${mkPts(neuro.filtration.beta0)}" fill="none" stroke="var(--slate)" stroke-width="2.2"/>`;
  s += `<polyline points="${mkPts(neuro.filtration.beta1)}" fill="none" stroke="var(--coral)" stroke-width="2.4"/>`;
  s += `<text x="155" y="236" text-anchor="middle" style="fill:var(--muted)">ε threshold · Q=${neuro.modularity.toFixed(2)} · χ=${sim.aperiodicChi.toFixed(2)}</text>`;

  const rx0 = 304, rx1 = 524, ry0 = 42, ry1 = 198;
  s += `<text x="${rx0}" y="22" style="fill:var(--muted)">SIMPLICIAL MAXENT BASINS</text>`;
  s += `<line x1="${rx0}" y1="${ry1}" x2="${rx1}" y2="${ry1}" stroke="var(--line)"/>`;
  const basins = neuro.basins || [];
  if (basins.length > 0) {
    const minE = Math.min(...basins.map((b) => b.energy)) - 1;
    const maxE = Math.max(minE + 2, ...basins.map((b) => b.energy + 1));
    const colW = (rx1 - rx0 - 12) / basins.length;
    basins.forEach((b, idx) => {
      const cx = rx0 + 6 + (idx + 0.5) * colW;
      const depth = clamp((maxE - b.energy) / (maxE - minE), 0.15, 0.96);
      const yBottom = ry0 + 18 + depth * (ry1 - ry0 - 30);
      const wHalf = Math.min(20, colW * 0.44);
      s += `<path d="M ${(cx - wHalf).toFixed(1)} ${ry0 + 10} Q ${cx.toFixed(1)} ${yBottom.toFixed(1)} ${(cx + wHalf).toFixed(1)} ${ry0 + 10}" fill="var(--teal-soft)" stroke="var(--teal)" stroke-width="2"/>`;
      s += `<text x="${cx.toFixed(1)}" y="${(yBottom - 6).toFixed(1)}" text-anchor="middle" style="fill:var(--ink)">${b.count}</text>`;
    });
  }
  s += `<text x="414" y="218" text-anchor="middle" style="fill:var(--amber)">Minima=${neuro.numLocalMinima} · E₃=${(neuro.simplicialEnergyShare * 100).toFixed(0)}% · K=${(sim.genome.simplexCouplingK ?? 0.45).toFixed(2)}</text>`;
  const om = neuro.oInfo?.omega ?? 0;
  const omLabel = om < -0.05 ? 'synergy' : om > 0.05 ? 'redundancy' : 'balanced';
  s += `<text x="414" y="236" text-anchor="middle" style="fill:${om < -0.05 ? 'var(--teal)' : 'var(--muted)'}">Ω=${om.toFixed(2)} (${omLabel}) · ΔE=${neuro.meanBarrierDepth.toFixed(1)}</text>`;
  return s;
}
