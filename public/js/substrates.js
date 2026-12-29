// Five simplicial complex substrates with exact Hodge Laplacians, Bianconi Dirac operator,
// Ghrist SO(2) cellular sheaf Laplacian, and shortest-path betweenness centrality.

import { zeros, transpose, matMul, dot, jacobiEigen } from './linalg.js';

function canonicalEdge(u, v) {
  return u < v ? [u, v] : [v, u];
}

function canonicalTri(a, b, c) {
  return [a, b, c].sort((x, y) => x - y);
}

function buildComplex({ id, name, shortName, tagline, nodes, edgesRaw, trisRaw, bridgeHint = [] }) {
  const edgeMap = new Map();
  const edges = [];
  const addEdge = (u, v) => {
    if (u === v) return;
    const [a, b] = canonicalEdge(u, v);
    const key = `${a}:${b}`;
    if (!edgeMap.has(key)) {
      edgeMap.set(key, edges.length);
      edges.push([a, b]);
    }
  };
  for (const [u, v] of edgesRaw) addEdge(u, v);

  const triSet = new Set();
  const triangles = [];
  for (const [a, b, c] of trisRaw) {
    const [i, j, k] = canonicalTri(a, b, c);
    if (i === j || j === k) continue;
    const key = `${i}:${j}:${k}`;
    if (triSet.has(key)) continue;
    triSet.add(key);
    addEdge(i, j);
    addEdge(j, k);
    addEdge(i, k);
    triangles.push([i, j, k]);
  }

  return {
    id,
    name,
    shortName,
    tagline,
    nodes,
    edges,
    triangles,
    edgeMap,
    bridgeHint,
  };
}

function makeSubstrates() {
  // 1. Cortical–Thalamic Simplicial Connectome (16 nodes, multi-modular cliques + subcortical core + loops)
  const connectomeNodes = [
    { id: 0, label: 'L-dlPFC', moduleId: 0, x: -0.78, y: 0.42 },
    { id: 1, label: 'L-IPS', moduleId: 0, x: -0.58, y: 0.72 },
    { id: 2, label: 'L-ACC', moduleId: 0, x: -0.34, y: 0.46 },
    { id: 3, label: 'L-Ins', moduleId: 0, x: -0.56, y: 0.14 },
    { id: 4, label: 'R-dlPFC', moduleId: 1, x: 0.78, y: 0.42 },
    { id: 5, label: 'R-IPS', moduleId: 1, x: 0.58, y: 0.72 },
    { id: 6, label: 'R-ACC', moduleId: 1, x: 0.34, y: 0.46 },
    { id: 7, label: 'R-Ins', moduleId: 1, x: 0.56, y: 0.14 },
    { id: 8, label: 'L-mPFC', moduleId: 2, x: -0.36, y: -0.58 },
    { id: 9, label: 'PCC', moduleId: 2, x: 0.0, y: -0.78 },
    { id: 10, label: 'R-mPFC', moduleId: 2, x: 0.36, y: -0.58 },
    { id: 11, label: 'Hipp', moduleId: 2, x: 0.0, y: -0.44 },
    { id: 12, label: 'L-Thal', moduleId: 3, x: -0.22, y: -0.02 },
    { id: 13, label: 'R-Thal', moduleId: 3, x: 0.22, y: -0.02 },
    { id: 14, label: 'Str', moduleId: 3, x: 0.0, y: 0.22 },
    { id: 15, label: 'Pal', moduleId: 3, x: 0.0, y: -0.18 },
  ];
  const connectome = buildComplex({
    id: 'connectome',
    name: 'Cortical–Thalamic Simplicial Connectome',
    shortName: 'Connectome',
    tagline: 'Frontoparietal, DMN & thalamostriatal cliques linked by sparse routing loops',
    nodes: connectomeNodes,
    edgesRaw: [
      // Inter-modular routing bridges (unfilled loops create β₁ ≥ 3)
      [2, 6], [1, 5], [0, 12], [4, 13], [3, 12], [7, 13],
      [2, 14], [6, 14], [12, 8], [13, 10], [3, 8], [7, 10], [11, 15],
    ],
    trisRaw: [
      [0, 1, 2], [0, 2, 3], [1, 2, 3],
      [4, 5, 6], [4, 6, 7], [5, 6, 7],
      [8, 9, 11], [9, 10, 11], [8, 10, 11],
      [12, 14, 15], [13, 14, 15], [12, 13, 14],
    ],
  });

  // 2. Twisted Kagome Flat-Band Metamaterial (18 nodes, corner-sharing triangles around hexagonal voids)
  const kNodes = [];
  const hexR = 0.34;
  const cxList = [
    { cx: 0, cy: 0.24, twist: 0.08 },
    { cx: -0.49, cy: -0.26, twist: -0.07 },
    { cx: 0.49, cy: -0.26, twist: 0.09 },
  ];
  // Outer star + inner triangle lattice: 18 unique vertices forming 3 central open hexagons + corner-sharing 2-simplices
  const rawHex = (cx, cy, r, rot) => Array.from({ length: 6 }, (_, i) => {
    const a = rot + (i * Math.PI) / 3;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
  const inner = rawHex(0, 0, 0.38, 0.14);
  const outer = rawHex(0, 0, 0.80, 0.14 + Math.PI / 6);
  const mid = rawHex(0, 0, 0.56, 0.14 - 0.16);
  for (let i = 0; i < 6; i++) kNodes.push({ id: i, label: `K${i}`, moduleId: 0, x: inner[i][0], y: inner[i][1] });
  for (let i = 0; i < 6; i++) kNodes.push({ id: 6 + i, label: `M${i}`, moduleId: 1, x: mid[i][0], y: mid[i][1] });
  for (let i = 0; i < 6; i++) kNodes.push({ id: 12 + i, label: `O${i}`, moduleId: 2, x: outer[i][0], y: outer[i][1] });
  const kagomeTris = [];
  const kagomeEdges = [];
  for (let i = 0; i < 6; i++) {
    const n1 = (i + 1) % 6;
    // Inner hollow hexagon edges left unfilled inside
    kagomeEdges.push([i, n1]);
    // Corner-sharing Kagome triangles ringing the central hexagonal void
    kagomeTris.push([i, 6 + i, 12 + i]);
    kagomeEdges.push([6 + i, n1]);
    kagomeEdges.push([12 + i, 12 + n1]);
    // Fill alternating outer bays to leave 3 symmetric outer voids (β₁ = 4 total)
    if (i % 2 === 0) kagomeTris.push([6 + i, 12 + i, 12 + n1]);
  }
  const kagome = buildComplex({
    id: 'kagome',
    name: 'Twisted Kagome Flat-Band Metamaterial',
    shortName: 'Kagome',
    tagline: 'Corner-sharing triangular plaques encircling open hexagonal flat-band voids',
    nodes: kNodes,
    edgesRaw: kagomeEdges,
    trisRaw: kagomeTris,
  });

  // 3. Frustrated Plaquette Spin-Ice Complex (16 nodes, alternating odd rings & pyrochlore-like corner blocks)
  const spNodes = [
    { id: 0, label: 'S0', moduleId: 0, x: 0.0, y: 0.0 },
  ];
  for (let i = 0; i < 5; i++) {
    const a = (i * 2 * Math.PI) / 5 - Math.PI / 2;
    spNodes.push({ id: 1 + i, label: `A${i}`, moduleId: i % 3, x: 0.36 * Math.cos(a), y: 0.36 * Math.sin(a) });
  }
  for (let i = 0; i < 10; i++) {
    const a = (i * 2 * Math.PI) / 10 - Math.PI / 2;
    const rad = i % 2 === 0 ? 0.80 : 0.68;
    spNodes.push({ id: 6 + i, label: `B${i}`, moduleId: (i + 1) % 3, x: rad * Math.cos(a), y: rad * Math.sin(a) });
  }
  const spEdges = [];
  const spTris = [];
  for (let i = 0; i < 5; i++) {
    const a = 1 + i;
    const aNext = 1 + ((i + 1) % 5);
    const b0 = 6 + 2 * i;
    const b1 = 6 + ((2 * i + 1) % 10);
    const b2 = 6 + ((2 * i + 2) % 10);
    // Frustrated center spokes with unfilled inner triangles on odd indices
    if (i % 2 === 0) spTris.push([0, a, aNext]);
    else spEdges.push([0, a], [0, aNext], [a, aNext]);
    // Outer frustrated bowties
    spTris.push([a, b0, b1]);
    spEdges.push([b1, b2], [aNext, b2], [aNext, b1]);
  }
  const spinIce = buildComplex({
    id: 'spin_ice',
    name: 'Frustrated Plaquette Spin-Ice Complex',
    shortName: 'Spin Ice',
    tagline: 'Odd-cycle frustrated plaquettes with ice-rule constraints and open spin-loop voids',
    nodes: spNodes,
    edgesRaw: spEdges,
    trisRaw: spTris,
  });

  // 4. Inquiline Weak-Tie Catalytic Bridge Network (15 nodes: 3 dense 2-simplex cliques + sparse central bridge ring)
  const catNodes = [];
  const centers = [
    { cx: 0.0, cy: 0.56, mod: 0, pfx: 'C' },
    { cx: -0.58, cy: -0.40, mod: 1, pfx: 'L' },
    { cx: 0.58, cy: -0.40, mod: 2, pfx: 'R' },
  ];
  for (let g = 0; g < 3; g++) {
    const { cx, cy, mod, pfx } = centers[g];
    for (let k = 0; k < 4; k++) {
      const a = (k * Math.PI) / 2 + Math.PI / 4 + g * 0.25;
      catNodes.push({
        id: g * 4 + k,
        label: `${pfx}${k}`,
        moduleId: mod,
        x: cx + 0.23 * Math.cos(a),
        y: cy + 0.23 * Math.sin(a),
      });
    }
  }
  // 3 sparse catalytic router vertices forming central unfilled resonant loop
  catNodes.push(
    { id: 12, label: 'B-top', moduleId: 3, x: 0.0, y: 0.16 },
    { id: 13, label: 'B-sw', moduleId: 3, x: -0.22, y: -0.16 },
    { id: 14, label: 'B-se', moduleId: 3, x: 0.22, y: -0.16 },
  );
  const catTris = [
    // 3 tight 2-simplex clusters
    [0, 1, 2], [0, 2, 3], [1, 2, 3],
    [4, 5, 6], [4, 6, 7], [5, 6, 7],
    [8, 9, 10], [8, 10, 11], [9, 10, 11],
  ];
  const catEdges = [
    // Sparse high-betweenness weak-tie bridges + unfilled central triangle (12-13-14)
    [12, 13], [13, 14], [14, 12],
    [2, 12], [3, 12],
    [4, 13], [7, 13],
    [9, 14], [10, 14],
    // Weak outer peripheral ties
    [1, 5], [6, 11], [0, 8],
  ];
  const catalyticBridges = buildComplex({
    id: 'catalytic_bridges',
    name: 'Inquiline Weak-Tie Catalytic Bridge Network',
    shortName: 'Bridges',
    tagline: 'Three dense epistemic cliques coupled via sparse high-betweenness resonant bridges',
    nodes: catNodes,
    edgesRaw: catEdges,
    trisRaw: catTris,
  });

  // 5. Levin–Edelman Bioelectric Tissue Sheet (18 nodes: triangulated sheet punctured by 2 organizer holes)
  const mNodes = [];
  const xs = [-0.82, -0.49, -0.16, 0.16, 0.49, 0.82];
  const ys = [0.56, 0.0, -0.56];
  let nid = 0;
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 6; c++) {
      const jitterX = (r === 1 ? 0.04 : -0.02) * (c % 2 === 0 ? 1 : -1);
      const jitterY = (c === 2 || c === 3 ? 0.06 : -0.03) * (r === 0 ? 1 : r === 2 ? -1 : 0);
      mNodes.push({
        id: nid++,
        label: `E${r}${c}`,
        moduleId: c < 2 ? 0 : c < 4 ? 1 : 2,
        x: xs[c] + jitterX,
        y: ys[r] + jitterY,
      });
    }
  }
  const mIdx = (r, c) => r * 6 + c;
  const mTris = [];
  const mEdges = [];
  for (let r = 0; r < 2; r++) {
    for (let c = 0; c < 5; c++) {
      const a = mIdx(r, c), b = mIdx(r, c + 1), d = mIdx(r + 1, c), e = mIdx(r + 1, c + 1);
      // Punch out two symmetric organizer holes: (r=0,c=1) & (r=1,c=3)
      if ((r === 0 && c === 1) || (r === 1 && c === 3)) {
        mEdges.push([a, b], [b, e], [e, d], [d, a]);
      } else if ((r + c) % 2 === 0) {
        mTris.push([a, b, d], [b, e, d]);
      } else {
        mTris.push([a, b, e], [a, e, d]);
      }
    }
  }
  const morphogeneticSheet = buildComplex({
    id: 'morphogenetic_sheet',
    name: 'Levin–Edelman Bioelectric Tissue Sheet',
    shortName: 'Tissue',
    tagline: 'Triangulated epithelial sheet punctured by two bioelectric organizer gap-junction voids',
    nodes: mNodes,
    edgesRaw: mEdges,
    trisRaw: mTris,
  });

  // 6. Mussel-Byssus Hierarchical Multiplex (16 nodes: two stiff triangular fiber ribbons bridged by sacrificial weak-tie links)
  const byNodes = [
    // Left load-bearing ribbon (mod 0)
    { id: 0, label: 'L0', moduleId: 0, x: -0.80, y: 0.56 },
    { id: 1, label: 'L1', moduleId: 0, x: -0.50, y: 0.52 },
    { id: 2, label: 'L2', moduleId: 0, x: -0.82, y: 0.0 },
    { id: 3, label: 'L3', moduleId: 0, x: -0.50, y: 0.02 },
    { id: 4, label: 'L4', moduleId: 0, x: -0.80, y: -0.56 },
    { id: 5, label: 'L5', moduleId: 0, x: -0.50, y: -0.52 },
    // Right load-bearing ribbon (mod 1)
    { id: 6, label: 'R0', moduleId: 1, x: 0.50, y: 0.52 },
    { id: 7, label: 'R1', moduleId: 1, x: 0.80, y: 0.56 },
    { id: 8, label: 'R2', moduleId: 1, x: 0.50, y: 0.02 },
    { id: 9, label: 'R3', moduleId: 1, x: 0.82, y: 0.0 },
    { id: 10, label: 'R4', moduleId: 1, x: 0.50, y: -0.52 },
    { id: 11, label: 'R5', moduleId: 1, x: 0.80, y: -0.56 },
    // Sacrificial central weak-tie cross-link vertices (mod 2)
    { id: 12, label: 'X0', moduleId: 2, x: 0.0, y: 0.50 },
    { id: 13, label: 'X1', moduleId: 2, x: -0.18, y: 0.14 },
    { id: 14, label: 'X2', moduleId: 2, x: 0.18, y: -0.14 },
    { id: 15, label: 'X3', moduleId: 2, x: 0.0, y: -0.50 },
  ];
  const byssusMultiplex = buildComplex({
    id: 'byssus_multiplex',
    name: 'Mussel-Byssus Hierarchical Multiplex',
    shortName: 'Byssus',
    tagline: 'Stiff triangular load-bearing cores bridged by sacrificial weak-tie cross-links',
    nodes: byNodes,
    edgesRaw: [
      [1, 12], [12, 6], [1, 13], [3, 13],
      [12, 13], [13, 14], [12, 14], [14, 15], [13, 15],
      [14, 8], [14, 10], [5, 15], [15, 10],
    ],
    trisRaw: [
      [0, 1, 2], [1, 3, 2], [2, 3, 4], [3, 5, 4],
      [6, 7, 8], [7, 9, 8], [8, 9, 10], [9, 11, 10],
    ],
  });

  return [connectome, kagome, spinIce, catalyticBridges, morphogeneticSheet, byssusMultiplex];
}

export const SUBSTRATES = makeSubstrates();
export const SUBSTRATE_MAP = Object.fromEntries(SUBSTRATES.map((s) => [s.id, s]));

// Brandes unweighted shortest-path betweenness centrality for vertices and edges.
function computeBetweenness(n, edges) {
  const adj = Array.from({ length: n }, () => []);
  edges.forEach(([u, v], eIdx) => {
    adj[u].push({ to: v, eIdx });
    adj[v].push({ to: u, eIdx });
  });

  const nodeBC = new Float64Array(n);
  const edgeBC = new Float64Array(edges.length);

  for (let s = 0; s < n; s++) {
    const stack = [];
    const pred = Array.from({ length: n }, () => []);
    const sigma = new Float64Array(n);
    const dist = new Int32Array(n).fill(-1);
    sigma[s] = 1;
    dist[s] = 0;
    const queue = [s];
    let qHead = 0;

    while (qHead < queue.length) {
      const v = queue[qHead++];
      stack.push(v);
      for (const { to: w, eIdx } of adj[v]) {
        if (dist[w] < 0) {
          queue.push(w);
          dist[w] = dist[v] + 1;
        }
        if (dist[w] === dist[v] + 1) {
          sigma[w] += sigma[v];
          pred[w].push({ from: v, eIdx });
        }
      }
    }

    const delta = new Float64Array(n);
    while (stack.length > 0) {
      const w = stack.pop();
      for (const { from: v, eIdx } of pred[w]) {
        const coeff = (sigma[v] / (sigma[w] || 1)) * (1 + delta[w]);
        edgeBC[eIdx] += coeff;
        delta[v] += coeff;
      }
      if (w !== s) nodeBC[w] += delta[w];
    }
  }

  let maxN = 1e-9;
  let maxE = 1e-9;
  for (let i = 0; i < n; i++) if (nodeBC[i] > maxN) maxN = nodeBC[i];
  for (let i = 0; i < edges.length; i++) if (edgeBC[i] > maxE) maxE = edgeBC[i];
  const nodeNorm = Float64Array.from(nodeBC, (v) => v / maxN);
  const edgeNorm = Float64Array.from(edgeBC, (v) => v / maxE);

  const edgeOrder = Array.from({ length: edges.length }, (_, i) => i).sort((a, b) => edgeBC[b] - edgeBC[a]);
  const topBridgeEdges = edgeOrder.slice(0, Math.max(4, Math.ceil(edges.length * 0.2)));

  return { nodeBC: nodeNorm, edgeBC: edgeNorm, topBridgeEdges, topBridgeSet: new Set(topBridgeEdges) };
}

const baseOpsCache = new Map();

export function buildSheafLaplacian(substrate, sheafTwist = { angle: 0, edgePhaseSeed: 0 }) {
  const nV = substrate.nodes.length;
  const nE = substrate.edges.length;
  const angle = Number(sheafTwist?.angle ?? 0);
  const seed = Number(sheafTwist?.edgePhaseSeed ?? 0);

  // 2D-stalk SO(2) connection sheaf: (δ_F x)_e = R(θ_e) x_v - x_u
  // δ_F has shape 2|E| x 2|V|
  const delta = zeros(2 * nE, 2 * nV);
  const edgeAngles = new Float64Array(nE);
  const bc = getBaseSubstrateOps(substrate.id).betweenness;

  for (let e = 0; e < nE; e++) {
    const [u, v] = substrate.edges[e];
    // Twist bridges and cycle-carrying edges strongly; keep θ_e = 0 when angle === 0
    const weight = angle === 0 ? 0 : (0.35 + 0.65 * bc.edgeBC[e]);
    const sign = ((e + Math.round(seed * 7)) % 2 === 0) ? 1 : -1;
    // Slight deterministic asymmetry ensures non-trivial cycle holonomy whenever angle > 0
    const theta = angle * weight * (0.65 + 0.35 * sign);
    edgeAngles[e] = theta;
    const c = Math.cos(theta);
    const s = Math.sin(theta);

    const row0 = 2 * e;
    const row1 = 2 * e + 1;
    delta[row0][2 * u] = -1;
    delta[row1][2 * u + 1] = -1;
    delta[row0][2 * v] = c;
    delta[row0][2 * v + 1] = -s;
    delta[row1][2 * v] = s;
    delta[row1][2 * v + 1] = c;
  }

  const deltaT = transpose(delta);
  const LF = matMul(deltaT, delta);
  const eigenF = jacobiEigen(LF, 52, 1e-9);
  const minEig = Math.max(0, eigenF.values[0] || 0);
  const obstructionIndex = Math.min(1, minEig / 0.85);

  return { delta, LF, eigenF, edgeAngles, minEig, obstructionIndex };
}

export function getBaseSubstrateOps(substrateId) {
  if (baseOpsCache.has(substrateId)) return baseOpsCache.get(substrateId);
  const substrate = SUBSTRATE_MAP[substrateId] || SUBSTRATES[0];
  const ops = buildSimplicialOperators(substrate, null);
  baseOpsCache.set(substrate.id, ops);
  return ops;
}

export function buildSimplicialOperators(substrate, sheafTwistParams = null) {
  const nV = substrate.nodes.length;
  const nE = substrate.edges.length;
  const nF = substrate.triangles.length;

  // Boundary B1: |V| x |E|, for canonical edge (u < v): B1[u][e] = -1, B1[v][e] = +1
  const B1 = zeros(nV, nE);
  for (let e = 0; e < nE; e++) {
    const [u, v] = substrate.edges[e];
    B1[u][e] = -1;
    B1[v][e] = 1;
  }

  // Boundary B2: |E| x |F|, for canonical triangle (i < j < k): ∂[i,j,k] = [i,j] + [j,k] - [i,k]
  const B2 = zeros(nE, nF);
  for (let f = 0; f < nF; f++) {
    const [i, j, k] = substrate.triangles[f];
    const eIJ = substrate.edgeMap.get(`${i}:${j}`);
    const eJK = substrate.edgeMap.get(`${j}:${k}`);
    const eIK = substrate.edgeMap.get(`${i}:${k}`);
    B2[eIJ][f] = 1;
    B2[eJK][f] = 1;
    B2[eIK][f] = -1;
  }

  const B1T = transpose(B1);
  const B2T = transpose(B2);

  const L0 = matMul(B1, B1T);
  const L1Down = matMul(B1T, B1);
  const L1Up = nF > 0 ? matMul(B2, B2T) : zeros(nE, nE);
  const L1 = zeros(nE, nE);
  for (let i = 0; i < nE; i++) {
    for (let j = 0; j < nE; j++) L1[i][j] = L1Down[i][j] + L1Up[i][j];
  }
  const L2 = nF > 0 ? matMul(B2T, B2) : zeros(nF, nF);

  // Adjacency matrix A0 = D0 - L0 (symmetric binary)
  const A0 = zeros(nV, nV);
  for (let e = 0; e < nE; e++) {
    const [u, v] = substrate.edges[e];
    A0[u][v] = 1;
    A0[v][u] = 1;
  }

  // Bianconi discrete Dirac operator D on C^0 ⊕ C^1 ⊕ C^2
  const nTot = nV + nE + nF;
  const Dirac = zeros(nTot, nTot);
  for (let i = 0; i < nV; i++) {
    for (let e = 0; e < nE; e++) {
      const val = B1[i][e];
      if (val !== 0) {
        Dirac[i][nV + e] = val;
        Dirac[nV + e][i] = val;
      }
    }
  }
  for (let e = 0; e < nE; e++) {
    for (let f = 0; f < nF; f++) {
      const val = B2[e][f];
      if (val !== 0) {
        Dirac[nV + e][nV + nE + f] = val;
        Dirac[nV + nE + f][nV + e] = val;
      }
    }
  }

  const eigen0 = jacobiEigen(L0, 70, 1e-10);
  const eigen1 = jacobiEigen(L1, 80, 1e-10);
  const eigen1Down = jacobiEigen(L1Down, 80, 1e-10);
  const eigen1Up = jacobiEigen(L1Up, 80, 1e-10);
  const eigen2 = nF > 0 ? jacobiEigen(L2, 70, 1e-10) : { values: new Float64Array(0), vectors: [] };
  const eigenA0 = jacobiEigen(A0, 70, 1e-10);

  const tol = 1e-7;
  let beta0 = 0, beta1 = 0, beta2 = 0;
  for (let i = 0; i < eigen0.values.length; i++) if (Math.abs(eigen0.values[i]) < tol) beta0++;
  for (let i = 0; i < eigen1.values.length; i++) if (Math.abs(eigen1.values[i]) < tol) beta1++;
  for (let i = 0; i < eigen2.values.length; i++) if (Math.abs(eigen2.values[i]) < tol) beta2++;

  const harmonicVectors = [];
  for (let i = 0; i < eigen1.values.length; i++) {
    if (Math.abs(eigen1.values[i]) < tol) harmonicVectors.push(eigen1.vectors[i]);
  }
  const curlVectors = [];
  for (let i = 0; i < eigen1Up.values.length; i++) {
    if (eigen1Up.values[i] >= tol) curlVectors.push(eigen1Up.vectors[i]);
  }

  const betweenness = computeBetweenness(nV, substrate.edges);

  // Exact 2-complex Forman-Ricci curvature: κ_F(e) = 4 - deg(u) - deg(v) + 3 * f_e
  const edgeRicci = new Float64Array(nE);
  const nodeRicci = new Float64Array(nV);
  let minEdge = Infinity;
  let maxEdge = -Infinity;
  let sumEdge = 0;
  for (let e = 0; e < nE; e++) {
    const [u, v] = substrate.edges[e];
    let fe = 0;
    for (let f = 0; f < nF; f++) fe += Math.abs(B2[e][f]);
    const kF = 4 - L0[u][u] - L0[v][v] + 3 * fe;
    edgeRicci[e] = kF;
    nodeRicci[u] += kF;
    nodeRicci[v] += kF;
    if (kF < minEdge) minEdge = kF;
    if (kF > maxEdge) maxEdge = kF;
    sumEdge += kF;
  }
  for (let u = 0; u < nV; u++) nodeRicci[u] /= Math.max(1, L0[u][u]);
  const ricci = {
    edgeRicci,
    nodeRicci,
    minEdge: Number.isFinite(minEdge) ? minEdge : 0,
    maxEdge: Number.isFinite(maxEdge) ? maxEdge : 0,
    meanEdge: nE > 0 ? sumEdge / nE : 0,
  };

  // BFS shortest-path distance matrix and Sinkhorn-Knopp entropic OT coupling P_eps
  const adjList = Array.from({ length: nV }, () => []);
  for (let e = 0; e < nE; e++) {
    const [u, v] = substrate.edges[e];
    adjList[u].push(v);
    adjList[v].push(u);
  }
  const distMat = zeros(nV, nV);
  for (let s = 0; s < nV; s++) {
    const d = new Int32Array(nV).fill(nV + 2);
    d[s] = 0;
    const q = [s];
    let head = 0;
    while (head < q.length) {
      const u = q[head++];
      for (const w of adjList[u]) {
        if (d[w] > d[u] + 1) {
          d[w] = d[u] + 1;
          q.push(w);
        }
      }
    }
    for (let j = 0; j < nV; j++) distMat[s][j] = d[j];
  }
  const P = zeros(nV, nV);
  for (let i = 0; i < nV; i++) {
    for (let j = 0; j < nV; j++) P[i][j] = Math.exp(-(distMat[i][j] * distMat[i][j]) / 1.6);
  }
  for (let it = 0; it < 60; it++) {
    for (let i = 0; i < nV; i++) {
      let rs = 0;
      for (let j = 0; j < nV; j++) rs += P[i][j];
      const inv = 1 / (rs || 1e-12);
      for (let j = 0; j < nV; j++) P[i][j] *= inv;
    }
    for (let j = 0; j < nV; j++) {
      let cs = 0;
      for (let i = 0; i < nV; i++) cs += P[i][j];
      const inv = 1 / (cs || 1e-12);
      for (let i = 0; i < nV; i++) P[i][j] *= inv;
    }
  }
  const sinkhorn = { dist: distMat, P };

  // Orthogonal Hodge projectors onto im(B1^T), im(B2), and ker(L1)
  const makeProjector = (vecs) => {
    const M = zeros(nE, nE);
    for (let k = 0; k < vecs.length; k++) {
      const v = vecs[k];
      for (let i = 0; i < nE; i++) {
        const vi = v[i];
        if (vi === 0) continue;
        for (let j = 0; j < nE; j++) M[i][j] += vi * v[j];
      }
    }
    return M;
  };
  const gradVectors = [];
  for (let i = 0; i < eigen1Down.values.length; i++) {
    if (eigen1Down.values[i] >= tol) gradVectors.push(eigen1Down.vectors[i]);
  }
  const hodgeProjectors = {
    Pgrad: makeProjector(gradVectors),
    Pcurl: makeProjector(curlVectors),
    Pharm: makeProjector(harmonicVectors),
  };

  // Precompute triangle centroids & edge midpoints for fast rendering
  const edgeMidpoints = substrate.edges.map(([u, v]) => [
    0.5 * (substrate.nodes[u].x + substrate.nodes[v].x),
    0.5 * (substrate.nodes[u].y + substrate.nodes[v].y),
  ]);
  const triCentroids = substrate.triangles.map(([a, b, c]) => [
    (substrate.nodes[a].x + substrate.nodes[b].x + substrate.nodes[c].x) / 3,
    (substrate.nodes[a].y + substrate.nodes[b].y + substrate.nodes[c].y) / 3,
  ]);

  const ops = {
    substrate,
    nV, nE, nF,
    B1, B2, B1T, B2T,
    A0, L0, L1Down, L1Up, L1, L2, Dirac,
    eigen0, eigen1, eigen1Down, eigen1Up, eigen2, eigenA0,
    harmonicVectors, curlVectors, hodgeProjectors,
    betti: { beta0, beta1, beta2 },
    betweenness,
    ricci,
    sinkhorn,
    edgeMidpoints,
    triCentroids,
    sheaf: null,
  };

  // Cache temporarily so buildSheafLaplacian can read betweenness without recursion
  if (!baseOpsCache.has(substrate.id)) {
    baseOpsCache.set(substrate.id, ops);
  }
  ops.sheaf = buildSheafLaplacian(substrate, sheafTwistParams || { angle: 0, edgePhaseSeed: 0 });
  return ops;
}

export function hodgeDecomposition(substrateOps, edgeFlow) {
  const nE = substrateOps.nE;
  const grad = new Float64Array(nE);
  const curl = new Float64Array(nE);
  const harm = new Float64Array(nE);
  const tol = 1e-7;

  // f_harm = projection onto ker(L1)
  const e1 = substrateOps.eigen1;
  for (let k = 0; k < e1.values.length; k++) {
    if (Math.abs(e1.values[k]) < tol) {
      const v = e1.vectors[k];
      const coeff = dot(v, edgeFlow);
      for (let i = 0; i < nE; i++) harm[i] += coeff * v[i];
    }
  }

  // f_grad = projection onto im(B1^T) = non-zero eigenspace of L1_down
  const ed = substrateOps.eigen1Down;
  for (let k = 0; k < ed.values.length; k++) {
    if (ed.values[k] >= tol) {
      const v = ed.vectors[k];
      const coeff = dot(v, edgeFlow);
      for (let i = 0; i < nE; i++) grad[i] += coeff * v[i];
    }
  }

  // f_curl = projection onto im(B2) = non-zero eigenspace of L1_up
  const eu = substrateOps.eigen1Up;
  for (let k = 0; k < eu.values.length; k++) {
    if (eu.values[k] >= tol) {
      const v = eu.vectors[k];
      const coeff = dot(v, edgeFlow);
      for (let i = 0; i < nE; i++) curl[i] += coeff * v[i];
    }
  }

  const energyGrad = dot(grad, grad);
  const energyCurl = dot(curl, curl);
  const energyHarm = dot(harm, harm);
  const total = energyGrad + energyCurl + energyHarm + 1e-12;

  return {
    grad,
    curl,
    harm,
    energyGrad,
    energyCurl,
    energyHarm,
    totalEnergy: total,
    fractions: {
      grad: energyGrad / total,
      curl: energyCurl / total,
      harm: energyHarm / total,
    },
  };
}
