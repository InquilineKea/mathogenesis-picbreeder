// HyperOperatorNEAT / Mathogenesis Genome Engine:
// 21 hand-made wave pattern primitives inspired by named mathematical operators + user macro-primitives,
// 19-rule mutation grammar weighted by Zurn–Bassett curiosity policy,
// 5 multi-parent composition/crossover laws, schematic summary formatter, and 12 Gen-0 Founders.

import { mulberry32, randn, pickOne, weightedPick, clamp } from './prng.js';
import { SUBSTRATES } from './substrates.js';
import {
  clonePetriNet, composeOpenPetriNets, createArchetypePetriNet,
} from './petri.js';

export const MAX_DAG_NODES = 14;

export const OPERATOR_LIBRARY = [
  // Signals & Systems
  { id: 'gabor_wavelet', name: 'Gabor Wavelet', school: 'signals', sym: '𝒢_ω', desc: 'Inspired by directional Gaussian harmonic packets' },
  { id: 'chirp_resonator', name: 'Chirp Resonator', school: 'signals', sym: 'χ_FM', desc: 'Inspired by frequency-modulated phase sweeps' },
  { id: 'bode_bandpass', name: 'Bode Bandpass', school: 'signals', sym: 'H_BP', desc: 'Inspired by second-order resonant transfer peaks' },
  { id: 'aperiodic_pink', name: 'Aperiodic 1/f^χ', school: 'signals', sym: '𝒫_χ', desc: 'Inspired by multiscale 1/f harmonic sums' },
  // Hodge & Dirac (Bianconi)
  { id: 'hodge_grad_flow', name: 'Hodge Gradient', school: 'hodge', sym: 'B₁ᵀx₀', desc: 'Inspired by irrotational coboundary potentials' },
  { id: 'hodge_curl_vortex', name: 'Hodge Curl', school: 'hodge', sym: 'B₂x₂', desc: 'Inspired by solenoidal 2-simplex rotational flow' },
  { id: 'hodge_harmonic_loop', name: 'Harmonic Cycle', school: 'hodge', sym: 'ker L₁', desc: 'Inspired by persistent β₁ cycle circulation' },
  { id: 'dirac_spinor_couple', name: 'Dirac Spinor', school: 'hodge', sym: '𝒟Ψ', desc: 'Inspired by cross-dimensional C⁰⊕C¹⊕C² mixing' },
  { id: 'triadic_regulator', name: 'Triadic Reg', school: 'hodge', sym: 'g(y)⊙Ax', desc: 'Inspired by higher-order triadic edge gating' },
  // Cellular Sheaves (Ghrist)
  { id: 'sheaf_twist_diffuser', name: 'Sheaf Twist', school: 'sheaf', sym: 'L_ℱ', desc: 'Inspired by SO(2) twisted restriction coboundaries' },
  { id: 'cohomology_obstruction', name: 'Section Gap', school: 'sheaf', sym: 'H⁰(ℱ)', desc: 'Inspired by global-section disagreement ridges' },
  // Algebraic Topology of Neuroscience (Bassett)
  { id: 'modal_control_driver', name: 'Modal Ctrl', school: 'bassett', sym: 'φ_i', desc: 'Inspired by peripheral eigenmode controllability' },
  { id: 'simplicial_mem_boltzmann', name: 'Simplicial MEM', school: 'bassett', sym: 'E_Δ', desc: 'Inspired by pairwise + 3-simplex Boltzmann fields' },
  { id: 'clique_filtration_gate', name: 'Clique Gate', school: 'bassett', sym: 'β₁(ε)', desc: 'Inspired by filtration persistence contour masks' },
  // Non-Normal, Resolvent & Koopman (Trefethen / Kutz)
  { id: 'nonnormal_shear_amp', name: 'Non-Normal Amp', school: 'spectral', sym: 'N_γ', desc: 'Inspired by transient pseudospectral shear waves' },
  { id: 'resolvent_feedback', name: 'Resolvent Loop', school: 'spectral', sym: 'R_γ', desc: 'Inspired by rational closed-loop feedback kernels' },
  { id: 'koopman_eigen_lift', name: 'Koopman Lift', school: 'spectral', sym: '𝒦(x)', desc: 'Inspired by nonlinear observable eigen-lifting' },
  // Open Petri Nets & Morphogenesis (Baez / Spivak / Levin / Kosko / Inquiline)
  { id: 'petri_cospan_pulse', name: 'Petri Pulse', school: 'petri', sym: 'A⊕∂B', desc: 'Inspired by transition-driven ring waves' },
  { id: 'siphon_autocatalyst', name: 'Siphon AutoCat', school: 'petri', sym: 'S_2B', desc: 'Inspired by seed-dependent autocatalytic growth' },
  { id: 'kosko_stochastic_gate', name: 'Kosko SR Gate', school: 'petri', sym: 'K_σ', desc: 'Inspired by noise-assisted bistable switching' },
  { id: 'catalytic_bridge_burst', name: 'Bridge Burst', school: 'petri', sym: 'sech_B', desc: 'Inspired by sparse weak-tie burst filaments' },
];

export const OPERATOR_MAP = Object.fromEntries(OPERATOR_LIBRARY.map((o) => [o.id, o]));

export const COMPOSITION_LAWS = [
  { id: 'auto', label: 'Auto Polychromic Clutch', short: 'Auto' },
  { id: 'cospan_gluing', label: 'Open Petri Cospan A ⊕∂ B', short: '⊕∂' },
  { id: 'commutator', label: 'Operator Commutator [A, B]', short: '[A,B]' },
  { id: 'resolvent_loop', label: 'Resolvent Feedback A(I−γBA)⁻¹', short: 'R_γ' },
  { id: 'triadic_gate', label: 'Triadic Gate g(Bx) ⊙ Ax', short: '⊙' },
  { id: 'neat_homologous', label: 'NEAT Homologous Crossover', short: 'NEAT' },
];

export const CURIOSITY_POLICIES = [
  { id: 'polychromic', label: 'Polychromic Mix' },
  { id: 'hunter', label: 'Hunter · Local Spectral' },
  { id: 'busybody', label: 'Busybody · Wide Entropy' },
  { id: 'dancer', label: 'Dancer · Topological Bridge' },
];

export const MATRIX_PRIMITIVES = [
  { id: 'L0_heat', sym: '−L₀', desc: 'Graph diffusion Laplacian' },
  { id: 'sheaf_lap', sym: '−tr(L_ℱ)', desc: 'Contracted SO(2) cellular sheaf Laplacian' },
  { id: 'ricci_flow', sym: '−B₁W(κ_F)B₁ᵀ', desc: 'Forman–Ricci curvature-weighted diffusion' },
  { id: 'sinkhorn_ot', sym: 'P_ε−I', desc: 'Sinkhorn entropic optimal-transport generator' },
  { id: 'weak_tie_shear', sym: 'N_weak', desc: 'Feedforward weak-tie betweenness shear' },
  { id: 'dirac_hor', sym: '−B₁W(f_e)B₁ᵀ', desc: '2-simplex coface-weighted Hodge operator' },
  { id: 'resolvent_filter', sym: '(αI+L₀)⁻¹−α⁻¹I', desc: 'Low-pass graph resolvent filter' },
];

export const MATRIX_COMBINATORS = [
  { id: 'seq', sym: '∘', desc: 'Sequential composition A·B' },
  { id: 'commutator', sym: '[A,B]', desc: 'Exact matrix commutator AB−BA' },
  { id: 'resolvent_fb', sym: 'R_γ', desc: 'Stabilized feedback A(I−γBA)⁻¹' },
  { id: 'jordan_sym', sym: '½{A,B}', desc: 'Symmetric Jordan product ½(AB+BA)' },
  { id: 'convex_blend', sym: '+', desc: 'Convex blend (1−μ)A+μB' },
];

export const MAX_OPERATOR_DEPTH = 3;

export function cloneOperatorProgram(node) {
  if (!node || typeof node !== 'object') {
    return { kind: 'prim', op: 'L0_heat', scale: 0.75, param: 0.5 };
  }
  if (node.kind === 'comb' && node.left && node.right) {
    return {
      kind: 'comb',
      comb: node.comb || 'convex_blend',
      scale: Number(node.scale ?? 0.9),
      param: Number(node.param ?? 0.25),
      left: cloneOperatorProgram(node.left),
      right: cloneOperatorProgram(node.right),
    };
  }
  return {
    kind: 'prim',
    op: MATRIX_PRIMITIVES.some((p) => p.id === node.op) ? node.op : 'L0_heat',
    scale: Number(node.scale ?? 0.8),
    param: Number(node.param ?? 0.5),
  };
}

export function pruneOperatorProgram(node, maxDepth = MAX_OPERATOR_DEPTH, depth = 0) {
  if (!node || node.kind !== 'comb' || !node.left || !node.right) {
    return cloneOperatorProgram(node);
  }
  if (depth >= maxDepth) {
    return pruneOperatorProgram(node.left, maxDepth, depth);
  }
  return {
    kind: 'comb',
    comb: node.comb || 'convex_blend',
    scale: clamp(Number(node.scale ?? 0.9), 0.15, 1.8),
    param: clamp(Number(node.param ?? 0.25), 0.05, 0.92),
    left: pruneOperatorProgram(node.left, maxDepth, depth + 1),
    right: pruneOperatorProgram(node.right, maxDepth, depth + 1),
  };
}

export function formatOperatorTree(node, depth = 0) {
  if (!node) return '−L₀';
  if (node.kind === 'prim') {
    const meta = MATRIX_PRIMITIVES.find((p) => p.id === node.op);
    return meta ? meta.sym : node.op;
  }
  const l = formatOperatorTree(node.left, depth + 1);
  const r = formatOperatorTree(node.right, depth + 1);
  const wrap = (s) => (depth >= 2 && s.length > 14 ? '…' : s);
  const ls = wrap(l);
  const rs = wrap(r);
  if (node.comb === 'commutator') return `[${ls}, ${rs}]`;
  if (node.comb === 'resolvent_fb') return `${ls}(I−${(node.param ?? 0.25).toFixed(2)}${rs}${ls})⁻¹`;
  if (node.comb === 'jordan_sym') return `½{${ls}, ${rs}}`;
  if (node.comb === 'seq') return `(${ls}∘${rs})`;
  return `(${(1 - (node.param ?? 0.25)).toFixed(2)}${ls}+${(node.param ?? 0.25).toFixed(2)}${rs})`;
}

export const INPUT_NODES = ['x', 'y', 'r', 'theta', 'u_node', 'w_curl', 'h_harm', 'psi_sheaf', 'p_token'];

const ARCHETYPE_PALETTES = [
  { hueA: 38, hueB: 168, hueC: 16 },   // Amber / Verdigris / Coral
  { hueA: 172, hueB: 44, hueC: 204 },  // Teal / Gold / Steel Blue
  { hueA: 24, hueB: 158, hueC: 48 },   // Terracotta / Seafoam / Ochre
  { hueA: 202, hueB: 38, hueC: 162 },  // Cerulean / Amber / Mint
  { hueA: 48, hueB: 14, hueC: 186 },   // Ochre / Rust / Cyan-Slate
];

let globalUidCounter = 1;
let globalNodeCounter = 100;
const structuralInnovMap = new Map();
let nextStructInnovId = 1;

function nextUid(prefix = 'org') {
  return `${prefix}_${(globalUidCounter++).toString(36)}_${Date.now().toString(36).slice(-3)}`;
}
function nextNodeTag() {
  return ++globalNodeCounter;
}

// Structural NEAT innovation number keyed by (source input/op, target op, channel).
// Identical motifs across founders and lineages share the same innovation number so crossover aligns them.
export function getConnectionInnov(fromKey, toOp, chan = 0) {
  const key = `${fromKey}->${toOp}#${chan}`;
  let id = structuralInnovMap.get(key);
  if (id === undefined) {
    id = nextStructInnovId++;
    structuralInnovMap.set(key, id);
  }
  return id;
}

function getSourceKey(fromId, nodeById) {
  if (INPUT_NODES.includes(fromId)) return `in:${fromId}`;
  const src = nodeById.get(fromId);
  return `op:${src ? src.op : 'unknown'}`;
}

export function applyOperatorFn(opId, a, b, p1, p2, x, y, r, theta, t, macroRegistry = null) {
  const s = clamp(a * p1 + b * p2, -12, 12);
  switch (opId) {
    case 'gabor_wavelet': {
      const rot = x * Math.cos(p2 * 3.1) + y * Math.sin(p2 * 3.1);
      return Math.exp(-r * r * (1.2 + Math.abs(p1))) * Math.cos(rot * (5.0 + 3.5 * Math.abs(p2)) + a * 2.2 + t * 1.4);
    }
    case 'chirp_resonator':
      return Math.sin((r * r * (6.0 + 4.0 * Math.abs(p1)) + a * 2.5 - t * 1.8) + b * 0.6);
    case 'bode_bandpass': {
      const w = 1.0 + Math.abs(p1) * 2.5;
      const d = 1.0 - (s * 0.45) * (s * 0.45);
      return clamp((w * s * 0.65) / (d * d + 0.25 + Math.abs(p2) * 0.25), -2.5, 2.5);
    }
    case 'aperiodic_pink':
      return 0.55 * Math.sin(s * 2.1 + t * 0.6) + 0.28 * Math.sin(s * 4.3 - theta * 2.0) + 0.17 * Math.cos(s * 8.7 + r * 3.0);
    case 'hodge_grad_flow':
      return Math.tanh(a * (1.2 + p1) + 0.6 * (x * Math.cos(p2) + y * Math.sin(p2)) - b * 0.35);
    case 'hodge_curl_vortex': {
      const core = r / Math.sqrt(r * r + 0.035);
      return core * Math.sin(theta * Math.max(1, Math.round(1 + Math.abs(p1) * 4)) + r * (4.2 + p2 * 3.0) + a * 1.9 - t * 1.2);
    }
    case 'hodge_harmonic_loop': {
      const ring = Math.exp(-Math.pow(r - (0.35 + 0.35 * Math.abs(Math.sin(p1))), 2) * 9.0);
      return ring * Math.cos(theta * 3.0 + b * 2.8 + t * 0.9) + 0.45 * Math.sin(s * 1.8);
    }
    case 'dirac_spinor_couple':
      return Math.sin(a * (2.4 + p1) + b * 1.7) * Math.cos(b * (2.4 + p2) - a * 1.3 + t * 0.7);
    case 'triadic_regulator': {
      const core = r / Math.sqrt(r * r + 0.035);
      return Math.tanh(b * (1.8 + Math.abs(p2))) * Math.sin(a * (2.6 + p1) + core * theta);
    }
    case 'sheaf_twist_diffuser': {
      const core = r / Math.sqrt(r * r + 0.035);
      return (0.25 + 0.75 * core) * Math.cos(theta * Math.max(1, Math.round(1 + Math.abs(p1) * 3)) + p2 * 2.8 + a * 2.0) * Math.tanh(0.8 + b);
    }
    case 'cohomology_obstruction': {
      const ridge = Math.abs(Math.sin(s * 2.6 + p1 * Math.PI));
      return 1.0 - 2.0 * Math.exp(-ridge * ridge * 6.5);
    }
    case 'modal_control_driver': {
      const core = r / Math.sqrt(r * r + 0.035);
      return Math.tanh(r * (1.4 + Math.abs(p1)) - 0.5) * Math.cos(a * 2.2 - b * 1.8 + theta * 2.0) * core;
    }
    case 'simplicial_mem_boltzmann':
      return Math.tanh(0.9 * (p1 + 0.5) * a + 0.65 * p2 * (a * b + 0.25 * b * b));
    case 'clique_filtration_gate': {
      const thresh = 0.25 * Math.sin(p1 * 3.0);
      const val = Math.sin(s * 2.2 + r * 3.2);
      return Math.tanh(4.5 * (val - thresh));
    }
    case 'nonnormal_shear_amp': {
      const u = x * 1.2 + y * 0.4 + p1 * 0.3;
      return Math.tanh(u * 2.2) * Math.exp(-0.4 * (u - 0.25 * Math.sin(t * 1.1)) ** 2) * Math.cos(s * 3.1 + p2 * 2.0);
    }
    case 'resolvent_feedback': {
      const g = 0.3 + Math.abs(p1) * 1.1;
      return s / (1.0 + g * s * s * 0.42);
    }
    case 'koopman_eigen_lift':
      return Math.sin(a * a * 1.4 - b * b * 1.2 + p1 * 2.0) * 0.7 + 0.3 * Math.cos(2.0 * s + p2);
    case 'petri_cospan_pulse':
      return Math.cos(r * (7.5 + 3.5 * Math.abs(p1)) - t * (1.6 + Math.abs(p2)) + b * 2.2) * Math.exp(-0.55 * r);
    case 'siphon_autocatalyst':
      return clamp((1.9 * a * b) / (0.65 + b * b + 0.3 * Math.abs(p1)), -2.0, 2.0);
    case 'kosko_stochastic_gate': {
      const dither = Math.sin(x * 37.2 + y * 23.8 + t * 5.7) * (0.28 + 0.22 * Math.abs(p2));
      return Math.tanh(2.8 * (s + dither));
    }
    case 'catalytic_bridge_burst': {
      const v = Math.sin(x * 3.1 * (p1 + 0.8) - y * 2.4 * (p2 + 0.7) + a * 1.6);
      const sech = 1.0 / Math.cosh(clamp(v * 3.8, -8, 8));
      return (sech * 1.8 - 0.6) * Math.cos(s * 1.5 + t * 0.8);
    }
    default: {
      if (macroRegistry && opId.startsWith('macro:')) {
        const m = macroRegistry.get(opId);
        if (m) {
          const u1 = applyOperatorFn(m.opA, a, b, m.p1, m.p2, x, y, r, theta, t, null);
          const u2 = applyOperatorFn(m.opB, b, u1, m.p2, p1, x, y, r, theta, t, null);
          return Math.tanh(u1 * 0.65 + u2 * 0.55 + m.bias);
        }
      }
      return Math.tanh(s);
    }
  }
}

export function getOutputTerms(genome, channelKey) {
  const valid = new Set(genome.dagNodes.map((n) => n.id));
  const list = genome.outputWeights?.[channelKey];
  if (Array.isArray(list)) {
    const filtered = list.filter((t) => valid.has(t.id) && Number.isFinite(t.w) && Math.abs(t.w) > 1e-4);
    if (filtered.length > 0) return filtered;
  }
  const fallback = genome.outputs?.[channelKey];
  if (valid.has(fallback)) return [{ id: fallback, w: 1 }];
  if (genome.dagNodes.length > 0) return [{ id: genome.dagNodes[genome.dagNodes.length - 1].id, w: 1 }];
  return [];
}

function normalizeOutputTerms(terms, validSet, maxTerms = 5) {
  const merged = new Map();
  for (const t of terms) {
    if (!t || !validSet.has(t.id) || !Number.isFinite(t.w)) continue;
    merged.set(t.id, (merged.get(t.id) || 0) + t.w);
  }
  const arr = [...merged.entries()]
    .map(([id, w]) => ({ id, w }))
    .filter((t) => Math.abs(t.w) > 0.04)
    .sort((a, b) => Math.abs(b.w) - Math.abs(a.w))
    .slice(0, maxTerms);
  if (arr.length === 0) {
    const ids = [...validSet];
    return ids.length > 0 ? [{ id: ids[ids.length - 1], w: 1 }] : [];
  }
  let sumSq = 0;
  for (const t of arr) sumSq += t.w * t.w;
  const norm = Math.sqrt(sumSq) || 1;
  return arr.map((t) => ({ id: t.id, w: t.w / norm }));
}

function cloneOutputWeights(ow) {
  if (!ow) return null;
  return {
    primary: (ow.primary || []).map((t) => ({ id: t.id, w: t.w })),
    secondary: (ow.secondary || []).map((t) => ({ id: t.id, w: t.w })),
    phase: (ow.phase || []).map((t) => ({ id: t.id, w: t.w })),
  };
}

export function cloneGenome(g) {
  return {
    id: g.id,
    simSeed: Number(g.simSeed ?? 1337),
    name: g.name,
    generation: g.generation,
    parentIds: [...(g.parentIds || [])],
    compositionLaw: g.compositionLaw || 'founder',
    curiosityMode: g.curiosityMode || 'polychromic',
    mutations: [...(g.mutations || [])],
    substrateId: g.substrateId,
    notes: g.notes || '',
    sheafTwist: { ...(g.sheafTwist || { angle: 0.4, edgePhaseSeed: 0.2 }) },
    koskoNoise: Number(g.koskoNoise ?? 0.38),
    koskoBarrier: Number(g.koskoBarrier ?? 1.0),
    simplexCouplingK: Number(g.simplexCouplingK ?? 0.45),
    palette: { ...(g.palette || ARCHETYPE_PALETTES[0]) },
    dynamics: {
      diffusion: 0.45,
      damping: 0.36,
      polySpectral: 0.15,
      sheafCoupling: 0.4,
      curlAdvection: 0.5,
      curlAmp: 0.55,
      harmonicAmp: 0.5,
      diracCoupling: 0.35,
      nonNormalShear: 0.35,
      resolventLoop: 0.2,
      ...(g.dynamics || {}),
    },
    dagNodes: g.dagNodes.map((n) => ({ ...n })),
    dagConns: g.dagConns.map((c) => ({ ...c })),
    outputs: { ...(g.outputs || {}) },
    outputWeights: cloneOutputWeights(g.outputWeights),
    commutatorDef: g.commutatorDef
      ? {
          aNodeIds: [...g.commutatorDef.aNodeIds],
          bNodeIds: [...g.commutatorDef.bNodeIds],
          outA0: g.commutatorDef.outA0,
          outA1: g.commutatorDef.outA1,
          outB0: g.commutatorDef.outB0,
          outB1: g.commutatorDef.outB1,
          warpScale: Number(g.commutatorDef.warpScale ?? 0.42),
        }
      : null,
    operatorProgram: cloneOperatorProgram(g.operatorProgram),
    memoryKernel: {
      tau: clamp(Number(g.memoryKernel?.tau ?? 0.85), 0.15, 4.0),
      gain: clamp(Number(g.memoryKernel?.gain ?? 0.18), 0.0, 0.9),
    },
    petriNet: clonePetriNet(g.petriNet),
  };
}

// Keep each parent's active output nodes plus strongest ancestors in original topological order.
// Internal _commutator bridge nodes are excluded so composition depth remains flat.
function extractActiveSubgraph(genome, maxNodes = 6) {
  const realNodes = genome.dagNodes.filter((n) => n.op !== '_commutator');
  const pool = realNodes.length > 0 ? realNodes : genome.dagNodes;
  const poolIds = new Set(pool.map((n) => n.id));
  const imp = new Map();

  const seed = (terms, mult) => {
    for (const t of terms) {
      if (poolIds.has(t.id)) {
        imp.set(t.id, (imp.get(t.id) || 0) + Math.abs(t.w) * mult);
      }
    }
  };
  seed(getOutputTerms(genome, 'primary'), 100);
  seed(getOutputTerms(genome, 'secondary'), 55);
  seed(getOutputTerms(genome, 'phase'), 45);

  // Back-propagate importance in reverse topological order
  for (let i = pool.length - 1; i >= 0; i--) {
    const nid = pool[i].id;
    const score = imp.get(nid) || 0;
    if (score <= 0) continue;
    for (const c of genome.dagConns) {
      if (c.enabled && c.to === nid && poolIds.has(c.from)) {
        imp.set(c.from, (imp.get(c.from) || 0) + score * Math.abs(c.w) * 0.75);
      }
    }
  }

  const ranked = [...pool].sort((a, b) => (imp.get(b.id) || 0) - (imp.get(a.id) || 0)).slice(0, maxNodes);
  const keepSet = new Set(ranked.map((n) => n.id));
  const ordered = pool.filter((n) => keepSet.has(n.id));
  const orderIdx = new Map(ordered.map((n, i) => [n.id, i]));
  const conns = genome.dagConns.filter((c) => {
    if (!c.enabled || !keepSet.has(c.to)) return false;
    if (INPUT_NODES.includes(c.from)) return true;
    return keepSet.has(c.from) && orderIdx.get(c.from) < orderIdx.get(c.to);
  });
  return { nodes: ordered, conns, keepSet };
}

// Fast DAG evaluation: computes [field, curlTint, harmTint] at one point.
// Handles weighted multi-node outputs and true field commutator [A,B](p) = A(B(p)) - B(A(p)).
export function compileDagEvaluator(genome, macroRegistry = null) {
  const hidden = genome.dagNodes;
  const nTotal = INPUT_NODES.length + hidden.length;
  const nodeIndex = new Map();
  INPUT_NODES.forEach((id, i) => nodeIndex.set(id, i));
  hidden.forEach((n, i) => nodeIndex.set(n.id, INPUT_NODES.length + i));

  const incoming = hidden.map(() => []);
  for (const c of genome.dagConns) {
    if (!c.enabled) continue;
    const toPos = nodeIndex.get(c.to);
    const fromPos = nodeIndex.get(c.from);
    if (toPos === undefined || fromPos === undefined || toPos < INPUT_NODES.length) continue;
    if (fromPos >= toPos) continue; // enforce acyclic topological pass
    incoming[toPos - INPUT_NODES.length].push({ fromPos, w: c.w, chan: c.chan || 0 });
  }

  const toPosTerms = (key) => getOutputTerms(genome, key)
    .map((t) => ({ pos: nodeIndex.get(t.id) ?? INPUT_NODES.length, w: t.w }));
  const primaryTerms = toPosTerms('primary');
  const secondaryTerms = toPosTerms('secondary');
  const phaseTerms = toPosTerms('phase');

  const comm = genome.commutatorDef;
  const commAIdx = comm ? comm.aNodeIds.map((id) => (nodeIndex.get(id) ?? -1) - INPUT_NODES.length).filter((i) => i >= 0) : null;
  const commBIdx = comm ? comm.bNodeIds.map((id) => (nodeIndex.get(id) ?? -1) - INPUT_NODES.length).filter((i) => i >= 0) : null;
  const commOutA0 = comm ? (nodeIndex.get(comm.outA0) ?? INPUT_NODES.length) : 0;
  const commOutA1 = comm ? (nodeIndex.get(comm.outA1) ?? commOutA0) : 0;
  const commOutB0 = comm ? (nodeIndex.get(comm.outB0) ?? INPUT_NODES.length) : 0;
  const commOutB1 = comm ? (nodeIndex.get(comm.outB1) ?? commOutB0) : 0;
  const commWarp = comm ? Number(comm.warpScale ?? 0.42) : 0.42;

  const vals = new Float64Array(nTotal);
  const valsSub = new Float64Array(nTotal);

  const runSubset = (idxList, x, y, r, theta, uN, wC, hH, pS, pTkn, t, buf) => {
    buf[0] = x; buf[1] = y; buf[2] = r; buf[3] = Math.sin(theta);
    buf[4] = uN; buf[5] = wC; buf[6] = hH; buf[7] = pS; buf[8] = pTkn;
    for (let k = 0; k < idxList.length; k++) {
      const hi = idxList[k];
      const node = hidden[hi];
      const inc = incoming[hi];
      let a = node.bias || 0;
      let b = 0;
      for (let j = 0; j < inc.length; j++) {
        const { fromPos, w, chan } = inc[j];
        if (chan === 0) a += buf[fromPos] * w;
        else b += buf[fromPos] * w;
      }
      buf[INPUT_NODES.length + hi] = applyOperatorFn(
        node.op, a, b, node.p1, node.p2, x, y, r, theta, t, macroRegistry
      );
    }
  };

  return function evalPoint(x, y, r, theta, uNode, wCurl, hHarm, psiSheaf, pToken, t) {
    vals[0] = x; vals[1] = y; vals[2] = r; vals[3] = Math.sin(theta);
    vals[4] = uNode; vals[5] = wCurl; vals[6] = hHarm; vals[7] = psiSheaf; vals[8] = pToken;

    for (let i = 0; i < hidden.length; i++) {
      const node = hidden[i];
      if (node.op === '_commutator' && comm && commAIdx && commBIdx) {
        const a0 = vals[commOutA0] || 0;
        const a1 = vals[commOutA1] || 0;
        const b0 = vals[commOutB0] || 0;
        const b1 = vals[commOutB1] || 0;
        // A(B(p)): evaluate parent A's DAG at coordinates warped by parent B's output
        const xB = clamp(x + commWarp * b0, -1.25, 1.25);
        const yB = clamp(y + commWarp * b1, -1.25, 1.25);
        runSubset(commAIdx, xB, yB, Math.hypot(xB, yB), Math.atan2(yB, xB), uNode + 0.3 * b0, wCurl + 0.3 * b1, hHarm, psiSheaf, pToken, t, valsSub);
        const ab = valsSub[commOutA0] || 0;
        // B(A(p)): evaluate parent B's DAG at coordinates warped by parent A's output
        const xA = clamp(x + commWarp * a0, -1.25, 1.25);
        const yA = clamp(y + commWarp * a1, -1.25, 1.25);
        runSubset(commBIdx, xA, yA, Math.hypot(xA, yA), Math.atan2(yA, xA), uNode + 0.3 * a0, wCurl + 0.3 * a1, hHarm, psiSheaf, pToken, t, valsSub);
        const ba = valsSub[commOutB0] || 0;
        vals[INPUT_NODES.length + i] = ab - ba;
        continue;
      }
      const inc = incoming[i];
      let a = node.bias || 0;
      let b = 0;
      for (let k = 0; k < inc.length; k++) {
        const { fromPos, w, chan } = inc[k];
        if (chan === 0) a += vals[fromPos] * w;
        else b += vals[fromPos] * w;
      }
      vals[INPUT_NODES.length + i] = applyOperatorFn(
        node.op, a, b, node.p1, node.p2, x, y, r, theta, t, macroRegistry
      );
    }

    let f0 = 0, f1 = 0, f2 = 0;
    for (let k = 0; k < primaryTerms.length; k++) f0 += vals[primaryTerms[k].pos] * primaryTerms[k].w;
    for (let k = 0; k < secondaryTerms.length; k++) f1 += vals[secondaryTerms[k].pos] * secondaryTerms[k].w;
    for (let k = 0; k < phaseTerms.length; k++) f2 += vals[phaseTerms[k].pos] * phaseTerms[k].w;
    return [f0, f1, f2];
  };
}

// Pure helper evaluating [A, B](p) = A(B(p)) - B(A(p)) directly on two parent genomes.
export function evalCommutatorTerm(genomeA, genomeB, x, y, r, theta, uNode, wCurl, hHarm, psiSheaf, pToken, t, macroRegistry = null, warpScale = 0.42) {
  const evalA = compileDagEvaluator(genomeA, macroRegistry);
  const evalB = compileDagEvaluator(genomeB, macroRegistry);
  const [a0, a1] = evalA(x, y, r, theta, uNode, wCurl, hHarm, psiSheaf, pToken, t);
  const [b0, b1] = evalB(x, y, r, theta, uNode, wCurl, hHarm, psiSheaf, pToken, t);
  const xB = clamp(x + warpScale * b0, -1.25, 1.25);
  const yB = clamp(y + warpScale * b1, -1.25, 1.25);
  const xA = clamp(x + warpScale * a0, -1.25, 1.25);
  const yA = clamp(y + warpScale * a1, -1.25, 1.25);
  const [ab] = evalA(xB, yB, Math.hypot(xB, yB), Math.atan2(yB, xB), uNode + 0.3 * b0, wCurl + 0.3 * b1, hHarm, psiSheaf, pToken, t);
  const [ba] = evalB(xA, yA, Math.hypot(xA, yA), Math.atan2(yA, xA), uNode + 0.3 * a0, wCurl + 0.3 * a1, hHarm, psiSheaf, pToken, t);
  return ab - ba;
}

export function formatIntegratedDynamicsLaw(genome) {
  const d = genome.dynamics || {};
  const progStr = formatOperatorTree(genome.operatorProgram);
  const dirac = (d.diracCoupling ?? 0.35).toFixed(2);
  const curl = (d.curlAmp ?? 0.5).toFixed(2);
  const harm = (d.harmonicAmp ?? 0.5).toFixed(2);
  const memTau = (genome.memoryKernel?.tau ?? 0.85).toFixed(2);
  const memGain = (genome.memoryKernel?.gain ?? 0.18).toFixed(2);
  const noise = (genome.koskoNoise ?? 0.35).toFixed(2);
  return `ẋ₀ = A_eff x₀ + ${memGain}(z−x₀) + ${dirac}(𝒟Ψ)₀ + K_σ(${noise}) + I_Petri,  A_eff ≈ 0.65[${progStr}] + 0.35 A_base,  τż = x₀−z (τ=${memTau}),  x₁ ← ${curl}·im(B₂) + ${harm}·ker(L₁)`;
}

export function formatSpatialReadoutLaw(genome) {
  const byId = new Map(genome.dagNodes.map((n) => [n.id, n]));
  const activeTerms = getOutputTerms(genome, 'primary').slice(0, 4);
  const ops = activeTerms.map((t) => {
    const n = byId.get(t.id);
    if (!n) return '?';
    if (n.op === '_commutator') return `${t.w.toFixed(2)}[A,B]`;
    const sym = n.op.startsWith('macro:') ? n.op.replace('macro:', '𝐌[') + ']' : (OPERATOR_MAP[n.op]?.sym || n.op);
    return `${t.w.toFixed(2)}${sym}`;
  });
  return `[CPPN spatial readout] RGB ← tanh(${ops.join(' + ') || 'I'}) evaluated on edge-advected (x, y, r, sin θ, x₀, x₁, harm, H⁰, P)`;
}

export function formatSymbolicLaw(genome) {
  return formatIntegratedDynamicsLaw(genome);
}

function makeSimpleDAG(specs, rng) {
  const dagNodes = [];
  const dagConns = [];
  const nodeById = new Map();
  for (const s of specs) {
    const node = {
      id: s.id,
      op: s.op,
      p1: s.p1 ?? (rng() * 1.4 - 0.7),
      p2: s.p2 ?? (rng() * 1.4 - 0.7),
      bias: s.bias ?? 0,
    };
    dagNodes.push(node);
    nodeById.set(s.id, node);
  }
  for (const s of specs) {
    for (const [src, w] of (s.fromA || [])) {
      dagConns.push({
        innov: getConnectionInnov(getSourceKey(src, nodeById), s.op, 0),
        from: src,
        to: s.id,
        w,
        chan: 0,
        enabled: true,
      });
    }
    for (const [src, w] of (s.fromB || [])) {
      dagConns.push({
        innov: getConnectionInnov(getSourceKey(src, nodeById), s.op, 1),
        from: src,
        to: s.id,
        w,
        chan: 1,
        enabled: true,
      });
    }
  }
  return { dagNodes, dagConns };
}

export function createFoundingPopulation(seed = 2026) {
  const rng = mulberry32(seed);
  const curlPresets = [0.95, 0.15, 0.55, 1.15, 0.30, 0.75, 0.20, 0.65, 0.12, 0.88, 1.05, 0.42];
  const harmPresets = [0.35, 0.90, 0.65, 0.25, 0.80, 0.45, 0.85, 0.30, 1.05, 0.40, 0.20, 0.72];
  const barrierPresets = [0.55, 1.35, 0.85, 1.75, 0.45, 1.10, 1.95, 0.65, 1.50, 0.75, 1.25, 0.95];

  const templates = [
    {
      name: 'Thalamic Hodge Vortex',
      substrateId: 'connectome',
      petriKind: 'inhibitor_oscillator',
      sheafAngle: 0.48, koskoNoise: 0.36, simplexK: 0.55,
      palette: { hueA: 38, hueB: 170, hueC: 18 },
      dynamics: { diffusion: 0.46, damping: 0.38, polySpectral: 0.18, sheafCoupling: 0.42, curlAdvection: 0.92, nonNormalShear: 0.38, resolventLoop: 0.22 },
      specs: [
        { id: 'h0', op: 'hodge_curl_vortex', p1: 0.65, p2: 0.45, fromA: [['u_node', 1.1], ['w_curl', 1.4]], fromB: [['r', 0.9], ['theta', 0.7]] },
        { id: 'h1', op: 'modal_control_driver', p1: 0.52, p2: -0.35, fromA: [['h0', 0.9], ['h_harm', 1.2]], fromB: [['x', 0.8], ['y', 0.8]] },
        { id: 'h2', op: 'dirac_spinor_couple', p1: 0.4, p2: 0.7, fromA: [['h0', 0.8], ['p_token', 0.9]], fromB: [['h1', 1.0], ['w_curl', 0.7]] },
        { id: 'h3', op: 'resolvent_feedback', p1: 0.55, p2: 0.15, fromA: [['h2', 1.2], ['h0', 0.4]], fromB: [['h1', 0.5]] },
      ],
    },
    {
      name: 'Kagome Flat-Band Sheaf',
      substrateId: 'kagome',
      petriKind: 'autocatalytic_siphon',
      sheafAngle: 1.65, koskoNoise: 0.24, simplexK: 0.72,
      palette: { hueA: 168, hueB: 42, hueC: 204 },
      dynamics: { diffusion: 0.32, damping: 0.34, polySpectral: 0.28, sheafCoupling: 0.95, curlAdvection: 0.58, nonNormalShear: 0.28, resolventLoop: 0.12 },
      specs: [
        { id: 'h0', op: 'sheaf_twist_diffuser', p1: 0.72, p2: 0.55, fromA: [['psi_sheaf', 1.4], ['r', 0.7]], fromB: [['theta', 1.1], ['h_harm', 0.9]] },
        { id: 'h1', op: 'cohomology_obstruction', p1: 0.44, p2: -0.6, fromA: [['h0', 1.1], ['x', 0.9]], fromB: [['y', 0.95], ['psi_sheaf', 0.8]] },
        { id: 'h2', op: 'gabor_wavelet', p1: 0.38, p2: 0.82, fromA: [['h0', 0.75], ['u_node', 0.7]], fromB: [['h1', 0.9]] },
        { id: 'h3', op: 'hodge_harmonic_loop', p1: 0.62, p2: 0.32, fromA: [['h1', 0.9], ['h2', 0.85]], fromB: [['p_token', 0.6]] },
      ],
    },
    {
      name: 'Inquiline Resonant Bridge',
      substrateId: 'catalytic_bridges',
      petriKind: 'confusion_fork',
      sheafAngle: 0.92, koskoNoise: 0.48, simplexK: 0.42,
      palette: { hueA: 24, hueB: 162, hueC: 46 },
      dynamics: { diffusion: 0.38, damping: 0.30, polySpectral: 0.12, sheafCoupling: 0.52, curlAdvection: 0.74, nonNormalShear: 1.05, resolventLoop: 0.35 },
      specs: [
        { id: 'h0', op: 'catalytic_bridge_burst', p1: 0.68, p2: -0.42, fromA: [['u_node', 1.0], ['x', 0.85]], fromB: [['y', 0.8], ['p_token', 1.1]] },
        { id: 'h1', op: 'nonnormal_shear_amp', p1: 0.78, p2: 0.36, fromA: [['h0', 0.95], ['w_curl', 0.8]], fromB: [['r', 0.75]] },
        { id: 'h2', op: 'kosko_stochastic_gate', p1: 0.42, p2: 0.65, fromA: [['h1', 1.1], ['h_harm', 0.7]], fromB: [['psi_sheaf', 0.6]] },
        { id: 'h3', op: 'triadic_regulator', p1: 0.3, p2: 0.8, fromA: [['h0', 0.8], ['h2', 0.9]], fromB: [['h1', 0.95]] },
      ],
    },
    {
      name: 'Spin-Ice Frustrated Dirac',
      substrateId: 'spin_ice',
      petriKind: 'autocatalytic_siphon',
      sheafAngle: 2.15, koskoNoise: 0.31, simplexK: 0.88,
      palette: { hueA: 202, hueB: 38, hueC: 158 },
      dynamics: { diffusion: 0.44, damping: 0.40, polySpectral: 0.22, sheafCoupling: 1.12, curlAdvection: -0.82, nonNormalShear: 0.42, resolventLoop: 0.16 },
      specs: [
        { id: 'h0', op: 'simplicial_mem_boltzmann', p1: 0.82, p2: 0.65, fromA: [['u_node', 1.2], ['w_curl', 0.9]], fromB: [['psi_sheaf', 1.1], ['x', 0.6]] },
        { id: 'h1', op: 'dirac_spinor_couple', p1: -0.45, p2: 0.78, fromA: [['h0', 1.0], ['theta', 0.9]], fromB: [['r', 0.95], ['h_harm', 0.8]] },
        { id: 'h2', op: 'cohomology_obstruction', p1: 0.58, p2: 0.22, fromA: [['h1', 1.1]], fromB: [['h0', 0.8], ['p_token', 0.6]] },
        { id: 'h3', op: 'clique_filtration_gate', p1: 0.35, p2: -0.4, fromA: [['h2', 1.0], ['h1', 0.55]], fromB: [['h0', 0.65]] },
      ],
    },
    {
      name: 'Levin Bioelectric Morphogen',
      substrateId: 'morphogenetic_sheet',
      petriKind: 'autocatalytic_siphon',
      sheafAngle: 0.34, koskoNoise: 0.28, simplexK: 0.64,
      palette: { hueA: 48, hueB: 174, hueC: 14 },
      dynamics: { diffusion: 0.62, damping: 0.36, polySpectral: 0.08, sheafCoupling: 0.30, curlAdvection: 0.52, nonNormalShear: 0.25, resolventLoop: 0.28 },
      specs: [
        { id: 'h0', op: 'petri_cospan_pulse', p1: 0.58, p2: 0.42, fromA: [['p_token', 1.5], ['r', 0.9]], fromB: [['u_node', 1.0], ['theta', 0.5]] },
        { id: 'h1', op: 'siphon_autocatalyst', p1: 0.35, p2: 0.8, fromA: [['h0', 1.1], ['x', 0.75]], fromB: [['y', 0.75], ['h_harm', 0.8]] },
        { id: 'h2', op: 'hodge_grad_flow', p1: 0.6, p2: 0.3, fromA: [['h1', 0.85], ['u_node', 0.9]], fromB: [['h0', 0.65]] },
        { id: 'h3', op: 'koopman_eigen_lift', p1: 0.45, p2: -0.35, fromA: [['h2', 0.95], ['h0', 0.6]], fromB: [['h1', 0.75]] },
      ],
    },
    {
      name: 'Oppenheim Chirp Resolvent',
      substrateId: 'connectome',
      petriKind: 'inhibitor_oscillator',
      sheafAngle: 0.22, koskoNoise: 0.42, simplexK: 0.38,
      palette: { hueA: 34, hueB: 194, hueC: 20 },
      dynamics: { diffusion: 0.28, damping: 0.26, polySpectral: -0.15, sheafCoupling: 0.20, curlAdvection: 1.18, nonNormalShear: 0.88, resolventLoop: 0.48 },
      specs: [
        { id: 'h0', op: 'chirp_resonator', p1: 0.75, p2: 0.52, fromA: [['r', 1.2], ['u_node', 0.8]], fromB: [['theta', 0.9], ['p_token', 0.7]] },
        { id: 'h1', op: 'bode_bandpass', p1: 0.62, p2: -0.25, fromA: [['h0', 1.1], ['w_curl', 0.9]], fromB: [['x', 0.6], ['y', 0.6]] },
        { id: 'h2', op: 'resolvent_feedback', p1: 0.8, p2: 0.3, fromA: [['h1', 1.25], ['h0', 0.5]], fromB: [['h_harm', 0.8]] },
        { id: 'h3', op: 'gabor_wavelet', p1: 0.5, p2: -0.5, fromA: [['h2', 0.9]], fromB: [['h1', 0.75], ['psi_sheaf', 0.4]] },
      ],
    },
    {
      name: 'Trefethen Shear Cascade',
      substrateId: 'catalytic_bridges',
      petriKind: 'inhibitor_oscillator',
      sheafAngle: 1.12, koskoNoise: 0.55, simplexK: 0.30,
      palette: { hueA: 18, hueB: 45, hueC: 178 },
      dynamics: { diffusion: 0.24, damping: 0.24, polySpectral: 0.05, sheafCoupling: 0.44, curlAdvection: 0.65, nonNormalShear: 1.48, resolventLoop: 0.56 },
      specs: [
        { id: 'h0', op: 'nonnormal_shear_amp', p1: 0.92, p2: 0.55, fromA: [['x', 1.3], ['u_node', 0.85]], fromB: [['y', 0.75], ['w_curl', 0.85]] },
        { id: 'h1', op: 'aperiodic_pink', p1: 0.65, p2: -0.45, fromA: [['h0', 1.0], ['r', 0.6]], fromB: [['theta', 0.8]] },
        { id: 'h2', op: 'resolvent_feedback', p1: 0.95, p2: 0.22, fromA: [['h0', 0.75], ['h1', 1.0]], fromB: [['p_token', 0.9]] },
        { id: 'h3', op: 'catalytic_bridge_burst', p1: 0.48, p2: 0.72, fromA: [['h2', 1.1]], fromB: [['h1', 0.8], ['h_harm', 0.7]] },
      ],
    },
    {
      name: 'Kosko Double-Well Explorer',
      substrateId: 'morphogenetic_sheet',
      petriKind: 'confusion_fork',
      sheafAngle: 0.74, koskoNoise: 0.62, simplexK: 0.52,
      palette: { hueA: 42, hueB: 16, hueC: 170 },
      dynamics: { diffusion: 0.52, damping: 0.35, polySpectral: 0.16, sheafCoupling: 0.48, curlAdvection: 0.44, nonNormalShear: 0.48, resolventLoop: 0.20 },
      specs: [
        { id: 'h0', op: 'kosko_stochastic_gate', p1: 0.58, p2: 0.88, fromA: [['u_node', 1.1], ['p_token', 1.0]], fromB: [['x', 0.7], ['y', 0.7]] },
        { id: 'h1', op: 'simplicial_mem_boltzmann', p1: 0.72, p2: 0.4, fromA: [['h0', 1.0], ['w_curl', 0.7]], fromB: [['h_harm', 0.85]] },
        { id: 'h2', op: 'aperiodic_pink', p1: 0.45, p2: 0.6, fromA: [['h1', 0.9], ['r', 0.7]], fromB: [['theta', 0.6]] },
        { id: 'h3', op: 'petri_cospan_pulse', p1: 0.4, p2: -0.5, fromA: [['h1', 0.8], ['h2', 0.6]], fromB: [['p_token', 1.2]] },
      ],
    },
    {
      name: 'Bassett Clique Persistence',
      substrateId: 'connectome',
      petriKind: 'confusion_fork',
      sheafAngle: 0.64, koskoNoise: 0.29, simplexK: 0.94,
      palette: { hueA: 178, hueB: 48, hueC: 22 },
      dynamics: { diffusion: 0.68, damping: 0.44, polySpectral: 0.24, sheafCoupling: 0.62, curlAdvection: -0.54, nonNormalShear: 0.22, resolventLoop: 0.14 },
      specs: [
        { id: 'h0', op: 'clique_filtration_gate', p1: 0.62, p2: 0.45, fromA: [['u_node', 1.3], ['h_harm', 1.1]], fromB: [['r', 0.9], ['w_curl', 0.7]] },
        { id: 'h1', op: 'modal_control_driver', p1: 0.8, p2: 0.28, fromA: [['h0', 0.9], ['x', 0.8]], fromB: [['y', 0.8], ['psi_sheaf', 0.7]] },
        { id: 'h2', op: 'simplicial_mem_boltzmann', p1: 0.6, p2: 0.85, fromA: [['h1', 1.05], ['h0', 0.6]], fromB: [['p_token', 0.7]] },
        { id: 'h3', op: 'hodge_harmonic_loop', p1: 0.42, p2: 0.66, fromA: [['h2', 0.95]], fromB: [['h0', 0.8], ['theta', 0.5]] },
      ],
    },
    {
      name: 'Ghrist Section Seam',
      substrateId: 'kagome',
      petriKind: 'inhibitor_oscillator',
      sheafAngle: 2.65, koskoNoise: 0.19, simplexK: 0.60,
      palette: { hueA: 26, hueB: 196, hueC: 44 },
      dynamics: { diffusion: 0.40, damping: 0.36, polySpectral: 0.30, sheafCoupling: 1.32, curlAdvection: 0.70, nonNormalShear: 0.32, resolventLoop: 0.24 },
      specs: [
        { id: 'h0', op: 'cohomology_obstruction', p1: 0.78, p2: 0.42, fromA: [['psi_sheaf', 1.6], ['theta', 0.9]], fromB: [['r', 0.85], ['w_curl', 0.75]] },
        { id: 'h1', op: 'sheaf_twist_diffuser', p1: -0.62, p2: 0.74, fromA: [['h0', 1.1], ['x', 0.7]], fromB: [['y', 0.7], ['h_harm', 1.0]] },
        { id: 'h2', op: 'gabor_wavelet', p1: 0.58, p2: -0.32, fromA: [['h1', 1.0]], fromB: [['h0', 0.8], ['p_token', 0.6]] },
        { id: 'h3', op: 'dirac_spinor_couple', p1: 0.7, p2: -0.5, fromA: [['h2', 0.95], ['h0', 0.6]], fromB: [['h1', 0.85]] },
      ],
    },
    {
      name: 'Koopman Spectral Lifted Net',
      substrateId: 'spin_ice',
      petriKind: 'confusion_fork',
      sheafAngle: 1.38, koskoNoise: 0.44, simplexK: 0.68,
      palette: { hueA: 46, hueB: 204, hueC: 162 },
      dynamics: { diffusion: 0.34, damping: 0.32, polySpectral: -0.10, sheafCoupling: 0.72, curlAdvection: -1.04, nonNormalShear: 0.76, resolventLoop: 0.40 },
      specs: [
        { id: 'h0', op: 'koopman_eigen_lift', p1: 0.74, p2: 0.55, fromA: [['x', 1.0], ['w_curl', 1.1]], fromB: [['y', 1.0], ['u_node', 0.8]] },
        { id: 'h1', op: 'triadic_regulator', p1: 0.56, p2: -0.6, fromA: [['h0', 1.05], ['psi_sheaf', 0.7]], fromB: [['r', 0.8], ['theta', 0.9]] },
        { id: 'h2', op: 'chirp_resonator', p1: 0.42, p2: 0.65, fromA: [['h1', 0.95]], fromB: [['h0', 0.7], ['p_token', 0.8]] },
        { id: 'h3', op: 'hodge_curl_vortex', p1: 0.84, p2: -0.25, fromA: [['h2', 0.9], ['h0', 0.65]], fromB: [['h1', 0.75]] },
      ],
    },
    {
      name: 'Autocatalytic Siphon Wave',
      substrateId: 'byssus_multiplex',
      petriKind: 'autocatalytic_siphon',
      sheafAngle: 0.55, koskoNoise: 0.35, simplexK: 0.48,
      palette: { hueA: 158, hueB: 32, hueC: 18 },
      dynamics: { diffusion: 0.50, damping: 0.32, polySpectral: 0.14, sheafCoupling: 0.40, curlAdvection: 0.80, nonNormalShear: 0.62, resolventLoop: 0.30 },
      specs: [
        { id: 'h0', op: 'siphon_autocatalyst', p1: 0.55, p2: 0.72, fromA: [['p_token', 1.3], ['u_node', 1.0]], fromB: [['r', 0.9], ['w_curl', 0.7]] },
        { id: 'h1', op: 'petri_cospan_pulse', p1: 0.68, p2: 0.42, fromA: [['h0', 1.0], ['h_harm', 0.9]], fromB: [['x', 0.6], ['y', 0.6]] },
        { id: 'h2', op: 'catalytic_bridge_burst', p1: -0.35, p2: 0.8, fromA: [['h1', 0.95]], fromB: [['h0', 0.8], ['theta', 0.65]] },
        { id: 'h3', op: 'kosko_stochastic_gate', p1: 0.48, p2: 0.35, fromA: [['h2', 1.05], ['h1', 0.5]], fromB: [['h0', 0.6]] },
      ],
    },
  ];

  const operatorPresets = [
    { kind: 'comb', comb: 'commutator', scale: 0.95, param: 0.35, left: { kind: 'prim', op: 'weak_tie_shear', scale: 1.15, param: 0.8 }, right: { kind: 'prim', op: 'sheaf_lap', scale: 0.9, param: 0.6 } },
    { kind: 'comb', comb: 'convex_blend', scale: 0.85, param: 0.42, left: { kind: 'prim', op: 'sheaf_lap', scale: 1.1, param: 0.75 }, right: { kind: 'prim', op: 'dirac_hor', scale: 0.95, param: 0.65 } },
    { kind: 'comb', comb: 'resolvent_fb', scale: 0.95, param: 0.36, left: { kind: 'prim', op: 'weak_tie_shear', scale: 1.25, param: 0.9 }, right: { kind: 'prim', op: 'sinkhorn_ot', scale: 0.95, param: 0.55 } },
    { kind: 'comb', comb: 'commutator', scale: 0.9, param: 0.30, left: { kind: 'prim', op: 'ricci_flow', scale: 1.05, param: 0.85 }, right: { kind: 'prim', op: 'weak_tie_shear', scale: 1.1, param: 0.7 } },
    { kind: 'comb', comb: 'seq', scale: 0.88, param: 0.35, left: { kind: 'prim', op: 'sinkhorn_ot', scale: 1.1, param: 0.6 }, right: { kind: 'prim', op: 'L0_heat', scale: 0.95, param: 0.5 } },
    { kind: 'comb', comb: 'resolvent_fb', scale: 1.0, param: 0.42, left: { kind: 'prim', op: 'resolvent_filter', scale: 1.2, param: 0.55 }, right: { kind: 'prim', op: 'weak_tie_shear', scale: 1.25, param: 0.85 } },
    { kind: 'comb', comb: 'jordan_sym', scale: 0.92, param: 0.45, left: { kind: 'prim', op: 'weak_tie_shear', scale: 1.35, param: 0.95 }, right: { kind: 'prim', op: 'ricci_flow', scale: 1.0, param: 0.6 } },
    { kind: 'comb', comb: 'convex_blend', scale: 0.82, param: 0.50, left: { kind: 'prim', op: 'L0_heat', scale: 0.9, param: 0.5 }, right: { kind: 'prim', op: 'sinkhorn_ot', scale: 1.05, param: 0.6 } },
    { kind: 'comb', comb: 'jordan_sym', scale: 0.86, param: 0.38, left: { kind: 'prim', op: 'dirac_hor', scale: 1.15, param: 0.8 }, right: { kind: 'prim', op: 'L0_heat', scale: 0.9, param: 0.45 } },
    { kind: 'comb', comb: 'commutator', scale: 0.96, param: 0.34, left: { kind: 'prim', op: 'sheaf_lap', scale: 1.25, param: 0.9 }, right: { kind: 'prim', op: 'resolvent_filter', scale: 1.0, param: 0.6 } },
    { kind: 'comb', comb: 'seq', scale: 0.92, param: 0.32, left: { kind: 'prim', op: 'weak_tie_shear', scale: 1.1, param: 0.75 }, right: { kind: 'prim', op: 'resolvent_filter', scale: 1.05, param: 0.5 } },
    { kind: 'comb', comb: 'convex_blend', scale: 0.94, param: 0.48, left: { kind: 'prim', op: 'ricci_flow', scale: 1.15, param: -0.75 }, right: { kind: 'prim', op: 'weak_tie_shear', scale: 1.0, param: 0.7 } },
  ];
  const memPresets = [
    { tau: 0.45, gain: 0.14 }, { tau: 1.15, gain: 0.24 }, { tau: 0.72, gain: 0.20 },
    { tau: 1.65, gain: 0.30 }, { tau: 0.58, gain: 0.16 }, { tau: 2.10, gain: 0.34 },
    { tau: 0.36, gain: 0.12 }, { tau: 1.35, gain: 0.22 }, { tau: 0.92, gain: 0.18 },
    { tau: 1.85, gain: 0.28 }, { tau: 0.64, gain: 0.26 }, { tau: 1.25, gain: 0.32 },
  ];

  return templates.map((t, idx) => {
    const { dagNodes, dagConns } = makeSimpleDAG(t.specs, rng);
    return {
      id: nextUid('f0'),
      simSeed: 1000 + idx * 977,
      name: t.name,
      generation: 0,
      parentIds: [],
      compositionLaw: 'founder',
      curiosityMode: 'polychromic',
      mutations: ['founding_archetype'],
      substrateId: t.substrateId,
      notes: '',
      sheafTwist: { angle: t.sheafAngle, edgePhaseSeed: (idx * 0.37) % 1 },
      koskoNoise: t.koskoNoise,
      koskoBarrier: barrierPresets[idx],
      simplexCouplingK: t.simplexK,
      palette: { ...t.palette },
      dynamics: {
        ...t.dynamics,
        curlAmp: curlPresets[idx],
        harmonicAmp: harmPresets[idx],
        diracCoupling: 0.22 + (idx % 5) * 0.11,
      },
      dagNodes,
      dagConns,
      outputs: { primary: 'h3', secondary: 'h2', phase: 'h1' },
      outputWeights: {
        primary: [{ id: 'h3', w: 1 }],
        secondary: [{ id: 'h2', w: 1 }],
        phase: [{ id: 'h1', w: 1 }],
      },
      commutatorDef: null,
      operatorProgram: cloneOperatorProgram(operatorPresets[idx]),
      memoryKernel: { ...memPresets[idx] },
      petriNet: createArchetypePetriNet(t.petriKind, idx * 2),
    };
  });
}

// 19-rule mutation grammar weighted by Zurn–Bassett curiosity policy.
const MUTATION_RULES = [
  'param_weight_jitter',
  'param_op_knob',
  'op_swap',
  'neat_add_node',
  'neat_add_conn',
  'commutator_insert',
  'resolvent_wrap',
  'dirac_lift',
  'sheaf_twist_mut',
  'shear_shift',
  'kosko_noise_shift',
  'simplex_k_shift',
  'palette_drift',
  'petri_add_place',
  'petri_add_transition',
  'petri_add_read_arc',
  'petri_add_inhibitor_arc',
  'substrate_exapt',
  'macro_invoke',
];

function getPolicyWeights(policy) {
  switch (policy) {
    case 'hunter':
      return [22, 18, 6, 4, 8, 3, 5, 2, 7, 7, 8, 7, 6, 2, 2, 2, 2, 1, 3];
    case 'busybody':
      return [8, 8, 16, 10, 8, 8, 6, 6, 10, 9, 10, 8, 12, 6, 6, 5, 5, 16, 8];
    case 'dancer':
      return [7, 7, 10, 10, 10, 15, 13, 14, 15, 11, 6, 8, 8, 8, 8, 11, 11, 9, 10];
    default: // polychromic
      return [12, 10, 10, 8, 8, 9, 8, 8, 9, 8, 8, 7, 9, 5, 5, 6, 6, 8, 7];
  }
}

function getAllOperatorIds(macroRegistry) {
  const base = OPERATOR_LIBRARY.map((o) => o.id);
  if (macroRegistry && macroRegistry.size > 0) {
    return [...base, ...macroRegistry.keys()];
  }
  return base;
}

export function mutateOperatorProgram(node, rng = Math.random, depth = 0) {
  const cur = cloneOperatorProgram(node);
  const r = rng();
  if (r < 0.34) {
    // Parameter/scale jitter on leaf or combinator
    cur.scale = clamp(cur.scale + randn(rng) * 0.2, 0.2, 1.7);
    cur.param = clamp(cur.param + randn(rng) * 0.18, -0.95, 0.95);
    if (cur.kind === 'comb') {
      if (rng() < 0.5) cur.left = mutateOperatorProgram(cur.left, rng, depth + 1);
      else cur.right = mutateOperatorProgram(cur.right, rng, depth + 1);
    }
    return pruneOperatorProgram(cur, MAX_OPERATOR_DEPTH);
  }
  if (r < 0.62) {
    // Swap primitive op or combinator kind
    if (cur.kind === 'prim') {
      cur.op = pickOne(MATRIX_PRIMITIVES, rng).id;
    } else if (rng() < 0.45) {
      cur.comb = pickOne(MATRIX_COMBINATORS, rng).id;
    } else if (rng() < 0.5) {
      cur.left = mutateOperatorProgram(cur.left, rng, depth + 1);
    } else {
      cur.right = mutateOperatorProgram(cur.right, rng, depth + 1);
    }
    return pruneOperatorProgram(cur, MAX_OPERATOR_DEPTH);
  }
  if (r < 0.84 && depth < MAX_OPERATOR_DEPTH) {
    // Wrap existing subtree with a new binary algebraic combinator
    const comb = pickOne(MATRIX_COMBINATORS, rng).id;
    const newLeaf = {
      kind: 'prim',
      op: pickOne(MATRIX_PRIMITIVES, rng).id,
      scale: clamp(0.65 + rng() * 0.65, 0.4, 1.5),
      param: clamp(randn(rng) * 0.65, -0.95, 0.95),
    };
    const wrapped = {
      kind: 'comb',
      comb,
      scale: clamp(0.78 + rng() * 0.35, 0.35, 1.5),
      param: comb === 'convex_blend' ? clamp(0.2 + rng() * 0.4, 0.1, 0.8) : clamp(0.22 + rng() * 0.3, 0.1, 0.65),
      left: cur,
      right: newLeaf,
    };
    return pruneOperatorProgram(wrapped, MAX_OPERATOR_DEPTH);
  }
  if (cur.kind === 'comb') {
    // Simplify occasionally to avoid bloat
    return pruneOperatorProgram(rng() < 0.7 ? cur.left : cur.right, MAX_OPERATOR_DEPTH);
  }
  return cur;
}

export function mutateGenome(parent, policy = 'polychromic', rng = Math.random, macroRegistry = null, numMutations = 2, recombinedAlready = false) {
  const g = cloneGenome(parent);
  g.mutations = [];
  const pOpMut = recombinedAlready ? 0.18 : 0.42;
  const pMemMut = recombinedAlready ? 0.15 : 0.30;
  if (rng() < pOpMut) {
    g.operatorProgram = mutateOperatorProgram(g.operatorProgram, rng, 0);
  }
  if (rng() < pMemMut) {
    g.memoryKernel = {
      tau: clamp((g.memoryKernel?.tau ?? 0.85) + randn(rng) * 0.22, 0.15, 4.0),
      gain: clamp((g.memoryKernel?.gain ?? 0.18) + randn(rng) * 0.07, 0.0, 0.9),
    };
  }
  const weights = getPolicyWeights(policy);
  const allOps = getAllOperatorIds(macroRegistry);
  const prevPrimaryTerms = getOutputTerms(g, 'primary');
  const prevSecondaryTerms = getOutputTerms(g, 'secondary');
  const prevPhaseTerms = getOutputTerms(g, 'phase');
  const prevPrimaryHead = g.outputs.primary;
  const savedComm = g.commutatorDef;

  for (let step = 0; step < numMutations; step++) {
    const rule = weightedPick(MUTATION_RULES, weights, rng);
    g.mutations.push(rule);
    const nodeById = new Map(g.dagNodes.map((n) => [n.id, n]));

    switch (rule) {
      case 'param_weight_jitter': {
        for (const c of g.dagConns) {
          if (rng() < 0.55) c.w = clamp(c.w + randn(rng) * 0.34, -2.2, 2.2);
        }
        g.dynamics.diffusion = clamp(g.dynamics.diffusion + randn(rng) * 0.08, 0.1, 1.4);
        g.dynamics.curlAdvection = clamp(g.dynamics.curlAdvection + randn(rng) * 0.16, -1.4, 1.4);
        g.dynamics.curlAmp = clamp((g.dynamics.curlAmp ?? 0.55) + randn(rng) * 0.22, 0.0, 1.6);
        g.dynamics.harmonicAmp = clamp((g.dynamics.harmonicAmp ?? 0.50) + randn(rng) * 0.22, 0.0, 1.6);
        break;
      }
      case 'param_op_knob': {
        const editable = g.dagNodes.filter((n) => n.op !== '_commutator');
        if (editable.length) {
          const n = pickOne(editable, rng);
          n.p1 = clamp(n.p1 + randn(rng) * 0.35, -1.5, 1.5);
          n.p2 = clamp(n.p2 + randn(rng) * 0.35, -1.5, 1.5);
          n.bias = clamp(n.bias + randn(rng) * 0.18, -0.8, 0.8);
        }
        break;
      }
      case 'op_swap': {
        const editable = g.dagNodes.filter((n) => n.op !== '_commutator');
        if (editable.length) {
          const n = pickOne(editable, rng);
          n.op = pickOne(allOps, rng);
        }
        break;
      }
      case 'neat_add_node': {
        const enabledConns = g.dagConns.filter((c) => c.enabled);
        if (g.dagNodes.length < MAX_DAG_NODES && enabledConns.length > 0) {
          const conn = pickOne(enabledConns, rng);
          const newId = `n${nextNodeTag()}`;
          const newOp = pickOne(allOps, rng);
          const toIdx = g.dagNodes.findIndex((n) => n.id === conn.to);
          const insertAt = toIdx >= 0 ? toIdx : g.dagNodes.length;
          const newNode = {
            id: newId,
            op: newOp,
            p1: randn(rng) * 0.6,
            p2: randn(rng) * 0.6,
            bias: 0,
          };
          g.dagNodes.splice(insertAt, 0, newNode);
          nodeById.set(newId, newNode);
          const toNode = nodeById.get(conn.to);
          const extraIn = pickOne(INPUT_NODES, rng);
          conn.enabled = false;
          g.dagConns.push(
            {
              innov: getConnectionInnov(getSourceKey(conn.from, nodeById), newOp, 0),
              from: conn.from, to: newId, w: 1.0, chan: 0, enabled: true,
            },
            {
              innov: getConnectionInnov(`op:${newOp}`, toNode ? toNode.op : 'x', conn.chan || 0),
              from: newId, to: conn.to, w: conn.w, chan: conn.chan || 0, enabled: true,
            },
            {
              innov: getConnectionInnov(`in:${extraIn}`, newOp, 1),
              from: extraIn, to: newId, w: randn(rng) * 0.65, chan: 1, enabled: true,
            },
          );
          g.outputs.primary = g.dagNodes[g.dagNodes.length - 1].id;
        }
        break;
      }
      case 'neat_add_conn': {
        if (g.dagNodes.length >= 1) {
          const toIdx = Math.floor(rng() * g.dagNodes.length);
          const toNode = g.dagNodes[toIdx];
          if (toNode.op !== '_commutator') {
            const pool = [...INPUT_NODES, ...g.dagNodes.slice(0, toIdx).filter((n) => n.op !== '_commutator').map((n) => n.id)];
            const from = pickOne(pool, rng);
            const chan = rng() < 0.5 ? 0 : 1;
            g.dagConns.push({
              innov: getConnectionInnov(getSourceKey(from, nodeById), toNode.op, chan),
              from,
              to: toNode.id,
              w: randn(rng) * 0.75,
              chan,
              enabled: true,
            });
          }
        }
        break;
      }
      case 'commutator_insert': {
        if (g.dagNodes.length < MAX_DAG_NODES) {
          const opA = g.dagNodes.length ? pickOne(g.dagNodes, rng).op : pickOne(allOps, rng);
          const opB = pickOne(allOps, rng);
          const id1 = `cm${nextNodeTag()}`;
          const newOp = 'dirac_spinor_couple';
          const newNode = { id: id1, op: newOp, p1: 0.6, p2: -0.5, bias: 0 };
          const prevOut = g.outputs.primary;
          const extraIn = pickOne(INPUT_NODES.slice(4), rng);
          g.dagNodes.push(newNode);
          nodeById.set(id1, newNode);
          g.dagConns.push(
            {
              innov: getConnectionInnov(getSourceKey(prevOut, nodeById), newOp, 0),
              from: prevOut, to: id1, w: 1.05, chan: 0, enabled: true,
            },
            {
              innov: getConnectionInnov(`in:${extraIn}`, newOp, 1),
              from: extraIn, to: id1, w: -0.95, chan: 1, enabled: true,
            },
          );
          g.outputs.primary = id1;
          g.dynamics.curlAdvection = clamp(g.dynamics.curlAdvection + (rng() - 0.5) * 0.6, -1.4, 1.4);
          g.dynamics.curlAmp = clamp((g.dynamics.curlAmp ?? 0.55) + randn(rng) * 0.25, 0.05, 1.6);
          if (opA !== opB) g.palette.hueA = (g.palette.hueA + 22) % 360;
        }
        break;
      }
      case 'resolvent_wrap': {
        g.dynamics.resolventLoop = clamp((g.dynamics.resolventLoop ?? 0.2) + 0.14 + rng() * 0.14, 0.05, 0.65);
        const editable = g.dagNodes.filter((n) => n.op !== '_commutator');
        if (editable.length) {
          const last = editable[editable.length - 1];
          last.op = 'resolvent_feedback';
          last.p1 = clamp(Math.abs(last.p1) + 0.3, 0.2, 1.3);
        }
        break;
      }
      case 'dirac_lift': {
        g.dynamics.curlAdvection = clamp(g.dynamics.curlAdvection + (rng() < 0.5 ? 0.28 : -0.28), -1.45, 1.45);
        g.dynamics.diracCoupling = clamp((g.dynamics.diracCoupling ?? 0.35) + randn(rng) * 0.18, 0.05, 1.1);
        g.dynamics.curlAmp = clamp((g.dynamics.curlAmp ?? 0.55) + (rng() < 0.5 ? 0.28 : -0.18), 0.05, 1.6);
        g.dynamics.harmonicAmp = clamp((g.dynamics.harmonicAmp ?? 0.50) + (rng() < 0.5 ? -0.16 : 0.24), 0.05, 1.6);
        const editable = g.dagNodes.filter((n) => n.op !== '_commutator');
        if (editable.length) {
          const n = pickOne(editable, rng);
          n.op = rng() < 0.5 ? 'dirac_spinor_couple' : 'hodge_curl_vortex';
        }
        break;
      }
      case 'sheaf_twist_mut': {
        g.sheafTwist.angle = clamp(g.sheafTwist.angle + randn(rng) * 0.65, 0, Math.PI);
        g.sheafTwist.edgePhaseSeed = (g.sheafTwist.edgePhaseSeed + rng() * 0.33) % 1;
        g.dynamics.sheafCoupling = clamp(g.dynamics.sheafCoupling + randn(rng) * 0.28, 0.05, 1.4);
        break;
      }
      case 'shear_shift': {
        g.dynamics.nonNormalShear = clamp(g.dynamics.nonNormalShear + randn(rng) * 0.42, 0.05, 1.55);
        break;
      }
      case 'kosko_noise_shift': {
        g.koskoNoise = clamp(g.koskoNoise + randn(rng) * 0.22, 0.04, 1.45);
        g.koskoBarrier = clamp((g.koskoBarrier ?? 1.0) + randn(rng) * 0.28, 0.25, 2.4);
        break;
      }
      case 'simplex_k_shift': {
        g.simplexCouplingK = clamp(g.simplexCouplingK + randn(rng) * 0.24, 0.05, 1.25);
        break;
      }
      case 'palette_drift': {
        g.palette.hueA = (g.palette.hueA + Math.round(randn(rng) * 28) + 360) % 360;
        g.palette.hueB = (g.palette.hueB + Math.round(randn(rng) * 34) + 360) % 360;
        g.palette.hueC = (g.palette.hueC + Math.round(randn(rng) * 24) + 360) % 360;
        break;
      }
      case 'petri_add_place': {
        if (g.petriNet.places.length < 11) {
          const newPid = `P${nextNodeTag()}`;
          g.petriNet.places.push({
            id: newPid,
            label: `M${g.petriNet.places.length}`,
            tokens: rng() < 0.5 ? 1 : 2,
            initialTokens: 1,
            role: 'internal',
            anchorVertex: Math.floor(rng() * 15),
          });
          if (g.petriNet.transitions.length > 0) {
            const t = pickOne(g.petriNet.transitions, rng);
            g.petriNet.arcs.push({ from: t.id, to: newPid, dir: 't2p', kind: 'normal', weight: 1 });
          }
        }
        break;
      }
      case 'petri_add_transition': {
        if (g.petriNet.transitions.length < 9 && g.petriNet.places.length >= 2) {
          const tid = `T${nextNodeTag()}`;
          g.petriNet.transitions.push({
            id: tid,
            label: `Op${g.petriNet.transitions.length}`,
            rate: 0.5 + rng() * 0.85,
            bias: randn(rng) * 0.25,
            spectralCoupling: 0.4 + rng() * 0.9,
          });
          const pFrom = pickOne(g.petriNet.places, rng);
          const pTo = pickOne(g.petriNet.places, rng);
          g.petriNet.arcs.push(
            { from: pFrom.id, to: tid, dir: 'p2t', kind: 'normal', weight: 1 },
            { from: tid, to: pTo.id, dir: 't2p', kind: 'normal', weight: 1 },
          );
        }
        break;
      }
      case 'petri_add_read_arc': {
        if (g.petriNet.places.length && g.petriNet.transitions.length) {
          const p = pickOne(g.petriNet.places, rng);
          const t = pickOne(g.petriNet.transitions, rng);
          g.petriNet.arcs.push({ from: p.id, to: t.id, dir: 'p2t', kind: 'read', weight: 1 });
        }
        break;
      }
      case 'petri_add_inhibitor_arc': {
        if (g.petriNet.places.length && g.petriNet.transitions.length) {
          const p = pickOne(g.petriNet.places, rng);
          const t = pickOne(g.petriNet.transitions, rng);
          g.petriNet.arcs.push({ from: p.id, to: t.id, dir: 'p2t', kind: 'inhibitor', weight: 2 });
        }
        break;
      }
      case 'substrate_exapt': {
        g.substrateId = pickOne(SUBSTRATES, rng).id;
        break;
      }
      case 'macro_invoke': {
        const editable = g.dagNodes.filter((n) => n.op !== '_commutator');
        if (macroRegistry && macroRegistry.size > 0 && editable.length) {
          const macroId = pickOne([...macroRegistry.keys()], rng);
          pickOne(editable, rng).op = macroId;
        } else if (editable.length) {
          pickOne(editable, rng).op = pickOne(allOps, rng);
        }
        break;
      }
      default:
        break;
    }
  }

  // Ensure outputs and outputWeights stay valid and preserve ancestor dominance
  const validIds = new Set(g.dagNodes.map((n) => n.id));
  const newHead = g.outputs.primary !== prevPrimaryHead && validIds.has(g.outputs.primary)
    ? [{ id: g.outputs.primary, w: 0.30 }]
    : [];
  g.outputWeights = {
    primary: normalizeOutputTerms([...prevPrimaryTerms.map((t) => ({ id: t.id, w: t.w * 0.92 })), ...newHead], validIds, 5),
    secondary: normalizeOutputTerms(prevSecondaryTerms, validIds, 4),
    phase: normalizeOutputTerms(prevPhaseTerms, validIds, 4),
  };
  if (g.outputWeights.primary.length > 0) g.outputs.primary = g.outputWeights.primary[0].id;
  if (g.outputWeights.secondary.length > 0) g.outputs.secondary = g.outputWeights.secondary[0].id;
  if (g.outputWeights.phase.length > 0) g.outputs.phase = g.outputWeights.phase[0].id;

  if (savedComm && savedComm.aNodeIds.every((id) => validIds.has(id)) && savedComm.bNodeIds.every((id) => validIds.has(id))) {
    g.commutatorDef = savedComm;
  } else {
    g.commutatorDef = null;
  }
  return g;
}

const NAME_B = ['Vortex', 'Attractor', 'Seam', 'Lattice', 'Burst', 'Resonator', 'Cascade', 'Gate', 'Oscillator', 'Morphogen', 'Catalyst', 'Loop', 'Gap', 'Spin-Ice', 'Manifold', 'Field', 'Commutator', 'Pulse', 'Chorus', 'Horizon'];

function makeHybridName(pA, pB, law, rng) {
  if (!pB || pA.id === pB.id) {
    const base = pA.name.split(' ')[0];
    return `${base} ${pickOne(NAME_B, rng)}`;
  }
  const sym = COMPOSITION_LAWS.find((l) => l.id === law)?.short || '×';
  const aWord = pA.name.split(' ')[0];
  const bWord = pB.name.split(' ').slice(-1)[0];
  return `${aWord} ${sym} ${bWord}`;
}

export function breedParents(
  parents,
  compositionLaw = 'auto',
  policy = 'polychromic',
  rng = Math.random,
  macroRegistry = null,
  forcedSubstrateId = null
) {
  const pool = parents && parents.length ? parents : createFoundingPopulation(Math.floor(rng() * 1e6)).slice(0, 1);
  const pA = pool[0];
  const pB = pool.length > 1 ? pool[1 % pool.length] : null;
  const lawList = ['cospan_gluing', 'commutator', 'resolvent_loop', 'triadic_gate', 'neat_homologous'];
  const activeLaw = compositionLaw === 'auto' ? pickOne(lawList, rng) : compositionLaw;

  // Favor one dominant parent stochastically so children inherit recognizable lineage structure
  const domFirst = !pB || rng() < 0.5;
  const dom = domFirst ? pA : pB;
  const rec = pB ? (domFirst ? pB : pA) : null;

  let child = cloneGenome(dom);
  child.id = nextUid(`g${(Math.max(...pool.map((p) => p.generation || 0))) + 1}`);
  child.simSeed = dom.simSeed ?? 1337;
  child.generation = Math.max(...pool.map((p) => p.generation || 0)) + 1;
  child.parentIds = pool.map((p) => p.id);
  child.compositionLaw = rec ? activeLaw : `mut:${activeLaw}`;
  child.curiosityMode = policy;
  child.notes = '';
  child.commutatorDef = null;

  if (rec) {
    // Dominant blend (82–90% dom / 10–18% rec) avoids regression to mean across generations
    const mix = 0.10 + rng() * 0.08;
    const dynKeys = new Set([...Object.keys(dom.dynamics || {}), ...Object.keys(rec.dynamics || {})]);
    for (const key of dynKeys) {
      child.dynamics[key] = (1 - mix) * (dom.dynamics[key] ?? 0.4) + mix * (rec.dynamics[key] ?? 0.4);
    }
    child.sheafTwist = {
      angle: clamp((1 - mix) * dom.sheafTwist.angle + mix * rec.sheafTwist.angle, 0, Math.PI),
      edgePhaseSeed: rng() < 0.8 ? dom.sheafTwist.edgePhaseSeed : rec.sheafTwist.edgePhaseSeed,
    };
    child.koskoNoise = clamp((1 - mix) * dom.koskoNoise + mix * rec.koskoNoise, 0.04, 1.45);
    child.koskoBarrier = clamp((1 - mix) * (dom.koskoBarrier ?? 1.0) + mix * (rec.koskoBarrier ?? 1.0), 0.25, 2.4);
    child.simplexCouplingK = clamp((1 - mix) * dom.simplexCouplingK + mix * rec.simplexCouplingK, 0.05, 1.25);
    child.palette = {
      hueA: Math.round(((1 - mix) * dom.palette.hueA + mix * rec.palette.hueA) % 360),
      hueB: Math.round(((1 - mix) * dom.palette.hueB + mix * rec.palette.hueB) % 360),
      hueC: Math.round(((1 - mix) * dom.palette.hueC + mix * rec.palette.hueC + 6) % 360),
    };
    child.substrateId = rng() < 0.90 ? dom.substrateId : rec.substrateId;
    child.memoryKernel = {
      tau: clamp((1 - mix) * (dom.memoryKernel?.tau ?? 0.85) + mix * (rec.memoryKernel?.tau ?? 0.85), 0.15, 4.0),
      gain: clamp((1 - mix) * (dom.memoryKernel?.gain ?? 0.18) + mix * (rec.memoryKernel?.gain ?? 0.18), 0.0, 0.9),
    };
    const opComb = activeLaw === 'commutator'
      ? 'commutator'
      : activeLaw === 'resolvent_loop'
        ? 'resolvent_fb'
        : activeLaw === 'triadic_gate'
          ? 'jordan_sym'
          : (rng() < 0.5 ? 'seq' : 'convex_blend');
    const betaOp = 0.14 + rng() * 0.08;
    child.operatorProgram = pruneOperatorProgram({
      kind: 'comb',
      comb: 'convex_blend',
      scale: clamp((1 - mix) * (dom.operatorProgram?.scale ?? 0.9) + mix * (rec.operatorProgram?.scale ?? 0.9), 0.25, 1.6),
      param: betaOp,
      left: cloneOperatorProgram(dom.operatorProgram),
      right: {
        kind: 'comb',
        comb: opComb,
        scale: 0.95,
        param: opComb === 'resolvent_fb' ? 0.34 : 0.45,
        left: cloneOperatorProgram(dom.operatorProgram),
        right: cloneOperatorProgram(rec.operatorProgram),
      },
    }, MAX_OPERATOR_DEPTH);

    const petriMode = activeLaw === 'resolvent_loop'
      ? 'cospan_feedback'
      : activeLaw === 'triadic_gate' || activeLaw === 'commutator'
        ? 'regulatory_gate'
        : 'cospan_serial';
    child.petriNet = composeOpenPetriNets(dom.petriNet, rec.petriNet, petriMode);

    // Keep each parent's primary output node plus its strongest ancestors in topological order
    const subD = extractActiveSubgraph(dom, 6);
    const subR = extractActiveSubgraph(rec, 5);

    const nodesD = subD.nodes.map((n) => ({ ...n, id: `d_${n.id}` }));
    const connsD = subD.conns.map((c) => ({
      ...c,
      from: INPUT_NODES.includes(c.from) ? c.from : `d_${c.from}`,
      to: `d_${c.to}`,
    }));
    const nodesR = subR.nodes.map((n) => ({ ...n, id: `r_${n.id}` }));
    const connsR = subR.conns.map((c) => ({
      ...c,
      from: INPUT_NODES.includes(c.from) ? c.from : `r_${c.from}`,
      to: `r_${c.to}`,
    }));

    const domPrimary = getOutputTerms(dom, 'primary').filter((t) => subD.keepSet.has(t.id)).map((t) => ({ id: `d_${t.id}`, w: t.w }));
    const recPrimary = getOutputTerms(rec, 'primary').filter((t) => subR.keepSet.has(t.id)).map((t) => ({ id: `r_${t.id}`, w: t.w }));
    const domSecondary = getOutputTerms(dom, 'secondary').filter((t) => subD.keepSet.has(t.id)).map((t) => ({ id: `d_${t.id}`, w: t.w }));
    const recSecondary = getOutputTerms(rec, 'secondary').filter((t) => subR.keepSet.has(t.id)).map((t) => ({ id: `r_${t.id}`, w: t.w }));
    const domPhase = getOutputTerms(dom, 'phase').filter((t) => subD.keepSet.has(t.id)).map((t) => ({ id: `d_${t.id}`, w: t.w }));
    const recPhase = getOutputTerms(rec, 'phase').filter((t) => subR.keepSet.has(t.id)).map((t) => ({ id: `r_${t.id}`, w: t.w }));

    if (activeLaw === 'neat_homologous') {
      // Align homologous nodes by operator type and connections by structural innovation number
      const recByOp = new Map();
      for (const rn of nodesR) {
        if (!recByOp.has(rn.op)) recByOp.set(rn.op, []);
        recByOp.get(rn.op).push(rn);
      }
      const idRemap = new Map();
      for (const dn of nodesD) {
        const list = recByOp.get(dn.op);
        if (list && list.length > 0) {
          const mate = list.shift();
          dn.p1 = 0.65 * dn.p1 + 0.35 * mate.p1;
          dn.p2 = 0.65 * dn.p2 + 0.35 * mate.p2;
          dn.bias = 0.65 * dn.bias + 0.35 * mate.bias;
          idRemap.set(mate.id, dn.id);
        }
      }
      const rByInnov = new Map();
      for (const c of connsR) rByInnov.set(c.innov, c);
      for (const c of connsD) {
        const mate = rByInnov.get(c.innov);
        if (mate) c.w = rng() < 0.6 ? c.w : 0.5 * (c.w + mate.w);
      }
      const unalignedR = nodesR.filter((n) => !idRemap.has(n.id)).slice(0, Math.max(0, MAX_DAG_NODES - nodesD.length));
      const allNodes = [...nodesD, ...unalignedR];
      const allIdx = new Map(allNodes.map((n, i) => [n.id, i]));
      const seenConn = new Set(connsD.map((c) => `${c.from}->${c.to}#${c.chan}`));
      const extraConns = [];
      for (const c of connsR) {
        const from = INPUT_NODES.includes(c.from) ? c.from : (idRemap.get(c.from) || c.from);
        const to = idRemap.get(c.to) || c.to;
        const toI = allIdx.get(to);
        if (toI === undefined) continue;
        if (!INPUT_NODES.includes(from)) {
          const fromI = allIdx.get(from);
          if (fromI === undefined || fromI >= toI) continue;
        }
        const sig = `${from}->${to}#${c.chan}`;
        if (!seenConn.has(sig)) {
          seenConn.add(sig);
          extraConns.push({ ...c, from, to });
        }
      }
      child.dagNodes = allNodes;
      child.dagConns = [...connsD, ...extraConns];
      const validSet = new Set(child.dagNodes.map((n) => n.id));
      const remappedRecP = recPrimary.map((t) => ({ id: idRemap.get(t.id) || t.id, w: t.w * 0.19 }));
      const remappedRecS = recSecondary.map((t) => ({ id: idRemap.get(t.id) || t.id, w: t.w * 0.20 }));
      const remappedRecH = recPhase.map((t) => ({ id: idRemap.get(t.id) || t.id, w: t.w * 0.20 }));
      child.outputWeights = {
        primary: normalizeOutputTerms([...domPrimary.map((t) => ({ id: t.id, w: t.w * 0.92 })), ...remappedRecP], validSet, 5),
        secondary: normalizeOutputTerms([...domSecondary.map((t) => ({ id: t.id, w: t.w * 0.92 })), ...remappedRecS], validSet, 4),
        phase: normalizeOutputTerms([...domPhase.map((t) => ({ id: t.id, w: t.w * 0.92 })), ...remappedRecH], validSet, 4),
      };
    } else {
      const headD = domPrimary[0]?.id || nodesD[nodesD.length - 1]?.id;
      const headR = recPrimary[0]?.id || nodesR[nodesR.length - 1]?.id;
      const secD = domSecondary[0]?.id || headD;
      const secR = recSecondary[0]?.id || headR;
      const bridgeId = `x_${nextNodeTag()}`;
      const bridgeOp = activeLaw === 'commutator'
        ? '_commutator'
        : activeLaw === 'resolvent_loop'
          ? 'resolvent_feedback'
          : activeLaw === 'triadic_gate'
            ? 'triadic_regulator'
            : 'petri_cospan_pulse';

      const bridgeNode = { id: bridgeId, op: bridgeOp, p1: 0.45 + randn(rng) * 0.25, p2: randn(rng) * 0.4, bias: 0 };
      const nodeMapD = new Map(nodesD.map((n) => [n.id, n]));
      const nodeMapR = new Map(nodesR.map((n) => [n.id, n]));
      const bridgeConns = [
        {
          innov: getConnectionInnov(getSourceKey(headD, nodeMapD), bridgeOp, 0),
          from: headD, to: bridgeId, w: 0.95, chan: 0, enabled: true,
        },
        {
          innov: getConnectionInnov(getSourceKey(headR, nodeMapR), bridgeOp, 1),
          from: headR, to: bridgeId, w: 0.90, chan: 1, enabled: true,
        },
      ];

      if (activeLaw === 'cospan_gluing' && nodesR.length) {
        bridgeConns.push({
          innov: getConnectionInnov(getSourceKey(headD, nodeMapD), nodesR[0].op, 0),
          from: headD, to: nodesR[0].id, w: 0.55, chan: 0, enabled: true,
        });
      }
      if (activeLaw === 'commutator') {
        // Real field commutator [A, B](p) = A(B(p)) - B(A(p))
        child.commutatorDef = {
          aNodeIds: nodesD.map((n) => n.id),
          bNodeIds: nodesR.map((n) => n.id),
          outA0: headD,
          outA1: secD,
          outB0: headR,
          outB1: secR,
          warpScale: 0.42,
        };
      }

      child.dagNodes = [...nodesD, ...nodesR, bridgeNode];
      child.dagConns = [...connsD, ...connsR, ...bridgeConns];
      const validSet = new Set(child.dagNodes.map((n) => n.id));
      // Weighted blend heavily favoring dominant parent with smaller recessive & bridge contributions
      child.outputWeights = {
        primary: normalizeOutputTerms([
          ...domPrimary.map((t) => ({ id: t.id, w: t.w * 0.92 })),
          ...recPrimary.map((t) => ({ id: t.id, w: t.w * 0.19 })),
          { id: bridgeId, w: 0.12 },
        ], validSet, 5),
        secondary: normalizeOutputTerms([
          ...domSecondary.map((t) => ({ id: t.id, w: t.w * 0.92 })),
          ...recSecondary.map((t) => ({ id: t.id, w: t.w * 0.20 })),
          { id: bridgeId, w: 0.10 },
        ], validSet, 4),
        phase: normalizeOutputTerms([
          ...domPhase.map((t) => ({ id: t.id, w: t.w * 0.92 })),
          ...recPhase.map((t) => ({ id: t.id, w: t.w * 0.20 })),
        ], validSet, 4),
      };
    }

    child.outputs = {
      primary: child.outputWeights.primary[0]?.id || child.dagNodes[child.dagNodes.length - 1].id,
      secondary: child.outputWeights.secondary[0]?.id || child.dagNodes[Math.max(0, child.dagNodes.length - 2)].id,
      phase: child.outputWeights.phase[0]?.id || child.dagNodes[0].id,
    };
  }

  child = mutateGenome(child, policy, rng, macroRegistry, rec ? 1 : 3, Boolean(rec));
  if (forcedSubstrateId && forcedSubstrateId !== 'inherit') {
    child.substrateId = forcedSubstrateId;
  }
  child.name = makeHybridName(dom, rec, activeLaw, rng);
  return child;
}

export function encapsulateMacro(genome, rawName, macroRegistry) {
  const cleanName = (rawName || genome.name || 'CustomOp')
    .replace(/[^a-zA-Z0-9_ -]/g, '')
    .trim()
    .replace(/\s+/g, '_')
    .slice(0, 22) || `Op${macroRegistry.size + 1}`;
  const macroId = `macro:${cleanName}`;
  const byId = new Map(genome.dagNodes.map((n) => [n.id, n]));
  const pId = getOutputTerms(genome, 'primary')[0]?.id;
  const sId = getOutputTerms(genome, 'secondary')[0]?.id;
  const nA = byId.get(pId) || genome.dagNodes[genome.dagNodes.length - 1] || { op: 'hodge_curl_vortex', p1: 0.5, p2: 0.3, bias: 0 };
  const nB = byId.get(sId) || genome.dagNodes[Math.max(0, genome.dagNodes.length - 2)] || { op: 'dirac_spinor_couple', p1: 0.4, p2: -0.4, bias: 0 };
  const safeOp = (op, fb) => (!op || op.startsWith('macro:') || op === '_commutator') ? fb : op;
  const def = {
    id: macroId,
    name: cleanName,
    opA: safeOp(nA.op, 'hodge_curl_vortex'),
    opB: safeOp(nB.op, 'dirac_spinor_couple'),
    p1: Number(nA.p1 ?? 0.5),
    p2: Number(nB.p2 ?? 0.4),
    bias: Number(nA.bias ?? 0),
    originGenomeId: genome.id,
  };
  macroRegistry.set(macroId, def);
  return def;
}
