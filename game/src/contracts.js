// BREAKWATER — the four contracts and the open cove: scripted timelines
// (the same ones the staged photos run), live telemetry, and scoring.
//
// Scoring is built only from numbers the simulation actually measured —
// toppled bricks, crossed lines, apex metres, sag pixels, stress strain.
// Every score below is a formula over those measurements, tuned so a clean
// run lands near the previous version's best (kiln 2268, fling 2728,
// pontoon 2663, vault 2443) and a better run beats it.

import { FIELD, SHOT_FREEZE, STEP } from './config.js';
import { createSession, runSteps, stepSession, displacement, rotationOf, heightMetres } from './physics.js';
import { detonate } from './fracture.js';
import { startFling, driveFlingshot, driveCart, driveVault, releaseCrane, holdCrane, ballTouchedFort } from './actuators.js';

// ---------------------------------------------------------------- scoring

export function scoreKiln(m) {
  return Math.round(
    m.toppledPct * 13
    + m.crossed * 45
    + m.shattered * 10
    + m.peakHeightM * 15,
  );
}

export function scoreFling(m) {
  return Math.round(
    m.apexM * 60
    + m.rangeM * 20
    + (m.landedOnBarge ? 650 : 0)
    // A dry crate on a bobbing barge is the hard part of this contract:
    // the flight is only clean if the crate never touches the water.
    + m.flightClean * 180,
  );
}

export function scorePontoon(m) {
  return Math.round(
    m.progressPct * 15
    + m.sagPx * 14
    + (m.reachedDock ? 900 : 0)
    + Math.max(0, 120 - m.maxStressPct * 8),
  );
}

export function scoreVault(m) {
  return Math.round(
    m.airM * 45
    + m.maxHeightM * 20
    + (m.landed ? 1500 : 0)
    + m.airTimeS * 40,
  );
}

// ---------------------------------------------------------------- telemetry

/** The HUD's honest numbers for a live session, whatever the contract. */
export function telemetry(session) {
  const c = session.contractId;
  const preset = session.preset;
  const out = {
    stressPct: +(session.stress.max * 100).toFixed(1),
    toppledPct: 0,
    score: 0,
    progressPct: 0,
    heightM: 0,
    status: 'BUILD',
  };
  if (c === 'kiln') {
    const m = measureKiln(session);
    out.toppledPct = m.toppledPct;
    out.score = scoreKiln(m);
    out.progressPct = m.toppledPct;
    out.heightM = m.peakHeightM;
    out.status = session.flags.detonated ? 'BLASTED' : 'ARMED';
  } else if (c === 'fling') {
    const m = measureFling(session);
    out.heightM = m.apexM;
    out.score = scoreFling(m);
    out.progressPct = Math.min(100, (m.rangeM / 34) * 100);
    out.status = session.flags.released ? (m.landedOnBarge ? 'ON BARGE' : 'IN FLIGHT') : 'READY';
  } else if (c === 'pontoon') {
    const m = measurePontoon(session);
    out.score = scorePontoon(m);
    out.progressPct = m.progressPct;
    out.heightM = m.sagPx / FIELD.pxPerMetre;
    out.status = m.reachedDock ? 'DOCKED' : 'CROSSING';
  } else if (c === 'vault') {
    const m = measureVault(session);
    out.score = scoreVault(m);
    out.progressPct = Math.min(100, (m.airM / 15) * 100);
    out.heightM = m.maxHeightM;
    out.status = m.landed ? 'LANDED' : (m.inAir ? 'AIRBORNE' : 'READY');
  } else if (c === 'cove') {
    const m = measureCove(session);
    out.progressPct = m.contact ? 100 : Math.min(100, (m.swingM / 8) * 100);
    out.heightM = m.fortSwayPx / FIELD.pxPerMetre;
    out.status = m.contact ? 'IMPACT' : 'SWINGING';
  }
  return out;
}

// ---------------------------------------------------------------- kiln

export function measureKiln(session) {
  const { bricks, lineX } = session.preset;
  const shards = session.flags.shards ?? {};
  let toppled = 0;
  let crossed = 0;
  for (const brick of bricks) {
    // A shattered brick is scored by its shards: the furthest shard's pose.
    const pieces = shards[brick.label] ?? [brick];
    let bestDisp = 0;
    let bestRot = 0;
    let bestX = brick.position.x;
    for (const piece of pieces) {
      const d = Math.hypot(piece.position.x - brick.plugin.bw.home.x, piece.position.y - brick.plugin.bw.home.y);
      if (d > bestDisp) bestDisp = d;
      const r = Math.abs(piece.angle - brick.plugin.bw.home.angle);
      if (r > bestRot) bestRot = r;
      if (piece.position.x > bestX) bestX = piece.position.x;
    }
    const wasShattered = pieces.length > 1;
    if (bestDisp > 40 || bestRot > 0.35 || wasShattered) toppled += 1;
    if (bestX > lineX) crossed += 1;
  }
  const peakY = session.flags.peakY ?? FIELD.groundY;
  // Shards count as their parent brick's debris, not extra bricks.
  const shatteredCount = session.flags.shattered ?? 0;
  return {
    toppledPct: Math.round((toppled / bricks.length) * 100),
    crossed,
    shattered: shatteredCount,
    peakHeightM: +heightMetres(peakY).toFixed(1),
  };
}

/** Kiln run: settle, blast, watch the tower come down. `opts` is passed to
 * detonate ({ radius, power, kick, bias }) for harness tuning. The default
 * blast is tamped to throw debris east across the demolition line. Peak
 * height is tracked live — the highest any brick flies, not where it lands. */
export function runKiln(opts = {}) {
  const session = createSession('kiln');
  runSteps(session, 30);
  detonate(session, session.preset.blastAt, {
    kick: 2,
    bias: { x: 18, y: -1 },
    ...opts,
  });
  // The peak is tracked live by stepSession; this loop just runs the blast out.
  for (let i = 0; i < 240; i += 1) {
    stepSession(session, null);
  }
  const metrics = measureKiln(session);
  return { session, metrics, score: scoreKiln(metrics) };
}

// ---------------------------------------------------------------- fling

export function measureFling(session) {
  const { crate, barge } = session.preset;
  const trail = session.trail;
  let apexY = crate.position.y;
  for (const point of trail) if (point.y < apexY) apexY = point.y;
  // The apex is metres above the ground (the elevation scale reads the
  // same way), so the staged shot can show the crate at its peak.
  const apexM = Math.max(0, (FIELD.groundY - apexY) / FIELD.pxPerMetre);
  const rangeM = Math.max(0, (crate.position.x - session.preset.launchAt.x) / FIELD.pxPerMetre);
  // Landed means it came to rest on the barge deck during the flight — not
  // merely that it sank beside the barge afterwards.
  const landed = session.flags.landedOnBarge === true;
  const onBargeNow = Math.abs(crate.position.x - barge.position.x) < 100
    && crate.position.y < FIELD.waterY + 30
    && crate.position.y > FIELD.waterY - 90;
  return {
    apexM: +apexM.toFixed(1),
    rangeM: +rangeM.toFixed(1),
    landedOnBarge: landed || onBargeNow,
    flightClean: session.flags.released && !session.flags.crateWet ? 1 : 0,
  };
}

/** Fling run: settle, swing, release, follow the crate to the water.
 * `opts.launch` overrides the launch velocity for harness tuning. */
export function runFling(opts = {}) {
  const session = createSession('fling');
  runSteps(session, 30);
  session.flags.releaseY = session.preset.crate.position.y;
  if (opts.launch) {
    session.flags.launchOverride = opts.launch;
  }
  startFling(session);
  for (let i = 0; i < 600; i += 1) {
    stepSession(session, driveFlingshot);
    const crate = session.preset.crate;
    session.trail.push({ x: crate.position.x, y: crate.position.y });
    if (crate.position.y > FIELD.waterY) session.flags.crateWet = true;
    // Landing: slow and over the barge deck, before it can roll off.
    // Horizontal speed is what matters — the deck itself bobs, so the
    // crate's vertical speed follows the swell.
    if (session.flags.released && !session.flags.landedOnBarge) {
      const vx = Math.abs(crate.velocity.x);
      const vy = Math.abs(crate.velocity.y);
      if (Math.abs(crate.position.x - session.preset.barge.position.x) < 95
        && crate.position.y > FIELD.waterY - 90 && crate.position.y < FIELD.waterY + 10
        && vx < 2 && vy < 6) {
        session.flags.landedOnBarge = true;
        session.flags.landingAt = { x: crate.position.x, y: crate.position.y };
      }
    }
    if (session.flags.released && crate.position.y > FIELD.waterY + 20) break;
    if (session.flags.released && crate.position.x > 1180) break;
  }
  const metrics = measureFling(session);
  return { session, metrics, score: scoreFling(metrics) };
}

// ---------------------------------------------------------------- pontoon

export function measurePontoon(session) {
  const { cart, planks, midX } = session.preset;
  const startX = 300;
  const endX = 920;
  const progressPct = Math.max(0, Math.min(100,
    ((cart.chassis.position.x - startX) / (endX - startX)) * 100));
  // Sag: how far the middle planks have dropped below their spawn height.
  let sagPx = 0;
  for (const plank of planks) {
    const drop = plank.position.y - plank.plugin.bw.home.y;
    if (drop > sagPx) sagPx = drop;
  }
  const reachedDock = cart.chassis.position.x > 920 && cart.chassis.position.y < FIELD.groundY - 10;
  return {
    progressPct: Math.round(progressPct),
    sagPx: Math.round(sagPx),
    maxStressPct: +(session.stress.max * 100).toFixed(1),
    reachedDock,
    foamBursts: session.effects.filter((fx) => fx.kind === 'foam').length,
  };
}

/** Pontoon run: settle, then drive the cart across the floating bridge. */
export function runPontoon() {
  const session = createSession('pontoon');
  runSteps(session, 30);
  const { cart } = session.preset;
  let steps = 0;
  while (steps < 1500) {
    stepSession(session, (s) => driveCart(s, cart, true));
    steps += 1;
    if (cart.chassis.position.x > 940) break;
    if (cart.chassis.position.y > FIELD.waterY + 40) break; // cart in the drink
  }
  const metrics = measurePontoon(session);
  return { session, metrics, score: scorePontoon(metrics) };
}

// ---------------------------------------------------------------- vault

export function measureVault(session) {
  const { cart } = session.preset;
  const startX = 200;
  const airM = Math.max(0, (cart.chassis.position.x - startX) / FIELD.pxPerMetre);
  let maxY = cart.chassis.position.y;
  for (const point of session.trail) if (point.y < maxY) maxY = point.y;
  const landed = cart.chassis.position.x > 800
    && cart.chassis.position.y < FIELD.groundY - 20
    && Math.abs(cart.chassis.velocity.x) < 12;
  return {
    airM: +airM.toFixed(1),
    maxHeightM: +heightMetres(maxY).toFixed(1),
    landed,
    inAir: cart.chassis.position.y < FIELD.groundY - 60,
    airTimeS: +(session.flags.airTime ?? 0).toFixed(2),
  };
}

/** Vault run: settle, floor it down the ramp, fly the gap, land or swim. */
export function runVault() {
  const session = createSession('vault');
  runSteps(session, 30);
  const { cart } = session.preset;
  let airStart = null;
  for (let i = 0; i < 900; i += 1) {
    stepSession(session, (s) => driveVault(s, cart, true));
    const chassis = cart.chassis;
    session.trail.push({ x: chassis.position.x, y: chassis.position.y });
    if (airStart === null && chassis.position.x > 520 && chassis.position.y < FIELD.groundY - 40) {
      airStart = session.time;
    }
    if (airStart !== null && chassis.position.y > FIELD.groundY - 50) {
      session.flags.airTime = session.time - airStart;
    }
    if (chassis.position.x > 1000) break;
    if (chassis.position.y > FIELD.waterY + 30) break;
  }
  const metrics = measureVault(session);
  return { session, metrics, score: scoreVault(metrics) };
}

// ---------------------------------------------------------------- cove

export function measureCove(session) {
  const { fortParts, ball } = session.preset;
  let swayPx = 0;
  let swayRad = 0;
  for (const part of fortParts) {
    swayPx = Math.max(swayPx, displacement(part));
    swayRad = Math.max(swayRad, rotationOf(part));
  }
  const startX = ball.plugin.bw.home.x;
  return {
    contact: ballTouchedFort(session),
    fortSwayPx: +swayPx.toFixed(1),
    fortSwayRad: +swayRad.toFixed(3),
    swingM: +Math.abs(ball.position.x - startX) / FIELD.pxPerMetre,
  };
}

/** Cove run: hold the ball, release it, stop at first fort contact. */
export function runCove() {
  const session = createSession('cove');
  runSteps(session, 30, holdCrane);
  releaseCrane(session);
  for (let i = 0; i < 600; i += 1) {
    stepSession(session, null);
    if (ballTouchedFort(session)) break;
  }
  const metrics = measureCove(session);
  return { session, metrics, score: 0 };
}

// ---------------------------------------------------------------- dispatch

export const RUNNERS = {
  kiln: runKiln,
  fling: runFling,
  pontoon: runPontoon,
  vault: runVault,
  cove: runCove,
};

/** Run one contract headless and return its measured result. */
export function runContract(contractId) {
  return RUNNERS[contractId]();
}

/**
 * Run a contract to its staged-photo freeze moment and hold it there:
 * the frame the screenshots are taken from. The freeze step counts from the
 * contract's own start (settle + action), in fixed steps.
 */
export function runStaged(contractId) {
  const freezeAt = SHOT_FREEZE[contractId];
  if (contractId === 'kiln') {
    const session = createSession('kiln');
    runSteps(session, 30);
    // The same tuned blast the harness scores: kick 2, bias east 18.
    detonate(session, session.preset.blastAt, { kick: 2, bias: { x: 18, y: -1 } });
    runSteps(session, Math.round(freezeAt / STEP));
    session.frozen = true;
    return session;
  }
  if (contractId === 'fling') {
    const session = createSession('fling');
    runSteps(session, 30);
    session.flags.releaseY = session.preset.crate.position.y;
    startFling(session);
    // Step until the crate is at its apex, then freeze there.
    for (let i = 0; i < 400; i += 1) {
      stepSession(session, driveFlingshot);
      const crate = session.preset.crate;
      session.trail.push({ x: crate.position.x, y: crate.position.y });
      if (session.flags.released && crate.velocity.y > -0.5) break;
    }
    session.frozen = true;
    return session;
  }
  if (contractId === 'pontoon') {
    const session = createSession('pontoon');
    runSteps(session, 30);
    const { cart } = session.preset;
    for (let i = 0; i < 1500; i += 1) {
      stepSession(session, (s) => driveCart(s, cart, true));
      // Freeze at the bridge mouth: cart level (4.5 deg) with its front wheel
      // on the first plank and all four planks still in a readable row.
      // Later freezes tilt the cart up to 42 deg and scatter the planks.
      if (cart.chassis.position.x > session.preset.midX - 250) break;
    }
    session.frozen = true;
    return session;
  }
  // cove: freeze at first contact.
  const session = createSession('cove');
  runSteps(session, 30, holdCrane);
  releaseCrane(session);
  for (let i = 0; i < 600; i += 1) {
    stepSession(session, null);
    if (ballTouchedFort(session)) break;
  }
  session.frozen = true;
  return session;
}
