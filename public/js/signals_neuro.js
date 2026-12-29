// Signals & Systems (Bode, resolvent pseudospectra, non-normality, 1/f^chi),
// Kosko adaptive stochastic resonance, and Danielle Bassett algebraic topology of neuroscience
// (modal & average controllability, simplicial MaxEnt energy landscape, clique filtration Betti curves).

import {
  zeros, eye, matMul, transpose, matVec, dot, norm2, frobeniusNorm,
  addMatrices, jacobiEigen, invertMatrix, matExp, matrix2Norm,
  realEigenvalues, solveLinearSystem, solveComplexResolvent, solveComplexResolventMulti,
  complexResolventNorm2, nonNormalityIndex,
} from './linalg.js';
import { clamp, mulberry32 } from './prng.js';

// Scale a matrix gently by Frobenius norm to keep composed trees numerically well-conditioned.
function softNormalizeMatrix(M, targetNorm = 2.6) {
  const fn = frobeniusNorm(M);
  if (fn < 1e-12 || fn <= targetNorm) return M;
  const s = targetNorm / fn;
  return M.map((row) => Float64Array.from(row, (v) => v * s));
}

function evalMatrixPrimitive(opId, param, substrateOps) {
  const nV = substrateOps.nV;
  const nE = substrateOps.nE;
  const L0 = substrateOps.L0;

  switch (opId) {
    case 'L0_heat':
      return L0.map((row) => Float64Array.from(row, (v) => -v * 0.35));

    case 'sheaf_lap': {
      const LF = substrateOps.sheaf.LF;
      const M = zeros(nV, nV);
      for (let i = 0; i < nV; i++) {
        for (let j = 0; j < nV; j++) {
          M[i][j] = -0.22 * (LF[2 * i][2 * j] + LF[2 * i + 1][2 * j + 1]);
        }
      }
      return M;
    }

    case 'ricci_flow': {
      const W = new Float64Array(nE);
      const beta = clamp(param ?? 0.5, -1.0, 1.0);
      const eR = substrateOps.ricci?.edgeRicci;
      for (let e = 0; e < nE; e++) {
        W[e] = clamp(1.0 + 0.08 * beta * (eR ? eR[e] : 0), 0.15, 2.2);
      }
      const B1 = substrateOps.B1;
      const M = zeros(nV, nV);
      for (let e = 0; e < nE; e++) {
        const w = W[e] * 0.35;
        const [u, v] = substrateOps.substrate.edges[e];
        M[u][u] -= w; M[v][v] -= w;
        M[u][v] += w; M[v][u] += w;
      }
      return B1 ? M : zeros(nV, nV);
    }

    case 'sinkhorn_ot': {
      const P = substrateOps.sinkhorn?.P;
      const M = zeros(nV, nV);
      if (!P) return M;
      for (let i = 0; i < nV; i++) {
        for (let j = 0; j < nV; j++) M[i][j] = (P[i][j] - (i === j ? 1 : 0)) * 1.4;
      }
      return M;
    }

    case 'weak_tie_shear': {
      const M = zeros(nV, nV);
      const bc = substrateOps.betweenness;
      const orderRank = new Int32Array(nV);
      const sortedIdx = Array.from({ length: nV }, (_, i) => i).sort((a, b) => {
        const na = substrateOps.substrate.nodes[a];
        const nb = substrateOps.substrate.nodes[b];
        return (na.x + 0.45 * na.y) - (nb.x + 0.45 * nb.y);
      });
      sortedIdx.forEach((v, rank) => { orderRank[v] = rank; });
      const skewMix = clamp(param ?? 0.5, -1.0, 1.0);
      for (let e = 0; e < nE; e++) {
        const [u, v] = substrateOps.substrate.edges[e];
        const w = (0.35 + 0.95 * bc.edgeBC[e]) * 0.72;
        if (orderRank[u] < orderRank[v]) {
          M[u][v] += w * 1.25;
          M[v][u] -= w * 0.42 * skewMix;
        } else {
          M[v][u] += w * 1.25;
          M[u][v] -= w * 0.42 * skewMix;
        }
      }
      return M;
    }

    case 'dirac_hor': {
      // Nonzero 2-simplex coface-weighted Hodge operator: -B1 diag(0.25 + alpha * f_e) B1^T
      const alpha = 0.35 + Math.abs(param ?? 0.6) * 1.1;
      const M = zeros(nV, nV);
      for (let e = 0; e < nE; e++) {
        const fe = substrateOps.L1Up[e][e] || 0;
        const w = (0.25 + alpha * fe) * 0.25;
        const [u, v] = substrateOps.substrate.edges[e];
        M[u][u] -= w; M[v][v] -= w;
        M[u][v] += w; M[v][u] += w;
      }
      return M;
    }

    case 'resolvent_filter': {
      const alpha = 0.65 + Math.abs(param ?? 0.5) * 1.4;
      const A = zeros(nV, nV);
      for (let i = 0; i < nV; i++) {
        for (let j = 0; j < nV; j++) A[i][j] = L0[i][j] + (i === j ? alpha : 0);
      }
      const inv = invertMatrix(A);
      const invAlpha = 1 / alpha;
      for (let i = 0; i < nV; i++) inv[i][i] -= invAlpha;
      return inv.map((row) => Float64Array.from(row, (v) => v * (alpha * 1.2)));
    }

    default:
      return L0.map((row) => Float64Array.from(row, (v) => -v * 0.35));
  }
}

export function evaluateOperatorProgram(prog, substrateOps) {
  const nV = substrateOps.nV;
  const activePrims = new Set();
  let commutatorMetric = 0;

  const evalNode = (node) => {
    if (!node || typeof node !== 'object') {
      activePrims.add('L0_heat');
      return evalMatrixPrimitive('L0_heat', 0.5, substrateOps);
    }
    if (node.kind === 'prim' || !node.left || !node.right) {
      const opId = node.op || 'L0_heat';
      activePrims.add(opId);
      const base = evalMatrixPrimitive(opId, node.param ?? 0.5, substrateOps);
      const sc = clamp(Number(node.scale ?? 0.9), 0.15, 1.8);
      return base.map((row) => Float64Array.from(row, (v) => v * sc));
    }

    const A = softNormalizeMatrix(evalNode(node.left), 2.8);
    const B = softNormalizeMatrix(evalNode(node.right), 2.8);
    const sc = clamp(Number(node.scale ?? 0.95), 0.15, 1.8);
    const mu = clamp(Number(node.param ?? 0.35), -0.95, 0.95);
    let out;

    switch (node.comb) {
      case 'seq':
        out = softNormalizeMatrix(matMul(A, B), 3.0);
        break;
      case 'commutator': {
        const AB = matMul(A, B);
        const BA = matMul(B, A);
        out = addMatrices(AB, BA, 1, -1);
        const denom = frobeniusNorm(A) * frobeniusNorm(B) + 1e-9;
        commutatorMetric = Math.max(commutatorMetric, frobeniusNorm(out) / denom);
        out = softNormalizeMatrix(out, 3.0);
        break;
      }
      case 'resolvent_fb': {
        const BA = matMul(B, A);
        const baNorm = matrix2Norm(BA);
        const gammaSafe = Math.sign(mu || 1) * Math.min(Math.abs(mu || 0.3), 0.72 / Math.max(0.25, baNorm));
        const Iminus = zeros(nV, nV);
        for (let i = 0; i < nV; i++) {
          for (let j = 0; j < nV; j++) Iminus[i][j] = (i === j ? 1 : 0) - gammaSafe * BA[i][j];
        }
        const inv = invertMatrix(Iminus);
        out = softNormalizeMatrix(matMul(A, inv), 3.2);
        break;
      }
      case 'jordan_sym': {
        const AB = matMul(A, B);
        const BA = matMul(B, A);
        out = softNormalizeMatrix(addMatrices(AB, BA, 0.5, 0.5), 3.0);
        break;
      }
      default: { // convex_blend
        const w = clamp(mu, 0.05, 0.95);
        out = addMatrices(A, B, 1 - w, w);
        break;
      }
    }
    return out.map((row) => Float64Array.from(row, (v) => v * sc));
  };

  const matrix = evalNode(prog);
  return { matrix, commutatorMetric, activePrims: [...activePrims] };
}

export function buildEffectiveNodeOperator(genome, substrateOps) {
  const nV = substrateOps.nV;
  const nE = substrateOps.nE;
  const p = genome.dynamics || {};
  const diffGain = clamp(p.diffusion ?? 0.55, 0.05, 1.8);
  const damping = clamp(p.damping ?? 0.42, 0.18, 1.6);
  const polyBeta = clamp(p.polySpectral ?? 0.15, -0.35, 0.45);
  const sheafEta = clamp(p.sheafCoupling ?? 0.25, 0, 1.4);
  const curlAdv = clamp(p.curlAdvection ?? 0.45, -1.5, 1.5);
  const shearGamma = clamp(p.nonNormalShear ?? 0.35, 0, 1.6);
  const resolventGamma = clamp(p.resolventLoop ?? 0.18, 0, 0.65);

  const L0 = substrateOps.L0;
  const LF = substrateOps.sheaf.LF;
  const L0sq = matMul(L0, L0);
  const bc = substrateOps.betweenness;

  const Abase = zeros(nV, nV);
  for (let i = 0; i < nV; i++) {
    for (let j = 0; j < nV; j++) {
      const sheafScalar = 0.5 * (LF[2 * i][2 * j] + LF[2 * i + 1][2 * j + 1]);
      Abase[i][j] = -diffGain * L0[i][j] - polyBeta * 0.06 * L0sq[i][j] - sheafEta * 0.25 * sheafScalar;
    }
    Abase[i][i] -= damping;
  }

  const S = zeros(nV, nV);
  const shearMat = zeros(nV, nV);
  const edgeAngles = substrateOps.sheaf.edgeAngles;
  const hasCurlyTriangles = new Float64Array(nE);
  for (let e = 0; e < nE; e++) hasCurlyTriangles[e] = (substrateOps.L1Up[e][e] || 0) > 0 ? 1 : 0.4;

  const orderRank = new Int32Array(nV);
  const sortedIdx = Array.from({ length: nV }, (_, i) => i).sort((a, b) => {
    const na = substrateOps.substrate.nodes[a];
    const nb = substrateOps.substrate.nodes[b];
    return (na.x + 0.45 * na.y) - (nb.x + 0.45 * nb.y);
  });
  sortedIdx.forEach((v, rank) => { orderRank[v] = rank; });

  for (let e = 0; e < nE; e++) {
    const [u, v] = substrateOps.substrate.edges[e];
    const wSkew = curlAdv * (0.55 + 0.45 * hasCurlyTriangles[e]) * (0.7 + 0.6 * Math.cos(edgeAngles[e]));
    const bridgeBoost = bc.topBridgeSet.has(e) ? 1.35 : 0.9;
    S[u][v] += wSkew * bridgeBoost;
    S[v][u] -= wSkew * bridgeBoost;

    const dirW = shearGamma * (0.45 + 0.55 * bc.edgeBC[e]) * 0.95;
    if (orderRank[u] < orderRank[v]) shearMat[u][v] += dirW;
    else shearMat[v][u] += dirW;
  }

  for (let i = 0; i < nV; i++) {
    for (let j = 0; j < nV; j++) Abase[i][j] += S[i][j] + shearMat[i][j];
  }

  if (resolventGamma > 0.02) {
    const AS = matMul(Abase, S);
    const scale = resolventGamma * 0.08;
    for (let i = 0; i < nV; i++) {
      for (let j = 0; j < nV; j++) Abase[i][j] = clamp(Abase[i][j] + scale * AS[i][j], -6.5, 6.5);
    }
  }

  // Evaluate typed algebraic operator program (0.65) blended with continuous baseline (0.35)
  const progEval = genome.operatorProgram
    ? evaluateOperatorProgram(genome.operatorProgram, substrateOps)
    : { matrix: Abase, commutatorMetric: 0, activePrims: [] };

  const A = zeros(nV, nV);
  for (let i = 0; i < nV; i++) {
    for (let j = 0; j < nV; j++) {
      A[i][j] = 0.65 * progEval.matrix[i][j] + 0.35 * Abase[i][j];
    }
    A[i][i] -= 0.12 * damping;
  }

  // Bound excessive off-diagonal norms before exact Hurwitz shift
  let maxRowAbs = 0;
  for (let i = 0; i < nV; i++) {
    let r = 0;
    for (let j = 0; j < nV; j++) if (j !== i) r += Math.abs(A[i][j]);
    if (r > maxRowAbs) maxRowAbs = r;
  }
  if (maxRowAbs > 4.5) {
    const shrink = 4.5 / maxRowAbs;
    for (let i = 0; i < nV; i++) {
      for (let j = 0; j < nV; j++) if (j !== i) A[i][j] *= shrink;
    }
  }

  // Exact Hurwitz stability enforcement via realEigenvalues(A): ensure max Re(lambda) <= -0.18
  let eigenvalues = realEigenvalues(A);
  let spectralAbscissa = eigenvalues.length ? eigenvalues[0].re : -0.3;
  if (spectralAbscissa > -0.18) {
    const shift = spectralAbscissa + Math.max(0.22, damping * 0.55);
    for (let i = 0; i < nV; i++) A[i][i] -= shift;
    eigenvalues = eigenvalues.map((ev) => ({ re: ev.re - shift, im: ev.im }));
    spectralAbscissa -= shift;
  }

  const A_sym = zeros(nV, nV);
  for (let i = 0; i < nV; i++) {
    for (let j = i + 1; j < nV; j++) {
      const w = 0.5 * (Math.abs(A[i][j]) + Math.abs(A[j][i])) * (substrateOps.A0[i][j] > 0 ? 1 : 0.15);
      A_sym[i][j] = w;
      A_sym[j][i] = w;
    }
  }

  return {
    A_eff: A,
    A_sym,
    nonNormality: nonNormalityIndex(A),
    eigenvalues,
    spectralAbscissa,
    commutatorMetric: progEval.commutatorMetric,
    activePrims: progEval.activePrims,
  };
}

export function computeSignalsAndPseudospectra(A_eff, driveVec = null, readoutVec = null, substrateOps = null, precomputedEigs = null) {
  const n = A_eff.length;
  const b = driveVec ? Float64Array.from(driveVec) : new Float64Array(n);
  if (!driveVec) {
    b[0] = 1;
    if (n > 2) b[Math.floor(n / 2)] = 0.65;
  }
  const c = readoutVec ? Float64Array.from(readoutVec) : new Float64Array(n);
  if (!readoutVec) {
    c[n - 1] = 1;
    if (n > 3) c[Math.floor(n / 3)] = -0.5;
  }
  const bNorm = norm2(b) || 1;
  const bUnit = Float64Array.from(b, (v) => v / bNorm);

  // Weak-tie bridge vs bulk orthogonalized inputs for selective resonance S(ω)
  const bBridge = new Float64Array(n);
  const bBulk = new Float64Array(n);
  if (substrateOps?.betweenness?.nodeBC) {
    const nbc = substrateOps.betweenness.nodeBC;
    for (let i = 0; i < n; i++) {
      bBridge[i] = nbc[i];
      bBulk[i] = Math.max(0.05, 1 - nbc[i]);
    }
  } else {
    bBridge.set(bUnit);
    for (let i = 0; i < n; i++) bBulk[i] = (i % 2 === 0 ? 1 : -1) * 0.5;
  }
  const brNorm = norm2(bBridge) || 1;
  for (let i = 0; i < n; i++) bBridge[i] /= brNorm;
  const proj = dot(bBulk, bBridge);
  for (let i = 0; i < n; i++) bBulk[i] -= proj * bBridge[i];
  const bkNorm = norm2(bBulk) || 1;
  for (let i = 0; i < n; i++) bBulk[i] /= bkNorm;

  const nPts = 20;
  const wMin = 0.15;
  const wMax = 16.0;
  const omegas = new Float64Array(nPts);
  const magDb = new Float64Array(nPts);
  const phaseDeg = new Float64Array(nPts);
  const resolventGain = new Float64Array(nPts);
  const selectivityCurve = new Float64Array(nPts);

  let peakGain = 0;
  let peakOmega = wMin;
  let peakIdx = 0;
  let peakSelectivity = 0;
  let bwCount = 0;

  for (let k = 0; k < nPts; k++) {
    const frac = k / (nPts - 1);
    const omega = wMin * Math.pow(wMax / wMin, frac);
    omegas[k] = omega;

    const [rMain, rBr, rBk] = solveComplexResolventMulti(A_eff, omega, [bUnit, bBridge, bBulk]);
    const gain = Math.sqrt(dot(rMain.real, rMain.real) + dot(rMain.imag, rMain.imag));
    resolventGain[k] = gain;

    const hr = dot(c, rMain.real);
    const hi = dot(c, rMain.imag);
    const mag = Math.sqrt(hr * hr + hi * hi);
    magDb[k] = 20 * Math.log10(Math.max(1e-5, mag));
    phaseDeg[k] = (Math.atan2(hi, hr) * 180) / Math.PI;

    const outBr = dot(c, rBr.real) ** 2 + dot(c, rBr.imag) ** 2;
    const outBk = dot(c, rBk.real) ** 2 + dot(c, rBk.imag) ** 2;
    const sel = outBr / (outBk + 0.025);
    selectivityCurve[k] = sel;
    if (sel > peakSelectivity) peakSelectivity = sel;

    if (gain > peakGain) {
      peakGain = gain;
      peakOmega = omega;
      peakIdx = k;
    }
  }
  const selThresh = peakSelectivity * 0.5;
  for (let k = 0; k < nPts; k++) if (selectivityCurve[k] >= selThresh) bwCount++;

  // Exact eigenvalues and finite-time transient amplification ||exp(tA)||_2 vs equal-spectrum normal exp(alpha*t)
  // Compute one exact Pade matrix exponential at dt=0.25 and derive remaining times via semigroup products.
  const eigenvalues = precomputedEigs || realEigenvalues(A_eff);
  const spectralAbscissa = eigenvalues.length ? eigenvalues[0].re : -0.3;
  const transientTimes = [0, 0.25, 0.5, 0.75, 1.25, 2.0, 3.0];
  const E1 = matExp(A_eff, 0.25);
  const E2 = matMul(E1, E1);
  const E3 = matMul(E2, E1);
  const E4 = matMul(E2, E2);
  const E5 = matMul(E3, E2);
  const E8 = matMul(E4, E4);
  const E12 = matMul(E8, E4);
  const expMats = [null, E1, E2, E3, E5, E8, E12];
  const transientCurve = new Array(transientTimes.length);
  const normalCurve = new Array(transientTimes.length);
  let maxTransientRatio = 1.0;
  let excessTransientRatio = 1.0;
  for (let i = 0; i < transientTimes.length; i++) {
    const t = transientTimes[i];
    const normT = i === 0 ? 1.0 : matrix2Norm(expMats[i]);
    const normCtrl = Math.exp(spectralAbscissa * t);
    transientCurve[i] = normT;
    normalCurve[i] = normCtrl;
    if (normT > maxTransientRatio) maxTransientRatio = normT;
    const excess = normT / Math.max(1e-6, normCtrl);
    if (excess > excessTransientRatio) excessTransientRatio = excess;
  }

  return {
    omegas: Array.from(omegas),
    magDb: Array.from(magDb),
    phaseDeg: Array.from(phaseDeg),
    resolventGain: Array.from(resolventGain),
    selectivityCurve: Array.from(selectivityCurve),
    peakSelectivity,
    selectivityBandwidth: bwCount / nPts,
    eigenvalues,
    spectralAbscissa,
    transientTimes,
    transientCurve,
    normalCurve,
    peakOmega,
    peakGain,
    peakIdx,
    maxTransientRatio,
    excessTransientRatio,
    nonNormality: nonNormalityIndex(A_eff),
  };
}

// Compute log10 ||(zI - A_eff)^(-1)||_2 over a 2D complex plane box around the spectrum (lazy for Microscope).
export function computePseudospectrumGrid(A_eff, eigenvalues = null, nx = 15, ny = 11) {
  const eigs = eigenvalues || realEigenvalues(A_eff);
  let minRe = -3.0, maxRe = 0.5, maxIm = 1.5;
  if (eigs.length > 0) {
    minRe = Math.min(...eigs.map((e) => e.re));
    maxRe = Math.max(...eigs.map((e) => e.re));
    maxIm = Math.max(0.8, ...eigs.map((e) => Math.abs(e.im)));
  }
  const padRe = Math.max(0.6, (maxRe - minRe) * 0.25);
  const reMin = minRe - padRe;
  const reMax = Math.max(0.35, maxRe + padRe * 0.8);
  const imBound = maxIm * 1.35 + 0.35;

  const grid = new Array(ny);
  let minLog = Infinity;
  let maxLog = -Infinity;
  for (let iy = 0; iy < ny; iy++) {
    const zIm = -imBound + (iy / (ny - 1)) * (2 * imBound);
    const row = new Float64Array(nx);
    for (let ix = 0; ix < nx; ix++) {
      const zRe = reMin + (ix / (nx - 1)) * (reMax - reMin);
      const val = Math.log10(Math.max(1e-3, complexResolventNorm2(A_eff, zRe, zIm)));
      row[ix] = val;
      if (val < minLog) minLog = val;
      if (val > maxLog) maxLog = val;
    }
    grid[iy] = row;
  }
  return { reMin, reMax, imMin: -imBound, imMax: imBound, nx, ny, grid, minLog, maxLog, eigenvalues: eigs };
}

// Bart Kosko adaptive stochastic resonance in a bistable double-well driven by subthreshold cosine.
export function computeKoskoStochasticResonance(signalAmp = 0.24, barrierHeight = 1.0, currentNoiseSigma = 0.38) {
  const sigmas = [];
  const snrCurve = [];
  let optSigma = 0.35;
  let optSnr = -1;

  // Kramers-rate analytical SR approximation: SNR(D) ~ (A^2 * ΔU / D^2) * exp(-ΔU / D)
  // where D = sigma^2 / 2
  const kramersSnr = (sigma) => {
    const D = Math.max(0.015, 0.5 * sigma * sigma + 0.01);
    const dU = Math.max(0.18, barrierHeight * 0.42);
    const raw = ((signalAmp * signalAmp * 6.5) * dU / (D * D)) * Math.exp(-dU / D);
    return Math.log1p(Math.max(0, raw));
  };

  for (let i = 0; i < 24; i++) {
    const s = 0.05 + (i / 23) * 1.45;
    const snr = kramersSnr(s);
    sigmas.push(s);
    snrCurve.push(snr);
    if (snr > optSnr) {
      optSnr = snr;
      optSigma = s;
    }
  }

  const currentSnr = kramersSnr(currentNoiseSigma);

  // Fast deterministic 128-step bistable double-well trace for live readout
  const rng = mulberry32(1337 + Math.round(currentNoiseSigma * 1000) + Math.round(signalAmp * 500));
  const trace = new Float64Array(96);
  let x = -1;
  const dt = 0.08;
  const sqDt = Math.sqrt(dt);
  for (let t = 0; t < 96; t++) {
    const u1 = Math.max(1e-9, rng());
    const u2 = rng();
    const g = Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
    const drive = signalAmp * 1.75 * Math.sin(t * 0.28);
    const drift = barrierHeight * (x - x * x * x) + drive;
    x = clamp(x + dt * drift + currentNoiseSigma * sqDt * g, -2.1, 2.1);
    trace[t] = x;
  }

  return {
    sigmas,
    snrCurve,
    currentNoiseSigma,
    currentSnr,
    optimalSigma: optSigma,
    optimalSnr: optSnr,
    trace: Array.from(trace),
  };
}

// Compute spectral aperiodic exponent chi (1/f^chi) via log-log OLS on DFT power.
export function computeAperiodicExponent(series) {
  const N = series ? series.length : 0;
  if (N < 16) return 1.0;
  let mean = 0;
  for (let i = 0; i < N; i++) mean += series[i];
  mean /= N;

  const xs = [];
  const ys = [];
  const maxK = Math.floor(N / 2);
  for (let k = 1; k <= maxK; k++) {
    let re = 0, im = 0;
    const freq = (2 * Math.PI * k) / N;
    for (let n = 0; n < N; n++) {
      const val = (series[n] - mean) * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / (N - 1)));
      const ang = freq * n;
      re += val * Math.cos(ang);
      im -= val * Math.sin(ang);
    }
    const pwr = re * re + im * im;
    if (pwr > 1e-12) {
      xs.push(Math.log(k));
      ys.push(Math.log(pwr));
    }
  }
  if (xs.length < 4) return 1.0;
  let mx = 0, my = 0;
  for (let i = 0; i < xs.length; i++) { mx += xs[i]; my += ys[i]; }
  mx /= xs.length; my /= ys.length;
  let num = 0, den = 0;
  for (let i = 0; i < xs.length; i++) {
    const dx = xs[i] - mx;
    num += dx * (ys[i] - my);
    den += dx * dx;
  }
  const slope = den > 1e-12 ? num / den : -1.0;
  return clamp(-slope, 0.0, 3.0);
}

// Disjoint-set Union-Find helper for clique filtration β₀
function countComponents(n, edgesSubset) {
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  let comps = n;
  for (const [u, v] of edgesSubset) {
    const ru = find(u);
    const rv = find(v);
    if (ru !== rv) {
      parent[ru] = rv;
      comps--;
    }
  }
  return comps;
}

// Danielle Bassett network neuroscience & algebraic topology diagnostics.
export function computeBassettNeuroMetrics(substrateOps, A_sym, nodeTrajectories = null, simplexCouplingK = 0.45) {
  const nV = substrateOps.nV;
  const eigenSym = jacobiEigen(A_sym, 70, 1e-9);
  let lambdaMax = 0.1;
  for (let i = 0; i < eigenSym.values.length; i++) {
    if (Math.abs(eigenSym.values[i]) > lambdaMax) lambdaMax = Math.abs(eigenSym.values[i]);
  }
  const normFactor = 1.15 + lambdaMax;
  const Anorm = zeros(nV, nV);
  for (let i = 0; i < nV; i++) {
    for (let j = 0; j < nV; j++) Anorm[i][j] = A_sym[i][j] / normFactor;
  }
  const normEigVals = eigenSym.values.map((v) => v / normFactor);

  // Modal controllability: φ_i = sum_j (1 - λ_j^2) * v_{ij}^2  (Gu, ..., Bassett 2015)
  const modalCtrl = new Float64Array(nV);
  for (let i = 0; i < nV; i++) {
    let s = 0;
    for (let j = 0; j < nV; j++) {
      const lam = normEigVals[j];
      const vij = eigenSym.vectors[j][i];
      s += Math.max(0, 1 - lam * lam) * vij * vij;
    }
    modalCtrl[i] = s;
  }

  // Average controllability: diag(sum_{t=0}^{12} A_norm^t (A_norm^T)^t)
  const avgCtrl = new Float64Array(nV);
  let Ak = zeros(nV, nV);
  for (let i = 0; i < nV; i++) Ak[i][i] = 1;
  for (let step = 0; step <= 12; step++) {
    for (let i = 0; i < nV; i++) {
      const row = Ak[i];
      let diagVal = 0;
      for (let j = 0; j < nV; j++) diagVal += row[j] * row[j];
      avgCtrl[i] += diagVal;
    }
    if (step < 12) Ak = matMul(Ak, Anorm);
  }

  // Simplicial Maximum-Entropy Energy Landscape (extending Gu, Cieslak & Bassett 2018)
  // E(s) = -1/2 sum_{(i,j)} J_ij s_i s_j - 1/6 sum_{(i,j,k)} K_ijk s_i s_j s_k, s_i ∈ {-1, +1}
  const edges = substrateOps.substrate.edges;
  const tris = substrateOps.substrate.triangles;
  const incEdges = Array.from({ length: nV }, () => []);
  for (let idx = 0; idx < edges.length; idx++) {
    const [u, v] = edges[idx];
    const J = Math.max(0.25, A_sym[u][v]);
    incEdges[u].push([v, J]);
    incEdges[v].push([u, J]);
  }
  const incTris = Array.from({ length: nV }, () => []);
  for (let idx = 0; idx < tris.length; idx++) {
    const [a, b, c] = tris[idx];
    incTris[a].push([b, c]);
    incTris[b].push([a, c]);
    incTris[c].push([a, b]);
  }
  const energyOf = (s) => {
    let e2 = 0;
    for (let idx = 0; idx < edges.length; idx++) {
      const [u, v] = edges[idx];
      e2 += -Math.max(0.25, A_sym[u][v]) * s[u] * s[v];
    }
    let e3 = 0;
    for (let idx = 0; idx < tris.length; idx++) {
      const [a, b, c] = tris[idx];
      e3 += -simplexCouplingK * s[a] * s[b] * s[c];
    }
    return { total: e2 + e3, e2, e3 };
  };

  const rng = mulberry32(4242 + Math.round(simplexCouplingK * 1000) + nV * 31);
  const basinKeys = new Map();
  let sumStartE = 0;
  let sumMinE = 0;
  let sumAbsE2 = 0;
  let sumAbsE3 = 0;
  const nTrials = 20;

  for (let tr = 0; tr < nTrials; tr++) {
    const s = new Int8Array(nV);
    for (let i = 0; i < nV; i++) s[i] = rng() < 0.5 ? 1 : -1;
    let curTotal = energyOf(s).total;
    sumStartE += curTotal;
    for (let iter = 0; iter < 28; iter++) {
      let bestNode = -1;
      let bestDelta = -1e-6;
      for (let i = 0; i < nV; i++) {
        const ie = incEdges[i];
        let eSum = 0;
        for (let k = 0; k < ie.length; k++) eSum += ie[k][1] * s[ie[k][0]];
        const it = incTris[i];
        let tSum = 0;
        for (let k = 0; k < it.length; k++) tSum += s[it[k][0]] * s[it[k][1]];
        const delta = 2 * s[i] * (eSum + simplexCouplingK * tSum);
        if (delta < bestDelta) {
          bestDelta = delta;
          bestNode = i;
        }
      }
      if (bestNode === -1) break;
      s[bestNode] = -s[bestNode];
      curTotal += bestDelta;
    }
    const cur = energyOf(s);
    sumMinE += cur.total;
    sumAbsE2 += Math.abs(cur.e2);
    sumAbsE3 += Math.abs(cur.e3);
    const sig = Array.from(s, (v) => (v > 0 ? '1' : '0')).join('');
    if (!basinKeys.has(sig)) basinKeys.set(sig, { energy: cur.total, count: 0 });
    basinKeys.get(sig).count += 1;
  }

  const basins = [...basinKeys.values()].sort((a, b) => a.energy - b.energy).slice(0, 8);
  const numLocalMinima = basinKeys.size;
  const meanBarrierDepth = Math.max(0, (sumStartE - sumMinE) / nTrials);
  const simplicialEnergyShare = sumAbsE3 / (sumAbsE2 + sumAbsE3 + 1e-9);

  // Functional correlation matrix & Clique Filtration Betti curves (Giusti, Ghrist & Bassett 2016)
  const corr = zeros(nV, nV);
  if (nodeTrajectories && nodeTrajectories.length === nV && nodeTrajectories[0].length >= 8) {
    const T = nodeTrajectories[0].length;
    const means = new Float64Array(nV);
    const stds = new Float64Array(nV);
    for (let i = 0; i < nV; i++) {
      let m = 0;
      for (let t = 0; t < T; t++) m += nodeTrajectories[i][t];
      m /= T;
      means[i] = m;
      let v = 0;
      for (let t = 0; t < T; t++) {
        const d = nodeTrajectories[i][t] - m;
        v += d * d;
      }
      stds[i] = Math.sqrt(v / T) || 1e-6;
    }
    for (let i = 0; i < nV; i++) {
      corr[i][i] = 1;
      for (let j = i + 1; j < nV; j++) {
        let cov = 0;
        for (let t = 0; t < T; t++) {
          cov += (nodeTrajectories[i][t] - means[i]) * (nodeTrajectories[j][t] - means[j]);
        }
        const r = clamp(Math.abs(cov / (T * stds[i] * stds[j])), 0, 1);
        corr[i][j] = r;
        corr[j][i] = r;
      }
    }
  } else {
    // Structural proxy when trajectories are absent
    for (let i = 0; i < nV; i++) {
      corr[i][i] = 1;
      for (let j = i + 1; j < nV; j++) {
        const r = clamp(0.18 + 0.65 * Math.min(1, A_sym[i][j]), 0, 1);
        corr[i][j] = r;
        corr[j][i] = r;
      }
    }
  }

  const thresholds = [];
  const beta0Curve = [];
  const beta1Curve = [];
  let betti1Integral = 0;
  for (let k = 0; k < 12; k++) {
    const eps = 0.1 + (k / 11) * 0.8;
    thresholds.push(eps);
    const activeEdges = [];
    const adj = Array.from({ length: nV }, () => new Set());
    for (let i = 0; i < nV; i++) {
      for (let j = i + 1; j < nV; j++) {
        if (corr[i][j] >= eps) {
          activeEdges.push([i, j]);
          adj[i].add(j);
          adj[j].add(i);
        }
      }
    }
    const b0 = countComponents(nV, activeEdges);
    // Count 3-cliques (triangles) in the thresholded graph
    let nCli = 0;
    for (const [u, v] of activeEdges) {
      for (let w = v + 1; w < nV; w++) {
        if (adj[u].has(w) && adj[v].has(w)) nCli++;
      }
    }
    // Lower bound / Euler-based proxy for β₁ (clamping ≥ 0 for higher cliques)
    const b1Proxy = Math.max(0, activeEdges.length - nV + b0 - nCli);
    beta0Curve.push(b0);
    beta1Curve.push(Math.min(12, b1Proxy));
    betti1Integral += Math.min(12, b1Proxy) / 12;
  }

  // Newman modularity Q on substrate modules using A_sym
  let m2 = 0;
  const deg = new Float64Array(nV);
  for (let i = 0; i < nV; i++) {
    for (let j = 0; j < nV; j++) {
      deg[i] += A_sym[i][j];
      m2 += A_sym[i][j];
    }
  }
  let modularity = 0;
  if (m2 > 1e-9) {
    const nodes = substrateOps.substrate.nodes;
    for (let i = 0; i < nV; i++) {
      for (let j = 0; j < nV; j++) {
        if (nodes[i].moduleId === nodes[j].moduleId) {
          modularity += A_sym[i][j] - (deg[i] * deg[j]) / m2;
        }
      }
    }
    modularity /= m2;
  }

  let meanModal = 0;
  let meanAvg = 0;
  for (let i = 0; i < nV; i++) { meanModal += modalCtrl[i]; meanAvg += avgCtrl[i]; }
  meanModal /= nV; meanAvg /= nV;
  let varModal = 0;
  for (let i = 0; i < nV; i++) {
    const d = modalCtrl[i] - meanModal;
    varModal += d * d;
  }
  const modalCtrlSpread = Math.sqrt(varModal / nV);
  const oInfo = computeGaussianOInformation(nodeTrajectories, A_sym);

  return {
    modalCtrl: Array.from(modalCtrl),
    avgCtrl: Array.from(avgCtrl),
    meanModalCtrl: meanModal,
    modalCtrlSpread,
    meanAvgCtrl: meanAvg,
    numLocalMinima,
    meanBarrierDepth,
    simplicialEnergyShare,
    basins,
    filtration: { thresholds, beta0: beta0Curve, beta1: beta1Curve },
    betti1Integral,
    modularity: clamp(modularity, -0.5, 1.0),
    oInfo,
  };
}

// Exact Gaussian O-information: Ω = TC - DTC = -ln|Σ| + 0.5 Σ ln Σ_ii - 0.5 Σ ln (Σ⁻¹)_ii
// Ω < 0 indicates higher-order synergy; Ω > 0 indicates shared redundancy.
export function computeGaussianOInformation(nodeTrajectoriesOrSigma, fallbackAsym = null) {
  let Sigma = null;
  if (
    nodeTrajectoriesOrSigma &&
    Array.isArray(nodeTrajectoriesOrSigma) &&
    nodeTrajectoriesOrSigma.length > 0 &&
    nodeTrajectoriesOrSigma[0].length === nodeTrajectoriesOrSigma.length &&
    fallbackAsym === 'covariance'
  ) {
    // Direct covariance matrix passed in
    const n = nodeTrajectoriesOrSigma.length;
    Sigma = zeros(n, n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) Sigma[i][j] = nodeTrajectoriesOrSigma[i][j] + (i === j ? 1e-6 : 0);
    }
  } else if (nodeTrajectoriesOrSigma && nodeTrajectoriesOrSigma.length >= 2 && nodeTrajectoriesOrSigma[0].length >= 8) {
    const n = nodeTrajectoriesOrSigma.length;
    const T = nodeTrajectoriesOrSigma[0].length;
    const means = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let m = 0;
      for (let t = 0; t < T; t++) m += nodeTrajectoriesOrSigma[i][t];
      means[i] = m / T;
    }
    Sigma = zeros(n, n);
    for (let i = 0; i < n; i++) {
      for (let j = i; j < n; j++) {
        let cov = 0;
        for (let t = 0; t < T; t++) {
          cov += (nodeTrajectoriesOrSigma[i][t] - means[i]) * (nodeTrajectoriesOrSigma[j][t] - means[j]);
        }
        const val = cov / Math.max(1, T - 1) + (i === j ? 0.018 : 0);
        Sigma[i][j] = val;
        Sigma[j][i] = val;
      }
    }
  } else if (fallbackAsym) {
    const n = fallbackAsym.length;
    Sigma = zeros(n, n);
    for (let i = 0; i < n; i++) {
      Sigma[i][i] = 1.0;
      for (let j = i + 1; j < n; j++) {
        const r = clamp(0.12 * fallbackAsym[i][j], -0.4, 0.4);
        Sigma[i][j] = r;
        Sigma[j][i] = r;
      }
    }
  } else {
    return { omega: 0, synergyNorm: 0.5, Sigma: [] };
  }

  const n = Sigma.length;
  const { values } = jacobiEigen(Sigma, 65, 1e-10);
  let logDet = 0;
  for (let i = 0; i < n; i++) logDet += Math.log(Math.max(1e-12, values[i]));

  const invS = invertMatrix(Sigma);
  let sumLogDiag = 0;
  let sumLogInvDiag = 0;
  for (let i = 0; i < n; i++) {
    sumLogDiag += Math.log(Math.max(1e-12, Sigma[i][i]));
    sumLogInvDiag += Math.log(Math.max(1e-12, invS[i][i]));
  }
  const omega = -logDet + 0.5 * sumLogDiag - 0.5 * sumLogInvDiag;
  return {
    omega: Number.isFinite(omega) ? omega : 0,
    synergyNorm: clamp(0.5 - 0.16 * (Number.isFinite(omega) ? omega : 0), 0, 1),
    Sigma,
  };
}

// Compare exact Pearl mutilated steady-state do(x_target = 1) vs Gaussian conditioning E[x | x_target = 1].
export function computeCausalVsConditioning(A_eff, Sigma, targetIdx = 0) {
  const n = A_eff.length;
  const t = clamp(Math.floor(targetIdx), 0, Math.max(0, n - 1));
  const doShift = new Float64Array(n);
  const obsShift = new Float64Array(n);
  doShift[t] = 1;
  obsShift[t] = 1;

  if (n > 1) {
    // Mutilate row t: solve A_{-t,-t} x_{-t} = -A_{-t,t} * 1
    const idxMap = [];
    for (let i = 0; i < n; i++) if (i !== t) idxMap.push(i);
    const m = idxMap.length;
    const M = zeros(m, m);
    const rhs = new Float64Array(m);
    for (let r = 0; r < m; r++) {
      const i = idxMap[r];
      rhs[r] = -A_eff[i][t];
      for (let c = 0; c < m; c++) {
        M[r][c] = A_eff[i][idxMap[c]];
      }
    }
    const sol = solveLinearSystem(M, rhs);
    for (let r = 0; r < m; r++) doShift[idxMap[r]] = clamp(sol[r], -4, 4);
  }

  const varT = Sigma && Sigma[t] ? Math.max(1e-9, Sigma[t][t]) : 1;
  let gapSum = 0;
  for (let i = 0; i < n; i++) {
    if (i === t) continue;
    obsShift[i] = Sigma && Sigma[i] ? clamp(Sigma[i][t] / varT, -4, 4) : 0;
    gapSum += Math.abs(doShift[i] - obsShift[i]);
  }
  const confoundingGap = n > 1 ? gapSum / (n - 1) : 0;

  return {
    targetIdx: t,
    doShift: Array.from(doShift),
    obsShift: Array.from(obsShift),
    confoundingGap,
  };
}

