// BREAKWATER — world building: the harbour terrain and every contract's
// preset structure, built from Matter bodies. One function per contract;
// each returns a `preset` handle the physics and scoring modules read.
//
// Every body carries `label` (its role) and `plugin.bw` metadata:
//   { kind, role, home: {x, y, angle}, float, breakable }.
// `home` is the spawn pose, so scoring can measure how far a part moved.

import { FIELD } from './config.js';
import { materialById, KIND_FLOAT } from './materials.js';

const M = () => globalThis.Matter;
const B = () => M().Bodies;
const C = () => M().Constraint;
const W = () => M().Composite;

/** Make a dynamic rectangle body with catalogue physics and metadata. */
export function partBody(materialId, x, y, angle = 0, extra = {}) {
  const spec = materialById(materialId);
  const body = B().rectangle(x, y, spec.w, spec.h, {
    angle,
    density: extra.density ?? spec.density,
    friction: spec.friction,
    restitution: spec.restitution,
    label: extra.label ?? spec.id,
  });
  body.plugin.bw = {
    kind: spec.kind,
    role: extra.role ?? spec.id,
    float: extra.float ?? KIND_FLOAT[spec.kind] ?? 0,
    breakable: extra.breakable ?? false,
    home: { x, y, angle },
    ...extra.plugin,
  };
  return body;
}

/** Make a dynamic circle body (wheels, the wrecking ball). */
export function roundBody(materialId, x, y, radius, extra = {}) {
  const spec = materialById(materialId);
  const body = B().circle(x, y, radius, {
    density: spec.density,
    friction: spec.friction,
    restitution: spec.restitution,
    label: extra.label ?? spec.id,
  });
  body.plugin.bw = {
    kind: spec.kind,
    role: extra.role ?? spec.id,
    float: extra.float ?? KIND_FLOAT[spec.kind] ?? 0,
    breakable: false,
    home: { x, y, angle: 0 },
    ...extra.plugin,
  };
  return body;
}

/** A static rectangle: ground, cliff, plinth, dock, depot, fort frame. */
export function solidBody(x, y, w, h, role, angle = 0, kind = 'solid') {
  const body = B().rectangle(x, y, w, h, { isStatic: true, angle, label: role, friction: 0.9 });
  body.plugin.bw = { kind, role, float: 0, breakable: false, home: { x, y, angle } };
  return body;
}

/** A stiff rod between two bodies (or a body and a world point). */
export function rod(bodyA, pointA, bodyB, pointB, stiffness = 1) {
  return C().create({
    bodyA, pointA, bodyB, pointB,
    stiffness,
    damping: 0.05,
    label: 'rod',
  });
}

/** A rope between two bodies: pulls, never pushes. */
export function rope(bodyA, pointA, bodyB, pointB, length) {
  return C().create({
    bodyA, pointA, bodyB, pointB, length,
    stiffness: 1,
    damping: 0.02,
    label: 'rope',
  });
}

/** The harbour floor under a stretch of x, as one static slab. */
function groundSlab(x0, x1, topY) {
  return solidBody((x0 + x1) / 2, topY + (FIELD.height - topY) / 2, x1 - x0, FIELD.height - topY, 'ground');
}

/** A fresh engine with the harbour's gravity and solver settings. */
export function freshEngine() {
  const engine = M().Engine.create({
    enableSleeping: false,
    positionIterations: 8,
    velocityIterations: 6,
    constraintIterations: 3,
  });
  engine.gravity.y = 1;
  return engine;
}

// ---------------------------------------------------------------- kiln

/** Kiln: a hollow-shaft brick tower on a stone plinth, charge in the shaft.
 * The shaft is a 46 px vertical gap down the tower's middle; the powder keg
 * sits in it at the base, so the blast throws bricks outwards and up.
 * Bricks stack with a half-pixel gap so the tower never self-explodes. */
export function buildKiln(engine) {
  const world = engine.world;
  const cx = 600;
  const ground = groundSlab(-400, FIELD.width + 900, FIELD.groundY);
  const plinth = solidBody(cx, FIELD.groundY - 14, 260, 28, 'plinth');
  const bricks = [];
  const bw = 46;
  const bh = 24;
  const baseY = FIELD.groundY - 28 - bh / 2 - 1;
  const cols = [-92, -46, 46, 92];
  for (let row = 0; row < 5; row += 1) {
    for (let col = 0; col < 4; col += 1) {
      const brick = partBody('brick', cx + cols[col], baseY - row * (bh + 0.5), 0, {
        label: `brick-${row}-${col}`,
        role: 'brick',
        breakable: true,
      });
      bricks.push(brick);
    }
  }
  // The powder keg sits in the hollow heart of the tower's base.
  const charge = partBody('charge', cx, baseY - bh / 2, 0, { label: 'charge', role: 'charge' });
  const lineX = 940;
  W().add(world, [ground, plinth, charge, ...bricks]);
  return {
    ground, plinth, bricks, charge, lineX,
    blastAt: { x: cx, y: baseY - bh / 2 },
    spawn: { x: 160, y: FIELD.groundY - 60 },
  };
}

// ---------------------------------------------------------------- fling

/** Fling: a catapult on the west quay, a crate in its cup, a barge downwind.
 * The arm is centred on its pivot: the cup end is at local +x, the
 * counterweight stub at local -x. At rest the arm sits at angle 2.15 (cup
 * low, near the quay); it swings counter-clockwise (angle decreasing) and
 * releases the crate near angle 0.9, where the tip velocity points up-right.
 */
export function buildFling(engine) {
  const world = engine.world;
  const quay = groundSlab(0, 430, FIELD.groundY);
  const pivot = { x: 215, y: 517 };
  const armLen = 170;
  const restAngle = 2.15;
  const armBody = B().rectangle(pivot.x, pivot.y, armLen, 14, {
    angle: restAngle, density: 0.0042, friction: 0.4, restitution: 0.05, label: 'fling-arm',
  });
  armBody.plugin.bw = {
    kind: 'steel', role: 'arm', float: 0, breakable: false,
    home: { x: pivot.x, y: pivot.y, angle: restAngle }, armLen, restAngle,
  };
  const pin = C().create({
    pointA: pivot, bodyB: armBody, pointB: { x: 0, y: 0 },
    stiffness: 1, length: 0, label: 'arm-pin',
  });
  // The crate rides in a cup at the arm's far end until release.
  const cupLocal = { x: armLen / 2 - 10, y: 0 };
  const cupWorld = (angle) => ({
    x: pivot.x + Math.cos(angle) * cupLocal.x,
    y: pivot.y + Math.sin(angle) * cupLocal.x,
  });
  const cup = cupWorld(restAngle);
  const crate = partBody('crate', cup.x, cup.y - 26, restAngle, {
    label: 'fling-crate', role: 'crate',
  });
  const cupHold = C().create({
    bodyA: armBody, pointA: cupLocal,
    bodyB: crate, pointB: { x: 0, y: 0 },
    stiffness: 1, length: 0, label: 'cup-hold',
  });
  // The barge: one rigid unit — hull, deck and backstop lips joined as a
  // compound body. Separate deck + rod ties let the deck seesaw under the
  // crate until it slid off; a rigid barge only bobs as a whole.
  const hullPart = B().rectangle(1020, FIELD.waterY - 8, 110, 34, {
    density: 0.002, friction: 0.8, label: 'barge-hull',
  });
  hullPart.plugin.bw = {
    kind: 'pontoon', role: 'barge-hull', float: 6.0, breakable: false,
    home: { x: 1020, y: FIELD.waterY - 8, angle: 0 },
  };
  const deckPart = B().rectangle(1020, FIELD.waterY - 38, 260, 20, {
    density: 0.002, friction: 1.0, label: 'barge-deck',
  });
  deckPart.plugin.bw = {
    kind: 'wood', role: 'barge-deck', float: 0.4, breakable: false,
    home: { x: 1020, y: FIELD.waterY - 38, angle: 0 },
  };
  const lipPart = B().rectangle(1145, FIELD.waterY - 68, 12, 44, {
    density: 0.001, friction: 0.8, label: 'barge-lip',
  });
  lipPart.plugin.bw = {
    kind: 'wood', role: 'barge-lip', float: 0.4, breakable: false,
    home: { x: 1145, y: FIELD.waterY - 68, angle: 0 },
  };
  const lipWPart = B().rectangle(895, FIELD.waterY - 68, 12, 44, {
    density: 0.001, friction: 0.8, label: 'barge-lip-w',
  });
  lipWPart.plugin.bw = {
    kind: 'wood', role: 'barge-lip-w', float: 0.4, breakable: false,
    home: { x: 895, y: FIELD.waterY - 68, angle: 0 },
  };
  const barge = M().Body.create({
    parts: [hullPart, deckPart, lipPart, lipWPart],
    label: 'barge',
  });
  barge.plugin.bw = {
    // Float 3.0: the compound's bounds include the tall lips, so the
    // float must put the deck just above the waterline — deep enough
    // to be well damped, high enough that a settled crate stays dry.
    kind: 'pontoon', role: 'barge', float: 3.0, breakable: false,
    home: { x: 1020, y: FIELD.waterY - 20, angle: 0 },
  };
  const bargeDeck = deckPart;
  const bargeLip = lipPart;
  const bargeLipW = lipWPart;
  W().add(world, [quay, armBody, pin, crate, cupHold, barge]);
  return {
    quay, pivot, arm: armBody, armLen, pin, crate, cupHold, barge, bargeDeck,
    launchAt: { x: pivot.x, y: pivot.y },
    spawn: { x: 120, y: FIELD.groundY - 60 },
  };
}

// ---------------------------------------------------------------- pontoon

/** Pontoon: a floating bridge of pontoons and planks across the harbour gap. */
export function buildPontoon(engine) {
  const world = engine.world;
  const west = groundSlab(0, 380, FIELD.groundY);
  const east = groundSlab(890, FIELD.width, FIELD.groundY);
  const deckY = FIELD.groundY + 8;
  const pontoons = [];
  const planks = [];
  const ties = [];
  const pontoonXs = [440, 570, 700, 830];
  for (let i = 0; i < pontoonXs.length; i += 1) {
    const px = pontoonXs[i];
    const pontoon = partBody('pontoon', px, FIELD.waterY - 6, 0, {
      label: `pontoon-${i}`, role: 'pontoon',
    });
    pontoons.push(pontoon);
    const plank = partBody('wood-beam', px, deckY, 0, {
      label: `plank-${i}`, role: 'plank',
    });
    planks.push(plank);
    ties.push(rod(pontoon, { x: 0, y: -14 }, plank, { x: 0, y: 0 }, 0.9));
    if (i > 0) {
      ties.push(rod(planks[i - 1], { x: 60, y: 0 }, plank, { x: -60, y: 0 }, 0.85));
    }
  }
  // Shore ties anchor the deck to dry land: the anchor is each slab's top
  // corner, in the slab's own local frame — never its centre.
  ties.push(rod(planks[0], { x: -60, y: 0 }, west, { x: 190, y: -60 }, 0.6));
  ties.push(rod(planks[planks.length - 1], { x: 60, y: 0 }, east, { x: -190, y: -60 }, 0.6));
  const cart = buildCart(engine, 300, FIELD.groundY - 17);
  W().add(world, [west, east, ...pontoons, ...planks, ...ties]);
  return {
    west, east, pontoons, planks, ties, cart,
    deckY, midX: 640,
    spawn: { x: 120, y: FIELD.groundY - 60 },
  };
}

/** A two-wheeled cart: chassis plus two iron-rimmed wheels on axles.
 * `wheelY` is the wheels' centre height; the chassis floats 24 px above
 * them with a 1 px clear gap, so chassis and wheels never wedge each other.
 */
export function buildCart(engine, x, wheelY) {
  const chassis = partBody('steel-beam', x, wheelY - 24, 0, {
    label: 'cart-body', role: 'cart', density: 0.0016,
  });
  const wheelR = 17;
  const wheelL = roundBody('wheel', x - 38, wheelY, wheelR, { label: 'cart-wheel-l', role: 'wheel' });
  const wheelRr = roundBody('wheel', x + 38, wheelY, wheelR, { label: 'cart-wheel-r', role: 'wheel' });
  // A streamlined cart: little air drag, so it keeps its speed through the jump.
  chassis.frictionAir = 0.002;
  wheelL.frictionAir = 0.002;
  wheelRr.frictionAir = 0.002;
  const axleL = rod(chassis, { x: -38, y: 8 }, wheelL, { x: 0, y: 0 }, 1);
  const axleR = rod(chassis, { x: 38, y: 8 }, wheelRr, { x: 0, y: 0 }, 1);
  W().add(engine.world, [chassis, wheelL, wheelRr, axleL, axleR]);
  return { chassis, wheels: [wheelL, wheelRr], axles: [axleL, axleR] };
}

// ---------------------------------------------------------------- vault

/** Vault: a ramp on the west cliff, a water gap, a depot on the east cliff. */
export function buildVault(engine) {
  const world = engine.world;
  const west = groundSlab(0, 520, FIELD.groundY);
  const east = groundSlab(800, FIELD.width, FIELD.groundY - 46);
  // The ramp rises from the quay floor to the lip: a long wedge, angle -0.41.
  // Its top face starts exactly at ground level (no lip for the wheels to
  // catch) — the box centre is sunk half its thickness below the surface.
  const ramp = solidBody(413, 559, 239, 16, 'ramp', -0.41);
  const depotFlag = solidBody(1120, FIELD.groundY - 46 - 70, 10, 140, 'depot-post');
  const cart = buildCart(engine, 200, FIELD.groundY - 17);
  W().add(world, [west, east, ramp, depotFlag]);
  return {
    west, east, ramp, depotFlag, cart,
    gapX0: 520, gapX1: 800, depotX: 1120,
    spawn: { x: 120, y: FIELD.groundY - 60 },
  };
}

// ---------------------------------------------------------------- cove

/** Cove: open sand, an X-braced fort, and a crane swinging a 2.5 t ball.
 * The fort is a stone-and-iron fortress anchored to its footing: static
 * bodies, so its sway is honestly zero — the game never fakes a lean.
 * The crane stands close enough that the pendulum's reach crosses the fort.
 */
export function buildCove(engine) {
  const world = engine.world;
  const ground = groundSlab(0, FIELD.width, FIELD.groundY);
  // The fort: posts and lintel of iron, an X of cedar braces, all anchored.
  const fx = 950;
  const footing = solidBody(fx, FIELD.groundY - 12, 220, 24, 'fort-footing');
  const postL = solidBody(fx - 62, FIELD.groundY - 84, 16, 120, 'fort-post-l', 0, 'steel');
  const postR = solidBody(fx + 62, FIELD.groundY - 84, 16, 120, 'fort-post-r', 0, 'steel');
  const lintel = solidBody(fx, FIELD.groundY - 152, 150, 16, 'fort-lintel', 0, 'steel');
  const braceA = solidBody(fx, FIELD.groundY - 84, 130, 12, 'fort-brace-a', 0.62, 'wood');
  const braceB = solidBody(fx, FIELD.groundY - 84, 130, 12, 'fort-brace-b', -0.62, 'wood');
  const fortParts = [postL, postR, lintel, braceA, braceB];
  // The crane: a mast and jib on the west quay, ball on a rope.
  const mast = solidBody(520, FIELD.groundY - 150, 26, 300, 'crane-mast');
  const jib = solidBody(650, FIELD.groundY - 292, 290, 14, 'crane-jib');
  const jibTip = { x: 790, y: FIELD.groundY - 292 };
  const ball = roundBody('ballast', jibTip.x - 190, jibTip.y + 150, 34, {
    label: 'wrecking-ball', role: 'ball',
  });
  // The cable hangs from the jib tip: its length is the tip-to-ball distance
  // at rest, so the ball starts still and swings as a pendulum.
  const cableLen = Math.hypot(ball.position.x - jibTip.x, ball.position.y - jibTip.y);
  const cable = rope(null, jibTip, ball, { x: 0, y: 0 }, cableLen);
  W().add(world, [ground, footing, mast, jib, ...fortParts, ball, cable]);
  return {
    ground, footing, fortParts, fortTies: [], mast, jib, jibTip, ball, cable,
    fortX: fx,
    spawn: { x: 560, y: FIELD.groundY - 60 },
  };
}

// ---------------------------------------------------------------- dispatch

export const BUILDERS = {
  kiln: buildKiln,
  fling: buildFling,
  pontoon: buildPontoon,
  vault: buildVault,
  cove: buildCove,
};

/** Build a whole contract world: engine + preset, ready to step. */
export function buildWorld(contractId) {
  const engine = freshEngine();
  const preset = BUILDERS[contractId](engine);
  return { engine, preset, contractId };
}
