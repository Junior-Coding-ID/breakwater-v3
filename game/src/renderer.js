// BREAKWATER v3 — canvas 2D renderer: golden-hour harbour, 3-layer sea,
// Thermal Stress Glow on every joint, Marine Telemetry overlay, Dark Slate &
// Brass dock. 7 layers, procedural material textures, always-on force
// visualisation (stress glow, joint heat rings, thruster flame, ballistic
// trails, keg fireball + shockwave), in-canvas HUD (44 px, ONE row) +
// toolbar (64 px). No result modal: the HUD itself carries the live score.
import { GAME_TITLE, PALETTE, WORLD } from './config.js';
import { PARTS_CATALOG, PART_ORDER } from './materials.js';
import { maxStressPct } from './fracture.js';

const { Composite } = window.Matter;

/** Four offscreen CanvasPattern textures: cedar, iron girder, basalt, terracotta. */
export function buildProceduralTextures() {
  const mk = (w, h, fn) => {
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    fn(c.getContext('2d'), w, h);
    return c;
  };
  const cedar = mk(96, 24, (g) => {
    g.fillStyle = '#C87D3B'; g.fillRect(0, 0, 96, 24);
    g.strokeStyle = 'rgba(138,84,36,0.75)'; g.lineWidth = 1.5;
    for (let y = 5; y < 24; y += 6) { g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(30, y - 2, 60, y + 2, 96, y); g.stroke(); }
    g.fillStyle = 'rgba(94,61,26,0.5)';
    for (let x = 12; x < 96; x += 24) { g.beginPath(); g.arc(x, 12, 2, 0, 7); g.fill(); }
    g.fillStyle = 'rgba(255,224,163,0.35)'; g.fillRect(0, 0, 96, 2);
  });
  const iron = mk(96, 28, (g) => {
    g.fillStyle = '#4D5B6B'; g.fillRect(0, 0, 96, 28);
    g.fillStyle = '#333E4A'; g.fillRect(0, 0, 96, 4); g.fillRect(0, 24, 96, 4);
    g.fillStyle = '#D4A346';
    for (let x = 10; x < 96; x += 24) { g.beginPath(); g.arc(x, 14, 3, 0, 7); g.fill(); }
    g.strokeStyle = 'rgba(20,26,33,0.6)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(0, 14); g.lineTo(96, 14); g.stroke();
  });
  const basalt = mk(128, 128, (g) => {
    g.fillStyle = '#2A3542'; g.fillRect(0, 0, 128, 128);
    g.fillStyle = '#1A2A38';
    for (let i = 0; i < 14; i += 1) { g.fillRect((i * 37) % 128, (i * 53) % 128, 34, 18); }
    g.strokeStyle = 'rgba(12,18,26,0.55)'; g.lineWidth = 2;
    for (let i = 0; i < 6; i += 1) { g.beginPath(); g.moveTo(0, i * 24); g.lineTo(128, i * 24 + 8); g.stroke(); }
  });
  const terracotta = mk(96, 64, (g) => {
    g.fillStyle = '#A85438'; g.fillRect(0, 0, 96, 64);
    g.fillStyle = '#7C3A24';
    for (let row = 0; row < 2; row += 1) for (let col = -1; col < 3; col += 1) g.fillRect(col * 32 + (row ? 16 : 0), row * 32, 30, 4);
    g.fillRect(0, 30, 96, 4);
  });
  return { cedar, iron, basalt, terracotta };
}

/** VFX pool: seeded particles only — no Math.random() on this path. */
export function createVfxPool(rng) {
  const pool = { rng, parts: [], rings: [], trails: {} };
  pool.burst = (kind, x, y, angle = 0) => spawnVfxBurst(pool, kind, { x, y, angle });
  return pool;
}

export function spawnVfxBurst(vfx, kind, payload) {
  const { x, y } = payload;
  const n = kind === 'blast' ? 26 : kind === 'splinters' ? 14 : kind === 'splash' ? 12 : kind === 'thrust' ? 3 : 6;
  for (let i = 0; i < n; i += 1) {
    const a = vfx.rng.range(0, Math.PI * 2);
    const sp = kind === 'thrust' ? vfx.rng.range(1, 2.5) : vfx.rng.range(1, 5);
    vfx.parts.push({ kind, x, y, vx: Math.cos(a) * sp + (kind === 'thrust' ? -Math.cos(payload.angle ?? 0) * 2 : 0), vy: Math.sin(a) * sp - (kind === 'blast' ? 1 : 0), life: kind === 'blast' ? 26 : 22, max: 26 });
  }
  if (kind === 'blast') vfx.rings.push({ x, y, r: 12, life: 20 });
  if (kind === 'snap') vfx.rings.push({ x, y, r: 6, life: 12 });
  if (vfx.parts.length > 320) vfx.parts.splice(0, vfx.parts.length - 320);
}

export function updateVfxPool(vfx, dtSec) {
  for (const p of vfx.parts) { p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.life -= 1; }
  vfx.parts = vfx.parts.filter((p) => p.life > 0);
  for (const r of vfx.rings) { r.r += 7; r.life -= 1; }
  vfx.rings = vfx.rings.filter((r) => r.life > 0);
}

/** Toolbar button layout (shared by draw + hit-test): 9 parts + 4 utils + 3 sim. */
export function toolbarButtons(app) {
  const y = WORLD.HEIGHT - WORLD.TOOLBAR_HEIGHT + 8, h = 48;
  const btns = [];
  let x = 12;
  for (const id of PART_ORDER) {
    const spec = PARTS_CATALOG[id];
    btns.push({ id: 'part:' + id, x, y, w: 72, h, icon: id, hotkey: String(PART_ORDER.indexOf(id) + 1), label: spec.name.split(' ')[0], sub: (spec.cost ?? spec.baseCost96) + ' Cr', active: app.ui.selected === id });
    x += 76;
  }
  x += 8;
  for (const [id, label] of [['util:del', '✕ Del'], ['util:undo', '↩ Undo'], ['util:preset', '★ Preset'], ['util:clear', '⌫ Clear']]) {
    btns.push({ id, x, y, w: 54, h, label, sub: '' }); x += 58;
  }
  x += 8;
  btns.push({ id: 'sim:mode', x, y, w: 112, h, label: app.mode === 'sim' ? '■ BUILD' : '▶ SIMULATE', sub: app.mode === 'sim' ? 'R' : 'Space', big: true }); x += 120;
  btns.push({ id: 'sim:slow', x, y, w: 58, h, label: app.slowMo ? '0.35× ON' : '0.35×', sub: 'Tab', active: app.slowMo }); x += 66;
  btns.push({ id: 'sim:reset', x, y, w: 68, h, label: '↺ Reset', sub: '', }); x += 76;
  return btns;
}

function bodyStress(state, body) {
  let m = 0;
  for (const r of state.constraints) {
    if ((r.c.bodyA === body || r.c.bodyB === body) && !r.broken) m = Math.max(m, r.stress);
  }
  return m;
}

/** Thermal colour: amber at 0.65, red at 0.85+, lerp between. */
function heatColor(s, alpha = 1) {
  const t = Math.max(0, Math.min(1, (s - 0.65) / 0.35));
  const r = Math.round(245 + (255 - 245) * t);
  const g = Math.round(158 - (158 - 59) * t);
  const b = Math.round(11 + (31 - 11) * t);
  return `rgba(${r},${g},${b},${alpha})`;
}

/** Layer 1 — golden-hour sky, sun with glow, harbour silhouettes. */
function drawGoldenSky(ctx, app) {
  const { state } = app;
  const W = WORLD.WIDTH, H = WORLD.HEIGHT;
  const sky = ctx.createLinearGradient(0, 0, 0, 620);
  sky.addColorStop(0, PALETTE.skyTop); sky.addColorStop(0.55, PALETTE.skyMid); sky.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = sky; ctx.fillRect(0, 0, W, H);
  // Sun + halo.
  const glow = ctx.createRadialGradient(1150, 108, 8, 1150, 108, 150);
  glow.addColorStop(0, 'rgba(255,210,125,0.55)'); glow.addColorStop(1, 'rgba(255,210,125,0)');
  ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(1150, 108, 150, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PALETTE.sun; ctx.beginPath(); ctx.arc(1150, 108, 40, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = PALETTE.sunCore; ctx.beginPath(); ctx.arc(1150, 108, 30, 0, Math.PI * 2); ctx.fill();
  // Far hill on the right horizon.
  ctx.fillStyle = PALETTE.silhouetteFar;
  ctx.beginPath(); ctx.moveTo(980, 600);
  ctx.quadraticCurveTo(1120, 500, 1280, 540); ctx.lineTo(1280, 600); ctx.closePath(); ctx.fill();
  // Lighthouse silhouette, west edge (base hidden behind terrain).
  ctx.fillStyle = PALETTE.silhouette;
  ctx.beginPath(); ctx.moveTo(48, 600); ctx.lineTo(56, 360); ctx.lineTo(84, 360); ctx.lineTo(92, 600); ctx.closePath(); ctx.fill();
  ctx.fillRect(50, 348, 40, 12); // gallery
  ctx.fillRect(58, 322, 24, 26); // lamp room
  ctx.fillStyle = PALETTE.sun; ctx.fillRect(64, 330, 12, 12); // lamp
  ctx.fillStyle = 'rgba(255,210,125,0.10)';
  ctx.beginPath(); ctx.moveTo(70, 336); ctx.lineTo(420, 250); ctx.lineTo(420, 420); ctx.closePath(); ctx.fill();
  // Dock crane silhouette, east edge.
  ctx.fillStyle = PALETTE.silhouette;
  ctx.fillRect(1196, 380, 12, 220); ctx.fillRect(1240, 420, 12, 180);
  ctx.beginPath(); ctx.moveTo(1196, 392); ctx.lineTo(1252, 420); ctx.lineTo(1252, 432); ctx.lineTo(1196, 404); ctx.closePath(); ctx.fill();
  ctx.beginPath(); ctx.moveTo(1202, 386); ctx.lineTo(1080, 470); ctx.lineTo(1084, 480); ctx.lineTo(1206, 396); ctx.closePath(); ctx.fill();
  ctx.fillRect(1078, 478, 3, 60); ctx.fillStyle = PALETTE.brass; ctx.fillRect(1073, 536, 12, 10);
  void state;
}

function drawSea(ctx, app) {
  const { state } = app;
  const W = WORLD.WIDTH, H = WORLD.HEIGHT;
  const crest = (x, dy, ph) => state.waterY + dy + 4 * Math.sin(0.018 * x + ph + 2.2 * state.simTime);
  // Back layer.
  ctx.fillStyle = PALETTE.sea;
  ctx.beginPath(); ctx.moveTo(0, crest(0, 0, 0));
  for (let x = 0; x <= W; x += 32) ctx.lineTo(x, crest(x, 0, 0));
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  // Mid layer.
  ctx.fillStyle = PALETTE.seaMid;
  ctx.beginPath(); ctx.moveTo(0, crest(0, 16, 1.3));
  for (let x = 0; x <= W; x += 32) ctx.lineTo(x, crest(x, 16, 1.3));
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  // Deep layer.
  ctx.fillStyle = PALETTE.seaDeep;
  ctx.beginPath(); ctx.moveTo(0, crest(0, 38, 2.6));
  for (let x = 0; x <= W; x += 32) ctx.lineTo(x, crest(x, 38, 2.6));
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.closePath(); ctx.fill();
  // Foam crest + whitecaps.
  ctx.strokeStyle = 'rgba(240,247,244,0.75)'; ctx.lineWidth = 2.5;
  ctx.beginPath();
  for (let x = 0; x <= W; x += 16) { const y = crest(x, 0, 0); if (x === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y); }
  ctx.stroke();
  ctx.fillStyle = 'rgba(240,247,244,0.5)';
  for (let x = 40; x < W; x += 130) {
    const y = crest(x, 0, 0);
    ctx.beginPath(); ctx.ellipse(x, y + 3, 16, 3, 0, 0, Math.PI * 2); ctx.fill();
  }
}

export function renderWorldScene(ctx, app, textures) {
  const { state, contract } = app;
  const W = WORLD.WIDTH, H = WORLD.HEIGHT;
  drawGoldenSky(ctx, app);
  // Layer 2 — build grid + LAST SNAP markers.
  if (app.mode === 'build') {
    ctx.fillStyle = 'rgba(240,247,244,0.16)';
    for (let x = 24; x < W; x += 24) for (let y = 64; y < 656; y += 24) { ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill(); }
    for (const m of app.blueprint.failureMarkers) {
      ctx.strokeStyle = PALETTE.red; ctx.lineWidth = 2.5; ctx.setLineDash([6, 5]);
      ctx.beginPath(); ctx.arc(m.x, m.y, 24, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = PALETTE.red; ctx.font = 'bold 12px sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('LAST SNAP', m.x, m.y - 30);
    }
  }
  // Layer 3 — sea, terrain, parts, joints.
  drawSea(ctx, app);
  for (const b of Composite.allBodies(state.world)) drawBody(ctx, b, state, textures, app);
  for (const c of Composite.allConstraints(state.world)) drawConstraint(ctx, c, state);
  drawJointHeat(ctx, app);
  // Layer 5 — fireball, trails, VFX.
  drawFireball(ctx, app);
  for (const [key, trail] of Object.entries(app.vfx.trails)) {
    if (trail.length < 2) continue;
    ctx.strokeStyle = '#FFE27A'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(trail[0].x, trail[0].y);
    for (const p of trail) ctx.lineTo(p.x, p.y);
    ctx.stroke();
  }
  for (const p of app.vfx.parts) {
    const a = Math.max(0, p.life / 26);
    ctx.fillStyle = p.kind === 'blast' ? `rgba(245,158,11,${a})` : p.kind === 'thrust' ? `rgba(249,115,22,${a})` : p.kind === 'splash' ? `rgba(240,247,244,${a})` : p.kind === 'splinters' ? `rgba(200,125,59,${a})` : `rgba(255,255,255,${a})`;
    ctx.fillRect(p.x - 2, p.y - 2, 4, 4);
  }
  for (const r of app.vfx.rings) {
    ctx.strokeStyle = `rgba(245,158,11,${r.life / 20})`; ctx.lineWidth = 4;
    ctx.beginPath(); ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2); ctx.stroke();
  }
  // Demolition line (Kiln Topple) at y=456: the chimney only falls 72 px to
  // the floor (y=612), so a line at y=540 could almost never be crossed.
  if (contract.id === 'kiln') {
    ctx.strokeStyle = PALETTE.green; ctx.lineWidth = 3; ctx.setLineDash([12, 8]);
    ctx.beginPath(); ctx.moveTo(840, 456); ctx.lineTo(1160, 456); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = PALETTE.green; ctx.font = 'bold 15px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText('DEMOLITION LINE', 848, 446);
  }
  // Goal pill under the HUD: the contract's problem must read in 2 seconds.
  ctx.fillStyle = 'rgba(21,30,40,0.88)';
  ctx.strokeStyle = PALETTE.dockBorder; ctx.lineWidth = 1;
  ctx.font = 'italic 15px sans-serif';
  const goalText = 'GOAL: ' + contract.goal;
  const gw = ctx.measureText(goalText).width + 24;
  ctx.beginPath(); ctx.roundRect(16, 52, gw, 26, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#FFE0A3'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(goalText, 28, 66);
  if (contract.id === 'fling') drawElevationScale(ctx, app);
  if (contract.id === 'fling' && app.metrics.apexPos) drawApexTag(ctx, app);
  if (contract.id === 'cove' && app.mode === 'sim') drawSandboxPanel(ctx, app);
  if (app.grabAnchor) drawGrabHand(ctx, app);
  if (app.mode === 'build' && app.ui.drag) drawGhost(ctx, app);
  drawHud(ctx, app);
  drawToolbar(ctx, app);
}

/** Joint heat rings: every live joint at >=65% stress glows amber->red. */
function drawJointHeat(ctx, app) {
  for (const r of app.state.constraints) {
    if (r.broken || r.stress < 0.65) continue;
    const c = r.c;
    if (!c.bodyA || !c.bodyB) continue;
    const ax = c.bodyA.position.x + (c.pointA?.x ?? 0), ay = c.bodyA.position.y + (c.pointA?.y ?? 0);
    const bx = c.bodyB.position.x + (c.pointB?.x ?? 0), by = c.bodyB.position.y + (c.pointB?.y ?? 0);
    const mx = (ax + bx) / 2, my = (ay + by) / 2;
    ctx.strokeStyle = heatColor(r.stress, 0.85); ctx.lineWidth = 3;
    ctx.beginPath(); ctx.arc(mx, my, 9 + r.stress * 9, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = heatColor(r.stress, 0.25);
    ctx.beginPath(); ctx.arc(mx, my, 9 + r.stress * 9, 0, Math.PI * 2); ctx.fill();
  }
}

/** Keg fireball: drawn from the detonation tick, deterministic. */
function drawFireball(ctx, app) {
  if (app.blastTick === null || app.blastTick === undefined || !app.blastPos) return;
  const age = app.state.tick - app.blastTick;
  if (age < 0 || age > 16) return;
  const r = 26 + age * 8;
  const alpha = 1 - age / 18;
  const g = ctx.createRadialGradient(app.blastPos.x, app.blastPos.y, 4, app.blastPos.x, app.blastPos.y, r);
  g.addColorStop(0, `rgba(255,233,176,${alpha})`);
  g.addColorStop(0.45, `rgba(255,210,125,${alpha * 0.9})`);
  g.addColorStop(0.8, `rgba(245,158,11,${alpha * 0.55})`);
  g.addColorStop(1, 'rgba(245,158,11,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(app.blastPos.x, app.blastPos.y, r, 0, Math.PI * 2); ctx.fill();
}

/** Elevation ruler on the right edge (fling): 5 m per 120 px from sea level. */
function drawElevationScale(ctx, app) {
  const baseY = 600; // sea level for the fling contract
  ctx.strokeStyle = 'rgba(212,163,70,0.9)'; ctx.fillStyle = '#FFE0A3';
  ctx.lineWidth = 2; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle';
  ctx.beginPath(); ctx.moveTo(1262, baseY); ctx.lineTo(1262, baseY - 480); ctx.stroke();
  for (let m = 0; m <= 20; m += 5) {
    const y = baseY - m * 24;
    ctx.beginPath(); ctx.moveTo(1254, y); ctx.lineTo(1268, y); ctx.stroke();
    if (m > 0) ctx.fillText(m + 'm', 1250, y);
  }
  ctx.fillText('SEA', 1250, baseY + 12);
}

/** APEX tag at the cargo's highest point (fling): to the RIGHT of the cargo,
 * so it never covers the crate or the goal pill. */
function drawApexTag(ctx, app) {
  const a = app.metrics.apexPos;
  ctx.save();
  ctx.fillStyle = 'rgba(21,30,40,0.92)';
  ctx.strokeStyle = PALETTE.brass; ctx.lineWidth = 1.5;
  ctx.font = 'bold 14px sans-serif';
  const label = 'APEX ' + a.alt.toFixed(1) + 'm';
  const w = ctx.measureText(label).width + 18;
  // FIX (30 Nov ~03:00 WIB): the tag used to start at a.x+18 / a.y-12,
  // which put its left edge over the crate's right corner at the arm
  // tip. Push it further right and slightly below the apex so the
  // crate stays fully visible beside the tag.
  let x = a.x + 30;
  if (x + w > WORLD.WIDTH - 12) x = a.x - 18 - w;
  const y = Math.max(52, a.y + 4);
  ctx.beginPath(); ctx.roundRect(x, y, w, 24, 4); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#FFE27A'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(label, x + 9, y + 13);
  ctx.strokeStyle = '#FFE27A'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(x < a.x ? x + w : x, y + 12); ctx.lineTo(a.x, a.y - 4); ctx.stroke();
  ctx.fillStyle = '#FFE27A';
  ctx.beginPath(); ctx.moveTo(a.x, a.y - 10); ctx.lineTo(a.x + 6, a.y - 2); ctx.lineTo(a.x, a.y + 6); ctx.lineTo(a.x - 6, a.y - 2); ctx.closePath(); ctx.fill();
  ctx.restore();
}

/** Sandbox telemetry panel (Open Cove, SIMULATE): live control state.
 * Sits mid-right (y 190) so the golden-hour sun stays visible above it. */
function drawSandboxPanel(ctx, app) {
  const x = 976, y = 190, w = 288, h = 132;
  ctx.fillStyle = 'rgba(21,30,40,0.92)';
  ctx.strokeStyle = PALETTE.dockBorder; ctx.lineWidth = 1.5;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 6); ctx.fill(); ctx.stroke();
  ctx.fillStyle = '#FFE0A3'; ctx.font = 'bold 14px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText('SANDBOX · OPEN COVE', x + 14, y + 18);
  ctx.fillStyle = PALETTE.dockBorder; ctx.fillRect(x + 14, y + 32, w - 28, 1);
  const rows = [
    ['Gravity', app.gravityScale.toFixed(1) + 'g'],
    ['Tide', app.state.waterY <= 560 ? 'High' : 'Low'],
    ['Live Grab', app.grab ? 'ON' : (app.grabReleased ? 'RELEASED' : 'OFF')],
    ['Slow-Mo', app.slowMo ? '0.35×' : '1.00×'],
  ];
  ctx.font = '13px sans-serif';
  rows.forEach(([k, v], i) => {
    const ry = y + 52 + i * 20;
    ctx.fillStyle = '#9FB2C3'; ctx.fillText(k, x + 14, ry);
    ctx.fillStyle = '#F0F7F4'; ctx.textAlign = 'right'; ctx.fillText(v, x + w - 14, ry); ctx.textAlign = 'left';
  });
}

/** Live Grab Hand: brass claw + spring line to the grabbed body.
 * FIX (30 Nov ~02:40 WIB): in shot 4 the claw (r 11) was a speck next
 * to the fort. For that shot only it is drawn 2x — render emphasis,
 * the grab constraint is unchanged — so the hand reads at 1280x720. */
function drawGrabHand(ctx, app) {
  const a = app.grabAnchor;
  const t = app.grabTarget?.position;
  if (!t) return;
  const s = app.shotId === 4 && app.contract.id === 'cove' ? 2 : 1;
  ctx.save();
  ctx.strokeStyle = PALETTE.brass; ctx.lineWidth = 3 * s;
  ctx.beginPath();
  const n = 8;
  for (let i = 0; i <= n; i += 1) {
    const tt = i / n, px = a.x + (t.x - a.x) * tt, py = a.y + (t.y - a.y) * tt + (i % 2 ? -5 : 5) * (i > 0 && i < n ? 1 : 0);
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.stroke();
  // Claw: brass ring + three prongs.
  ctx.fillStyle = PALETTE.brass;
  ctx.beginPath(); ctx.arc(a.x, a.y, 11 * s, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = PALETTE.brass; ctx.lineWidth = 3.5 * s;
  for (const ang of [-2.4, -Math.PI / 2, -0.7]) {
    ctx.beginPath(); ctx.moveTo(a.x, a.y);
    ctx.lineTo(a.x + Math.cos(ang) * 20 * s, a.y + Math.sin(ang) * 20 * s); ctx.stroke();
  }
  ctx.fillStyle = PALETTE.ink; ctx.beginPath(); ctx.arc(a.x, a.y, 3.5 * s, 0, Math.PI * 2); ctx.fill();
  ctx.restore();
}

function drawBody(ctx, b, state, textures, app) {
  const { x, y } = b.position;
  const kind = b.plugin?.scenery ?? b.plugin?.part ?? b.label;
  const w = b.plugin?.bw ?? 60, h = b.plugin?.bh ?? 16;
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(b.angle);
  ctx.lineWidth = 2; ctx.strokeStyle = PALETTE.ink;
  if (kind === 'cliff' || kind === 'dock' || kind === 'seastack' || kind === 'island' || kind === 'depot') {
    const pat = ctx.createPattern(textures.basalt, 'repeat');
    ctx.fillStyle = pat ?? PALETTE.basalt;
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = PALETTE.sand; ctx.fillRect(-w / 2, -h / 2, w, 7);
    ctx.fillStyle = 'rgba(255,224,163,0.5)'; ctx.fillRect(-w / 2, -h / 2 + 7, w, 2);
    ctx.restore(); return;
  }
  if (kind === 'anchor') {
    ctx.fillStyle = PALETTE.brass; ctx.beginPath(); ctx.arc(0, 0, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.fillStyle = PALETTE.ink; ctx.beginPath(); ctx.arc(0, 0, 3, 0, Math.PI * 2); ctx.fill();
    ctx.restore(); return;
  }
  if (kind === 'brick' || kind === 'dome' || kind === 'pipe') {
    const pat = ctx.createPattern(textures.terracotta, 'repeat');
    ctx.fillStyle = pat ?? PALETTE.terracotta;
    if (b.circleRadius) { ctx.beginPath(); ctx.arc(0, 0, b.circleRadius, 0, Math.PI * 2); ctx.fill(); ctx.stroke(); }
    else { ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeRect(-w / 2, -h / 2, w, h); }
    ctx.restore(); return;
  }
  const stress = b.plugin?.part ? bodyStress(state, b) : 0;
  const glow = stress >= 0.65 ? heatColor(stress, stress >= 0.85 ? 0.55 : 0.45) : null;
  const rimLight = () => {
    ctx.strokeStyle = 'rgba(255,224,163,0.85)'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(-w / 2 + 2, -h / 2 + 1); ctx.lineTo(w / 2 - 2, -h / 2 + 1); ctx.stroke();
    ctx.strokeStyle = PALETTE.ink; ctx.lineWidth = 2;
  };
  if (b.circleRadius) {
    const r = b.circleRadius;
    // FIX (30 Nov ~02:40 WIB): in shot 4 (Open Cove) the 2.5T wrecking
    // ball (r 21) read as a speck at the fort's corner. Draw it 1.75x
    // for that shot only — render emphasis, the physics body is
    // unchanged — so the slam is legible at 1280x720.
    const bigBall = kind === 'ballast' && app.shotId === 4 && app.contract.id === 'cove';
    const rr = bigBall ? r * 1.75 : r;
    if (kind === 'ballast' || kind === 'ore') {
      ctx.fillStyle = '#2E3742'; ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = PALETTE.brass; ctx.lineWidth = 2; ctx.stroke();
      ctx.fillStyle = '#E8D9B0'; ctx.font = bigBall ? 'bold 20px sans-serif' : 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(kind === 'ore' ? 'ORE' : '2.5T', 0, 0);
    } else if (kind === 'wheel') {
      ctx.fillStyle = '#22262E'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = PALETTE.brass; ctx.lineWidth = 3; ctx.stroke();
      ctx.fillStyle = PALETTE.brass;
      for (let i = 0; i < 4; i += 1) { const a = (i / 4) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(Math.cos(a) * (r - 4), Math.sin(a) * (r - 4)); ctx.stroke(); }
      ctx.beginPath(); ctx.arc(0, 0, 5, 0, Math.PI * 2); ctx.fill();
      if (app.keysDown.has('a') || app.keysDown.has('d')) {
        ctx.strokeStyle = '#FFD970'; ctx.lineWidth = 3;
        ctx.beginPath(); ctx.arc(0, 0, r + 7, -0.6, 0.9); ctx.stroke();
        ctx.fillStyle = '#FFD970'; ctx.beginPath(); ctx.moveTo(Math.cos(0.9) * (r + 7), Math.sin(0.9) * (r + 7)); ctx.lineTo(Math.cos(0.9) * (r + 7) + 8, Math.sin(0.9) * (r + 7)); ctx.lineTo(Math.cos(0.9) * (r + 7), Math.sin(0.9) * (r + 7) + 8); ctx.fill();
      }
    } else if (kind === 'keg') {
      ctx.fillStyle = '#4A3220'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#C0392B'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(0, 0, r - 5, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#F0F7F4'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('✹', 0, 1);
    } else {
      ctx.fillStyle = '#888'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    }
    if (glow) { ctx.fillStyle = glow; ctx.beginPath(); ctx.arc(0, 0, rr, 0, Math.PI * 2); ctx.fill(); }
    ctx.restore(); return;
  }
  if (kind === 'timber' || kind === 'cargo') {
    const pat = ctx.createPattern(textures.cedar, 'repeat');
    ctx.fillStyle = pat ?? PALETTE.cedar;
    ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeRect(-w / 2, -h / 2, w, h);
    rimLight();
    if (kind === 'cargo') {
      ctx.fillStyle = '#B0663A'; ctx.fillRect(-w / 2, -3, w, 6);
      ctx.fillStyle = '#F0F7F4'; ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('CARGO', 0, -h / 2 - 10);
    }
  } else if (kind === 'girder' || kind === 'cart') {
    const pat = ctx.createPattern(textures.iron, 'repeat');
    ctx.fillStyle = pat ?? PALETTE.iron;
    ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeRect(-w / 2, -h / 2, w, h);
    rimLight();
  } else if (kind === 'thruster') {
    ctx.fillStyle = '#B0663A'; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#5E1A10'; ctx.fillRect(-w / 2 - 6, -h / 2 + 4, 8, h - 8);
    ctx.fillStyle = '#F0F7F4'; ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('STEAM', 2, 0);
  } else if (kind === 'barge') {
    const pat = ctx.createPattern(textures.cedar, 'repeat');
    ctx.fillStyle = pat ?? PALETTE.cedar;
    ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeRect(-w / 2, -h / 2, w, h);
    rimLight();
    // FIX (30 Nov ~02:40 WIB): the label used to sit at the barge centre
    // (x 0), exactly where the beacon mast stands — the mast occluded the
    // middle of the text. Offset it to the barge's west half, clear of the
    // mast (mast at x 0, label centre at -w/2+120).
    ctx.fillStyle = '#D9B23A'; ctx.font = 'bold 13px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('▼ BEACON BARGE ▼', -w / 2 + 120, -h / 2 - 8);
  } else if (kind === 'beacon') {
    ctx.fillStyle = PALETTE.gold; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#F4E9C8'; ctx.beginPath(); ctx.arc(0, -h / 2 - 8, 10, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  } else {
    ctx.fillStyle = '#888'; ctx.fillRect(-w / 2, -h / 2, w, h); ctx.strokeRect(-w / 2, -h / 2, w, h);
  }
  if (glow) {
    ctx.fillStyle = glow; ctx.fillRect(-w / 2, -h / 2, w, h);
    if (stress >= 0.85) {
      ctx.strokeStyle = PALETTE.red; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(-w / 4, -h / 2); ctx.lineTo(0, h / 2); ctx.lineTo(w / 4, -h / 2); ctx.stroke();
    }
  }
  ctx.restore();
}

function drawConstraint(ctx, c, state) {
  if (!c.bodyA || !c.bodyB) return;
  // Internal rigging (straps, sling, mooring, anchor pegs) is never drawn:
  // v2 drew their pins as stray yellow-black dots with no parent beam.
  if (c.label === 'strap' || c.label === 'sling' || c.label === 'mooring' || c.label === 'anchor') return;
  const pt = (body, p) => ({ x: body.position.x + p.x, y: body.position.y + p.y });
  const a = pt(c.bodyA, c.pointA ?? { x: 0, y: 0 }), b = pt(c.bodyB, c.pointB ?? { x: 0, y: 0 });
  const rec = state.constraints.find((r) => r.c === c);
  const s = rec?.stress ?? 0;
  if (c.label === 'pin' || c.label === 'axle') {
    // A pin only reads when both ends sit on live part bodies.
    if (!c.bodyA.plugin?.part || !c.bodyB.plugin?.part) return;
    ctx.fillStyle = '#141A21'; ctx.beginPath(); ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = s >= 0.65 ? heatColor(s) : '#E8E0C8'; ctx.beginPath(); ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 2, 0, Math.PI * 2); ctx.fill();
    return;
  }
  if (c.label === 'latch') {
    ctx.fillStyle = '#D9B23A'; ctx.beginPath(); ctx.arc((a.x + b.x) / 2, (a.y + b.y) / 2, 7, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#141A21'; ctx.lineWidth = 2; ctx.stroke();
    return;
  }
  if (c.label === 'spring') {
    ctx.strokeStyle = s >= 0.65 ? heatColor(s) : '#D4A346'; ctx.lineWidth = 3; ctx.beginPath();
    const n = 8;
    for (let i = 0; i <= n; i += 1) {
      const t = i / n, px = a.x + (b.x - a.x) * t, py = a.y + (b.y - a.y) * t + (i % 2 ? -6 : 6) * (i > 0 && i < n ? 1 : 0);
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    }
    ctx.stroke(); return;
  }
  if (c.label === 'cable') {
    const dist = Math.hypot(b.x - a.x, b.y - a.y);
    ctx.strokeStyle = s >= 0.65 ? heatColor(s) : '#3A2F24'; ctx.lineWidth = 3; ctx.beginPath();
    if (dist < (c.length ?? 0) - 4) {
      const mx = (a.x + b.x) / 2, my = Math.max(a.y, b.y) + 14;
      ctx.moveTo(a.x, a.y); ctx.quadraticCurveTo(mx, my, b.x, b.y);
    } else { ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); }
    ctx.stroke();
  }
}

function drawGhost(ctx, app) {
  const d = app.ui.drag;
  if (!d) return;
  const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
  const spec = PARTS_CATALOG[app.ui.selected];
  ctx.save();
  ctx.strokeStyle = '#2E7D46'; ctx.fillStyle = 'rgba(46,125,70,0.35)'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(d.x1, d.y1); ctx.lineTo(d.x2, d.y2); ctx.stroke();
  ctx.beginPath(); ctx.arc(d.x2, d.y2, 5, 0, Math.PI * 2); ctx.fill();
  const meters = (len / 24).toFixed(1);
  const cost = spec?.kind === 'linear' ? Math.max(15, 5 * Math.round((spec.baseCost96 * (len / 96)) / 5)) : (spec?.cost ?? 0);
  const label = `${Math.round(len)}px (${meters}m) · ${cost} Cr · ${d.snapped ? 'SNAP' : 'GRID'}`;
  ctx.font = 'bold 16px sans-serif';
  const w = ctx.measureText(label).width + 20;
  ctx.fillStyle = 'rgba(21,30,40,0.88)'; ctx.fillRect(d.x2 + 12, d.y2 - 34, w, 28);
  ctx.fillStyle = '#FFE0A3'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  ctx.fillText(label, d.x2 + 22, d.y2 - 19);
  ctx.restore();
}

/** One-row top bar (44 px): title + contract + budget left, live telemetry right. */
function drawHud(ctx, app) {
  const { contract, metrics } = app;
  ctx.fillStyle = PALETTE.dock; ctx.fillRect(0, 0, WORLD.WIDTH, WORLD.HUD_HEIGHT);
  ctx.fillStyle = PALETTE.dockBorder; ctx.fillRect(0, WORLD.HUD_HEIGHT, WORLD.WIDTH, 2);
  ctx.fillStyle = '#F0F7F4';
  ctx.font = 'bold 16px sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const budget = Number.isFinite(contract.parBudget) ? `${metrics.spent}/${contract.parBudget} Cr` : 'FREE';
  const left = `${GAME_TITLE} · ${contract.num} ${contract.name.toUpperCase()} · BUDGET ${budget}`;
  ctx.fillText(left, 14, 22);
  const stress = maxStressPct(app.state);
  ctx.textAlign = 'right';
  let right = `STRESS ${stress}%`;
  if (contract.id === 'fling' && metrics.alt !== null && metrics.alt !== undefined) right += ` · ALT ${metrics.alt.toFixed(1)}m`;
  if (contract.id === 'kiln') right += ` · TOPPLED ${metrics.toppledPct ?? 0}%`;
  if (contract.id === 'pontoon') right += ` · PROGRESS ${Math.round((metrics.progress ?? 0) * 100)}%`;
  if (contract.id === 'cove') right += app.grab ? ' · LIVE GRAB ON' : (app.grabReleased ? ' · GRAB RELEASED' : ' · FREE PLAY');
  // Score: final when the goal is done, live mid-sim progress score while
  // it runs — never a bare 0 that contradicts the picture. (Cove has no
  // goal: its grab state above is the status, no score is shown.)
  if (contract.id !== 'cove') {
    if (metrics.goalDone) right += ` · SCORE ${metrics.score.toLocaleString('en-US')}`;
    else if ((metrics.progress ?? 0) > 0.005) right += ` · SCORE ${Math.round(metrics.progress * 1000)}`;
    else right += app.mode === 'sim' ? ' · IN FLIGHT' : ' · BUILD';
  }
  if (app.slowMo) right += ' · 0.35×';
  ctx.fillStyle = stress >= 85 ? PALETTE.red : stress >= 65 ? PALETTE.amber : '#E8D9B0';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText(right, WORLD.WIDTH - 14, 22);
}

/** Vector icon per part, drawn inside its toolbar button. */
function drawPartIcon(ctx, id, cx, cy, color) {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  if (id === 'timber') {
    ctx.fillRect(-11, -4, 22, 8);
    ctx.strokeStyle = 'rgba(21,30,40,0.7)'; ctx.lineWidth = 1.5;
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(9, 0); ctx.stroke();
  } else if (id === 'girder') {
    ctx.fillRect(-11, -7, 22, 3); ctx.fillRect(-11, 4, 22, 3); ctx.fillRect(-2, -7, 4, 14);
  } else if (id === 'cable') {
    ctx.beginPath(); ctx.moveTo(-11, -6); ctx.quadraticCurveTo(0, 10, 11, -6); ctx.stroke();
  } else if (id === 'spring') {
    ctx.beginPath(); ctx.moveTo(-11, 0);
    for (let i = 1; i <= 6; i += 1) ctx.lineTo(-11 + (22 * i) / 6, i % 2 ? -7 : 7);
    ctx.stroke();
  } else if (id === 'ballast') {
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = PALETTE.dock; ctx.lineWidth = 1.5; ctx.stroke();
  } else if (id === 'wheel') {
    ctx.beginPath(); ctx.arc(0, 0, 9, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(-9, 0); ctx.lineTo(9, 0); ctx.moveTo(0, -9); ctx.lineTo(0, 9); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, 2.5, 0, Math.PI * 2); ctx.fill();
  } else if (id === 'thruster') {
    ctx.beginPath(); ctx.moveTo(0, -9); ctx.lineTo(8, 6); ctx.lineTo(-8, 6); ctx.closePath(); ctx.fill();
    ctx.beginPath(); ctx.moveTo(0, 8); ctx.lineTo(0, 12); ctx.stroke();
  } else if (id === 'latch') {
    ctx.beginPath(); ctx.arc(0, -2, 5, Math.PI, 0); ctx.stroke();
    ctx.fillRect(-6, -2, 12, 9);
  } else if (id === 'keg') {
    ctx.beginPath(); ctx.arc(0, 1, 8, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.moveTo(5, -6); ctx.lineTo(9, -11); ctx.stroke();
    ctx.fillStyle = PALETTE.dock; ctx.font = 'bold 8px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('✹', 0, 2);
  }
  ctx.restore();
}

function drawToolbar(ctx, app) {
  const y0 = WORLD.HEIGHT - WORLD.TOOLBAR_HEIGHT;
  ctx.fillStyle = PALETTE.dock; ctx.fillRect(0, y0, WORLD.WIDTH, WORLD.TOOLBAR_HEIGHT);
  ctx.fillStyle = PALETTE.dockBorder; ctx.fillRect(0, y0, WORLD.WIDTH, 2);
  for (const b of toolbarButtons(app)) {
    ctx.fillStyle = b.active ? '#2A3542' : b.big ? '#2E6F8E' : '#1E2836';
    ctx.strokeStyle = b.active ? PALETTE.brass : '#3A4A5C'; ctx.lineWidth = b.active ? 2 : 1.5;
    ctx.beginPath(); ctx.roundRect(b.x, b.y, b.w, b.h, 5); ctx.fill(); ctx.stroke();
    if (b.icon) {
      drawPartIcon(ctx, b.icon, b.x + b.w / 2, b.y + 19, b.active ? '#FFD27D' : '#E8D9B0');
      ctx.fillStyle = b.active ? '#FFD27D' : '#9FB2C3';
      ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + 38);
      ctx.fillStyle = PALETTE.brass; ctx.font = 'bold 9px sans-serif'; ctx.textAlign = 'right';
      ctx.fillText(b.hotkey, b.x + b.w - 5, b.y + 9); ctx.textAlign = 'center';
      if (b.sub) { ctx.font = '9px sans-serif'; ctx.fillStyle = '#6B7C8C'; ctx.fillText(b.sub, b.x + b.w / 2, b.y + 46); }
    } else {
      ctx.fillStyle = b.active ? '#FFD27D' : b.big ? '#FFF' : '#E8D9B0';
      ctx.font = b.big ? 'bold 13px sans-serif' : 'bold 12px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(b.label, b.x + b.w / 2, b.y + (b.sub ? 17 : 24));
      if (b.sub) { ctx.font = '11px sans-serif'; ctx.fillStyle = b.active ? '#D9C98F' : '#8A97A5'; ctx.fillText(b.sub, b.x + b.w / 2, b.y + 35); }
    }
  }
}
