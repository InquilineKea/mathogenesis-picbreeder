// Polychromic MAP-Elites QD Grid (8x8), 10 normalized [0,1] behavioral descriptors,
// k-NN novelty search (k=5), Stepping-Stone Archive, Phylogenetic DAG tracker, and safe storage serialization.

import { clamp } from './prng.js';
import { cloneGenome } from './genome.js';

export const STORAGE_KEY = 'mathogenesis_picbreeder_v1';

export const DESCRIPTOR_DEFS = [
  { id: 'hodgeCurlShare', label: 'Hodge Curl Share', short: 'Hodge Curl', desc: 'Solenoidal 2-simplex curl energy fraction (im B₂)' },
  { id: 'pseudospectralGain', label: 'Non-Normal Gain & S(ω)', short: 'PseudoGain', desc: 'Resolvent peak, excess ||e^{At}||₂/e^{αt}, and weak-tie S(ω)' },
  { id: 'bassettModalSpread', label: 'Bassett Modal Spread', short: 'ModalSpread', desc: 'Node-to-node spread (SD) of modal controllability φ_i' },
  { id: 'petriBurstSiphon', label: 'Petri Burst & Siphons', short: 'Burst/Siph', desc: 'Barabási burstiness + siphon/trap/confusion' },
  { id: 'sheafFrustration', label: 'Sheaf H⁰ Gap', short: 'Sheaf H⁰', desc: 'Global-section gap λ_min(L_ℱ)' },
  { id: 'simplicialBettiRichness', label: 'Simplicial β₁ + E₃', short: 'Betti+E₃', desc: 'Clique filtration β₁, substrate β₁ & 3-simplex MaxEnt' },
  { id: 'koskoResonanceSNR', label: 'Kosko SR Gain', short: 'Kosko SNR', desc: 'Analytic Kramers-rate bistable SNR approx' },
  { id: 'catalyticBridgeFlow', label: 'Catalytic Bridge Flow', short: 'BridgeFlow', desc: 'Weak-tie high-betweenness flux share' },
  { id: 'polychromicEntropy', label: 'Synergy & Mode Entropy', short: 'Syn/H', desc: 'Hodge spectral dispersion + higher-order O-information synergy (−Ω)' },
  { id: 'aperiodicSlope', label: 'Aperiodic 1/f^χ', short: 'Slope χ', desc: 'Scale-free broadband spectral exponent' },
];

export function evaluateOrganismPhenotype(genome, simSnapshot) {
  const hodge = simSnapshot.hodge;
  const sig = simSnapshot.signals;
  const neuro = simSnapshot.neuro;
  const kosko = simSnapshot.kosko;
  const petri = simSnapshot.petriAnalysis;
  const ops = simSnapshot.substrateOps;

  const hodgeCurlShare = clamp(hodge?.fractions?.curl ?? 0, 0, 1);

  const pg = (sig?.peakGain ?? 1) * (1 + (sig?.nonNormality ?? 0) * 1.4);
  const resScore = clamp(Math.log1p(Math.max(0, pg)) / 3.2, 0, 1);
  const excScore = clamp(Math.log1p(Math.max(0, (sig?.excessTransientRatio ?? 1) - 1)) / 2.0, 0, 1);
  const selScore = clamp(Math.log1p(Math.max(0, sig?.peakSelectivity ?? 0)) / 3.2, 0, 1);
  const pseudospectralGain = clamp(0.45 * resScore + 0.35 * excScore + 0.20 * selScore, 0, 1);

  const bassettModalSpread = clamp((neuro?.modalCtrlSpread ?? 0.02) * 18, 0, 1);

  const burstNorm = clamp(0.5 * ((simSnapshot.burstiness ?? 0) + 1), 0, 1);
  const rawMotif = (petri?.siphons?.length ?? 0) +
    (petri?.traps?.length ?? 0) +
    1.5 * (petri?.confusionMotifs?.length ?? 0);
  const motifScore = rawMotif / (rawMotif + 6);
  const petriBurstSiphon = clamp(0.5 * burstNorm + 0.5 * motifScore, 0, 1);

  const sheafFrustration = clamp(ops?.sheaf?.obstructionIndex ?? 0, 0, 1);

  const bettiNorm = clamp(((neuro?.betti1Integral ?? 0) * 1.2 + (ops?.betti?.beta1 ?? 1) * 0.07), 0, 1);
  const simShare = clamp(neuro?.simplicialEnergyShare ?? 0, 0, 1);
  const simplicialBettiRichness = clamp(0.65 * simShare + 0.35 * bettiNorm, 0, 1);

  const koskoResonanceSNR = clamp((kosko?.currentSnr ?? 0) / Math.max(0.8, (kosko?.optimalSnr ?? 1.2) * 1.15), 0, 1);

  // Weak-tie bridge flow share from live edge flow vector x1 (fallback edgeFlow for external callers)
  const edgeFlow = simSnapshot.x1 || simSnapshot.edgeFlow || [];
  let topE = 0;
  let totE = 1e-12;
  const topSet = ops?.betweenness?.topBridgeSet;
  for (let i = 0; i < edgeFlow.length; i++) {
    const e2 = edgeFlow[i] * edgeFlow[i];
    totE += e2;
    if (topSet && topSet.has(i)) topE += e2;
  }
  const catalyticBridgeFlow = clamp((topE / totE) * 1.35, 0, 1);

  // Shannon spectral entropy over Hodge L1 eigenmode projections + higher-order O-information synergy (-Ω)
  const e1Vecs = ops?.eigen1?.vectors || [];
  const energies = [];
  let sumE = 1e-12;
  for (let k = 0; k < e1Vecs.length; k++) {
    const v = e1Vecs[k];
    let proj = 0;
    for (let i = 0; i < Math.min(v.length, edgeFlow.length); i++) proj += v[i] * edgeFlow[i];
    const en = proj * proj;
    energies.push(en);
    sumE += en;
  }
  let H = 0;
  for (let k = 0; k < energies.length; k++) {
    const p = energies[k] / sumE;
    if (p > 1e-12) H -= p * Math.log(p);
  }
  const maxH = Math.log(Math.max(2, energies.length));
  const hodgeEntropyNorm = clamp(H / maxH, 0, 1);
  const synNorm = clamp(neuro?.oInfo?.synergyNorm ?? 0.5, 0, 1);
  const polychromicEntropy = clamp(0.55 * hodgeEntropyNorm + 0.45 * synNorm, 0, 1);

  const aperiodicSlope = clamp((simSnapshot.aperiodicChi ?? 1.0) / 3.0, 0, 1);

  const raw = {
    hodgeCurlShare,
    pseudospectralGain,
    bassettModalSpread,
    petriBurstSiphon,
    sheafFrustration,
    simplicialBettiRichness,
    koskoResonanceSNR,
    catalyticBridgeFlow,
    polychromicEntropy,
    aperiodicSlope,
  };
  for (const k of Object.keys(raw)) {
    if (!Number.isFinite(raw[k])) raw[k] = 0.5;
    raw[k] = clamp(raw[k], 0, 1);
  }
  return raw;
}

export function descriptorDistance(a, b) {
  let s = 0;
  for (const d of DESCRIPTOR_DEFS) {
    const diff = (a[d.id] ?? 0) - (b[d.id] ?? 0);
    s += diff * diff;
  }
  return Math.sqrt(s);
}

export class SteppingStoneArchive {
  constructor() {
    this.entries = new Map(); // id -> record
    this.lineageOrder = [];
  }

  clear() {
    this.entries.clear();
    this.lineageOrder = [];
  }

  record(genome, descriptors, isBookmarked = false, note = '') {
    const existing = this.entries.get(genome.id);
    if (existing) {
      if (isBookmarked) existing.bookmarked = true;
      if (note !== undefined && note !== '') {
        existing.note = note;
        existing.genome.notes = note;
      } else if (genome.notes) {
        existing.note = genome.notes;
        existing.genome.notes = genome.notes;
      }
      existing.name = genome.name;
      existing.genome = cloneGenome(genome);
      existing.descriptors = { ...descriptors };
      this.recomputeNovelties();
      return existing;
    }

    const entry = {
      id: genome.id,
      name: genome.name,
      generation: genome.generation || 0,
      parentIds: [...(genome.parentIds || [])],
      compositionLaw: genome.compositionLaw || 'founder',
      curiosityMode: genome.curiosityMode || 'polychromic',
      substrateId: genome.substrateId,
      mutations: [...(genome.mutations || [])],
      descriptors: { ...descriptors },
      noveltyScore: 0.5,
      qualityScore: 0,
      bookmarked: isBookmarked,
      note: note || genome.notes || '',
      genome: cloneGenome(genome),
    };
    this.entries.set(entry.id, entry);
    this.lineageOrder.push(entry.id);
    this.recomputeNovelties();
    return entry;
  }

  recomputeNovelties(k = 5) {
    const list = [...this.entries.values()];
    if (list.length <= 1) {
      for (const e of list) {
        e.noveltyScore = 1.0;
        e.qualityScore = 0.5 * (e.descriptors.polychromicEntropy ?? 0) + 0.5 * (e.descriptors.pseudospectralGain ?? 0);
      }
      return;
    }
    for (let i = 0; i < list.length; i++) {
      const dists = [];
      for (let j = 0; j < list.length; j++) {
        if (i === j) continue;
        dists.push(descriptorDistance(list[i].descriptors, list[j].descriptors));
      }
      dists.sort((a, b) => a - b);
      const count = Math.min(k, dists.length);
      let s = 0;
      for (let c = 0; c < count; c++) s += dists[c];
      list[i].noveltyScore = clamp((s / count) / 1.85, 0, 1);
      list[i].qualityScore = clamp(
        0.35 * list[i].noveltyScore +
        0.25 * (list[i].descriptors.polychromicEntropy ?? 0) +
        0.20 * (list[i].descriptors.hodgeCurlShare ?? 0) +
        0.20 * (list[i].descriptors.koskoResonanceSNR ?? 0),
        0, 1
      );
    }
  }

  getEntry(id) {
    return this.entries.get(id) || null;
  }

  getBookmarked() {
    return [...this.entries.values()].filter((e) => e.bookmarked);
  }

  buildMAPElitesGrid(axisX = 'hodgeCurlShare', axisY = 'pseudospectralGain', gridSize = 8) {
    const cells = Array.from({ length: gridSize }, () => Array(gridSize).fill(null));
    let occupied = 0;
    let sumNov = 0;
    const all = [...this.entries.values()];

    for (const e of all) {
      sumNov += e.noveltyScore;
      const vx = clamp(e.descriptors[axisX] ?? 0, 0, 0.9999);
      const vy = clamp(e.descriptors[axisY] ?? 0, 0, 0.9999);
      const ix = Math.floor(vx * gridSize);
      const iy = Math.floor(vy * gridSize);
      const cur = cells[iy][ix];
      const score = e.qualityScore + (e.bookmarked ? 0.15 : 0);
      if (!cur || score > cur.score) {
        if (!cur) occupied++;
        cells[iy][ix] = { entry: e, score };
      }
    }

    return {
      gridSize,
      axisX,
      axisY,
      cells,
      occupied,
      totalCells: gridSize * gridSize,
      coveragePct: (occupied / (gridSize * gridSize)) * 100,
      meanNovelty: all.length ? sumNov / all.length : 0,
      totalArchived: all.length,
      bookmarkedCount: all.filter((e) => e.bookmarked).length,
    };
  }

  pickDistantElitePair() {
    const list = [...this.entries.values()];
    if (list.length < 2) return list;
    let bestA = list[0], bestB = list[1], bestD = -1;
    const sample = list.length > 48 ? list.slice(-48) : list;
    for (let i = 0; i < sample.length; i++) {
      for (let j = i + 1; j < sample.length; j++) {
        const d = descriptorDistance(sample[i].descriptors, sample[j].descriptors);
        if (d > bestD) { bestD = d; bestA = sample[i]; bestB = sample[j]; }
      }
    }
    return [bestA, bestB];
  }

  getLineageGraph() {
    const nodes = [...this.entries.values()].map((e) => ({
      id: e.id,
      name: e.name,
      generation: e.generation,
      parentIds: e.parentIds,
      compositionLaw: e.compositionLaw,
      substrateId: e.substrateId,
      bookmarked: e.bookmarked,
      noveltyScore: e.noveltyScore,
      hueA: e.genome?.palette?.hueA ?? 40,
    }));
    const idSet = new Set(nodes.map((n) => n.id));
    const edges = [];
    for (const n of nodes) {
      for (const pid of n.parentIds) {
        if (idSet.has(pid)) edges.push({ from: pid, to: n.id, law: n.compositionLaw });
      }
    }
    return { nodes, edges };
  }
}

// Return Set of non-dominated entry IDs maximizing (descriptors[axisX], descriptors[axisY]).
export function computeParetoFront(entries, axisX, axisY) {
  const arr = Array.isArray(entries) ? entries : [...entries];
  const front = new Set();
  for (let i = 0; i < arr.length; i++) {
    const a = arr[i];
    const ax = a.descriptors?.[axisX] ?? 0;
    const ay = a.descriptors?.[axisY] ?? 0;
    let dominated = false;
    for (let j = 0; j < arr.length; j++) {
      if (i === j) continue;
      const b = arr[j];
      const bx = b.descriptors?.[axisX] ?? 0;
      const by = b.descriptors?.[axisY] ?? 0;
      if (bx >= ax && by >= ay && (bx > ax || by > ay)) {
        dominated = true;
        break;
      }
    }
    if (!dominated) front.add(a.id);
  }
  return front;
}

export function isValidGenomeShape(g) {
  return Boolean(
    g && typeof g === 'object' &&
    typeof g.id === 'string' &&
    Array.isArray(g.dagNodes) && g.dagNodes.length > 0 &&
    Array.isArray(g.dagConns) &&
    g.petriNet && Array.isArray(g.petriNet.places) && g.petriNet.places.length > 0 &&
    Array.isArray(g.petriNet.transitions) &&
    Array.isArray(g.petriNet.arcs)
  );
}

export function serializeStudioPayload({ generation, macroRegistry, archive, populationIds, focusedId, compact = false }) {
  const allEntries = [...archive.entries.values()];
  const popSet = new Set(populationIds || []);
  const entriesToSave = compact
    ? allEntries.filter((e) => e.bookmarked || popSet.has(e.id) || e.id === focusedId)
    : allEntries;

  return JSON.stringify({
    version: 1,
    generation: Number(generation) || 0,
    populationIds: [...(populationIds || [])],
    focusedId: focusedId || null,
    macros: macroRegistry ? [...macroRegistry.values()] : [],
    entries: entriesToSave.map((e) => ({
      bookmarked: Boolean(e.bookmarked),
      note: e.note || e.genome?.notes || '',
      genome: e.genome,
    })),
  });
}

export function parseStudioPayload(raw) {
  if (!raw || typeof raw !== 'string') return null;
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.entries)) return null;

  const validEntries = [];
  for (const item of parsed.entries) {
    const g = item && item.genome ? item.genome : item;
    if (!isValidGenomeShape(g)) continue;
    const note = typeof item?.note === 'string' ? item.note : (typeof g.notes === 'string' ? g.notes : '');
    g.notes = note;
    validEntries.push({
      bookmarked: Boolean(item?.bookmarked),
      note,
      genome: g,
    });
  }
  if (validEntries.length === 0) return null;

  const macros = Array.isArray(parsed.macros)
    ? parsed.macros.filter((m) => m && typeof m.id === 'string' && m.opA && m.opB)
    : [];

  return {
    generation: Number.isFinite(Number(parsed.generation)) ? Math.max(0, Number(parsed.generation)) : 0,
    populationIds: Array.isArray(parsed.populationIds) ? parsed.populationIds.filter((id) => typeof id === 'string') : [],
    focusedId: typeof parsed.focusedId === 'string' ? parsed.focusedId : null,
    macros,
    entries: validEntries,
  };
}
