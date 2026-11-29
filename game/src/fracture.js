// BREAKWATER — cracking and destruction: bricks shatter on hard hits,
// charges blast everything outward, and every break is recorded so scoring
// and the renderer can show it. Splits are deterministic: same impact,
// same halves, every run.

const M = () => globalThis.Matter;

/** Impact speed (px per step) above which a breakable part shatters. */
export const SHATTER_SPEED = 10;

/** Blast reach in pixels and the impulse scale at the charge's centre.
 * The force part is deliberately small: Matter's force units make even a
 * modest number a huge velocity change, so the velocity kick does the work. */
export const BLAST_RADIUS = 380;
export const BLAST_POWER = 0.01;
/** Direct velocity kick at the blast centre, px per step: the part of the
 * blast a force alone cannot express in one fixed step. */
export const BLAST_KICK = 9;

/**
 * Split a breakable rectangle into two halves along its long axis, keeping
 * its momentum split between the pieces. Returns the two new bodies.
 */
export function shatterBrick(session, body) {
  const w = body.plugin.bw.home ? 46 : 46;
  const h = 24;
  const angle = body.angle;
  const cos = Math.cos(angle);
  const sin = Math.sin(angle);
  const mkHalf = (side) => {
    const cx = body.position.x + cos * (w / 4) * side;
    const cy = body.position.y + sin * (w / 4) * side;
    const half = M().Bodies.rectangle(cx, cy, w / 2, h, {
      angle,
      density: body.density,
      friction: body.friction,
      restitution: body.restitution,
      label: `${body.label}-half`,
    });
    half.plugin.bw = {
      ...body.plugin.bw,
      role: 'shard',
      breakable: false,
      home: { x: cx, y: cy, angle },
      shardOf: body.label,
    };
    M().Body.setVelocity(half, {
      x: body.velocity.x + (side * 1.5 - 0.75),
      y: body.velocity.y - 1.2,
    });
    M().Body.setAngularVelocity(half, body.angularVelocity + side * 0.12);
    return half;
  };
  const left = mkHalf(-1);
  const right = mkHalf(1);
  M().Composite.remove(session.engine.world, body);
  M().Composite.add(session.engine.world, [left, right]);
  // Remember the parent: scoring counts a shattered brick by its shards.
  session.flags.shards = session.flags.shards ?? {};
  session.flags.shards[body.label] = [left, right];
  session.effects.push({
    kind: 'dust', x: body.position.x, y: body.position.y,
    r: 18, until: session.time + 0.6, at: session.time,
  });
  session.flags.shattered = (session.flags.shattered ?? 0) + 1;
  return [left, right];
}

/**
 * Walk the impacts this step recorded and shatter breakable parts that were
 * hit hard enough. A part shatters once — its halves are not breakable.
 */
export function processImpacts(session) {
  if (session.impacts.length === 0) return;
  const fresh = session.impacts.filter((hit) => hit.step === session.step);
  const seen = new Set();
  for (const hit of fresh) {
    if (hit.speed < SHATTER_SPEED) continue;
    for (const label of [hit.a, hit.b]) {
      if (seen.has(label)) continue;
      seen.add(label);
      const body = M().Composite.allBodies(session.engine.world)
        .find((b) => b.label === label);
      if (body && body.plugin.bw?.breakable) shatterBrick(session, body);
    }
  }
}

/**
 * Detonate a charge: a radial impulse on every body inside the blast
 * radius, strongest at the centre, plus a fireball and a shockwave ring for
 * the renderer. Returns how many bodies the blast moved.
 */
export function detonate(session, at, opts = {}) {
  const radius = opts.radius ?? BLAST_RADIUS;
  const power = opts.power ?? BLAST_POWER;
  const kick = opts.kick ?? BLAST_KICK;
  // Directional bias: a tamped demolition charge throws debris along this
  // vector (east, slightly up, for the kiln) on top of the radial blast.
  const bias = opts.bias ?? { x: 0, y: 0 };
  const bodies = M().Composite.allBodies(session.engine.world);
  let moved = 0;
  for (const body of bodies) {
    if (body.isStatic) continue;
    const dx = body.position.x - at.x;
    const dy = body.position.y - at.y;
    const dist = Math.hypot(dx, dy);
    if (dist > radius || dist < 1) continue;
    const falloff = 1 - dist / radius;
    const kickForce = power * falloff * falloff;
    // Upward bias: debris flies up and out, not into the floor.
    const ux = dx / dist;
    const uy = dy / dist - 0.55;
    M().Body.applyForce(body, body.position, {
      x: ux * kickForce * body.mass,
      y: uy * kickForce * body.mass,
    });
    const speed = kick * falloff;
    const len = Math.hypot(ux, uy) || 1;
    // The radial kick falls off with distance; the bias is the shockwave
    // itself, so it hits every body in the blast nearly equally.
    M().Body.setVelocity(body, {
      x: body.velocity.x + (ux / len) * speed + bias.x,
      y: body.velocity.y + (uy / len) * speed + bias.y,
    });
    M().Body.setAngularVelocity(body, body.angularVelocity + (dx >= 0 ? 1 : -1) * falloff * 0.25);
    moved += 1;
  }
  session.effects.push(
    { kind: 'fireball', x: at.x, y: at.y, r: 26, until: session.time + 0.45, at: session.time },
    { kind: 'shockwave', x: at.x, y: at.y, r: 10, until: session.time + 0.7, at: session.time },
    { kind: 'smoke', x: at.x, y: at.y - 30, r: 40, until: session.time + 1.4, at: session.time },
  );
  session.flags.detonated = true;
  session.flags.detonatedAt = session.time;
  return moved;
}
