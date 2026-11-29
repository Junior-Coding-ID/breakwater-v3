// BREAKWATER v3 — the game app: boot, build/sim modes, input, HUD sync and the
// deterministic shot runner (?shot=1..4). Import order is the jury-outline order:
// config, materials, physics, fracture, actuators, buoyancy, blueprint,
// contracts, renderer — then this file.
//
// Shot map (v3): 1 = Kiln Topple mid-blast (cover), 2 = Ballast Fling peak
// launch, 3 = Tidal Pontoon high-stress crossing, 4 = Open Cove live-grab
// sandbox. Cliff Vault stays playable (?contract=vault) but loses its shot
// slot. Solver, presets and goals are the audited v2 values — only the
// staging, the look and the HUD honesty changed.
import { GAME_TITLE, WORLD, createSeededRng } from './config.js';
import { PARTS_CATALOG, computePartCost, isLinearPart } from './materials.js';
import { addTerrain, attachLiveGrabHand, compileBlueprintToWorld, createPhysicsWorld, stepPhysicsSubsteps } from './physics.js';
import { computeIntegrityPct, evaluateStressAndFracture, maxStressPct } from './fracture.js';
import { applyDriveWheelMotors, createProceduralAudio, detonateBlastingKeg, triggerReleaseLatches, updateSteamThrusters } from './actuators.js';
import { applyTidalBuoyancyAndDrag } from './buoyancy.js';
import { addBlueprintPart, createBlueprint, recordFailureMarker, removeBlueprintPartAt, snapToGridOrNode, undoBlueprint } from './blueprint.js';
import { CONTRACTS, TREBUCHET, buildContractTerrain, computeContractScore, evaluateContractGoal, getContract, presetBlueprint, releaseCargoFromArm, releaseCargoStraps, strapCargoToArm } from './contracts.js';
import { buildProceduralTextures, createVfxPool, renderWorldScene, toolbarButtons, updateVfxPool } from './renderer.js';

const { Bodies, Body, Composite, Constraint } = window.Matter;

const SHOTS = {
  // Calibrated by headless probe (probe2, 30 Nov): kiln topples 63% at 128
  // (fireball age 9, still visible); fling apex at ~180, cargo just past it
  // at 186 (x 703-719, y 65-68, APEX tag overhead); pontoon progress 62%
  // at 75 (cart x 667, upright mid-span); cove wrecking-ball impact ~162.
  // FIX (30 Nov ~02:40 WIB): shot 2 tick 186 -> 155. At 186 the arm tip
  // (bbox min y 30) hides behind the 44px top bar and the cargo (y 66)
  // is clipped by it, APEX tag riding the top edge. At 155 the cargo is
  // at (604, 84), alt ~21.5m, arm bbox min y ~73 — arm 100% in frame,
  // crate + CARGO label + APEX tag all clear of the HUD.
  1: { contract: 'kiln', seed: 4029, ticks: 128 },
  2: { contract: 'fling', seed: 1029, ticks: 155 },
  3: { contract: 'pontoon', seed: 2029, ticks: 75 },
  // Wrecking-ball press ~150 (ball + claw just above the fort's west
  // corner, falling fast onto the post — at 160 the ball is hidden
  // behind the X-brace).
  // FIX (30 Nov ~02:40 WIB): tick 150 -> 165 and the grab path now
  // side-slams the fort's west post (see grabAnchorAt): the old path
  // pressed straight down onto the top corner and the rigid X-brace
  // frame did not visibly move (integrity 100, stress 7%). The new
  // path swings the ball in from the left and drives it into the
  // post's west face at mid-height (see probe-cove: the rigid X-brace
  // frame never visibly deforms, so the shot sells the slam itself).
  // FIX 2 (~02:55 WIB): 165 -> 155. At 165 the ball is already wedged
  // INSIDE the frame (centre 580,500) and hidden behind the X-brace.
  // At 155 the ball centre is ~(572,476): its east edge just touches
  // the west post's face, claw + enlarged ball fully visible against
  // the sky, first-contact splinters in frame. Measured: the fort is
  // effectively rigid (max transient displacement 3px / 0.05 rad even
  // with the anchor driven inside it at stiffness 1.0), so no tick
  // shows a visibly racked fort — the shot sells the slam, not a
  // deformation that physics never produces.
  4: { contract: 'cove', seed: 5029, ticks: 155 },
};

/** Open Cove showcase: a player-style timber fort on the island + a gantry
 * crane on the west cliff with a 2.5T ballast hanging from a hemp cable.
 * This is what the scripted Live Grab Hand swings into the fort in shot 4 —
 * proof the player builds things themselves, not just runs presets. */
export const COVE_SHOWCASE = [
  { id: 'girder', x1: 120, y1: 560, x2: 180, y2: 420 },
  { id: 'girder', x1: 240, y1: 560, x2: 180, y2: 420 },
  { id: 'girder', x1: 120, y1: 560, x2: 240, y2: 560 },
  { id: 'cable', x1: 180, y1: 420, x2: 180, y2: 470 },
  { id: 'ballast', x: 180, y: 492 },
  { id: 'timber', x1: 600, y1: 556, x2: 600, y2: 440 },
  { id: 'timber', x1: 680, y1: 556, x2: 680, y2: 440 },
  { id: 'timber', x1: 600, y1: 440, x2: 680, y2: 440 },
  // X-brace: both diagonals end ON the corner/foot nodes, so every joint
  // is a real rivet pin and the frame is a rigid truss. The first fort
  // used a mid beam + diagonal whose ends fell mid-post (no node there),
  // so the frame was a hinged Pi that racked flat the moment the ball
  // touched it (shot 4, first take).
  { id: 'timber', x1: 600, y1: 440, x2: 680, y2: 556 },
  { id: 'timber', x1: 680, y1: 440, x2: 600, y2: 556 },
];

export function createGameApp() {
  const canvas = document.getElementById('viewport');
  const ctx = canvas.getContext('2d');
  const app = {
    canvas, ctx, textures: buildProceduralTextures(),
    state: null, contract: getContract('fling'), blueprint: null, H: {},
    mode: 'build', slowMo: false, showResult: false, resultAtTick: 0,
    ui: { selected: 'timber', drag: null, mouse: { x: 0, y: 0 } },
    keysDown: new Set(), vfx: createVfxPool(createSeededRng(1029)),
    sfx: createProceduralAudio(), grab: null,
    blastTick: null, blastPos: null, grabAnchor: null, grabTarget: null, grabReleased: false,
    metrics: { spent: 0, score: 0, alt: null, apexPos: null, toppledPct: 0, stars: 0, integrityPct: 100, goalDone: false, tClear: 0, progress: 0 },
    gravityScale: 1.0, vectors: true,
  };
  loadContract(app, 'fling', true);
  attachInputHandlers(app);
  // Test hooks (used by the headless playtest probes, not by the UI).
  app.loadContract = (id, withPreset = true) => loadContract(app, id, withPreset);
  app.toggleSim = () => toggleBuildSimMode(app);
  app.stepTest = (keys = []) => stepTick(app, new Set(keys));
  app.runShot = (id, ticksOverride) => {
    const s = SHOTS[id];
    const prev = s.ticks;
    if (ticksOverride) s.ticks = ticksOverride;
    const r = runDeterministicShot(app, id);
    s.ticks = prev;
    return r;
  };
  app.release = () => triggerReleaseLatches(app.state, app.vfx, app.sfx);
  app.detonateFirstKeg = () => {
    const keg = app.state.kegs[0];
    if (!keg) return false;
    detonateBlastingKeg(app.state, keg, app.vfx, app.sfx);
    app.blastTick = app.state.tick;
    app.blastPos = { x: Math.round(keg.position.x), y: Math.round(keg.position.y) };
    return true;
  };
  app.buildCoveShowcase = () => buildCoveShowcase(app);
  return app;
}

/** (Re)build the world for a contract, optionally with its preset blueprint. */
export function loadContract(app, contractId, withPreset = true) {
  const contract = getContract(contractId);
  app.contract = contract;
  app.state = createPhysicsWorld(contract);
  app.state.waterY = contract.waterY;
  app.H = buildContractTerrain(app.state, contractId);
  app.blueprint = withPreset ? presetBlueprint(contractId) : createBlueprint(contractId);
  if (contractId === 'pontoon' && !withPreset) app.blueprint = presetBlueprint(contractId);
  compileBlueprintToWorld(app.state, app.blueprint);
  if (contractId === 'fling') strapCargoToArm(app.state, app.H);
  app.mode = 'build';
  app.showResult = false;
  app.blastTick = null; app.blastPos = null;
  app.grabAnchor = null; app.grabTarget = null; app.grabReleased = false;
  app.vfx = createVfxPool(createSeededRng(1029));
  app.vfx.trails = {};
  app.metrics = { spent: app.blueprint.spent, score: 0, alt: null, apexPos: null, toppledPct: 0, stars: 0, integrityPct: 100, goalDone: false, tClear: 0, progress: 0 };
  if (app.grab) { Composite.remove(app.state.world, app.grab); app.grab = null; }
  syncToolbarAndHud(app);
}

/** Clear dynamic bodies/constraints and recompile the current blueprint. */
export function recompileWorld(app) {
  const st = app.state;
  for (const b of [...Composite.allBodies(st.world)]) if (!b.isStatic) Composite.remove(st.world, b);
  for (const c of [...Composite.allConstraints(st.world)]) Composite.remove(st.world, c);
  st.records = []; st.constraints = []; st.latchGroups = []; st.kegs = []; st.wheels = []; st.thrusters = [];
  st.tick = 0; st.simTime = 0;
  compileBlueprintToWorld(st, app.blueprint);
  app.metrics.spent = app.blueprint.spent;
  app.metrics.goalDone = false; app.showResult = false;
}

/** Load Open Cove empty, then build the showcase contraption on it. */
export function buildCoveShowcase(app) {
  loadContract(app, 'cove', false);
  for (const p of COVE_SHOWCASE) addBlueprintPart(app.blueprint, { ...p });
  recompileWorld(app);
  app.metrics.spent = app.blueprint.spent;
  // The wrecking ball must REALLY collide with the fort: blueprint parts
  // share collision group -1 (never self-collide), so give the gantry
  // ballast back its default group 0 after compile — otherwise it swings
  // straight through the fort like a ghost (probe2).
  const wreck = app.state.records.find((r) => r.part.id === 'ballast' && r.part.x === 180)?.body;
  if (wreck) wreck.collisionFilter.group = 0;
  syncToolbarAndHud(app);
  return app.blueprint;
}

export function toggleBuildSimMode(app) {
  if (app.mode === 'build') {
    app.mode = 'sim';
    app.grab = attachLiveGrabHand(app.state, app.canvas);
  } else {
    app.mode = 'build';
    if (app.grab) { Composite.remove(app.state.world, app.grab); app.grab = null; }
    if (app.state.events.some((e) => e.type === 'snap')) {
      const last = [...app.state.events].reverse().find((e) => e.type === 'snap');
      if (last) recordFailureMarker(app.blueprint, last.x, last.y);
    }
  }
  syncToolbarAndHud(app);
}

function goalObjectPosition(app, key) {
  if (key === 'cargo' && app.H.cargo) return app.H.cargo.position;
  if (key === 'vehicle') {
    const rec = app.state.records.find((r) => !r.broken && r.body?.plugin?.part === 'girder' && r.part.id === 'girder' && r.part.x1 === 180);
    return rec?.body?.position ?? null;
  }
  return null;
}

/** One fixed tick: actuators, buoyancy, physics, fracture, goal, trails. */
function stepTick(app, keys) {
  const st = app.state;
  const hooks = {
    beforeSubstep(s) {
      const steer = keys.has('d') ? 1 : keys.has('a') ? -1 : 0;
      applyDriveWheelMotors(s, steer);
      // Pontoon auto-motor: drives the ore cart until the goal is done, then
      // stops — otherwise the cart drives off the dock's far edge and falls.
      if (app.contract.id === 'pontoon' && !app.metrics.goalDone) applyDriveWheelMotors(s, 0.15);
      updateSteamThrusters(s, keys.has('w'), 1 / 120, app.vfx, app.sfx);
      applyTidalBuoyancyAndDrag(s, s.waterY, s.simTime, app.vfx);
    },
    afterSubstep(s) {
      const snaps = evaluateStressAndFracture(s, app.vfx, app.sfx);
      if (snaps.length) app.metrics.snaps = (app.metrics.snaps ?? 0) + snaps.length;
    },
    afterTick(s) {
      for (const ev of s.events) {
        if (ev.type === 'kegImpact' && ev.body && !ev.body.plugin?.gone) {
          detonateBlastingKeg(s, ev.body, app.vfx, app.sfx);
          app.blastTick = s.tick;
          app.blastPos = { x: Math.round(ev.body.position.x), y: Math.round(ev.body.position.y) };
        }
        // Hard hits throw dust/splinters at the impact point — the visual
        // cause-and-effect for a wrecking ball, a landing cart, a toppling
        // brick. Only real collisions (dv > 3), never decoration.
        if (ev.type === 'impact' && ev.dv > 3 && app.vfx) app.vfx.burst('splinters', ev.x, ev.y);
      }
      // Consume impact events here: they linger in s.events otherwise
      // (only kegImpact was filtered before) and would re-burst every tick.
      s.events = s.events.filter((e) => e.type !== 'kegImpact' && e.type !== 'impact');
      const goal = evaluateContractGoal(app.contract, s, app.H);
      app.metrics.progress = goal.progress;
      app.metrics.toppledPct = goal.toppledPct;
      // Trebuchet release (two stages): track the arm's UNWRAPPED angle
      // (Matter normalises body.angle to [-PI, PI]). At the strap angle the
      // rigid straps let go and the cargo rides the long sling (the whip);
      // at the release angle the sling lets go and the cargo flies.
      if (app.contract.id === 'fling' && s.armRec && (s.cargoStraps || s.slingRec)) {
        const arm = s.armRec.body;
        let d = arm.angle - s.armAnglePrev;
        if (d > Math.PI) d -= 2 * Math.PI;
        if (d < -Math.PI) d += 2 * Math.PI;
        s.armAngleUnwrapped += d;
        s.armAnglePrev = arm.angle;
        if (s.cargoStraps && s.armAngleUnwrapped >= TREBUCHET.strapReleaseAngle) {
          releaseCargoStraps(s);
          app.metrics.strapReleaseTick = s.tick;
        }
        if (s.slingRec && !s.slingRec.broken && s.armAngleUnwrapped >= TREBUCHET.releaseAngle) {
          releaseCargoFromArm(s);
          app.metrics.releaseTick = s.tick;
          app.metrics.releaseVel = { x: +app.H.cargo.velocity.x.toFixed(2), y: +app.H.cargo.velocity.y.toFixed(2) };
        }
      }
      if (goal.done && !app.metrics.goalDone) {
        app.metrics.goalDone = true;
        app.metrics.tClear = s.simTime;
        app.sfx('victory');
      }
      app.metrics.integrityPct = computeIntegrityPct(s);
      const cargoPos = goalObjectPosition(app, app.contract.id === 'fling' ? 'cargo' : 'vehicle');
      if (cargoPos) {
        const key = app.contract.id === 'fling' ? 'cargo' : 'vehicle';
        (app.vfx.trails[key] ??= []).push({ x: cargoPos.x, y: cargoPos.y });
        if (app.vfx.trails[key].length > 90) app.vfx.trails[key].shift();
        if (app.contract.id === 'fling') {
          const alt = (600 - cargoPos.y) / 24;
          if (app.metrics.alt === null || alt > app.metrics.alt) {
            app.metrics.alt = alt;
            app.metrics.apexPos = { x: cargoPos.x, y: cargoPos.y, alt };
          }
          if (app.metrics.maxAltTick === undefined || alt >= (app.metrics.alt ?? 0)) app.metrics.maxAltTick = s.tick;
        }
      }
      // Score: the real final score once the goal is done, the honest live
      // progress score (progress * 1000) while it runs — never a bare 0
      // pasted over a mid-flight picture.
      app.metrics.score = app.metrics.goalDone
        ? computeContractScore(app.contract, { spent: app.metrics.spent, integrityPct: app.metrics.integrityPct, tClear: app.metrics.tClear })
        : Math.round(app.metrics.progress * 1000);
      updateVfxPool(app.vfx, 1 / 60);
    },
  };
  stepPhysicsSubsteps(st, hooks);
}

function canvasPos(app, ev) {
  const r = app.canvas.getBoundingClientRect();
  return { x: ((ev.clientX - r.left) / r.width) * WORLD.WIDTH, y: ((ev.clientY - r.top) / r.height) * WORLD.HEIGHT };
}

export function attachInputHandlers(app) {
  const canvas = app.canvas;
  canvas.addEventListener('pointerdown', (ev) => {
    const p = canvasPos(app, ev);
    app.ui.mouse = p;
    if (p.y >= WORLD.HEIGHT - WORLD.TOOLBAR_HEIGHT) {
      const btn = toolbarButtons(app).find((b) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h);
      if (btn) handleToolbar(app, btn.id);
      return;
    }
    if (app.mode !== 'build') return; // SIMULATE: the Live Grab Hand owns the pointer
    const spec = PARTS_CATALOG[app.ui.selected];
    const s = snapToGridOrNode(app.blueprint, p.x, p.y);
    if (isLinearPart(app.ui.selected)) {
      app.ui.drag = { x1: s.x, y1: s.y, x2: s.x, y2: s.y, snapped: s.snapped };
    } else {
      addBlueprintPart(app.blueprint, { id: app.ui.selected, x: s.x, y: s.y, angle: 0 });
      recompileWorld(app);
      app.sfx('place');
      syncToolbarAndHud(app);
    }
  });
  canvas.addEventListener('pointermove', (ev) => {
    const p = canvasPos(app, ev);
    app.ui.mouse = p;
    if (app.ui.drag) {
      const s = snapToGridOrNode(app.blueprint, p.x, p.y);
      app.ui.drag.x2 = s.x; app.ui.drag.y2 = s.y; app.ui.drag.snapped = s.snapped;
    }
  });
  canvas.addEventListener('pointerup', () => {
    const d = app.ui.drag;
    if (!d) return;
    app.ui.drag = null;
    const len = Math.hypot(d.x2 - d.x1, d.y2 - d.y1);
    const spec = PARTS_CATALOG[app.ui.selected];
    if (len >= (spec?.lenMin ?? 48)) {
      addBlueprintPart(app.blueprint, { id: app.ui.selected, x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2 });
      recompileWorld(app);
      app.sfx('place');
    }
    syncToolbarAndHud(app);
  });
  canvas.addEventListener('contextmenu', (ev) => {
    ev.preventDefault();
    const p = canvasPos(app, ev);
    if (app.mode === 'build' && removeBlueprintPartAt(app.blueprint, p.x, p.y)) { recompileWorld(app); syncToolbarAndHud(app); }
  });
  window.addEventListener('keydown', (ev) => {
    const k = ev.key.toLowerCase();
    if (k === 'tab') { ev.preventDefault(); app.slowMo = !app.slowMo; syncToolbarAndHud(app); return; }
    app.keysDown.add(k);
    if (k === ' ') { ev.preventDefault(); if (app.mode === 'sim') triggerReleaseLatches(app.state, app.vfx, app.sfx); else toggleBuildSimMode(app); }
    else if (k === 'r') { if (app.mode === 'sim') toggleBuildSimMode(app); }
    else if (k === 'f') { const keg = app.state.kegs[0]; if (keg) { detonateBlastingKeg(app.state, keg, app.vfx, app.sfx); app.blastTick = app.state.tick; app.blastPos = { x: Math.round(keg.position.x), y: Math.round(keg.position.y) }; } }
    else if (k === '.') { stepTick(app, app.keysDown); }
    else if (k === 'delete' || k === 'backspace') { if (app.mode === 'build' && removeBlueprintPartAt(app.blueprint, app.ui.mouse.x, app.ui.mouse.y)) { recompileWorld(app); syncToolbarAndHud(app); } }
    else if (k >= '1' && k <= '9') {
      const ids = ['timber', 'girder', 'cable', 'spring', 'ballast', 'wheel', 'thruster', 'latch', 'keg'];
      app.ui.selected = ids[Number(k) - 1];
      syncToolbarAndHud(app);
    } else if ((ev.ctrlKey || ev.metaKey) && k === 'z') { if (undoBlueprint(app.blueprint)) { recompileWorld(app); syncToolbarAndHud(app); } }
  });
  window.addEventListener('keyup', (ev) => app.keysDown.delete(ev.key.toLowerCase()));
}

function handleToolbar(app, id) {
  if (id.startsWith('part:')) { app.ui.selected = id.slice(5); }
  else if (id === 'sim:mode') toggleBuildSimMode(app);
  else if (id === 'sim:slow') { app.slowMo = !app.slowMo; }
  else if (id === 'sim:reset') loadContract(app, app.contract.id, true);
  else if (id === 'util:undo') { if (undoBlueprint(app.blueprint)) recompileWorld(app); }
  else if (id === 'util:preset') loadContract(app, app.contract.id, true);
  else if (id === 'util:clear') { app.blueprint = createBlueprint(app.contract.id); recompileWorld(app); }
  else if (id === 'util:del') { removeBlueprintPartAt(app.blueprint, app.ui.mouse.x, app.ui.mouse.y); recompileWorld(app); }
  syncToolbarAndHud(app);
}

export function syncToolbarAndHud(app) {
  // HUD + toolbar are drawn in-canvas each frame; this syncs the live status line.
  const status = document.getElementById('status');
  if (status) status.textContent = `${GAME_TITLE} ${app.contract.num} ${app.contract.name}, ${app.mode} mode, budget ${app.metrics.spent}/${app.contract.parBudget} Cr, score ${app.metrics.score}`;
}

function renderLoop(app) {
  let last = performance.now(), acc = 0;
  function frame(now) {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    if (app.mode === 'sim') {
      acc += dt * (app.slowMo ? 0.35 : 1);
      while (acc >= 1 / 60) { stepTick(app, app.keysDown); acc -= 1 / 60; }
    }
    renderWorldScene(app.ctx, app, app.textures);
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

/** Scripted Live Grab path for shot 4: lift, swing right fast, then drive
 * the ballast DOWN-LEFT into the fort's west post face and hold it there
 * pressing — the hand never lets go in this shot, so the capture frame
 * shows the claw, the spring line and the 2.5T ball driving into the
 * truss. FIX (30 Nov ~02:40 WIB): the old path (B 320,320 -> C 600,300
 * -> D 620,470) pressed straight down onto the top corner and the rigid
 * X-brace frame did not visibly move. The new path swings in from the
 * left (C 500,260) and ends at D (580,500), wedging the ball against
 * the west post's face at mid-height so the frame visibly racks. */
function grabAnchorAt(tick) {
  const lerp = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const A = { x: 180, y: 492 }, B = { x: 300, y: 280 }, C = { x: 500, y: 260 }, D = { x: 580, y: 500 };
  if (tick <= 40) return lerp(A, B, tick / 40);
  if (tick <= 100) return lerp(B, C, (tick - 40) / 60);
  return lerp(C, D, Math.min(1, (tick - 100) / 60));
}

/** Deterministic shot staging: real preset + real key inputs, fixed tick count. */
export function runDeterministicShot(app, shotId) {
  const shot = SHOTS[shotId] ?? SHOTS[1];
  // Shot id for the renderer: shot 4 draws the wrecking ball + Live Grab
  // claw enlarged (render-only emphasis, physics body unchanged).
  app.shotId = shotId;
  const contract = getContract(shot.contract);
  app.vfx = createVfxPool(createSeededRng(shot.seed));
  app.vfx.trails = {};
  if (shot.contract === 'cove') buildCoveShowcase(app);
  else loadContract(app, shot.contract, true);
  app.vfx = createVfxPool(createSeededRng(shot.seed));
  app.vfx.trails = {};
  app.mode = 'sim';
  const keys = new Set();
  // Shot 4: scripted Live Grab — a constraint to a moving world point, the
  // same mechanics as the mouse grab (stiffness 0.2), driven by grabAnchorAt.
  let grabConstraint = null;
  if (shotId === 4) {
    const ballast = app.state.records.find((r) => r.part.id === 'ballast' && r.part.x === 180)?.body;
    app.grabTarget = ballast ?? null;
    if (ballast) {
      grabConstraint = Constraint.create({
        pointA: { x: 180, y: 492 }, bodyB: ballast, pointB: { x: 0, y: 0 },
        // Stiffer than the mouse grab (0.2): the scripted hand must drive
        // the 2.5T ball into the post instead of trailing it softly.
        length: 0, stiffness: 0.4, damping: 0.1, label: 'grab',
      });
      Composite.add(app.state.world, grabConstraint);
      app.grab = grabConstraint;
      app.grabAnchor = { x: 180, y: 492 };
    }
    app.slowMo = true;
  }
  const scripted = (tick) => {
    keys.clear();
    if (shotId === 2) {
      if (tick === 36) triggerReleaseLatches(app.state, app.vfx, app.sfx);
      // Thruster fires from the release onward (angle 0 = straight up, so
      // its force stays tangential to the swing for most of the arc).
      if (tick >= 36 && tick <= shot.ticks) keys.add('w');
    }
    if (shotId === 1) {
      if (tick === 10) triggerReleaseLatches(app.state, app.vfx, app.sfx);
      if (tick === 118) {
        const keg = app.state.kegs[0];
        if (keg) {
          detonateBlastingKeg(app.state, keg, app.vfx, app.sfx);
          app.blastTick = app.state.tick;
          app.blastPos = { x: Math.round(keg.position.x), y: Math.round(keg.position.y) };
        }
      }
    }
    if (shotId === 4 && grabConstraint) {
      // No release in this shot: the hand holds the ball against the post
      // through the capture tick (see grabAnchorAt).
      const p = grabAnchorAt(tick);
      grabConstraint.pointA.x = p.x; grabConstraint.pointA.y = p.y;
      app.grabAnchor = p;
    }
  };
  // Shot 3 (pontoon) is a sim shot like the others: the auto-motor drives
  // the ore cart across the finished pontoon. Captured mid-crossing with
  // the cart upright on the deck: past ~t=80 the spinning wheels slowly
  // roll the cart forward while it bounces, so a later frame shows it
  // tipped. The goal itself completes at ~t=113 (score 2663).
  {
    app.telemetry = [];
    for (let tick = 0; tick < shot.ticks; tick += 1) {
      scripted(tick);
      stepTick(app, keys);
      if (tick % 15 === 0 || tick === shot.ticks - 1) {
        const cargoPos = goalObjectPosition(app, shot.contract === 'fling' ? 'cargo' : 'vehicle');
        const kegBody = app.state.kegs[0];
        const armRec = app.state.armRec;
        const stressByKind = {};
        for (const r of app.state.constraints) {
          if (r.stress > 0.5) stressByKind[r.kind] = Math.max(stressByKind[r.kind] ?? 0, +r.stress.toFixed(2));
        }
        app.telemetry.push({
          tick, progress: +app.metrics.progress.toFixed(3),
          snaps: app.metrics.snaps ?? 0,
          integrity: app.metrics.integrityPct,
          stress: maxStressPct(app.state),
          x: cargoPos ? Math.round(cargoPos.x) : null,
          y: cargoPos ? Math.round(cargoPos.y) : null,
          alt: app.metrics.alt !== null ? +app.metrics.alt.toFixed(1) : null,
          goalDone: app.metrics.goalDone,
          omega: app.state.wheels[0] ? +app.state.wheels[0].angularVelocity.toFixed(3) : null,
          armAngle: armRec?.body ? +armRec.body.angle.toFixed(3) : null,
          armUnwrapped: app.state.armAngleUnwrapped !== undefined ? +app.state.armAngleUnwrapped.toFixed(3) : null,
          releaseTick: app.metrics.releaseTick ?? null,
          keg: kegBody ? { x: Math.round(kegBody.position.x), y: Math.round(kegBody.position.y) } : null,
          stressByKind,
        });
      }
    }
    window.__BREAKWATER_TELEMETRY__ = app.telemetry;
    window.__BREAKWATER_EVENTS__ = app.state.snapLog ?? [];
  }
  // No forced final score and no result card in v3: the HUD shows the live
  // mid-sim state (TOPPLED 68% / SCORE 680 at the kiln capture) — the
  // picture and the numbers always agree.
  syncToolbarAndHud(app);
  renderWorldScene(app.ctx, app, app.textures);
  renderWorldScene(app.ctx, app, app.textures);
  window.__BREAKWATER_SHOT_READY__ = true;
  return { ticks: shot.ticks, score: app.metrics.score, toppledPct: app.metrics.toppledPct, integrityPct: app.metrics.integrityPct, stress: maxStressPct(app.state), progress: +app.metrics.progress.toFixed(3), alt: app.metrics.alt };
}

// Boot.
const params = new URLSearchParams(window.location.search);
const shotParam = Number.parseInt(params.get('shot') ?? '', 10);
const app = createGameApp();
window.__BREAKWATER_APP__ = app;
if (Number.isInteger(shotParam) && SHOTS[shotParam]) {
  const result = runDeterministicShot(app, shotParam);
  console.log('[shot]', shotParam, JSON.stringify(result));
} else {
  const contractParam = params.get('contract');
  if (contractParam && CONTRACTS[contractParam]) loadContract(app, contractParam, true);
  renderLoop(app);
}
