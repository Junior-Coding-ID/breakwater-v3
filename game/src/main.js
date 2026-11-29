// BREAKWATER — the game loop, input, HUD and staged scenes: the one
// module that touches the DOM. Everything else is pure simulation, so the
// headless harness can run the same game without a browser.

import { CONTRACTS, CONTRACT_META, FIELD } from './config.js';
import { MATERIALS, materialForKey } from './materials.js';
import { partBody, roundBody } from './world.js';
import { createSession, pruneEffects, stepSession } from './physics.js';
import { runStaged, telemetry } from './contracts.js';
import { detonate } from './fracture.js';
import {
  driveCart, driveFlingshot, driveVault, holdCrane, releaseCrane, startFling,
} from './actuators.js';
import { fitCamera, renderWorld } from './render.js';

const M = () => globalThis.Matter;

/** Inline SVG icons for the nine toolbar materials (vector, no files). */
const ICONS = {
  'wood-beam': '<rect x="4" y="10" width="24" height="6" rx="1" fill="#C87D3B" stroke="#5A2E12" stroke-width="1.5"/>',
  'steel-beam': '<rect x="4" y="10" width="24" height="5" rx="1" fill="#4D5B6B" stroke="#1A2A38" stroke-width="1.5"/><circle cx="8" cy="12.5" r="1" fill="#D4A346"/><circle cx="24" cy="12.5" r="1" fill="#D4A346"/>',
  brick: '<rect x="5" y="9" width="22" height="9" rx="1" fill="#A34A2A" stroke="#4A1E10" stroke-width="1.5"/><line x1="16" y1="9" x2="16" y2="18" stroke="#4A1E10" stroke-width="1"/>',
  pontoon: '<rect x="4" y="10" width="24" height="10" rx="4" fill="#2E6B7A" stroke="#123F4D" stroke-width="1.5"/><path d="M6 22 q3 -3 6 0 t6 0 t6 0" stroke="#F0F7F4" stroke-width="1.5" fill="none"/>',
  cable: '<path d="M5 8 q7 10 11 0 t11 0" stroke="#D4A346" stroke-width="2.5" fill="none"/>',
  wheel: '<circle cx="16" cy="16" r="10" fill="none" stroke="#2E3742" stroke-width="4"/><circle cx="16" cy="16" r="2.5" fill="#D4A346"/>',
  crate: '<rect x="7" y="7" width="18" height="18" fill="#C87D3B" stroke="#5A2E12" stroke-width="1.5"/><path d="M7 7 L25 25 M25 7 L7 25" stroke="#5A2E12" stroke-width="1"/>',
  ballast: '<circle cx="16" cy="15" r="10" fill="#2E3742" stroke="#0B2833" stroke-width="1.5"/><circle cx="13" cy="12" r="2" fill="#4D5B6B"/>',
  charge: '<circle cx="16" cy="17" r="9" fill="#8A2A1A" stroke="#4A1E10" stroke-width="1.5"/><path d="M16 8 q2 -5 6 -5" stroke="#F59E0B" stroke-width="2" fill="none"/>',
};

const state = {
  contractId: 'kiln',
  session: null,
  mode: 'build',
  selected: 'wood-beam',
  staged: null,
  camera: null,
  dragging: null,
  pointer: { x: 0, y: 0 },
};

function el(id) {
  return document.getElementById(id);
}

function buildToolbar() {
  const bar = el('toolbar');
  for (const mat of MATERIALS) {
    const b = document.createElement('button');
    b.className = 'tool';
    b.dataset.id = mat.id;
    b.title = `${mat.label} — ${mat.hint}`;
    b.innerHTML = `<svg viewBox="0 0 32 32" width="28" height="28">${ICONS[mat.id] ?? ''}</svg>`
      + `<span class="tool-key">${mat.key}</span><span class="tool-label">${mat.label}</span>`;
    b.addEventListener('click', () => selectMaterial(mat.id));
    bar.appendChild(b);
  }
  const actions = document.createElement('div');
  actions.className = 'toolbar-actions';
  actions.innerHTML = `
    <button id="btn-mode" class="action">▶ SIMULATE</button>
    <button id="btn-fire" class="action">⚡ FIRE</button>
    <button id="btn-reset" class="action">↺ RESET</button>`;
  bar.appendChild(actions);
  el('btn-mode').addEventListener('click', toggleMode);
  el('btn-fire').addEventListener('click', fireAction);
  el('btn-reset').addEventListener('click', () => loadContract(state.contractId));
}

function buildContractTabs() {
  const tabs = el('contract-tabs');
  for (const id of CONTRACTS) {
    const b = document.createElement('button');
    b.className = 'tab';
    b.dataset.id = id;
    b.textContent = CONTRACT_META[id].name;
    b.title = CONTRACT_META[id].blurb;
    b.addEventListener('click', () => loadContract(id));
    tabs.appendChild(b);
  }
}

function selectMaterial(id) {
  state.selected = id;
  for (const b of document.querySelectorAll('.tool')) {
    b.classList.toggle('active', b.dataset.id === id);
  }
}

function loadContract(id) {
  state.contractId = id;
  state.session = createSession(id);
  state.mode = 'build';
  state.dragging = null;
  for (const b of document.querySelectorAll('.tab')) {
    b.classList.toggle('active', b.dataset.id === id);
  }
  el('btn-mode').textContent = '▶ SIMULATE';
  el('contract-name').textContent = CONTRACT_META[id].title;
  el('contract-target').textContent = `TARGET ${CONTRACT_META[id].target.toLocaleString()}`;
  // TOPPLED only means something on the kiln; hide it elsewhere so the
  // one-row top bar never overflows.
  el('hud-toppled').style.display = id === 'kiln' ? '' : 'none';
  updateHud();
}

function toggleMode() {
  state.mode = state.mode === 'build' ? 'simulate' : 'build';
  el('btn-mode').textContent = state.mode === 'build' ? '▶ SIMULATE' : '❚❚ BUILD';
  updateHud();
}

/** The contract's big action: blast, fling, release the ball, drive. */
function fireAction() {
  const s = state.session;
  if (!s) return;
  if (s.contractId === 'kiln' && !s.flags.detonated) {
    detonate(s, s.preset.blastAt);
  } else if (s.contractId === 'fling') {
    startFling(s);
  } else if (s.contractId === 'cove') {
    releaseCrane(s);
  }
  if (state.mode === 'build') toggleMode();
  updateHud();
}

/** Which drive function steps this contract, if any. */
function driveFor(session) {
  const id = session.contractId;
  if (id === 'fling') return driveFlingshot;
  if (id === 'pontoon') return (s) => driveCart(s, s.preset.cart, true);
  if (id === 'vault') return (s) => driveVault(s, s.preset.cart, true);
  if (id === 'cove') return s.flags.craneReleased ? null : holdCrane;
  return null;
}

/** Record the flight path while the crate or cart is in the air. */
function recordTrail(session) {
  const t = session.trail;
  if (t.length > 400) t.shift();
  if (session.contractId === 'fling' && session.flags.released) {
    t.push({ x: session.preset.crate.position.x, y: session.preset.crate.position.y });
  } else if (session.contractId === 'vault') {
    const c = session.preset.cart.chassis;
    if (c.position.x > 520 && c.position.y < FIELD.groundY - 10) {
      t.push({ x: c.position.x, y: c.position.y });
    }
  }
}

function updateHud() {
  const s = state.session;
  if (!s) return;
  const t = telemetry(s);
  el('hud-stress').textContent = `STRESS ${t.stressPct.toFixed(1)}%`;
  el('hud-toppled').textContent = `TOPPLED ${t.toppledPct}%`;
  el('hud-score').textContent = `SCORE ${t.score.toLocaleString()}`;
  el('hud-progress').textContent = `PROGRESS ${Math.round(t.progressPct)}%`;
  el('hud-height').textContent = `HEIGHT ${t.heightM.toFixed(1)} m`;
  const badge = el('hud-status');
  badge.textContent = `${state.mode === 'build' ? 'BUILD' : 'SIMULATE'} · ${t.status}`;
  badge.classList.toggle('hot', t.stressPct > 5);
}

/** Place the selected material at the canvas point (build mode). */
function placeAt(x, y) {
  const s = state.session;
  const mat = MATERIALS.find((m) => m.id === state.selected) ?? MATERIALS[0];
  const px = Math.round(x / 10) * 10;
  const py = Math.round(y / 10) * 10;
  let body;
  if (mat.shape === 'wheel' || mat.shape === 'ball' || mat.shape === 'charge') {
    body = roundBody(mat.id, px, py, mat.w / 2, { role: 'player' });
  } else {
    body = partBody(mat.id, px, py, 0, { role: 'player' });
  }
  M().Composite.add(s.engine.world, body);
  return body;
}

/** The topmost player body under the canvas point, if any. */
function bodyAt(x, y) {
  const s = state.session;
  const found = M().Query.point(M().Composite.allBodies(s.engine.world), { x, y });
  return found.find((b) => b.plugin.bw?.role === 'player') ?? null;
}

function canvasPoint(event) {
  const canvas = el('game');
  const rect = canvas.getBoundingClientRect();
  const cam = state.camera;
  return {
    x: ((event.clientX - rect.left) / rect.width) * canvas.width / cam.scale - cam.x / cam.scale,
    y: ((event.clientY - rect.top) / rect.height) * canvas.height / cam.scale - cam.y / cam.scale,
  };
}

function bindInput() {
  const canvas = el('game');
  canvas.addEventListener('mousedown', (event) => {
    if (state.mode !== 'build') return;
    const p = canvasPoint(event);
    state.pointer = p;
    if (event.button === 2) {
      const hit = bodyAt(p.x, p.y);
      if (hit) M().Composite.remove(state.session.engine.world, hit);
      return;
    }
    const hit = bodyAt(p.x, p.y);
    if (hit) {
      state.dragging = hit;
    } else {
      state.dragging = placeAt(p.x, p.y);
    }
  });
  canvas.addEventListener('mousemove', (event) => {
    const p = canvasPoint(event);
    state.pointer = p;
    if (state.dragging && state.mode === 'build') {
      M().Body.setPosition(state.dragging, p);
      M().Body.setVelocity(state.dragging, { x: 0, y: 0 });
    }
  });
  window.addEventListener('mouseup', () => { state.dragging = null; });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());
  window.addEventListener('keydown', (event) => {
    if (event.key === ' ') {
      event.preventDefault();
      toggleMode();
    } else if (event.key >= '1' && event.key <= '9') {
      const mat = materialForKey(event.key);
      if (mat) selectMaterial(mat.id);
    } else if (event.key === 'r' || event.key === 'R') {
      loadContract(state.contractId);
    } else if (event.key === 'x' || event.key === 'X') {
      fireAction();
    } else if (event.key === 'c' || event.key === 'C') {
      const next = CONTRACTS[(CONTRACTS.indexOf(state.contractId) + 1) % CONTRACTS.length];
      loadContract(next);
    }
  });
}

function loop() {
  const s = state.session;
  if (!s) return;
  if (state.mode === 'simulate' && !s.frozen) {
    stepSession(s, driveFor(s));
    recordTrail(s);
    pruneEffects(s);
  }
  const canvas = el('game');
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  renderWorld(ctx, s, state.camera);
  updateHud();
  requestAnimationFrame(loop);
}

/** A staged scene from the URL (?shot=kiln|fling|pontoon|cove): the exact
 * frozen peak moment, deterministic, for screenshots. */
function runStagedScene(shot) {
  const session = runStaged(shot);
  state.session = session;
  state.contractId = shot;
  state.staged = shot;
  state.mode = 'simulate';
  document.body.dataset.staged = shot;
  document.body.classList.add('staged');
  document.title = `BREAKWATER — ${CONTRACT_META[shot].title}`;
  el('contract-name').textContent = CONTRACT_META[shot].title;
  el('contract-target').textContent = `TARGET ${CONTRACT_META[shot].target.toLocaleString()}`;
  const canvas = el('game');
  const ctx = canvas.getContext('2d');
  renderWorld(ctx, session, state.camera);
  updateHud();
  window.__breakwater = { session, ready: true, shot };
}

function main() {
  const canvas = el('game');
  // The canvas is exactly the 1280x720 field; the HUD top bar and the
  // toolbar are DOM elements above and below it (see index.html).
  canvas.width = FIELD.width;
  canvas.height = FIELD.height;
  state.camera = fitCamera(canvas);
  buildToolbar();
  buildContractTabs();
  bindInput();
  selectMaterial('wood-beam');
  const shot = new URLSearchParams(window.location.search).get('shot');
  if (shot && CONTRACTS.includes(shot) && shot !== 'vault') {
    loadContract(shot);
    runStagedScene(shot);
    return;
  }
  loadContract('kiln');
  requestAnimationFrame(loop);
}

main();
