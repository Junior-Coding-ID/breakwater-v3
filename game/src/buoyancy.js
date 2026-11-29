// BREAKWATER — buoyancy and water: the harbour's three-layer sea pushes
// back on anything that dips below the waterline, and drags it while it is
// under. Pontoons ride high, timber bobs, iron sinks. All forces are
// computed from the body's live submersion, so the water is honest.

import { FIELD } from './config.js';

const M = () => globalThis.Matter;

/**
 * How much of a body is under water, 0..1, from its axis-aligned bounds
 * against the waterline. A body straddling the line is partly submerged.
 */
export function submersion(body) {
  const top = body.bounds.min.y;
  const bottom = body.bounds.max.y;
  if (bottom <= FIELD.waterY) return 0;
  if (top >= FIELD.waterY) return 1;
  return (bottom - FIELD.waterY) / (bottom - top);
}

/**
 * Apply the water to every floatable body in the session, before the engine
 * step: an upward push proportional to submersion and to the part's float
 * factor, plus drag and a little angular damping while it is wet.
 */
export function applyBuoyancy(session) {
  const bodies = M().Composite.allBodies(session.engine.world);
  for (const body of bodies) {
    if (body.isStatic) continue;
    // Parts of a compound body are not separate bodies: their parent
    // already carries the lift. Counting both doubles the force and
    // launches the barge out of the water.
    if (body.parent !== body) continue;
    const float = body.plugin.bw?.float ?? 0;
    const wet = submersion(body);
    if (wet <= 0) continue;
    // Lift: enough to hold a pontoon at the waterline, not enough for iron.
    // It is applied at the centroid of the submerged part, below the
    // body's centre — so a tilted hull gets a righting moment instead of
    // capsizing under a top-heavy deck. A force through the centre
    // would leave the barge with no stability at all.
    const lift = body.mass * session.engine.gravity.y * 0.001 * float * wet * 1.15;
    const submergedCentreY = (FIELD.waterY + body.bounds.max.y) / 2;
    M().Body.applyForce(body, { x: body.position.x, y: submergedCentreY }, { x: 0, y: -lift });
    // Drag: water is thick — sideways speed bleeds off while submerged,
    // and vertical bobbing is damped hard so a struck barge settles
    // instead of bucking the crate off. The base term matters for
    // high-riding hulls whose wet fraction is small.
    const drag = 1 - 0.1 * wet;
    M().Body.setVelocity(body, {
      x: body.velocity.x * drag,
      y: body.velocity.y * (1 - 0.12 * wet - (wet > 0 ? 0.08 : 0)),
    });
    // Angular damping: a wet hull that starts to roll is steadied by
    // the water. Applies to any body with its keel in the water.
    if (wet > 0.05 && Math.abs(body.angularVelocity) > 0.001) {
      M().Body.setAngularVelocity(body, body.angularVelocity * 0.9);
    }
    // A pontoon pressed deep throws foam — the renderer reads this flag.
    if (float > 1 && wet > 0.85 && session.step % 6 === 0) {
      session.effects.push({
        kind: 'foam', x: body.position.x, y: FIELD.waterY,
        r: 10 + wet * 14, until: session.time + 0.5, at: session.time,
      });
    }
  }
}
