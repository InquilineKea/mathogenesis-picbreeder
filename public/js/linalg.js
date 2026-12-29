// Dense linear algebra utilities for simplicial complexes, Hodge spectra, and resolvents.

export function zeros(rows, cols) {
  const m = new Array(rows);
  for (let i = 0; i < rows; i++) m[i] = new Float64Array(cols);
  return m;
}

export function eye(n) {
  const m = zeros(n, n);
  for (let i = 0; i < n; i++) m[i][i] = 1;
  return m;
}

export function cloneMatrix(A) {
  return A.map((row) => Float64Array.from(row));
}

export function transpose(A) {
  const r = A.length;
  const c = r ? A[0].length : 0;
  const T = zeros(c, r);
  for (let i = 0; i < r; i++) {
    const row = A[i];
    for (let j = 0; j < c; j++) T[j][i] = row[j];
  }
  return T;
}

export function matMul(A, B) {
  const r = A.length;
  const k = r ? A[0].length : 0;
  const c = B.length ? B[0].length : 0;
  const C = zeros(r, c);
  for (let i = 0; i < r; i++) {
    const ai = A[i];
    const ci = C[i];
    for (let t = 0; t < k; t++) {
      const a = ai[t];
      if (a === 0) continue;
      const bt = B[t];
      for (let j = 0; j < c; j++) ci[j] += a * bt[j];
    }
  }
  return C;
}

export function matVec(A, x) {
  const r = A.length;
  const out = new Float64Array(r);
  for (let i = 0; i < r; i++) {
    const row = A[i];
    let s = 0;
    for (let j = 0; j < row.length; j++) s += row[j] * x[j];
    out[i] = s;
  }
  return out;
}

export function dot(a, b) {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += a[i] * b[i];
  return s;
}

export function norm2(x) {
  return Math.sqrt(dot(x, x));
}

export function vecSub(a, b) {
  const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] - b[i];
  return out;
}

export function vecAdd(a, b) {
  const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] + b[i];
  return out;
}

export function vecScale(a, s) {
  const out = new Float64Array(a.length);
  for (let i = 0; i < a.length; i++) out[i] = a[i] * s;
  return out;
}

export function frobeniusNorm(A) {
  let s = 0;
  for (let i = 0; i < A.length; i++) {
    const row = A[i];
    for (let j = 0; j < row.length; j++) s += row[j] * row[j];
  }
  return Math.sqrt(s);
}

export function addMatrices(A, B, scaleA = 1, scaleB = 1) {
  const r = A.length;
  const c = r ? A[0].length : 0;
  const C = zeros(r, c);
  for (let i = 0; i < r; i++) {
    for (let j = 0; j < c; j++) C[i][j] = scaleA * A[i][j] + scaleB * B[i][j];
  }
  return C;
}

// Exact cyclic Jacobi symmetric eigensolver returning sorted ascending { values, vectors }.
// Each vectors[k] is a normalized Float64Array eigenvector for values[k].
export function jacobiEigen(symMatrix, maxIter = 80, tol = 1e-10) {
  const n = symMatrix.length;
  if (n === 0) return { values: new Float64Array(0), vectors: [] };
  const A = zeros(n, n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) A[i][j] = 0.5 * (symMatrix[i][j] + symMatrix[j][i]);
  }
  const V = eye(n);

  for (let sweep = 0; sweep < maxIter; sweep++) {
    let maxOff = 0;
    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const val = Math.abs(A[p][q]);
        if (val > maxOff) maxOff = val;
      }
    }
    if (maxOff <= tol) break;

    for (let p = 0; p < n - 1; p++) {
      for (let q = p + 1; q < n; q++) {
        const apq = A[p][q];
        if (Math.abs(apq) <= tol * 0.1) continue;
        const app = A[p][p];
        const aqq = A[q][q];
        const tau = (aqq - app) / (2 * apq);
        const t = tau >= 0
          ? 1 / (tau + Math.sqrt(1 + tau * tau))
          : -1 / (-tau + Math.sqrt(1 + tau * tau));
        const c = 1 / Math.sqrt(1 + t * t);
        const s = t * c;

        A[p][p] = app - t * apq;
        A[q][q] = aqq + t * apq;
        A[p][q] = 0;
        A[q][p] = 0;

        for (let k = 0; k < n; k++) {
          if (k === p || k === q) continue;
          const akp = A[k][p];
          const akq = A[k][q];
          A[k][p] = c * akp - s * akq;
          A[p][k] = A[k][p];
          A[k][q] = s * akp + c * akq;
          A[q][k] = A[k][q];
        }
        for (let k = 0; k < n; k++) {
          const vkp = V[k][p];
          const vkq = V[k][q];
          V[k][p] = c * vkp - s * vkq;
          V[k][q] = s * vkp + c * vkq;
        }
      }
    }
  }

  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => A[a][a] - A[b][b]);
  const values = new Float64Array(n);
  const vectors = new Array(n);
  for (let k = 0; k < n; k++) {
    const idx = order[k];
    values[k] = A[idx][idx];
    const col = new Float64Array(n);
    let len = 0;
    for (let i = 0; i < n; i++) {
      col[i] = V[i][idx];
      len += col[i] * col[i];
    }
    len = Math.sqrt(len) || 1;
    for (let i = 0; i < n; i++) col[i] /= len;
    vectors[k] = col;
  }
  return { values, vectors };
}

// Gaussian elimination with partial pivoting and tiny Tikhonov fallback if near-singular.
export function solveLinearSystem(A, b) {
  const n = A.length;
  const runSolve = (reg) => {
    const M = new Array(n);
    const rhs = Float64Array.from(b);
    for (let i = 0; i < n; i++) {
      M[i] = Float64Array.from(A[i]);
      if (reg > 0) M[i][i] += reg;
    }

    for (let col = 0; col < n; col++) {
      let pivot = col;
      let maxVal = Math.abs(M[col][col]);
      for (let row = col + 1; row < n; row++) {
        const av = Math.abs(M[row][col]);
        if (av > maxVal) {
          maxVal = av;
          pivot = row;
        }
      }
      if (maxVal < 1e-12) return null;
      if (pivot !== col) {
        const tmpRow = M[col]; M[col] = M[pivot]; M[pivot] = tmpRow;
        const tmpB = rhs[col]; rhs[col] = rhs[pivot]; rhs[pivot] = tmpB;
      }
      const diag = M[col][col];
      for (let row = col + 1; row < n; row++) {
        const factor = M[row][col] / diag;
        if (factor === 0) continue;
        M[row][col] = 0;
        const mr = M[row];
        const mc = M[col];
        for (let j = col + 1; j < n; j++) mr[j] -= factor * mc[j];
        rhs[row] -= factor * rhs[col];
      }
    }

    const x = new Float64Array(n);
    for (let i = n - 1; i >= 0; i--) {
      let sum = rhs[i];
      const mi = M[i];
      for (let j = i + 1; j < n; j++) sum -= mi[j] * x[j];
      x[i] = sum / mi[i];
    }
    return x;
  };

  return runSolve(0) || runSolve(1e-9) || runSolve(1e-6) || new Float64Array(n);
}

// Solves (i * omega * I - A) z = b in real 2n x 2n block arithmetic.
export function solveComplexResolvent(A, omega, b) {
  const n = A.length;
  const M = zeros(2 * n, 2 * n);
  const rhs = new Float64Array(2 * n);
  for (let i = 0; i < n; i++) {
    rhs[i] = b[i];
    for (let j = 0; j < n; j++) {
      const val = -A[i][j];
      M[i][j] = val;
      M[i + n][j + n] = val;
    }
    M[i][i + n] = -omega;
    M[i + n][i] = omega;
  }
  const sol = solveLinearSystem(M, rhs);
  return {
    real: sol.subarray(0, n),
    imag: sol.subarray(n, 2 * n),
  };
}

// Solves (i * omega * I - A) z_k = b_k for multiple RHS vectors using one 2n x 2n elimination.
export function solveComplexResolventMulti(A, omega, rhsList) {
  const n = A.length;
  const N = 2 * n;
  const m = rhsList.length;
  const runSolve = (reg) => {
    const aug = new Array(N);
    for (let i = 0; i < N; i++) {
      const row = new Float64Array(N + m);
      aug[i] = row;
    }
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        const val = -A[i][j];
        aug[i][j] = val;
        aug[i + n][j + n] = val;
      }
      aug[i][i] += reg;
      aug[i + n][i + n] += reg;
      aug[i][i + n] = -omega;
      aug[i + n][i] = omega;
      for (let k = 0; k < m; k++) aug[i][N + k] = rhsList[k][i];
    }

    for (let col = 0; col < N; col++) {
      let pivotRow = col;
      let maxAbs = Math.abs(aug[col][col]);
      for (let r = col + 1; r < N; r++) {
        const val = Math.abs(aug[r][col]);
        if (val > maxAbs) { maxAbs = val; pivotRow = r; }
      }
      if (maxAbs < 1e-13) return null;
      if (pivotRow !== col) {
        const tmp = aug[col];
        aug[col] = aug[pivotRow];
        aug[pivotRow] = tmp;
      }
      const pRow = aug[col];
      const pivot = pRow[col];
      for (let r = col + 1; r < N; r++) {
        const rRow = aug[r];
        const factor = rRow[col] / pivot;
        if (factor === 0) continue;
        rRow[col] = 0;
        for (let c = col + 1; c < N + m; c++) rRow[c] -= factor * pRow[c];
      }
    }

    const sols = Array.from({ length: m }, () => new Float64Array(N));
    for (let r = N - 1; r >= 0; r--) {
      const rRow = aug[r];
      const diag = rRow[r];
      for (let k = 0; k < m; k++) {
        let sum = rRow[N + k];
        const x = sols[k];
        for (let c = r + 1; c < N; c++) sum -= rRow[c] * x[c];
        x[r] = sum / diag;
      }
    }
    return sols.map((sol) => ({ real: sol.subarray(0, n), imag: sol.subarray(n, N) }));
  };

  return runSolve(0) || runSolve(1e-9) || runSolve(1e-6)
    || rhsList.map(() => ({ real: new Float64Array(n), imag: new Float64Array(n) }));
}

// Henrici/Trefethen non-normality index: ||AA^T - A^T A||_F / (||A||_F^2 + 1e-12)
export function nonNormalityIndex(A) {
  const At = transpose(A);
  const AAt = matMul(A, At);
  const AtA = matMul(At, A);
  const comm = addMatrices(AAt, AtA, 1, -1);
  const fnA = frobeniusNorm(A);
  return frobeniusNorm(comm) / (fnA * fnA + 1e-12);
}

// Power-iteration estimate of spectral radius / dominant singular value for fast checks.
export function spectralRadiusSym(symMatrix) {
  const { values } = jacobiEigen(symMatrix, 50, 1e-8);
  let m = 0;
  for (let i = 0; i < values.length; i++) {
    const a = Math.abs(values[i]);
    if (a > m) m = a;
  }
  return m;
}

// Singular values (ascending) via symmetric eigendecomposition of A^T A.
export function singularValues(A) {
  const m = A.length;
  if (m === 0) return new Float64Array(0);
  const n = A[0].length;
  const G = matMul(transpose(A), A);
  const { values } = jacobiEigen(G, 45, 1e-8);
  const sv = new Float64Array(n);
  for (let i = 0; i < n; i++) sv[i] = Math.sqrt(Math.max(0, values[i]));
  return sv;
}

export function matrix2Norm(A) {
  const sv = singularValues(A);
  return sv.length ? sv[sv.length - 1] : 0;
}

// Full matrix inverse via partial-pivoted Gaussian elimination (with Tikhonov fallback).
export function invertMatrix(A) {
  const n = A.length;
  const inv = zeros(n, n);
  const e = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    e[j] = 1;
    const col = solveLinearSystem(A, e);
    for (let i = 0; i < n; i++) inv[i][j] = col[i];
    e[j] = 0;
  }
  return inv;
}

// Scaling-and-squaring matrix exponential using the exact degree-(6,6) Padé approximant.
export function matExp(A, t = 1) {
  const n = A.length;
  if (n === 0) return [];
  const M = zeros(n, n);
  let infNorm = 0;
  for (let i = 0; i < n; i++) {
    let rowSum = 0;
    for (let j = 0; j < n; j++) {
      const val = A[i][j] * t;
      M[i][j] = val;
      rowSum += Math.abs(val);
    }
    if (rowSum > infNorm) infNorm = rowSum;
  }
  if (infNorm < 1e-15) return eye(n);

  const s = Math.min(30, Math.max(0, Math.ceil(Math.log2(infNorm / 0.5))));
  const scale = Math.pow(2, -s);
  const M0 = zeros(n, n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) M0[i][j] = M[i][j] * scale;
  }

  const c0 = 1;
  const c1 = 0.5;
  const c2 = 5 / 44;
  const c3 = 1 / 66;
  const c4 = 1 / 792;
  const c5 = 1 / 15840;
  const c6 = 1 / 665280;

  const M2 = matMul(M0, M0);
  const M4 = matMul(M2, M2);
  const M6 = matMul(M4, M2);

  const V = zeros(n, n);
  const W = zeros(n, n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const d = i === j ? 1 : 0;
      V[i][j] = c0 * d + c2 * M2[i][j] + c4 * M4[i][j] + c6 * M6[i][j];
      W[i][j] = c1 * d + c3 * M2[i][j] + c5 * M4[i][j];
    }
  }
  const U = matMul(M0, W);
  const L = addMatrices(V, U, 1, -1);
  const Rhs = addMatrices(V, U, 1, 1);

  // Solve L * R = Rhs column by column
  const R = zeros(n, n);
  const colB = new Float64Array(n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) colB[i] = Rhs[i][j];
    const x = solveLinearSystem(L, colB);
    for (let i = 0; i < n; i++) R[i][j] = x[i];
  }

  let out = R;
  for (let k = 0; k < s; k++) out = matMul(out, out);
  return out;
}

// General real matrix eigenvalues { re, im }[] via Householder Hessenberg + Francis double-shift QR.
export function realEigenvalues(A) {
  const n = A.length;
  if (n === 0) return [];
  if (n === 1) return [{ re: A[0][0], im: 0 }];

  const H = cloneMatrix(A);

  // Step 1: Orthogonal Householder reduction to upper Hessenberg form
  for (let k = 0; k < n - 2; k++) {
    let normX = 0;
    for (let i = k + 1; i < n; i++) normX += H[i][k] * H[i][k];
    normX = Math.sqrt(normX);
    if (normX < 1e-15) continue;

    const sign = H[k + 1][k] >= 0 ? 1 : -1;
    const len = n - (k + 1);
    const v = new Float64Array(len);
    for (let i = 0; i < len; i++) v[i] = H[k + 1 + i][k];
    v[0] += sign * normX;
    let vNorm2 = 0;
    for (let i = 0; i < len; i++) vNorm2 += v[i] * v[i];
    if (vNorm2 < 1e-30) continue;
    const beta = 2 / vNorm2;

    // Left update: H[k+1:n, k:n] -= beta * v * (v^T * H[k+1:n, k:n])
    for (let j = k; j < n; j++) {
      let s = 0;
      for (let i = 0; i < len; i++) s += v[i] * H[k + 1 + i][j];
      s *= beta;
      for (let i = 0; i < len; i++) H[k + 1 + i][j] -= s * v[i];
    }
    // Right update: H[0:n, k+1:n] -= beta * (H[0:n, k+1:n] * v) * v^T
    for (let i = 0; i < n; i++) {
      let s = 0;
      for (let j = 0; j < len; j++) s += H[i][k + 1 + j] * v[j];
      s *= beta;
      for (let j = 0; j < len; j++) H[i][k + 1 + j] -= s * v[j];
    }
    H[k + 1][k] = -sign * normX;
    for (let i = k + 2; i < n; i++) H[i][k] = 0;
  }

  // Step 2: Implicit double-shift Francis QR iteration (EISPACK hqr style)
  const eigs = [];
  const maxTotalIter = 45 * n;
  let totalIter = 0;
  let blockIter = 0;
  let nn = n - 1;
  let tShift = 0;

  while (nn >= 0 && totalIter < maxTotalIter) {
    // Search for single small sub-diagonal element
    let l = nn;
    while (l > 0) {
      const s = Math.abs(H[l - 1][l - 1]) + Math.abs(H[l][l]) + 1e-12;
      if (Math.abs(H[l][l - 1]) <= 1e-11 * s) {
        H[l][l - 1] = 0;
        break;
      }
      l--;
    }

    if (l === nn) {
      // One real eigenvalue converged
      eigs.push({ re: H[nn][nn] + tShift, im: 0 });
      nn--;
      blockIter = 0;
      continue;
    }

    if (l === nn - 1) {
      // 2x2 block converged -> extract real pair or complex conjugate pair
      const a11 = H[nn - 1][nn - 1];
      const a12 = H[nn - 1][nn];
      const a21 = H[nn][nn - 1];
      const a22 = H[nn][nn];
      const p = 0.5 * (a22 - a11);
      const q = p * p + a12 * a21;
      const mid = 0.5 * (a11 + a22) + tShift;
      if (q >= 0) {
        const sq = Math.sqrt(q);
        eigs.push({ re: mid + sq, im: 0 }, { re: mid - sq, im: 0 });
      } else {
        const sq = Math.sqrt(-q);
        eigs.push({ re: mid, im: sq }, { re: mid, im: -sq });
      }
      nn -= 2;
      blockIter = 0;
      continue;
    }

    // Form shift from trailing 2x2 submatrix (with exceptional shift if stalled)
    let x = H[nn][nn];
    let y = H[nn - 1][nn - 1];
    let w = H[nn][nn - 1] * H[nn - 1][nn];
    if (blockIter > 0 && blockIter % 15 === 0) {
      tShift += x;
      for (let i = 0; i <= nn; i++) H[i][i] -= x;
      const s = Math.abs(H[nn][nn - 1]) + Math.abs(H[nn - 1][nn - 2]);
      x = 0.75 * s;
      y = 0.75 * s;
      w = -0.4375 * s * s;
    }

    blockIter++;
    totalIter++;

    // Look for two consecutive small sub-diagonal elements
    let m = nn - 2;
    let p = 0, q = 0, r = 0;
    for (; m >= l; m--) {
      const z = H[m][m];
      r = x - z;
      const s = y - z;
      p = (r * s - w) / (H[m + 1][m] || 1e-30) + H[m][m + 1];
      q = H[m + 1][m + 1] - z - r - s;
      r = H[m + 2][m + 1];
      const sc = Math.abs(p) + Math.abs(q) + Math.abs(r) || 1;
      p /= sc; q /= sc; r /= sc;
      if (m === l) break;
      const lhs = Math.abs(H[m][m - 1]) * (Math.abs(q) + Math.abs(r));
      const rhs = Math.abs(p) * (Math.abs(H[m - 1][m - 1]) + Math.abs(z) + Math.abs(H[m + 1][m + 1]));
      if (lhs <= 1e-12 * rhs) break;
    }

    for (let i = m + 2; i <= nn; i++) {
      H[i][i - 2] = 0;
      if (i !== m + 2) H[i][i - 3] = 0;
    }

    // Double QR step on rows l..nn and columns m..nn
    for (let k = m; k <= nn - 1; k++) {
      const notLast = k !== nn - 1;
      if (k !== m) {
        p = H[k][k - 1];
        q = H[k + 1][k - 1];
        r = notLast ? H[k + 2][k - 1] : 0;
        const mag = Math.abs(p) + Math.abs(q) + Math.abs(r);
        if (mag === 0) continue;
        p /= mag; q /= mag; r /= mag;
        x = mag;
      } else {
        x = 1;
      }
      let s = Math.sqrt(p * p + q * q + r * r);
      if (p < 0) s = -s;
      if (Math.abs(s) < 1e-30) continue;

      if (k === m) {
        if (l !== m) H[k][k - 1] = -H[k][k - 1];
      } else {
        H[k][k - 1] = -s * x;
      }
      p += s;
      const x1 = p / s;
      const y1 = q / s;
      const z1 = r / s;
      q /= p;
      r /= p;

      // Row modification
      for (let j = k; j < n; j++) {
        let u = H[k][j] + q * H[k + 1][j];
        if (notLast) {
          u += r * H[k + 2][j];
          H[k + 2][j] -= u * z1;
        }
        H[k + 1][j] -= u * y1;
        H[k][j] -= u * x1;
      }
      // Column modification
      const mMin = Math.min(nn, k + 3);
      for (let i = 0; i <= mMin; i++) {
        let u = x1 * H[i][k] + y1 * H[i][k + 1];
        if (notLast) {
          u += z1 * H[i][k + 2];
          H[i][k + 2] -= u * r;
        }
        H[i][k + 1] -= u * q;
        H[i][k] -= u;
      }
    }
  }

  // Fallback for any unconverged residual diagonal entry (guarantees n entries returned)
  for (let i = 0; i <= nn; i++) {
    eigs.push({ re: H[i][i] + tShift, im: 0 });
  }

  eigs.sort((a, b) => (b.re - a.re) || (b.im - a.im));
  return eigs;
}

// Exact spectral 2-norm ||(z I - A)^(-1)||_2 = 1 / sigma_min(z I - A) via real symmetric 2n x 2n block.
export function complexResolventNorm2(A, zRe, zIm) {
  const n = A.length;
  const R = zeros(n, n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) R[i][j] = (i === j ? zRe : 0) - A[i][j];
  }
  const Rt = transpose(R);
  const U = matMul(Rt, R);
  const y2 = zIm * zIm;
  for (let i = 0; i < n; i++) U[i][i] += y2;

  const S = zeros(2 * n, 2 * n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < n; j++) {
      const vij = zIm * (A[j][i] - A[i][j]); // y * (A^T - A)
      S[i][j] = U[i][j];
      S[i + n][j + n] = U[i][j];
      S[i][j + n] = -vij;
      S[i + n][j] = vij;
    }
  }
  const { values } = jacobiEigen(S, 45, 1e-8);
  const sigMin = Math.sqrt(Math.max(0, values[0] || 0));
  return 1 / Math.max(1e-8, sigMin);
}

