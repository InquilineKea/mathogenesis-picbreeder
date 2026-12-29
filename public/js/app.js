// Mathogenesis Picbreeder — Studio Controller wiring Breeder, Microscope, QD Atlas, Lineage & Permalinks.

import { mulberry32, encodeGenomeHash, decodeGenomeHash, clamp } from './prng.js';
import { SUBSTRATES, SUBSTRATE_MAP, buildSimplicialOperators, hodgeDecomposition } from './substrates.js';
import {
  OPERATOR_LIBRARY, OPERATOR_MAP, COMPOSITION_LAWS,
  cloneGenome, formatSymbolicLaw, formatIntegratedDynamicsLaw, formatSpatialReadoutLaw,
  createFoundingPopulation, breedParents, encapsulateMacro,
} from './genome.js';
import {
  DESCRIPTOR_DEFS, SteppingStoneArchive, computeParetoFront,
  STORAGE_KEY, serializeStudioPayload, parseStudioPayload,
} from './archive.js';
import {
  createSimInstance, stepSimInstance, renderFieldCanvas, hitTestHeroNode,
  injectBridgeImpulse, toggleDrainRescueSiphon, runCausalDoComparison,
  renderHodgePanelSVG, renderSignalsPanelSVG, renderPetriCospanSVG, renderBassettNeuroSVG,
} from './renderer.js';
import { estimateEvolvability, runEqualBudgetBenchmark } from './benchmark.js';
import { AuroraAudioEngine } from './audio.js';
import { analyzePetriStructure } from './petri.js';

const JANUSIAN_PRESETS = {
  curl_vs_gain: ['hodgeCurlShare', 'pseudospectralGain'],
  bridge_vs_sheaf: ['catalyticBridgeFlow', 'sheafFrustration'],
  synergy_vs_modal: ['polychromicEntropy', 'bassettModalSpread'],
  kosko_vs_slope: ['koskoResonanceSNR', 'aperiodicSlope'],
};

const studioState = {
  rng: mulberry32(20261226),
  generation: 0,
  playing: true,
  isLight: false,
  activeTab: 'breeder',
  macroRegistry: new Map(),
  archive: new SteppingStoneArchive(),
  population: [],     // array of 12 SimInstances
  selectedIds: [],    // ordered list of parent genome IDs (P1, P2, ...)
  focusedSim: null,   // SimInstance shown in Deep Microscope
  qdAxisX: 'hodgeCurlShare',
  qdAxisY: 'pseudospectralGain',
  qdSelectedEntryId: null,
  lastBenchElites: [],
  lastBestMutant: null,
  audio: new AuroraAudioEngine(),
  sonifyTargetId: null,
  rafId: 0,
  lastFrameMs: 0,
  diagTick: 0,
};

function el(id) {
  return document.getElementById(id);
}

let toastTimer = 0;
function showToast(msg) {
  const t = el('toast-banner');
  if (!t) return;
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.add('hidden'), 3200);
}

let saveTimer = 0;
let storageWarned = false;
function saveStudioState() {
  clearTimeout(saveTimer);
  saveTimer = 0;
  const baseArgs = {
    generation: studioState.generation,
    macroRegistry: studioState.macroRegistry,
    archive: studioState.archive,
    populationIds: studioState.population.map((s) => s.genome.id),
    focusedId: studioState.focusedSim?.genome?.id || null,
  };
  try {
    localStorage.setItem(STORAGE_KEY, serializeStudioPayload({ ...baseArgs, compact: false }));
    storageWarned = false;
  } catch {
    try {
      localStorage.setItem(STORAGE_KEY, serializeStudioPayload({ ...baseArgs, compact: true }));
      if (!storageWarned) {
        storageWarned = true;
        showToast('Local storage nearly full — saved active & bookmarked specimens only.');
      }
    } catch {
      if (!storageWarned) {
        storageWarned = true;
        showToast('Local storage full or unavailable — progress kept in memory for this session.');
      }
    }
  }
}

function scheduleSave(delayMs = 250) {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveStudioState, delayMs);
}

function updateHeaderBadges() {
  el('badge-generation').textContent = `Gen ${studioState.generation}`;
  el('badge-operators').textContent = `${OPERATOR_LIBRARY.length + studioState.macroRegistry.size} ops`;
  el('badge-archive-count').textContent = `${studioState.archive.entries.size} stones`;
}

function loadPopulation(genomes, { save = true, prebuiltMap = null } = {}) {
  studioState.population = genomes.map((g) => {
    const existing = studioState.archive.getEntry(g.id);
    const sim = prebuiltMap?.get(g.id) || createSimInstance(g, studioState.macroRegistry);
    studioState.archive.record(
      g,
      sim.descriptors,
      existing ? existing.bookmarked : g.generation === 0,
      g.notes
    );
    return sim;
  });
  studioState.selectedIds = [];
  if (studioState.population.length > 0 && !studioState.focusedSim) {
    studioState.focusedSim = studioState.population[0];
  }
  renderBreederGrid();
  renderParentDock();
  updateHeaderBadges();
  if (studioState.activeTab === 'qd-atlas') renderQDAtlas();
  if (studioState.activeTab === 'lineage') renderLineageTree();
  if (save) saveStudioState();
}

function renderParentDock() {
  const dock = el('parent-dock');
  if (!dock) return;
  if (studioState.selectedIds.length === 0) {
    dock.innerHTML = '<span class="dock-empty">Click 1–4 specimens below to select parents</span>';
    return;
  }
  dock.innerHTML = studioState.selectedIds.map((id, i) => {
    const sim = studioState.population.find((s) => s.genome.id === id);
    const entry = studioState.archive.getEntry(id);
    const label = sim ? sim.genome.name : (entry ? entry.name : id);
    return `<span class="parent-pill">P${i + 1}: ${label.slice(0, 18)} <button type="button" data-remove-parent="${id}" aria-label="Remove parent P${i + 1}">×</button></span>`;
  }).join('');

  dock.querySelectorAll('[data-remove-parent]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-remove-parent');
      studioState.selectedIds = studioState.selectedIds.filter((x) => x !== id);
      renderParentDock();
      syncCardSelectionUI();
    });
  });
}

function syncCardSelectionUI() {
  document.querySelectorAll('.specimen-card').forEach((card) => {
    const id = card.getAttribute('data-id');
    const idx = studioState.selectedIds.indexOf(id);
    card.classList.toggle('selected', idx >= 0);
    const tag = card.querySelector('.select-tag');
    if (tag) {
      if (idx >= 0) {
        tag.textContent = `P${idx + 1}`;
        tag.classList.remove('hidden');
      } else {
        tag.classList.add('hidden');
      }
    }
  });
}

function renderDescriptorChips(sim) {
  const strip = el('micro-descriptor-strip');
  if (!strip || !sim) return;
  strip.innerHTML = DESCRIPTOR_DEFS.map((d) =>
    `<span class="desc-chip">${d.short}<span>${(sim.descriptors[d.id] ?? 0).toFixed(2)}</span></span>`
  ).join('');
}

function updateCardMetricsInDOM(sim) {
  if (!sim) return;
  for (const p of studioState.population) {
    const card = document.querySelector(`.specimen-card[data-id="${p.genome.id}"]`);
    if (!card) continue;
    const entry = studioState.archive.getEntry(p.genome.id);
    const nov = entry ? entry.noveltyScore : 0.5;
    if (p.genome.id === sim.genome.id) {
      const vals = {
        curl: { text: `${(sim.hodge.fractions.curl * 100).toFixed(0)}%`, pct: sim.hodge.fractions.curl * 100 },
        harm: { text: `${(sim.hodge.fractions.harm * 100).toFixed(0)}%`, pct: sim.hodge.fractions.harm * 100 },
        pseudo: { text: sim.descriptors.pseudospectralGain.toFixed(2), pct: sim.descriptors.pseudospectralGain * 100 },
        spread: { text: sim.descriptors.bassettModalSpread.toFixed(2), pct: sim.descriptors.bassettModalSpread * 100 },
        novel: { text: nov.toFixed(2), pct: nov * 100 },
      };
      for (const [k, info] of Object.entries(vals)) {
        const cell = card.querySelector(`.metric-cell[data-metric="${k}"]`);
        if (!cell) continue;
        const valEl = cell.querySelector('.metric-val');
        const fillEl = cell.querySelector('.mini-bar-fill');
        if (valEl) valEl.textContent = info.text;
        if (fillEl) fillEl.style.width = `${clamp(info.pct, 0, 100).toFixed(0)}%`;
      }
    } else {
      const novCell = card.querySelector('.metric-cell[data-metric="novel"]');
      if (novCell) {
        const valEl = novCell.querySelector('.metric-val');
        const fillEl = novCell.querySelector('.mini-bar-fill');
        if (valEl) valEl.textContent = nov.toFixed(2);
        if (fillEl) fillEl.style.width = `${clamp(nov * 100, 0, 100).toFixed(0)}%`;
      }
    }
  }
}

function renderBreederGrid() {
  const grid = el('breeder-grid');
  if (!grid) return;
  grid.innerHTML = '';

  for (const sim of studioState.population) {
    const g = sim.genome;
    const sub = SUBSTRATE_MAP[g.substrateId] || SUBSTRATES[0];
    const entry = studioState.archive.getEntry(g.id);
    const nov = entry ? entry.noveltyScore : 0.5;
    const curl = clamp(sim.hodge.fractions.curl ?? 0, 0, 1);
    const harm = clamp(sim.hodge.fractions.harm ?? 0, 0, 1);
    const nonNorm = sim.descriptors.pseudospectralGain;
    const spread = sim.descriptors.bassettModalSpread;
    const lawShort = g.compositionLaw === 'founder'
      ? 'Founder'
      : g.compositionLaw.replace(/^mut:/, 'Δ ');

    const card = document.createElement('article');
    card.className = 'specimen-card';
    card.setAttribute('data-id', g.id);
    if (studioState.selectedIds.includes(g.id)) card.classList.add('selected');

    card.innerHTML = `
      <div class="card-head">
        <div class="card-title-block">
          <h2 class="card-title" title="${g.name}">${g.name}</h2>
          <p class="card-sub">Gen ${g.generation} · ${sub.shortName} · ${lawShort}</p>
        </div>
        <div class="card-badges">
          <span class="select-tag ${studioState.selectedIds.includes(g.id) ? '' : 'hidden'}">P${studioState.selectedIds.indexOf(g.id) + 1}</span>
        </div>
      </div>
      <div class="card-canvas-wrap">
        <canvas width="288" height="216" data-canvas-id="${g.id}"></canvas>
      </div>
      <div class="card-metrics">
        <div class="metric-cell" data-metric="curl">
          <span class="metric-label">Curl</span>
          <span class="metric-val">${(curl * 100).toFixed(0)}%</span>
          <div class="mini-bar"><div class="mini-bar-fill" style="width:${(curl * 100).toFixed(0)}%"></div></div>
        </div>
        <div class="metric-cell" data-metric="harm">
          <span class="metric-label">Harm</span>
          <span class="metric-val">${(harm * 100).toFixed(0)}%</span>
          <div class="mini-bar"><div class="mini-bar-fill slate" style="width:${(harm * 100).toFixed(0)}%"></div></div>
        </div>
        <div class="metric-cell" data-metric="pseudo">
          <span class="metric-label">Pseudo</span>
          <span class="metric-val">${nonNorm.toFixed(2)}</span>
          <div class="mini-bar"><div class="mini-bar-fill amber" style="width:${(nonNorm * 100).toFixed(0)}%"></div></div>
        </div>
        <div class="metric-cell" data-metric="spread">
          <span class="metric-label">Spread</span>
          <span class="metric-val">${spread.toFixed(2)}</span>
          <div class="mini-bar"><div class="mini-bar-fill" style="width:${(spread * 100).toFixed(0)}%"></div></div>
        </div>
        <div class="metric-cell" data-metric="novel">
          <span class="metric-label">Nov ρ</span>
          <span class="metric-val">${nov.toFixed(2)}</span>
          <div class="mini-bar"><div class="mini-bar-fill coral" style="width:${(nov * 100).toFixed(0)}%"></div></div>
        </div>
      </div>
      <div class="card-actions">
        <div class="card-actions-left">
          <button type="button" class="btn btn-teal" data-action="inspect" title="Open in Deep Mathematical Microscope">Inspect</button>
          <button type="button" class="btn btn-ghost" data-action="bookmark" title="Archive as Stepping Stone">${entry?.bookmarked ? '★ Saved' : '☆ Stone'}</button>
        </div>
        <button type="button" class="btn btn-ghost" data-action="sonify" title="Sonify Hodge eigenfrequencies">♪</button>
      </div>
    `;

    card.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (btn) {
        e.stopPropagation();
        const act = btn.getAttribute('data-action');
        if (act === 'inspect') {
          openMicroscope(sim);
        } else if (act === 'bookmark') {
          studioState.archive.record(g, sim.descriptors, true, g.notes);
          btn.textContent = '★ Saved';
          updateHeaderBadges();
          saveStudioState();
          showToast(`Archived stepping stone: ${g.name}`);
        } else if (act === 'sonify') {
          toggleSonify(sim);
        }
        return;
      }
      toggleParentSelection(g.id);
    });

    grid.appendChild(card);
    const cv = card.querySelector('canvas');
    if (cv) renderFieldCanvas(sim, cv, false, studioState.isLight);
  }
}

function toggleParentSelection(id) {
  const idx = studioState.selectedIds.indexOf(id);
  if (idx >= 0) {
    studioState.selectedIds.splice(idx, 1);
  } else {
    if (studioState.selectedIds.length >= 4) studioState.selectedIds.shift();
    studioState.selectedIds.push(id);
  }
  renderParentDock();
  syncCardSelectionUI();
}

function evolveNextGeneration(customParents = null) {
  const compLaw = el('select-composition').value;
  const policy = el('select-curiosity').value;
  const subForce = el('select-substrate-filter').value;

  let parentGenomes = [];
  if (customParents && customParents.length > 0) {
    parentGenomes = customParents;
  } else if (studioState.selectedIds.length > 0) {
    parentGenomes = studioState.selectedIds.map((id) => {
      const s = studioState.population.find((p) => p.genome.id === id);
      if (s) return s.genome;
      const e = studioState.archive.getEntry(id);
      return e ? e.genome : null;
    }).filter(Boolean);
  } else {
    // No explicit selection: pick 2 diverse active specimens automatically
    const p1 = studioState.population[Math.floor(studioState.rng() * studioState.population.length)];
    const p2 = studioState.population[Math.floor(studioState.rng() * studioState.population.length)];
    parentGenomes = [p1.genome, p2.genome];
  }

  const nextGen = [];
  for (let i = 0; i < 12; i++) {
    // For multi-parent selection, rotate pair order smoothly across clutch
    let chosen;
    if (parentGenomes.length === 1) {
      chosen = [parentGenomes[0]];
    } else {
      const a = parentGenomes[i % parentGenomes.length];
      const b = parentGenomes[(i + 1 + Math.floor(i / parentGenomes.length)) % parentGenomes.length];
      chosen = i === 0 ? parentGenomes.slice(0, 2) : (i % 5 === 0 ? [a] : [a, b]);
    }
    const child = breedParents(
      chosen,
      compLaw,
      policy,
      studioState.rng,
      studioState.macroRegistry,
      subForce
    );
    nextGen.push(child);
  }

  studioState.generation += 1;
  loadPopulation(nextGen);
  showToast(`Bred Generation ${studioState.generation} (${compLaw === 'auto' ? 'polychromic mix' : compLaw})`);
}

function toggleSonify(sim) {
  const btn = el('btn-sonify');
  if (studioState.audio.isRunning() && studioState.sonifyTargetId === sim.genome.id) {
    studioState.audio.stop();
    studioState.sonifyTargetId = null;
    btn.setAttribute('aria-pressed', 'false');
    btn.textContent = '♪ Audio';
    return;
  }
  const ok = studioState.audio.start(sim);
  if (ok) {
    studioState.sonifyTargetId = sim.genome.id;
    btn.setAttribute('aria-pressed', 'true');
    btn.textContent = '■ Mute';
    showToast(`Sonifying Hodge L₁ modes of ${sim.genome.name}`);
  } else {
    showToast('Audio unavailable in this browser context.');
  }
}

function switchTab(tabId) {
  studioState.activeTab = tabId;
  document.querySelectorAll('.tab-btn').forEach((b) => {
    const active = b.getAttribute('data-tab') === tabId;
    b.classList.toggle('active', active);
    b.setAttribute('aria-selected', active ? 'true' : 'false');
  });
  document.querySelectorAll('.tab-panel').forEach((p) => {
    p.classList.toggle('active', p.id === `tab-${tabId}`);
  });
  if (tabId === 'microscope') renderMicroscopeAll();
  if (tabId === 'qd-atlas') renderQDAtlas();
  if (tabId === 'lineage') renderLineageTree();
}

function openMicroscope(sim) {
  studioState.focusedSim = sim;
  el('exapt-delta-table')?.classList.add('hidden');
  el('causal-compare-box')?.classList.add('hidden');
  el('evolvability-box')?.classList.add('hidden');
  switchTab('microscope');
}

function renderMicroscopeAll() {
  const sim = studioState.focusedSim || studioState.population[0];
  if (!sim) return;
  studioState.focusedSim = sim;
  const g = sim.genome;
  const sub = sim.substrateOps.substrate;

  el('input-specimen-name').value = g.name;
  el('input-specimen-note').value = g.notes || '';
  el('micro-gen-badge').textContent = `Gen ${g.generation}`;
  el('micro-substrate-tag').textContent = sub.shortName;
  el('micro-betti-tag').textContent = `β₀=${sim.substrateOps.betti.beta0} · β₁=${sim.substrateOps.betti.beta1} · β₂=${sim.substrateOps.betti.beta2}`;
  el('micro-hodge-tag').textContent = `Curl ${(sim.hodge.fractions.curl * 100).toFixed(0)}% · Harm ${(sim.hodge.fractions.harm * 100).toFixed(0)}%`;
  el('micro-obstruction-tag').textContent = `H⁰ λ_min(L_ℱ)=${sim.substrateOps.sheaf.minEig.toFixed(3)}`;
  el('micro-symbolic-law').textContent = formatIntegratedDynamicsLaw(g);
  const ro = el('micro-readout-law');
  if (ro) ro.textContent = formatSpatialReadoutLaw(g);

  el('slider-kosko-noise').value = String(g.koskoNoise ?? 0.36);
  el('out-kosko-noise').value = Number(g.koskoNoise ?? 0.36).toFixed(2);
  el('slider-sheaf-twist').value = String(g.sheafTwist?.angle ?? 0.48);
  el('out-sheaf-twist').value = Number(g.sheafTwist?.angle ?? 0.48).toFixed(2);
  el('select-exapt-substrate').value = g.substrateId;

  const entry = studioState.archive.getEntry(g.id);
  el('btn-micro-bookmark').textContent = entry?.bookmarked ? '★ Saved Stone' : '★ Save Stone';

  renderDescriptorChips(sim);

  renderMicroscopeSVGs(sim);
  renderFieldCanvas(sim, el('micro-canvas'), true, studioState.isLight);
}

function renderMicroscopeSVGs(sim) {
  el('diag-hodge-meta').textContent = `Grad ${(sim.hodge.fractions.grad * 100).toFixed(0)}% · Curl ${(sim.hodge.fractions.curl * 100).toFixed(0)}% · Harm ${(sim.hodge.fractions.harm * 100).toFixed(0)}%`;
  el('svg-hodge-panel').innerHTML = renderHodgePanelSVG(sim);

  el('diag-signals-meta').textContent = `‖eᴬᵗ‖₂ ${(sim.signals.maxTransientRatio ?? 1).toFixed(2)}× · S_pk ${(sim.signals.peakSelectivity ?? 0).toFixed(2)}`;
  el('svg-signals-panel').innerHTML = renderSignalsPanelSVG(sim);

  el('diag-petri-meta').textContent = `${sim.genome.petriNet.places.length}P / ${sim.genome.petriNet.transitions.length}T · ${sim.petriAnalysis.isDeadlocked ? 'DEADLOCK' : 'LIVE'}`;
  const petriSvg = el('svg-petri-panel');
  petriSvg.innerHTML = renderPetriCospanSVG(sim);
  petriSvg.querySelectorAll('.petri-place-node').forEach((node) => {
    node.addEventListener('click', () => {
      const idx = Number(node.getAttribute('data-place-idx'));
      if (idx >= 0 && idx < sim.petriTokens.length) {
        sim.petriTokens[idx] = clamp(sim.petriTokens[idx] + 1, 0, 9);
        sim.tokenPulse = 0.9;
        sim.petriAnalysis = analyzePetriStructure(sim.genome.petriNet, sim.petriTokens);
        renderMicroscopeSVGs(sim);
        showToast(`Injected do(+1 token) into ${sim.genome.petriNet.places[idx].label}`);
      }
    });
  });

  const om = sim.neuro.oInfo?.omega ?? 0;
  el('diag-bassett-meta').textContent = `φ̄=${sim.neuro.meanModalCtrl.toFixed(2)} · Ω=${om.toFixed(2)}`;
  el('svg-bassett-panel').innerHTML = renderBassettNeuroSVG(sim);
}

function populateDescriptorSelects() {
  const sx = el('select-qd-x');
  const sy = el('select-qd-y');
  sx.innerHTML = DESCRIPTOR_DEFS.map((d) => `<option value="${d.id}">${d.label}</option>`).join('');
  sy.innerHTML = DESCRIPTOR_DEFS.map((d) => `<option value="${d.id}">${d.label}</option>`).join('');
  sx.value = studioState.qdAxisX;
  sy.value = studioState.qdAxisY;
}

function renderQDAtlas() {
  const map = studioState.archive.buildMAPElitesGrid(studioState.qdAxisX, studioState.qdAxisY, 8);
  const occupiedEntries = [];
  for (let iy = 0; iy < map.gridSize; iy++) {
    for (let ix = 0; ix < map.gridSize; ix++) {
      if (map.cells[iy][ix]) occupiedEntries.push(map.cells[iy][ix].entry);
    }
  }
  const paretoIds = computeParetoFront(occupiedEntries, studioState.qdAxisX, studioState.qdAxisY);
  const dx = DESCRIPTOR_DEFS.find((d) => d.id === studioState.qdAxisX);
  const dy = DESCRIPTOR_DEFS.find((d) => d.id === studioState.qdAxisY);
  el('qd-x-axis-title').textContent = `${dx?.label || studioState.qdAxisX} →`;
  el('qd-y-axis-title').textContent = `${dy?.label || studioState.qdAxisY} ↑`;
  el('qd-stat-coverage').textContent = `${map.coveragePct.toFixed(0)}% illuminated (${map.occupied}/64)`;
  el('qd-stat-novelty').textContent = `ρ = ${map.meanNovelty.toFixed(2)}`;
  const pBadge = el('qd-stat-pareto');
  if (pBadge) pBadge.textContent = `${paretoIds.size} ◆ Pareto`;
  el('qd-stat-macros').textContent = `${studioState.macroRegistry.size} macros`;

  const grid = el('qd-heatmap');
  grid.innerHTML = '';
  for (let iy = map.gridSize - 1; iy >= 0; iy--) {
    for (let ix = 0; ix < map.gridSize; ix++) {
      const cell = map.cells[iy][ix];
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qd-cell';
      btn.setAttribute('role', 'gridcell');
      if (cell) {
        btn.classList.add('occupied');
        const isPareto = paretoIds.has(cell.entry.id);
        if (isPareto) btn.classList.add('pareto-cell');
        const q = clamp(cell.score, 0, 1);
        const hue = 170 - q * 130;
        btn.style.background = `hsl(${hue.toFixed(0)}, 64%, ${studioState.isLight ? (46 - q * 8).toFixed(0) : (38 + q * 22).toFixed(0)}%)`;
        const pfx = isPareto ? '◆' : (cell.entry.bookmarked ? '★' : 'G');
        btn.textContent = `${pfx}${cell.entry.generation}`;
        btn.title = `${cell.entry.name} (ρ=${cell.entry.noveltyScore.toFixed(2)}${isPareto ? ', Pareto optimal' : ''})`;
        if (studioState.qdSelectedEntryId === cell.entry.id) btn.classList.add('active-cell');
        btn.addEventListener('click', () => {
          studioState.qdSelectedEntryId = cell.entry.id;
          renderQDCellDetail(cell.entry);
          renderQDAtlas();
        });
      } else {
        btn.setAttribute('aria-label', 'Unexplored behavioral niche');
      }
      grid.appendChild(btn);
    }
  }

  const macroList = el('macro-list');
  if (studioState.macroRegistry.size === 0) {
    macroList.innerHTML = '<li class="muted">None yet — encapsulate any specimen in the Deep Microscope to add reusable primitives to evolution.</li>';
  } else {
    macroList.innerHTML = [...studioState.macroRegistry.values()].map((m) =>
      `<li class="macro-item"><strong>${m.id}</strong> — ${OPERATOR_MAP[m.opA]?.sym || m.opA} ∘ ${OPERATOR_MAP[m.opB]?.sym || m.opB}</li>`
    ).join('');
  }
}

function renderBenchmarkResults(res) {
  const svg = el('svg-benchmark-curves');
  const tbody = el('tbody-benchmark-results');
  const colors = {
    random_viable: 'var(--slate)',
    greedy_scalar: 'var(--coral)',
    novelty_knn: 'var(--amber)',
    polychromic_qd: 'var(--teal)',
  };

  if (svg) {
    const x0 = 46, x1 = 520, y0 = 28, y1 = 198;
    const maxCov = Math.max(12, ...res.methods.map((m) => m.coveragePct)) * 1.15;
    let s = '';
    s += `<text x="${x0}" y="18" style="fill:var(--muted)">8×8 MAP-ELITES NICHE COVERAGE (%) · SEED ${res.seed} · BUDGET ${res.budget}</text>`;
    s += `<line x1="${x0}" y1="${y1}" x2="${x1}" y2="${y1}" stroke="var(--line)"/>`;
    s += `<line x1="${x0}" y1="${y0}" x2="${x0}" y2="${y1}" stroke="var(--line)"/>`;
    s += `<text x="${x0 - 6}" y="${y0 + 5}" text-anchor="end">${maxCov.toFixed(0)}%</text>`;
    s += `<text x="${x0 - 6}" y="${y1}" text-anchor="end">0%</text>`;
    s += `<text x="${(x0 + x1) / 2}" y="220" text-anchor="middle" style="fill:var(--muted)">Solver evaluations (1 … ${res.budget})</text>`;

    for (const m of res.methods) {
      const pts = m.coverageCurve.map((val, i) => {
        const px = x0 + (i / Math.max(1, m.coverageCurve.length - 1)) * (x1 - x0);
        const py = y1 - clamp(val / maxCov, 0, 1) * (y1 - y0);
        return `${px.toFixed(1)},${py.toFixed(1)}`;
      }).join(' ');
      s += `<polyline points="${pts}" fill="none" stroke="${colors[m.id] || 'var(--ink)'}" stroke-width="2.5"/>`;
    }

    let lx = x0 + 8;
    for (const m of res.methods) {
      const short = m.id === 'polychromic_qd' ? 'QD+Xover' : m.id === 'novelty_knn' ? 'Novelty' : m.id === 'greedy_scalar' ? 'Greedy' : 'Random';
      s += `<rect x="${lx}" y="232" width="12" height="4" fill="${colors[m.id]}"/>`;
      s += `<text x="${lx + 16}" y="238" style="fill:var(--ink)">${short} (${m.occupied})</text>`;
      lx += 116;
    }
    svg.innerHTML = s;
  }

  if (tbody) {
    tbody.innerHTML = res.methods.map((m) => `
      <tr>
        <td><strong style="color:${colors[m.id]}">${m.label}</strong></td>
        <td class="mono">${m.coveragePct.toFixed(1)}% (${m.occupied}/64)</td>
        <td class="mono">${m.dispersion10D.toFixed(3)}</td>
        <td class="mono">${m.paretoCount}</td>
        <td class="mono">${m.peakScore.toFixed(3)}</td>
        <td class="mono">${(m.viableRate * 100).toFixed(0)}% (${m.rejectedCount} rej)</td>
      </tr>
    `).join('');
  }
}

function renderQDCellDetail(entry) {
  const box = el('qd-cell-detail');
  const sub = SUBSTRATE_MAP[entry.substrateId]?.shortName || entry.substrateId;
  box.innerHTML = `
    <h2>${entry.name}</h2>
    <p class="mono muted-sm">Gen ${entry.generation} · ${sub} · ρ=${entry.noveltyScore.toFixed(2)} · Q=${entry.qualityScore.toFixed(2)}</p>
    <code class="symbolic-eq" style="display:block;white-space:normal;margin:8px 0">${formatSymbolicLaw(entry.genome)}</code>
    ${entry.note ? `<p style="margin:6px 0;font-size:0.84rem">“${entry.note}”</p>` : ''}
    <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:10px">
      <button id="btn-qd-inspect" type="button" class="btn btn-teal">Open in Microscope</button>
      <button id="btn-qd-add-parent" type="button" class="btn btn-amber">Add as Parent</button>
    </div>
  `;
  el('btn-qd-inspect').addEventListener('click', () => {
    openMicroscope(createSimInstance(entry.genome, studioState.macroRegistry));
  });
  el('btn-qd-add-parent').addEventListener('click', () => {
    if (!studioState.selectedIds.includes(entry.id)) {
      if (studioState.selectedIds.length >= 4) studioState.selectedIds.shift();
      studioState.selectedIds.push(entry.id);
    }
    renderParentDock();
    syncCardSelectionUI();
    showToast(`Added ${entry.name} to Parent Dock`);
  });
}

function renderLineageTree() {
  const { nodes, edges } = studioState.archive.getLineageGraph();
  el('lineage-meta').textContent = `${nodes.length} specimens · ${edges.length} links`;
  const svg = el('svg-lineage-tree');

  const maxGen = Math.max(0, ...nodes.map((n) => n.generation));
  const byGen = Array.from({ length: maxGen + 1 }, () => []);
  nodes.forEach((n) => byGen[n.generation].push(n));

  const W = Math.max(920, (maxGen + 1) * 205 + 160);
  const H = Math.max(460, Math.max(...byGen.map((a) => a.length), 1) * 48 + 70);
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);

  const pos = new Map();
  byGen.forEach((arr, gen) => {
    const x = 152 + gen * 205;
    arr.forEach((n, idx) => {
      const y = 46 + ((idx + 0.5) / arr.length) * (H - 72);
      pos.set(n.id, { x, y, n });
    });
  });

  const halo = 'paint-order:stroke;stroke:var(--bg-elev);stroke-width:4px;stroke-linejoin:round;';
  let s = '';
  for (let g = 0; g <= maxGen; g++) {
    const x = 152 + g * 205;
    s += `<text x="${x}" y="22" text-anchor="middle" style="fill:var(--muted)">GEN ${g}</text>`;
    s += `<line x1="${x}" y1="30" x2="${x}" y2="${H - 16}" stroke="var(--line-subtle)" stroke-dasharray="3 4"/>`;
  }
  for (const e of edges) {
    const p1 = pos.get(e.from);
    const p2 = pos.get(e.to);
    if (!p1 || !p2) continue;
    const mx = (p1.x + p2.x) * 0.5;
    const col = e.law === 'commutator' ? 'var(--coral)' : e.law === 'resolvent_loop' ? 'var(--amber)' : 'var(--teal)';
    s += `<path d="M ${p1.x + 10} ${p1.y} C ${mx} ${p1.y}, ${mx} ${p2.y}, ${p2.x - 10} ${p2.y}" fill="none" stroke="${col}" stroke-width="1.35" opacity="0.58"/>`;
  }
  for (const [id, { x, y, n }] of pos.entries()) {
    const fill = `hsl(${n.hueA}, 60%, 52%)`;
    const isG0 = n.generation === 0;
    const isLast = n.generation === maxGen && maxGen > 0;
    const labelAttrs = isG0
      ? `x="-14" y="4" text-anchor="end"`
      : isLast
        ? `x="14" y="4" text-anchor="start"`
        : `x="0" y="-13" text-anchor="middle"`;
    s += `<g class="lineage-node" data-lineage-id="${id}" transform="translate(${x.toFixed(1)},${y.toFixed(1)})">`;
    s += `<circle r="${n.bookmarked ? 9 : 7}" fill="${fill}" stroke="${n.bookmarked ? 'var(--amber)' : 'var(--ink)'}" stroke-width="${n.bookmarked ? 2.5 : 1.2}"/>`;
    s += `<text ${labelAttrs} style="fill:var(--ink);${halo}">${n.name.slice(0, 15)}</text>`;
    s += `</g>`;
  }
  svg.innerHTML = s;
  svg.querySelectorAll('.lineage-node').forEach((gEl) => {
    gEl.addEventListener('click', () => {
      const id = gEl.getAttribute('data-lineage-id');
      const entry = studioState.archive.getEntry(id);
      if (entry) openMicroscope(createSimInstance(entry.genome, studioState.macroRegistry));
    });
  });
}

function wireEvents() {
  // Tabs
  document.querySelectorAll('.tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
  });

  // Theme toggle
  el('btn-theme-toggle').addEventListener('click', () => {
    studioState.isLight = !studioState.isLight;
    document.documentElement.setAttribute('data-theme', studioState.isLight ? 'light' : 'dark');
    el('btn-theme-toggle').textContent = studioState.isLight ? 'Dark' : 'Light';
    // Redraw immediately so canvas tones match theme
    studioState.population.forEach((sim) => {
      const cv = document.querySelector(`canvas[data-canvas-id="${sim.genome.id}"]`);
      if (cv) renderFieldCanvas(sim, cv, false, studioState.isLight);
    });
    if (studioState.activeTab === 'microscope' && studioState.focusedSim) {
      renderFieldCanvas(studioState.focusedSim, el('micro-canvas'), true, studioState.isLight);
    }
    if (studioState.activeTab === 'qd-atlas') renderQDAtlas();
  });

  // Play / Pause
  el('btn-play-pause').addEventListener('click', () => {
    studioState.playing = !studioState.playing;
    el('btn-play-pause').textContent = studioState.playing ? 'Pause' : 'Play';
    el('btn-play-pause').setAttribute('aria-pressed', String(studioState.playing));
  });

  // Global Sonify button
  el('btn-sonify').addEventListener('click', () => {
    const target = studioState.focusedSim || studioState.population[0];
    if (target) toggleSonify(target);
  });

  el('btn-clear-saved').addEventListener('click', () => {
    const ok = window.confirm('Clear all saved specimens, macros, generation history, and notes from local storage?');
    if (!ok) return;
    clearTimeout(saveTimer);
    saveTimer = 0;
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Ignore storage access errors
    }
    studioState.archive.clear();
    studioState.macroRegistry.clear();
    studioState.generation = 0;
    studioState.selectedIds = [];
    studioState.focusedSim = null;
    studioState.qdSelectedEntryId = null;
    storageWarned = false;
    const founders = createFoundingPopulation(2026);
    loadPopulation(founders, { save: false });
    if (studioState.activeTab === 'microscope') renderMicroscopeAll();
    if (studioState.activeTab === 'qd-atlas') renderQDAtlas();
    if (studioState.activeTab === 'lineage') renderLineageTree();
    showToast('Cleared saved studio state — restored Founding Archetypes');
  });

  // Breeder controls
  el('btn-clear-parents').addEventListener('click', () => {
    studioState.selectedIds = [];
    renderParentDock();
    syncCardSelectionUI();
  });
  el('btn-evolve').addEventListener('click', () => evolveNextGeneration());
  el('btn-random-clutch').addEventListener('click', () => {
    studioState.generation = 0;
    const founders = createFoundingPopulation(Math.floor(Math.random() * 1e6));
    loadPopulation(founders);
    showToast('Generated fresh Founding Archetype clutch');
  });

  // Keyboard shortcut: Space evolves when not focused inside text input/textarea/select
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space' && !['INPUT', 'TEXTAREA', 'SELECT', 'BUTTON'].includes(document.activeElement?.tagName)) {
      if (studioState.activeTab === 'breeder') {
        e.preventDefault();
        evolveNextGeneration();
      }
    }
  });

  // Microscope controls
  el('input-specimen-name').addEventListener('change', (e) => {
    if (!studioState.focusedSim) return;
    studioState.focusedSim.genome.name = e.target.value.trim() || studioState.focusedSim.genome.name;
    const entry = studioState.archive.getEntry(studioState.focusedSim.genome.id);
    if (entry) { entry.name = studioState.focusedSim.genome.name; entry.genome.name = entry.name; }
    renderBreederGrid();
    saveStudioState();
  });
  el('input-specimen-note').addEventListener('input', (e) => {
    if (!studioState.focusedSim) return;
    const note = e.target.value;
    studioState.focusedSim.genome.notes = note;
    const entry = studioState.archive.getEntry(studioState.focusedSim.genome.id);
    if (entry) { entry.note = note; entry.genome.notes = note; }
    scheduleSave(400);
  });
  el('input-specimen-note').addEventListener('change', (e) => {
    if (!studioState.focusedSim) return;
    const note = e.target.value.trim();
    studioState.focusedSim.genome.notes = note;
    studioState.archive.record(studioState.focusedSim.genome, studioState.focusedSim.descriptors, true, note);
    saveStudioState();
    showToast('Saved field note to Stepping-Stone Archive');
  });

  el('btn-intervene-impulse').addEventListener('click', () => {
    if (!studioState.focusedSim) return;
    const res = injectBridgeImpulse(studioState.focusedSim);
    renderMicroscopeSVGs(studioState.focusedSim);
    renderFieldCanvas(studioState.focusedSim, el('micro-canvas'), true, studioState.isLight);
    showToast(`do(u) impulse injected at highest modal-ctrl node: ${res.label}`);
  });

  el('btn-intervene-siphon').addEventListener('click', () => {
    if (!studioState.focusedSim) return;
    const act = toggleDrainRescueSiphon(studioState.focusedSim);
    renderMicroscopeSVGs(studioState.focusedSim);
    showToast(act === 'drained' ? 'Drained siphon tokens — testing reachability collapse' : 'Rescued siphon tokens (+2) — restored catalytic viability');
  });

  el('btn-intervene-causal')?.addEventListener('click', () => {
    const sim = studioState.focusedSim;
    if (!sim) return;
    const res = runCausalDoComparison(sim, sim.lastImpulseNode >= 0 ? sim.lastImpulseNode : -1);
    const box = el('causal-compare-box');
    if (!box) return;
    const nodes = sim.substrateOps.substrate.nodes;
    const topRows = nodes
      .map((nd, i) => ({ label: nd.label, idx: i, d: res.doShift[i], o: res.obsShift[i], gap: Math.abs(res.doShift[i] - res.obsShift[i]) }))
      .filter((r) => r.idx !== res.targetIdx)
      .sort((a, b) => b.gap - a.gap)
      .slice(0, 6);
    box.innerHTML = `
      <strong>Pearl <code>do(${res.label}=1)</code> vs <code>𝔼[x | ${res.label}=1]</code></strong> · Mean confounding gap <code>${res.confoundingGap.toFixed(3)}</code>
      <div class="causal-bar-list">
        ${topRows.map((r) => `<div class="causal-bar-item mono"><b>${r.label}</b><br>do:${r.d.toFixed(2)} · obs:${r.o.toFixed(2)}</div>`).join('')}
      </div>
    `;
    box.classList.remove('hidden');
    showToast(`Compared do(${res.label}=1) vs conditioning (gap=${res.confoundingGap.toFixed(3)})`);
  });

  el('btn-probe-evolvability')?.addEventListener('click', () => {
    const sim = studioState.focusedSim;
    if (!sim) return;
    const probe = estimateEvolvability(sim.genome, studioState.macroRegistry, 2027 + sim.genome.generation * 31, 8, 0.11);
    studioState.lastBestMutant = probe.bestMutant;
    const box = el('evolvability-box');
    if (!box) return;
    box.innerHTML = `
      <strong>Empirical Evolvability E_ε (ε=${probe.eps})</strong>: <code>${(probe.evolvability * 100).toFixed(0)}%</code> (${probe.novelViableCount}/${probe.numMutants} novel &amp; viable) · Viable rate <code>${(probe.viableRate * 100).toFixed(0)}%</code> · Mean d_Φ <code>${probe.meanDist.toFixed(3)}</code>
      ${probe.bestMutant ? `<button id="btn-inspect-mutant" type="button" class="btn btn-small btn-teal" style="margin-left:8px">Inspect Most Novel Mutant</button>` : ''}
    `;
    box.classList.remove('hidden');
    el('btn-inspect-mutant')?.addEventListener('click', () => {
      if (!studioState.lastBestMutant) return;
      const m = studioState.lastBestMutant;
      studioState.archive.record(m.genome, m.sim.descriptors, false, `Mutant of ${sim.genome.name} (d=${m.dist.toFixed(2)})`);
      openMicroscope(m.sim);
    });
    showToast(`E_ε = ${(probe.evolvability * 100).toFixed(0)}% across 8 mutated offspring`);
  });

  el('btn-micro-bookmark').addEventListener('click', () => {
    if (!studioState.focusedSim) return;
    const g = studioState.focusedSim.genome;
    studioState.archive.record(g, studioState.focusedSim.descriptors, true, g.notes);
    el('btn-micro-bookmark').textContent = '★ Saved Stone';
    updateHeaderBadges();
    saveStudioState();
    showToast(`Bookmarked ${g.name} as a stepping stone`);
  });

  el('slider-kosko-noise').addEventListener('input', (e) => {
    const sim = studioState.focusedSim;
    if (!sim) return;
    const sigma = Number(e.target.value);
    sim.genome.koskoNoise = sigma;
    el('out-kosko-noise').value = sigma.toFixed(2);
    const updated = createSimInstance(sim.genome, studioState.macroRegistry);
    sim.x0 = updated.x0;
    sim.x1 = updated.x1;
    sim.x2 = updated.x2;
    sim.zMem = updated.zMem;
    sim.kosko = updated.kosko;
    sim.aperiodicChi = updated.aperiodicChi;
    sim.burstiness = updated.burstiness;
    sim.neuro = updated.neuro;
    sim.hodge = updated.hodge;
    sim.descriptors = updated.descriptors;
    studioState.archive.record(sim.genome, sim.descriptors, false, sim.genome.notes);
    el('micro-hodge-tag').textContent = `Curl ${(sim.hodge.fractions.curl * 100).toFixed(0)}% · Harm ${(sim.hodge.fractions.harm * 100).toFixed(0)}%`;
    el('micro-symbolic-law').textContent = formatIntegratedDynamicsLaw(sim.genome);
    renderDescriptorChips(sim);
    updateCardMetricsInDOM(sim);
    renderMicroscopeSVGs(sim);
    scheduleSave();
  });

  el('slider-sheaf-twist').addEventListener('input', (e) => {
    const sim = studioState.focusedSim;
    if (!sim) return;
    const theta = Number(e.target.value);
    sim.genome.sheafTwist.angle = theta;
    el('out-sheaf-twist').value = theta.toFixed(2);
    const updated = createSimInstance(sim.genome, studioState.macroRegistry);
    sim.substrateOps = updated.substrateOps;
    sim.A_eff = updated.A_eff;
    sim.A_sym = updated.A_sym;
    sim.x0 = updated.x0;
    sim.x1 = updated.x1;
    sim.x2 = updated.x2;
    sim.zMem = updated.zMem;
    sim.signals = updated.signals;
    sim.neuro = updated.neuro;
    sim.hodge = updated.hodge;
    sim.descriptors = updated.descriptors;
    sim._psGrid = null;
    studioState.archive.record(sim.genome, sim.descriptors, false, sim.genome.notes);
    el('micro-hodge-tag').textContent = `Curl ${(sim.hodge.fractions.curl * 100).toFixed(0)}% · Harm ${(sim.hodge.fractions.harm * 100).toFixed(0)}%`;
    el('micro-obstruction-tag').textContent = `H⁰ λ_min(L_ℱ)=${sim.substrateOps.sheaf.minEig.toFixed(3)}`;
    el('micro-symbolic-law').textContent = formatIntegratedDynamicsLaw(sim.genome);
    renderDescriptorChips(sim);
    updateCardMetricsInDOM(sim);
    renderMicroscopeSVGs(sim);
    scheduleSave();
  });

  el('select-exapt-substrate').addEventListener('change', (e) => {
    const sim = studioState.focusedSim;
    if (!sim) return;
    const oldSub = sim.genome.substrateId;
    const oldDesc = { ...sim.descriptors };
    const newSub = e.target.value;
    const cloned = cloneGenome(sim.genome);
    cloned.substrateId = newSub;
    const migrated = createSimInstance(cloned, studioState.macroRegistry);
    const prevEntry = studioState.archive.getEntry(sim.genome.id);
    studioState.archive.record(migrated.genome, migrated.descriptors, Boolean(prevEntry?.bookmarked), migrated.genome.notes);
    studioState.focusedSim = migrated;
    const popIdx = studioState.population.findIndex((p) => p.genome.id === sim.genome.id);
    if (popIdx >= 0) studioState.population[popIdx] = migrated;
    renderMicroscopeAll();
    updateCardMetricsInDOM(migrated);
    const dtBox = el('exapt-delta-table');
    const deltas = ['hodgeCurlShare', 'pseudospectralGain', 'bassettModalSpread', 'simplicialBettiRichness']
      .map((k) => {
        const d = migrated.descriptors[k] - oldDesc[k];
        return `${k}: ${oldDesc[k].toFixed(2)} → ${migrated.descriptors[k].toFixed(2)} (${d >= 0 ? '+' : ''}${d.toFixed(2)})`;
      }).join('  |  ');
    dtBox.textContent = `Exapted ${SUBSTRATE_MAP[oldSub].shortName} → ${SUBSTRATE_MAP[newSub].shortName}: ${deltas}`;
    dtBox.classList.remove('hidden');
    saveStudioState();
    showToast(`MathPOET exaptation → ${SUBSTRATE_MAP[newSub].shortName}`);
  });

  el('btn-encapsulate-macro').addEventListener('click', () => {
    if (!studioState.focusedSim) return;
    const def = encapsulateMacro(studioState.focusedSim.genome, studioState.focusedSim.genome.name, studioState.macroRegistry);
    updateHeaderBadges();
    saveStudioState();
    showToast(`Encapsulated ${def.id} as a new founding operator!`);
  });

  el('btn-breed-from-here').addEventListener('click', () => {
    if (!studioState.focusedSim) return;
    const parent = cloneGenome(studioState.focusedSim.genome);
    switchTab('breeder');
    evolveNextGeneration([parent]);
  });

  // Hero canvas hover tooltips
  const mCv = el('micro-canvas');
  mCv.addEventListener('mousemove', (e) => {
    const sim = studioState.focusedSim;
    if (!sim) return;
    const hit = hitTestHeroNode(sim, mCv, e.clientX, e.clientY);
    const tip = el('micro-hover-tip');
    if (hit) {
      tip.textContent = `${hit.label} · x₀=${hit.x0.toFixed(2)} · φᵢ=${hit.modal.toFixed(2)} · BC=${hit.bc.toFixed(2)}`;
      tip.classList.remove('hidden');
    } else {
      tip.classList.add('hidden');
    }
  });
  mCv.addEventListener('mouseleave', () => el('micro-hover-tip').classList.add('hidden'));

  // QD Atlas controls
  el('select-janusian-preset')?.addEventListener('change', (e) => {
    const pair = JANUSIAN_PRESETS[e.target.value];
    if (!pair) return;
    studioState.qdAxisX = pair[0];
    studioState.qdAxisY = pair[1];
    el('select-qd-x').value = pair[0];
    el('select-qd-y').value = pair[1];
    renderQDAtlas();
  });
  el('select-qd-x').addEventListener('change', (e) => {
    studioState.qdAxisX = e.target.value;
    const pre = el('select-janusian-preset');
    if (pre) pre.value = 'custom';
    renderQDAtlas();
  });
  el('select-qd-y').addEventListener('change', (e) => {
    studioState.qdAxisY = e.target.value;
    const pre = el('select-janusian-preset');
    if (pre) pre.value = 'custom';
    renderQDAtlas();
  });
  el('btn-breed-qd-front').addEventListener('click', () => {
    const pair = studioState.archive.pickDistantElitePair();
    if (pair.length >= 2) {
      switchTab('breeder');
      evolveNextGeneration([pair[0].genome, pair[1].genome]);
      showToast(`Cross-bred distant QD elites: ${pair[0].name} × ${pair[1].name}`);
    }
  });

  // Equal-budget Search Benchmark controls
  el('btn-run-benchmark')?.addEventListener('click', () => {
    const seed = Number(el('input-bench-seed')?.value) || 2026;
    const budget = Number(el('select-bench-budget')?.value) || 48;
    const badge = el('bench-status-badge');
    if (badge) badge.textContent = 'Running…';
    setTimeout(() => {
      const res = runEqualBudgetBenchmark({
        seed,
        budget,
        axisX: studioState.qdAxisX,
        axisY: studioState.qdAxisY,
        macroRegistry: studioState.macroRegistry,
      });
      studioState.lastBenchElites = res.qdElites;
      renderBenchmarkResults(res);
      if (badge) badge.textContent = `Done (${budget} evals × 4)`;
      const loadBtn = el('btn-load-bench-elites');
      if (loadBtn) loadBtn.disabled = res.qdElites.length === 0;
      const axesMeta = el('bench-axes-meta');
      if (axesMeta) axesMeta.textContent = `${studioState.qdAxisX} × ${studioState.qdAxisY} · 8×8 grid`;
      showToast(`Completed 4-method benchmark (${budget} evals each, seed=${seed})`);
    }, 15);
  });

  el('btn-load-bench-elites')?.addEventListener('click', () => {
    if (!studioState.lastBenchElites || studioState.lastBenchElites.length === 0) return;
    studioState.generation += 1;
    switchTab('breeder');
    loadPopulation(studioState.lastBenchElites.slice(0, 12));
    showToast(`Loaded ${Math.min(12, studioState.lastBenchElites.length)} QD benchmark elites into Breeding Field`);
  });

  // Lineage & JSON I/O
  el('btn-export-json').addEventListener('click', () => {
    const sim = studioState.focusedSim || studioState.population[0];
    if (!sim) return;
    el('textarea-genome-io').value = JSON.stringify(sim.genome, null, 2);
    el('io-status').textContent = `Exported specimen ${sim.genome.name}`;
  });
  el('btn-export-archive').addEventListener('click', () => {
    const dump = {
      generation: studioState.generation,
      macros: [...studioState.macroRegistry.values()],
      entries: [...studioState.archive.entries.values()].map((e) => e.genome),
    };
    el('textarea-genome-io').value = JSON.stringify(dump, null, 2);
    el('io-status').textContent = `Exported ${dump.entries.length} archived specimens & ${dump.macros.length} macros.`;
  });
  el('btn-import-json').addEventListener('click', () => {
    try {
      const parsed = JSON.parse(el('textarea-genome-io').value);
      if (parsed.entries && Array.isArray(parsed.entries)) {
        (parsed.macros || []).forEach((m) => studioState.macroRegistry.set(m.id, m));
        studioState.generation = parsed.generation || studioState.generation;
        parsed.entries.forEach((g) => {
          const s = createSimInstance(g, studioState.macroRegistry);
          studioState.archive.record(g, s.descriptors, true, g.notes || '');
        });
        loadPopulation(parsed.entries.slice(-12));
        el('io-status').textContent = `Imported archive (${parsed.entries.length} specimens).`;
      } else if (parsed.dagNodes && parsed.petriNet) {
        const sim = createSimInstance(parsed, studioState.macroRegistry);
        studioState.archive.record(parsed, sim.descriptors, true, parsed.notes || '');
        studioState.population[0] = sim;
        renderBreederGrid();
        openMicroscope(sim);
        saveStudioState();
        el('io-status').textContent = `Imported specimen ${parsed.name}.`;
      } else {
        throw new Error('Unrecognized genome schema');
      }
      updateHeaderBadges();
    } catch (err) {
      el('io-status').textContent = `Import error: ${err.message}`;
    }
  });
  el('btn-copy-permalink').addEventListener('click', () => {
    const sim = studioState.focusedSim || studioState.population[0];
    if (!sim) return;
    const encoded = encodeGenomeHash(sim.genome);
    const url = `${location.origin}${location.pathname}#genome=${encoded}`;
    history.replaceState(null, '', `#genome=${encoded}`);
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(url).catch(() => {});
    }
    el('io-status').textContent = `Permalink updated in URL bar (${encoded.length} chars).`;
    showToast('Genome permalink copied to address bar');
  });

  window.addEventListener('pagehide', () => {
    if (saveTimer) saveStudioState();
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && studioState.audio.isRunning()) {
      studioState.audio.stop();
      el('btn-sonify').setAttribute('aria-pressed', 'false');
      el('btn-sonify').textContent = '♪ Audio';
    }
  });
}

function animateLoop(nowMs) {
  studioState.rafId = requestAnimationFrame(animateLoop);
  if (!studioState.playing) {
    studioState.lastFrameMs = nowMs;
    return;
  }
  const dt = Math.min(0.05, Math.max(0.012, ((nowMs - (studioState.lastFrameMs || nowMs)) / 1000) || 0.025));
  studioState.lastFrameMs = nowMs;

  if (studioState.activeTab === 'breeder') {
    for (const sim of studioState.population) {
      stepSimInstance(sim, dt);
      const cv = document.querySelector(`canvas[data-canvas-id="${sim.genome.id}"]`);
      if (cv) renderFieldCanvas(sim, cv, false, studioState.isLight);
    }
  } else if (studioState.activeTab === 'microscope' && studioState.focusedSim) {
    stepSimInstance(studioState.focusedSim, dt);
    renderFieldCanvas(studioState.focusedSim, el('micro-canvas'), true, studioState.isLight);
    studioState.diagTick = (studioState.diagTick + 1) % 18;
    if (studioState.diagTick === 0) {
      const fSim = studioState.focusedSim;
      fSim.hodge = hodgeDecomposition(fSim.substrateOps, fSim.x1);
      el('micro-hodge-tag').textContent = `Curl ${(fSim.hodge.fractions.curl * 100).toFixed(0)}% · Harm ${(fSim.hodge.fractions.harm * 100).toFixed(0)}%`;
      renderMicroscopeSVGs(fSim);
    }
  }

  if (studioState.audio.isRunning()) {
    const target = studioState.population.find((s) => s.genome.id === studioState.sonifyTargetId) || studioState.focusedSim;
    if (target) studioState.audio.updateFromSim(target);
  }
}

function initStudio() {
  populateDescriptorSelects();
  wireEvents();

  let restoredRaw = null;
  let saved = null;
  try {
    restoredRaw = localStorage.getItem(STORAGE_KEY);
    if (restoredRaw) saved = parseStudioPayload(restoredRaw);
  } catch {
    restoredRaw = null;
    saved = null;
  }

  let initialGenomes = null;
  const prebuiltMap = new Map();
  if (saved) {
    saved.macros.forEach((m) => studioState.macroRegistry.set(m.id, m));
    studioState.generation = saved.generation;
    for (const item of saved.entries) {
      try {
        const sim = createSimInstance(item.genome, studioState.macroRegistry);
        prebuiltMap.set(item.genome.id, sim);
        studioState.archive.record(item.genome, sim.descriptors, item.bookmarked, item.note);
      } catch {
        // Skip any corrupt individual entry without crashing startup
      }
    }
    const popGenomes = saved.populationIds
      .map((id) => prebuiltMap.get(id)?.genome)
      .filter(Boolean);
    const fallbackGenomes = [...prebuiltMap.values()].slice(-12).map((s) => s.genome);
    initialGenomes = popGenomes.length > 0 ? popGenomes : (fallbackGenomes.length > 0 ? fallbackGenomes : null);
    if (saved.focusedId && prebuiltMap.has(saved.focusedId)) {
      studioState.focusedSim = prebuiltMap.get(saved.focusedId);
    }
  } else if (restoredRaw) {
    showToast('Saved store was corrupt — restored Founding Archetypes.');
  }

  const fromStorage = Boolean(initialGenomes && initialGenomes.length > 0);
  if (!fromStorage) {
    studioState.archive.clear();
    studioState.macroRegistry.clear();
    studioState.generation = 0;
    studioState.focusedSim = null;
    initialGenomes = createFoundingPopulation(2026);
  }

  // Restore permalink specimen if present in URL hash
  if (location.hash && location.hash.startsWith('#genome=')) {
    try {
      const restored = decodeGenomeHash(location.hash);
      if (restored && restored.dagNodes && restored.petriNet) {
        initialGenomes[0] = restored;
        prebuiltMap.delete(restored.id);
        studioState.focusedSim = null;
        showToast(`Restored specimen from permalink: ${restored.name}`);
      }
    } catch {
      // Ignore malformed hash gracefully
    }
  }

  loadPopulation(initialGenomes, { save: false, prebuiltMap: fromStorage ? prebuiltMap : null });
  if (fromStorage) {
    showToast(`Restored Gen ${studioState.generation} (${studioState.archive.entries.size} stones) from local storage`);
  }
  studioState.rafId = requestAnimationFrame(animateLoop);
}

initStudio();
