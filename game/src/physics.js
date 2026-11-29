// BREAKWATER — the physics step: fixed-timestep advance, collision
// listening, and honest stress sampling. Nothing here uses wall-clock time
// or randomness, so the same inputs always give the same simulation.
//
// A `session` is the live state of one contract run:
//   { engine, preset, contractId, step, time, impacts, trail, stress,
//     effects, flags }
// `effects` is the renderer's to-do list (shockwaves, spray, sparks) and is
// filled from simulation facts only.

import { FIELD, STEP } from './config.js';
import { buildWorld } from './world.js';
import { applyBuoyancy } from './buoyancy.js';
import { processImpacts } from './fracture.js';

const M = () => globalThis.Matter;

/** A fresh session for one contract, engine built and listeners attached. */
export function createSession(contractId) {
  const { engine, preset } = buildWorld(contractId);
  const session = {
    engine,
    preset,
    contractId,
    step: 0,
    time: 0,
    impacts: [],
    trail: [],
    stress: { max: 0, mean: 0, hot: null },
    effects: [],
    flags: {},
    frozen: false,
  };
  M().Events.on(engine, 'collisionStart', (event) => {
    for (const pair of event.pairs) {
      const speed = Math.hypot(
        pair.bodyA.velocity.x - pair.bodyB.velocity.x,
        pair.bodyA.velocity.y - pair.bodyB.velocity.y,
      );
      session.impacts.push({
        a: pair.bodyA.label, b: pair.bodyB.label, speed,
        x: (pair.bodyA.position.x + pair.bodyB.position.x) / 2,
        y: (pair.bodyA.position.y + pair.bodyB.position.y) / 2,
        step: session.step,
      });
    }
  });
  return session;
}

/** Current length of a constraint from its endpoints' live positions. */
export function constraintLength(constraint) {
  const a = constraint.bodyA
    ? {
      x: constraint.bodyA.position.x + (constraint.pointA?.x ?? 0),
      y: constraint.bodyA.position.y + (constraint.pointA?.y ?? 0),
    }
    : constraint.pointA;
  const b = constraint.bodyB
    ? {
      x: constraint.bodyB.position.x + (constraint.pointB?.x ?? 0),
      y: constraint.bodyB.position.y + (constraint.pointB?.y ?? 0),
    }
    : constraint.pointB;
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * Sample every load-bearing constraint's strain: |now - rest| / rest.
 * Length-0 pins and ropes are skipped (a pin has no rest length to strain).
 * Returns the worst strain as a fraction (0.02 = 2%) and the hottest link.
 */
export function sampleStress(session) {
  const all = M().Composite.allConstraints(session.engine.world);
  let worst = 0;
  let worstLink = null;
  let sum = 0;
  let count = 0;
  for (const link of all) {
    if (!link.length || link.length < 1) continue;
    const now = constraintLength(link);
    const strain = Math.abs(now - link.length) / link.length;
    sum += strain;
    count += 1;
    if (strain > worst) {
      worst = strain;
      worstLink = link;
    }
  }
  session.stress = {
    max: worst,
    mean: count === 0 ? 0 : sum / count,
    hot: worstLink,
  };
  return session.stress;
}

/**
 * Advance one fixed step: buoyancy, then the engine, then fracture from the
 * impacts this step recorded, then stress sampling. `drive` is the actuator
 * callback (cart throttle, arm swing, crane release) for this step.
 */
export function stepSession(session, drive) {
  if (session.frozen) return session;
  applyBuoyancy(session);
  if (drive) drive(session);
  session.step += 1;
  session.time = session.step * STEP;
  M().Engine.update(session.engine, STEP * 1000);
  processImpacts(session);
  sampleStress(session);
  // Kiln peak: the highest any brick flies, tracked live every step so
  // the HUD, the harness and the staged freeze all read the same number.
  if (session.preset.bricks) {
    let peakY = session.flags.peakY ?? FIELD.groundY;
    for (const brick of session.preset.bricks) {
      if (brick.position.y < peakY) peakY = brick.position.y;
    }
    session.flags.peakY = peakY;
  }
  return session;
}

/** Run `count` fixed steps with the same drive callback each step. */
export function runSteps(session, count, drive) {
  for (let i = 0; i < count; i += 1) stepSession(session, drive);
  return session;
}

/** Drop every effect older than its lifetime (effects carry `until` in sim seconds). */
export function pruneEffects(session) {
  session.effects = session.effects.filter((fx) => fx.until > session.time);
}

/** Push a render effect: { kind, x, y, r, until, ... } in sim coordinates. */
export function addEffect(session, effect) {
  session.effects.push({ at: session.time, ...effect });
}

/** How far a body has moved from its spawn pose, in pixels. */
export function displacement(body) {
  const home = body.plugin.bw.home;
  return Math.hypot(body.position.x - home.x, body.position.y - home.y);
}

/** How far a body has turned from its spawn angle, in radians (0..PI). */
export function rotationOf(body) {
  let d = Math.abs(body.angle - body.plugin.bw.home.angle) % (Math.PI * 2);
  if (d > Math.PI) d = Math.PI * 2 - d;
  return d;
}

/** Metres above the ground line for a world y. */
export function heightMetres(y) {
  return (FIELD.groundY - y) / FIELD.pxPerMetre;
}

/** Metres along the ground for a world x. */
export function distanceMetres(x) {
  return x / FIELD.pxPerMetre;
}
