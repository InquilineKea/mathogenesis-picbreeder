# Mathogenesis Picbreeder

Interactive evolutionary operator studio and quality-diversity (QD) workbench for exploring coupled dynamical systems over simplicial complexes, SO(2) cellular sheaves, non-normal pseudospectra, open Petri nets, and higher-order Gaussian synergy metrics.

Built to complement the research notes on [thealexkchen.github.io](https://thealexkchen.github.io/):

- **On-site workbench:** https://thealexkchen.github.io/mathogenesis-picbreeder/
- **Standalone GitHub Pages:** https://inquilinekea.github.io/mathogenesis-picbreeder/
- **Cloud Run live deployment:** https://mathogenesis-picbreeder.cloud.run/

## What Is Exact vs. Approximate / Visual

Every component is labeled transparently inside the app (`Search Benchmark & Scope` tab and dual equation rows in `Deep Microscope`):

### Exact finite-dimensional computations
- **Simplicial chain complex & Hodge–Helmholtz decomposition** (`public/js/substrates.js`): boundary matrices satisfy `B₁ B₂ = 0`, Euler characteristic matches Betti numbers (`V - E + F = β₀ - β₁ + β₂`), and the Bianconi Dirac operator satisfies `D² = diag(L₀, L₁, L₂)`. Six substrates are included (`connectome`, `kagome`, `catalytic_bridges`, `spin_ice`, `morphogenetic_sheet`, and `byssus_multiplex`).
- **2-complex Forman–Ricci curvature & Sinkhorn–Knopp entropic OT**: exact combinatorial edge curvature `κ_F(e)` and 60-iteration doubly-stochastic transport plan `P_ε`.
- **Ghrist SO(2) cellular sheaf Laplacian `L_F`**: `λ_min(L_F)` detects cycle twist obstruction for global sections (`H⁰`).
- **Non-normal linear algebra & operator trees** (`public/js/linalg.js`, `public/js/signals_neuro.js`): Householder Hessenberg + Francis double-shift QR (`realEigenvalues`), degree-(6,6) Padé scaling-and-squaring (`matExp`), `2n × 2n` real block resolvent norm `||(zI - A)⁻¹||₂`, Hurwitz stability enforcement (`max Re(λ) ≤ -0.18`), weak-tie selectivity `S(ω)`, and transient growth `||e^{At}||₂` compared against the equal-spectrum normal baseline `e^{αt}`.
- **Typed matrix `operatorProgram` evolution** (`public/js/genome.js`): evolvable trees combining `L0_heat`, `sheaf_lap`, `ricci_flow`, `sinkhorn_ot`, `weak_tie_shear`, `dirac_hor` (nonzero coface-weighted `-B₁ W(f_e) B₁ᵀ`), and `resolvent_filter` via `seq`, `commutator`, stability-clamped `resolvent_fb`, `jordan_sym`, and `convex_blend`.
- **Gaussian O-information & Pearl causal interventions**: exact `Ω = -ln|Σ| + ½ Σ ln Σᵢᵢ - ½ Σ ln (Σ⁻¹)ᵢᵢ` and exact linear mutilated steady-state `do(xᵢ = 1)` vs observational conditioning `𝔼[x | xᵢ = 1]`.
- **Open Petri nets & cospan composition** (`public/js/petri.js`): structural siphon/trap/confusion motif detection and cospan gluing.
- **Equal-budget QD search benchmark** (`public/js/benchmark.js`): seeded comparison of `random_viable`, `greedy_scalar`, `novelty_knn`, and `polychromic_qd` with minimal-criterion viability gating (`MCC`) and empirical evolvability probing `E_ε(O)`.

### Schematic, inspired-by, or approximate
- **Spatial readout CPPN DAG** (`applyOperatorFn` in `public/js/genome.js`): hand-crafted visual pattern primitives labeled *inspired by* the named concepts, coupled smoothly to the real node/edge simulation via precomputed Gaussian interpolation and damped edge-tangent advection.
- **Kosko stochastic resonance curve**: analytic Kramers-rate approximation using a per-genome barrier parameter (`koskoBarrier`).
- **Linearized steady-state `do(xᵢ = 1)`**: assumes fixed linear dynamics `A_eff` and structural covariance rather than nonlinear biological dynamics.

## Running Locally & Verification

Requires Node.js 22+ (zero external runtime dependencies).

```bash
npm start
# Serves http://localhost:8080

npm test
# Runs 17 unit/integration tests (chain complex, Hodge orthogonality, Dirac^2,
# sheaf obstruction, Petri nets, non-normal calculus, Forman-Ricci/Sinkhorn,
# O-information/Pearl do(x), descriptor SD > 0.03 across 100 bred children,
# independent curl/harmonic, spatial smoothness, storage, equal-budget benchmark)

node tests/heredity.mjs
# Fixed-seed 8-generation x 24-child heredity check (target ratio in [0.20, 0.70])

npm run build:standalone
# Builds single-file dist/mathogenesis-picbreeder.standalone.html
```
