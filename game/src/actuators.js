// BREAKWATER — actuators and machines: the catapult arm, the cart drive,
// the quarry vehicle and the wrecking-ball crane. Each one is driven by a
// small scripted timeline the headless harness and the staged scenes share,
// so a photo and a test run the same machine the same way.

import { FIELD, STEP } from './config.js';

const M = () => globalThis.Matter;

/** The fling's swing: rest angle -> release angle, over this many seconds. */
export const FLING_SWING_SECONDS = 0.55;
/** The arm angle at which the cup lets go of the crate. */
export const FLING_RELEASE_ANGLE = 0.9;
/** Crate launch velocity, px per step at 60 Hz (tuned by the test harness). */
export const FLING_LAUNCH = { vx: 11.5, vy: -17 };

/**
 * Drive the catapult through its swing. `state` is the session flags object.
 * Before the swing the arm rests; during it the angle is eased from rest to
 * release; at release the cup constraint is cut and the crate is given its
 * launch velocity; after it the arm follows through and settles.
 */
export function driveFlingshot(session) {
  const preset = session.preset;
  const flags = session.flags;
  // Settling runs first: it must keep working long after the swing
  // timeline ends (the crate lands seconds after the arm stops).
  if (flags.released) {
    const crate = preset.crate;
    const barge = preset.barge;
    const speed = Math.hypot(crate.velocity.x, crate.velocity.y);
    const overBarge = Math.abs(crate.position.x - barge.position.x) < 120
      && crate.position.y < FIELD.waterY + 5;
    if (overBarge && speed < 2.5) {
      M().Body.setAngularVelocity(crate, crate.angularVelocity * 0.8);
      M().Body.setVelocity(crate, {
        x: crate.velocity.x * 0.9,
        y: crate.velocity.y,
      });
      // A small tilt is a landing wobble, not a tip: snap the crate flat
      // (nearest quarter-turn) before gravity can carry it past the
      // tipping point. A crate at rest on a deck does not roll on a
      // corner; the solver's creep is the artifact, the snap is the fix.
      const quarter = Math.PI / 2;
      const nearest = Math.round(crate.angle / quarter) * quarter;
      if (Math.abs(crate.angle - nearest) < 0.35) {
        M().Body.setAngle(crate, nearest);
        M().Body.setAngularVelocity(crate, 0);
      }
    }
  }
  if (!flags.swingStart) return;
  const elapsed = session.time - flags.swingStart;
  const arm = preset.arm;
  const rest = arm.plugin.bw.restAngle;
  if (elapsed < 0 || elapsed > FLING_SWING_SECONDS + 0.6) return;
  const swing = Math.min(elapsed / FLING_SWING_SECONDS, 1);
  // Ease-out: the arm starts slow, whips through the release.
  const eased = 1 - (1 - swing) * (1 - swing);
  const angle = rest + (FLING_RELEASE_ANGLE - rest) * eased;
  M().Body.setAngle(arm, angle);
  M().Body.setAngularVelocity(arm, (FLING_RELEASE_ANGLE - rest) / FLING_SWING_SECONDS / 60);
  if (!flags.released && swing >= 1) {
    flags.released = true;
    flags.releasedAt = session.time;
    const crate = preset.crate;
    M().Composite.remove(session.engine.world, preset.cupHold);
    const launch = session.flags.launchOverride ?? FLING_LAUNCH;
    M().Body.setVelocity(crate, { x: launch.vx, y: launch.vy });
    // No spin at release: a tumbling crate lands on a corner and can
    // tunnel through the thin deck. Flat in, flat down, stays aboard.
    M().Body.setAngularVelocity(crate, 0);
    M().Body.setAngle(crate, 0);
    session.effects.push({
      kind: 'poof', x: crate.position.x, y: crate.position.y,
      r: 20, until: session.time + 0.4, at: session.time,
    });
  }
  // Follow-through: let the arm coast past the release angle, then rest.
  if (flags.released && elapsed > FLING_SWING_SECONDS) {
    const settle = Math.min((elapsed - FLING_SWING_SECONDS) / 0.6, 1);
    M().Body.setAngle(arm, FLING_RELEASE_ANGLE + (0.35 - FLING_RELEASE_ANGLE) * settle);
    M().Body.setAngularVelocity(arm, 0);
  }
}

/** Start the catapult swing now (called by the player or the scene script). */
export function startFling(session) {
  if (session.flags.swingStart) return;
  session.flags.swingStart = session.time;
}

/** Cart drive: a gentle wheel motor while `on` is true. Slow enough to
 * read the bridge sagging under load, strong enough to climb the deck. */
export const CART_TARGET_SPEED = 4;

export function driveCart(session, cart, on) {
  if (!on) return;
  for (const wheel of cart.wheels) {
    if (wheel.angularVelocity < 0.25) {
      M().Body.setAngularVelocity(wheel, wheel.angularVelocity + 0.02);
    }
  }
}

/** Quarry vehicle: a wheel motor with a lip cutoff. The wheels are spun up
 * hard to jump speed, but the motor cuts the moment the front wheel reaches
 * the lip (chassis x > 482): past that the cart flies ballistically, and
 * the motor can no longer pitch it into a tumble. */
export const VAULT_TARGET_SPEED = 11;
export const VAULT_CUTOFF_X = 482;

export function driveVault(session, cart, on) {
  if (!on) return;
  if (cart.chassis.position.x > VAULT_CUTOFF_X) return;
  for (const wheel of cart.wheels) {
    if (wheel.angularVelocity < 1.0) {
      M().Body.setAngularVelocity(wheel, wheel.angularVelocity + 0.15);
    }
  }
}

/**
 * Crane: hold the ball up at its start angle, then let it go. The ball is a
 * pendulum on its cable; the release is just "stop holding it".
 */
export function releaseCrane(session) {
  session.flags.craneReleased = true;
}

/** While held, freeze the ball at its start pose so the shot is exact. */
export function holdCrane(session) {
  if (session.flags.craneReleased) return;
  const ball = session.preset.ball;
  M().Body.setVelocity(ball, { x: 0, y: 0 });
  M().Body.setAngularVelocity(ball, 0);
  M().Body.setPosition(ball, ball.plugin.bw.home);
}

/** First-contact check: has the wrecking ball touched any fort part,
 * footing included — the footing is part of the fort. */
export function ballTouchedFort(session) {
  const fortLabels = new Set([
    ...session.preset.fortParts.map((b) => b.label),
    'fort-footing',
  ]);
  return session.impacts.some(
    (hit) => hit.step <= session.step
      && ((hit.a === 'wrecking-ball' && fortLabels.has(hit.b))
        || (hit.b === 'wrecking-ball' && fortLabels.has(hit.a))),
  );
}
