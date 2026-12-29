// Compositional Open Petri Nets (Baez–Master structured cospans) with read/inhibitor arcs,
// minimal siphon/trap detection, confusion-motif detection, and Barabási burstiness.

import { clamp, pickOne } from './prng.js';

export function clonePetriNet(net) {
  return {
    places: net.places.map((p) => ({ ...p })),
    transitions: net.transitions.map((t) => ({ ...t })),
    arcs: net.arcs.map((a) => ({ ...a })),
    inBoundary: [...net.inBoundary],
    outBoundary: [...net.outBoundary],
  };
}

function makePlaceIndex(net) {
  const m = new Map();
  net.places.forEach((p, idx) => m.set(p.id, idx));
  return m;
}

export function buildTransitionIO(net) {
  const pMap = makePlaceIndex(net);
  const io = new Map();
  for (const t of net.transitions) {
    io.set(t.id, {
      preset: new Set(),       // places consumed (normal p2t)
      postset: new Set(),      // places produced (normal t2p)
      readSet: new Set(),      // catalytic read arcs
      inhibSet: new Set(),     // inhibitor arcs
      inNormal: [],
      outNormal: [],
      readArcs: [],
      inhibArcs: [],
    });
  }
  for (const a of net.arcs) {
    if (a.dir === 'p2t') {
      const rec = io.get(a.to);
      if (!rec || !pMap.has(a.from)) continue;
      if (a.kind === 'read') {
        rec.readSet.add(a.from);
        rec.readArcs.push(a);
      } else if (a.kind === 'inhibitor') {
        rec.inhibSet.add(a.from);
        rec.inhibArcs.push(a);
      } else {
        rec.preset.add(a.from);
        rec.inNormal.push(a);
      }
    } else if (a.dir === 't2p') {
      const rec = io.get(a.from);
      if (!rec || !pMap.has(a.to)) continue;
      rec.postset.add(a.to);
      rec.outNormal.push(a);
    }
  }
  return io;
}

export function getEnabledTransitions(net, tokenMap, io = null) {
  const tIO = io || buildTransitionIO(net);
  const enabled = [];
  for (const t of net.transitions) {
    const rec = tIO.get(t.id);
    if (!rec) continue;
    let ok = true;
    for (const a of rec.inNormal) {
      if ((tokenMap.get(a.from) ?? 0) < (a.weight || 1)) { ok = false; break; }
    }
    if (!ok) continue;
    for (const a of rec.readArcs) {
      if ((tokenMap.get(a.from) ?? 0) < (a.weight || 1)) { ok = false; break; }
    }
    if (!ok) continue;
    for (const a of rec.inhibArcs) {
      if ((tokenMap.get(a.from) ?? 0) >= (a.weight || 1)) { ok = false; break; }
    }
    if (ok) enabled.push(t.id);
  }
  return enabled;
}

function getTokenMap(net, stateTokens = null) {
  const map = new Map();
  net.places.forEach((p, idx) => {
    const val = stateTokens ? stateTokens[idx] : (p.tokens ?? p.initialTokens ?? 0);
    map.set(p.id, val);
  });
  return map;
}

function fireVirtual(tId, tokenMap, tIO) {
  const next = new Map(tokenMap);
  const rec = tIO.get(tId);
  if (!rec) return next;
  for (const a of rec.inNormal) next.set(a.from, Math.max(0, (next.get(a.from) ?? 0) - (a.weight || 1)));
  for (const a of rec.outNormal) next.set(a.to, (next.get(a.to) ?? 0) + (a.weight || 1));
  return next;
}

// Structural analysis: minimal siphons, minimal traps, confusion motifs, deadlock.
export function analyzePetriStructure(net, stateTokens = null) {
  const pIds = net.places.map((p) => p.id);
  const tIO = buildTransitionIO(net);
  const nP = pIds.length;
  const maxSubset = Math.min(4, nP);

  // Precompute per-transition preset and postset bitmasks (nP <= 16)
  const preMasks = [];
  const postMasks = [];
  const idToBit = new Map();
  pIds.forEach((id, i) => idToBit.set(id, 1 << i));
  for (const t of net.transitions) {
    const rec = tIO.get(t.id);
    let pre = 0, post = 0;
    for (const pid of rec.preset) pre |= idToBit.get(pid) || 0;
    for (const pid of rec.postset) post |= idToBit.get(pid) || 0;
    preMasks.push(pre);
    postMasks.push(post);
  }

  const isSiphon = (mask) => {
    // Every transition producing into S must also consume from S (using normal arcs).
    for (let i = 0; i < postMasks.length; i++) {
      if ((postMasks[i] & mask) !== 0 && (preMasks[i] & mask) === 0) return false;
    }
    return true;
  };

  const isTrap = (mask) => {
    // Every transition consuming from S must also produce into S.
    for (let i = 0; i < preMasks.length; i++) {
      if ((preMasks[i] & mask) !== 0 && (postMasks[i] & mask) === 0) return false;
    }
    return true;
  };

  const siphonsMasks = [];
  const trapsMasks = [];

  const isSupersetOfAny = (mask, list) => list.some((m) => (mask & m) === m);

  for (let size = 1; size <= maxSubset; size++) {
    const comb = (start, chosen, mask) => {
      if (chosen === size) {
        if (!isSupersetOfAny(mask, siphonsMasks) && isSiphon(mask)) siphonsMasks.push(mask);
        if (!isSupersetOfAny(mask, trapsMasks) && isTrap(mask)) trapsMasks.push(mask);
        return;
      }
      for (let i = start; i <= nP - (size - chosen); i++) {
        comb(i + 1, chosen + 1, mask | (1 << i));
      }
    };
    comb(0, 0, 0);
  }

  const maskToIds = (mask) => {
    const out = [];
    for (let i = 0; i < nP; i++) if ((mask & (1 << i)) !== 0) out.push(pIds[i]);
    return out;
  };

  const siphons = siphonsMasks.map(maskToIds);
  const traps = trapsMasks.map(maskToIds);

  // Confusion motifs: check current marking AND initial marking for conflict-modifying concurrency.
  const markingsToCheck = [getTokenMap(net, stateTokens)];
  if (stateTokens) markingsToCheck.push(getTokenMap(net, null));

  const confusionSet = new Set();
  const confusionMotifs = [];
  const conflictPair = (ta, tb) => {
    const ra = tIO.get(ta), rb = tIO.get(tb);
    if (!ra || !rb) return false;
    for (const p of ra.preset) if (rb.preset.has(p)) return true;
    return false;
  };

  for (const mk of markingsToCheck) {
    const en0 = getEnabledTransitions(net, mk, tIO);
    const en0Set = new Set(en0);
    for (let i = 0; i < en0.length; i++) {
      const t1 = en0[i];
      const after1 = fireVirtual(t1, mk, tIO);
      const enAfter = new Set(getEnabledTransitions(net, after1, tIO));
      for (let j = 0; j < en0.length; j++) {
        if (i === j) continue;
        const t2 = en0[j];
        if (!enAfter.has(t2) || conflictPair(t1, t2)) continue;
        // Does firing t1 enable or disable a third transition c that conflicts with t2 (or shares resource)?
        for (const t of net.transitions) {
          const c = t.id;
          if (c === t1 || c === t2) continue;
          if (!conflictPair(t2, c) && !conflictPair(t1, c)) continue;
          const wasEn = en0Set.has(c);
          const nowEn = enAfter.has(c);
          if (wasEn !== nowEn) {
            const key = `${t1}|${t2}|${c}`;
            if (!confusionSet.has(key)) {
              confusionSet.add(key);
              confusionMotifs.push({
                trigger: t1,
                concurrent: t2,
                affected: c,
                effect: nowEn ? 'creates_conflict' : 'resolves_conflict',
              });
            }
          }
        }
      }
    }
  }

  const curMap = getTokenMap(net, stateTokens);
  const enabledTransitions = getEnabledTransitions(net, curMap, tIO);
  const siphonPlaceSet = new Set(siphons.flat());
  const trapPlaceSet = new Set(traps.flat());

  return {
    siphons,
    traps,
    siphonPlaceIds: [...siphonPlaceSet],
    trapPlaceIds: [...trapPlaceSet],
    confusionMotifs,
    enabledTransitions,
    isDeadlocked: enabledTransitions.length === 0,
    hasEmptySiphon: siphons.some((s) => s.every((pid) => (curMap.get(pid) ?? 0) <= 0)),
  };
}

// Smart boundary coalescing when composed nets exceed maxPlaces or maxTransitions.
function pruneNet(net, maxPlaces = 12, maxTransitions = 10) {
  let out = clonePetriNet(net);
  while (out.places.length > maxPlaces) {
    // Prefer merging two internal non-boundary places
    const internals = out.places.filter((p) => p.role === 'internal');
    const pool = internals.length >= 2 ? internals : out.places;
    const victim = pool[pool.length - 1];
    const target = pool[pool.length - 2] || out.places[0];
    if (!victim || !target || victim.id === target.id) break;
    target.tokens = Math.min(8, (target.tokens || 0) + (victim.tokens || 0));
    target.initialTokens = Math.min(8, (target.initialTokens || 0) + (victim.initialTokens || 0));
    for (const a of out.arcs) {
      if (a.from === victim.id) a.from = target.id;
      if (a.to === victim.id) a.to = target.id;
    }
    out.places = out.places.filter((p) => p.id !== victim.id);
    out.inBoundary = out.inBoundary.map((id) => (id === victim.id ? target.id : id));
    out.outBoundary = out.outBoundary.map((id) => (id === victim.id ? target.id : id));
  }
  if (out.transitions.length > maxTransitions) {
    const keepIds = new Set(out.transitions.slice(0, maxTransitions).map((t) => t.id));
    out.transitions = out.transitions.filter((t) => keepIds.has(t.id));
    out.arcs = out.arcs.filter((a) => (a.dir === 'p2t' ? keepIds.has(a.to) : keepIds.has(a.from)));
  }
  // Deduplicate arcs
  const seen = new Set();
  out.arcs = out.arcs.filter((a) => {
    const k = `${a.dir}:${a.from}:${a.to}:${a.kind}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  out.inBoundary = [...new Set(out.inBoundary)].filter((id) => out.places.some((p) => p.id === id));
  out.outBoundary = [...new Set(out.outBoundary)].filter((id) => out.places.some((p) => p.id === id));
  return out;
}

// Baez–Master Open Petri Net composition via structured cospan pushouts.
export function composeOpenPetriNets(netA, netB, mode = 'cospan_serial') {
  const remapNet = (net, prefix) => ({
    places: net.places.map((p) => ({ ...p, id: `${prefix}_${p.id}` })),
    transitions: net.transitions.map((t) => ({ ...t, id: `${prefix}_${t.id}` })),
    arcs: net.arcs.map((a) => ({
      ...a,
      from: a.dir === 'p2t' ? `${prefix}_${a.from}` : `${prefix}_${a.from}`,
      to: a.dir === 'p2t' ? `${prefix}_${a.to}` : `${prefix}_${a.to}`,
    })),
    inBoundary: net.inBoundary.map((id) => `${prefix}_${id}`),
    outBoundary: net.outBoundary.map((id) => `${prefix}_${id}`),
  });

  const A = remapNet(netA, 'a');
  const B = remapNet(netB, 'b');

  if (mode === 'regulatory_gate') {
    const places = [...A.places.map((p) => ({ ...p })), ...B.places.map((p) => ({ ...p }))];
    const transitions = [...A.transitions, ...B.transitions];
    const arcs = [...A.arcs, ...B.arcs];
    // Connect A's output boundary places as catalytic read + inhibitor regulators into B's transitions
    const aOut = A.outBoundary.length ? A.outBoundary : [A.places[A.places.length - 1].id];
    for (let i = 0; i < Math.min(2, B.transitions.length); i++) {
      const src = aOut[i % aOut.length];
      arcs.push({
        from: src,
        to: B.transitions[i].id,
        dir: 'p2t',
        kind: i % 2 === 0 ? 'read' : 'inhibitor',
        weight: i % 2 === 0 ? 1 : 2,
      });
    }
    return pruneNet({
      places,
      transitions,
      arcs,
      inBoundary: [...A.inBoundary],
      outBoundary: [...B.outBoundary],
    });
  }

  // Serial cospan pushout: glue A.outBoundary[i] with B.inBoundary[i]
  const glueCount = Math.min(A.outBoundary.length, B.inBoundary.length, 2);
  const bInToGlued = new Map();
  const placeById = new Map();
  for (const p of A.places) placeById.set(p.id, { ...p, role: A.inBoundary.includes(p.id) ? 'in' : 'internal' });

  for (let i = 0; i < glueCount; i++) {
    const pA = placeById.get(A.outBoundary[i]);
    const pBid = B.inBoundary[i];
    const pB = B.places.find((p) => p.id === pBid);
    if (pA && pB) {
      pA.label = `${pA.label}⊕${pB.label}`;
      pA.tokens = Math.min(6, (pA.tokens ?? 1) + (pB.tokens ?? 1));
      pA.initialTokens = pA.tokens;
      pA.role = 'internal';
      bInToGlued.set(pBid, pA.id);
    }
  }

  const remainingBPlaces = B.places
    .filter((p) => !bInToGlued.has(p.id))
    .map((p) => ({ ...p, role: B.outBoundary.includes(p.id) ? 'out' : 'internal' }));

  let places = [...placeById.values(), ...remainingBPlaces];
  let transitions = [...A.transitions, ...B.transitions];
  let arcs = [
    ...A.arcs,
    ...B.arcs.map((a) => ({
      ...a,
      from: a.dir === 'p2t' ? (bInToGlued.get(a.from) || a.from) : a.from,
      to: a.dir === 't2p' ? (bInToGlued.get(a.to) || a.to) : a.to,
    })),
  ];

  let inBoundary = [...A.inBoundary];
  let outBoundary = [...B.outBoundary.map((id) => bInToGlued.get(id) || id)];

  if (mode === 'cospan_feedback' && outBoundary.length > 0 && inBoundary.length > 0) {
    // Glue B.outBoundary[0] back into A.inBoundary[0] via a feedback catalytic loop
    const outId = outBoundary[0];
    const inId = inBoundary[0];
    if (outId !== inId) {
      const pIn = places.find((p) => p.id === inId);
      const pOut = places.find((p) => p.id === outId);
      if (pIn && pOut) {
        pIn.label = `${pIn.label}↺`;
        pIn.tokens = Math.min(6, (pIn.tokens || 1) + (pOut.tokens || 1));
        pIn.initialTokens = pIn.tokens;
        arcs = arcs.map((a) => ({
          ...a,
          from: a.dir === 'p2t' && a.from === outId ? inId : a.from,
          to: a.dir === 't2p' && a.to === outId ? inId : a.to,
        }));
        // Keep inId on both boundaries so outer composition remains open
        places = places.filter((p) => p.id !== outId);
        outBoundary = [inId, ...outBoundary.slice(1)];
      }
    }
  }

  return pruneNet({ places, transitions, arcs, inBoundary, outBoundary });
}

// Compute Barabási Burstiness B = (σ - μ) / (σ + μ)
export function computeBurstiness(firingTimes) {
  if (!firingTimes || firingTimes.length < 3) return 0;
  const intervals = [];
  for (let i = 1; i < firingTimes.length; i++) {
    const dt = firingTimes[i] - firingTimes[i - 1];
    if (dt >= 0) intervals.push(dt);
  }
  if (intervals.length < 2) return 0;
  let sum = 0;
  for (const x of intervals) sum += x;
  const mu = sum / intervals.length;
  let varSum = 0;
  for (const x of intervals) varSum += (x - mu) * (x - mu);
  const sigma = Math.sqrt(varSum / intervals.length);
  return (sigma - mu) / (sigma + mu + 1e-9);
}

export function stepPetriNet(net, stateTokens, simplicialNodeState, dt, rng, timeNow = 0, firingHistory = []) {
  const nP = net.places.length;
  const tokens = Float64Array.from(stateTokens);
  const tokenMap = new Map();
  net.places.forEach((p, idx) => tokenMap.set(p.id, tokens[idx]));
  const idxMap = makePlaceIndex(net);
  const tIO = buildTransitionIO(net);
  const enabled = getEnabledTransitions(net, tokenMap, tIO);

  const firedIds = [];
  const nV = simplicialNodeState.length;
  const impulseVector = new Float64Array(nV);

  if (enabled.length > 0) {
    for (const tId of enabled) {
      const t = net.transitions.find((tr) => tr.id === tId);
      const rec = tIO.get(tId);
      if (!t || !rec) continue;
      const anchorP = net.places[idxMap.get(rec.inNormal[0]?.from ?? rec.readArcs[0]?.from ?? net.places[0].id)] || net.places[0];
      const vIdx = ((anchorP.anchorVertex ?? 0) % nV + nV) % nV;
      const localV = simplicialNodeState[vIdx] || 0;
      const rate = Math.max(0.05, t.rate * (1 + (t.spectralCoupling || 0.6) * Math.tanh(localV + (t.bias || 0))));
      const pFire = 1 - Math.exp(-rate * dt * 2.4);
      if (rng() < pFire) {
        // Re-check enabled under updated token counts
        let stillOk = true;
        for (const a of rec.inNormal) if (tokens[idxMap.get(a.from)] < (a.weight || 1)) stillOk = false;
        for (const a of rec.readArcs) if (tokens[idxMap.get(a.from)] < (a.weight || 1)) stillOk = false;
        for (const a of rec.inhibArcs) if (tokens[idxMap.get(a.from)] >= (a.weight || 1)) stillOk = false;
        if (!stillOk) continue;

        for (const a of rec.inNormal) {
          const i = idxMap.get(a.from);
          tokens[i] = Math.max(0, tokens[i] - (a.weight || 1));
        }
        for (const a of rec.outNormal) {
          const i = idxMap.get(a.to);
          tokens[i] = clamp(tokens[i] + (a.weight || 1), 0, 9);
          const outV = ((net.places[i].anchorVertex ?? 0) % nV + nV) % nV;
          impulseVector[outV] += 0.9 * (a.weight || 1);
        }
        firedIds.push(tId);
        firingHistory.push(timeNow);
        if (firingHistory.length > 48) firingHistory.shift();
      }
    }
  }

  return { tokens, firedIds, impulseVector, burstiness: computeBurstiness(firingHistory) };
}

export function createArchetypePetriNet(kind = 'autocatalytic_siphon', anchorBase = 0) {
  if (kind === 'confusion_fork') {
    return {
      places: [
        { id: 'P', label: 'Prog', tokens: 2, initialTokens: 2, role: 'in', anchorVertex: anchorBase },
        { id: 'Q', label: 'Niche', tokens: 2, initialTokens: 2, role: 'in', anchorVertex: anchorBase + 2 },
        { id: 'O', label: 'Org', tokens: 1, initialTokens: 1, role: 'out', anchorVertex: anchorBase + 4 },
        { id: 'D', label: 'Diff', tokens: 0, initialTokens: 0, role: 'out', anchorVertex: anchorBase + 6 },
      ],
      transitions: [
        { id: 'A', label: 'CommitP', rate: 0.75, bias: 0.1, spectralCoupling: 0.8 },
        { id: 'B', label: 'JointOrg', rate: 0.95, bias: 0.2, spectralCoupling: 1.1 },
        { id: 'C', label: 'CommitQ', rate: 0.72, bias: -0.1, spectralCoupling: 0.7 },
        { id: 'R', label: 'Recycle', rate: 0.65, bias: 0.0, spectralCoupling: 0.5 },
      ],
      arcs: [
        { from: 'P', to: 'A', dir: 'p2t', kind: 'normal', weight: 1 },
        { from: 'A', to: 'D', dir: 't2p', kind: 'normal', weight: 1 },
        { from: 'P', to: 'B', dir: 'p2t', kind: 'normal', weight: 1 },
        { from: 'Q', to: 'B', dir: 'p2t', kind: 'normal', weight: 1 },
        { from: 'B', to: 'O', dir: 't2p', kind: 'normal', weight: 1 },
        { from: 'Q', to: 'C', dir: 'p2t', kind: 'normal', weight: 1 },
        { from: 'C', to: 'D', dir: 't2p', kind: 'normal', weight: 1 },
        { from: 'O', to: 'R', dir: 'p2t', kind: 'normal', weight: 1 },
        { from: 'D', to: 'R', dir: 'p2t', kind: 'normal', weight: 1 },
        { from: 'R', to: 'P', dir: 't2p', kind: 'normal', weight: 1 },
        { from: 'R', to: 'Q', dir: 't2p', kind: 'normal', weight: 1 },
      ],
      inBoundary: ['P', 'Q'],
      outBoundary: ['O', 'D'],
    };
  }

  if (kind === 'inhibitor_oscillator') {
    return {
      places: [
        { id: 'E', label: 'Exc', tokens: 2, initialTokens: 2, role: 'in', anchorVertex: anchorBase },
        { id: 'I', label: 'Inh', tokens: 0, initialTokens: 0, role: 'internal', anchorVertex: anchorBase + 3 },
        { id: 'G', label: 'Gate', tokens: 1, initialTokens: 1, role: 'internal', anchorVertex: anchorBase + 5 },
        { id: 'Y', label: 'Burst', tokens: 0, initialTokens: 0, role: 'out', anchorVertex: anchorBase + 7 },
      ],
      transitions: [
        { id: 'T1', label: 'Ignite', rate: 1.1, bias: 0.25, spectralCoupling: 1.2 },
        { id: 'T2', label: 'Quench', rate: 0.9, bias: 0.0, spectralCoupling: 0.9 },
        { id: 'T3', label: 'Release', rate: 0.85, bias: 0.1, spectralCoupling: 0.7 },
      ],
      arcs: [
        { from: 'E', to: 'T1', dir: 'p2t', kind: 'normal', weight: 1 },
        { from: 'I', to: 'T1', dir: 'p2t', kind: 'inhibitor', weight: 2 },
        { from: 'G', to: 'T1', dir: 'p2t', kind: 'read', weight: 1 },
        { from: 'T1', to: 'I', dir: 't2p', kind: 'normal', weight: 1 },
        { from: 'T1', to: 'Y', dir: 't2p', kind: 'normal', weight: 1 },
        { from: 'I', to: 'T2', dir: 'p2t', kind: 'normal', weight: 1 },
        { from: 'T2', to: 'E', dir: 't2p', kind: 'normal', weight: 1 },
        { from: 'Y', to: 'T3', dir: 'p2t', kind: 'normal', weight: 1 },
        { from: 'T3', to: 'E', dir: 't2p', kind: 'normal', weight: 1 },
      ],
      inBoundary: ['E'],
      outBoundary: ['Y'],
    };
  }

  // Default: autocatalytic siphon + persistent trap loop (A + B -> 2B, B -> T)
  return {
    places: [
      { id: 'A', label: 'Feed', tokens: 2, initialTokens: 2, role: 'in', anchorVertex: anchorBase },
      { id: 'B', label: 'Seed', tokens: 1, initialTokens: 1, role: 'internal', anchorVertex: anchorBase + 1 },
      { id: 'C', label: 'Cat', tokens: 1, initialTokens: 1, role: 'internal', anchorVertex: anchorBase + 4 },
      { id: 'T', label: 'Trap', tokens: 1, initialTokens: 1, role: 'out', anchorVertex: anchorBase + 6 },
    ],
    transitions: [
      { id: 'T1', label: 'AutoCat', rate: 1.0, bias: 0.15, spectralCoupling: 1.0 },
      { id: 'T2', label: 'Commit', rate: 0.65, bias: 0.0, spectralCoupling: 0.7 },
      { id: 'T3', label: 'Replenish', rate: 0.85, bias: 0.1, spectralCoupling: 0.6 },
    ],
    arcs: [
      { from: 'A', to: 'T1', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'B', to: 'T1', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'C', to: 'T1', dir: 'p2t', kind: 'read', weight: 1 },
      { from: 'T1', to: 'B', dir: 't2p', kind: 'normal', weight: 2 },
      { from: 'B', to: 'T2', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'T2', to: 'T', dir: 't2p', kind: 'normal', weight: 1 },
      { from: 'T', to: 'T3', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'T3', to: 'A', dir: 't2p', kind: 'normal', weight: 1 },
      { from: 'T3', to: 'T', dir: 't2p', kind: 'normal', weight: 1 },
    ],
    inBoundary: ['A'],
    outBoundary: ['T'],
  };
}

// Helper for unit testing classic Petri motifs explicitly
export function createTextbookMotifNet() {
  // Contains:
  // - Siphon {B} (only T_auto produces into B and it consumes B)
  // - Trap {T} (T_trap consumes T and produces T)
  // - Confusion motif at P=1, Q=1: A consumes P, C consumes Q, B consumes P+Q
  return {
    places: [
      { id: 'P', label: 'P', tokens: 1, initialTokens: 1, role: 'in', anchorVertex: 0 },
      { id: 'Q', label: 'Q', tokens: 1, initialTokens: 1, role: 'in', anchorVertex: 1 },
      { id: 'B', label: 'B', tokens: 1, initialTokens: 1, role: 'internal', anchorVertex: 2 },
      { id: 'T', label: 'T', tokens: 1, initialTokens: 1, role: 'out', anchorVertex: 3 },
    ],
    transitions: [
      { id: 'A', label: 'A', rate: 0.8, bias: 0, spectralCoupling: 0.5 },
      { id: 'C', label: 'C', rate: 0.8, bias: 0, spectralCoupling: 0.5 },
      { id: 'B_joint', label: 'B_joint', rate: 0.9, bias: 0, spectralCoupling: 0.5 },
      { id: 'T_auto', label: 'T_auto', rate: 0.7, bias: 0, spectralCoupling: 0.5 },
      { id: 'T_trap', label: 'T_trap', rate: 0.7, bias: 0, spectralCoupling: 0.5 },
    ],
    arcs: [
      { from: 'P', to: 'A', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'Q', to: 'C', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'P', to: 'B_joint', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'Q', to: 'B_joint', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'B', to: 'T_auto', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'T_auto', to: 'B', dir: 't2p', kind: 'normal', weight: 2 },
      { from: 'T', to: 'T_trap', dir: 'p2t', kind: 'normal', weight: 1 },
      { from: 'T_trap', to: 'T', dir: 't2p', kind: 'normal', weight: 1 },
    ],
    inBoundary: ['P', 'Q'],
    outBoundary: ['T'],
  };
}
