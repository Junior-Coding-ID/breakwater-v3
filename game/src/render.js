// BREAKWATER — rendering, camera and effects: the golden-hour harbour,
// the three-layer sea, the materials with rim-light and rivets, the
// thermal stress glow, the gold trajectory and the blast effects. The
// canvas is the game world; the HUD lives in the DOM (main.js).

import { FIELD, PALETTE } from './config.js';
import { KIND_PAINT } from './materials.js';
import { sampleStress } from './physics.js';

const M = () => globalThis.Matter;

/** Pixels per metre, from the field contract. */
export const PX_PER_M = 24;

/** How far the camera may zoom (the field fits 1:1 at 1280x720). */
export const CAMERA = { zoom: 1, x: 0, y: 0 };

/**
 * Fit the 1280x720 field into the canvas, letterboxing if the canvas is
 * a different size. Returns the transform the renderer uses.
 */
export function fitCamera(canvas) {
  const scale = Math.min(canvas.width / FIELD.width, canvas.height / FIELD.height);
  return {
    scale,
    x: (canvas.width - FIELD.width * scale) / 2,
    y: (canvas.height - FIELD.height * scale) / 2,
  };
}

/** Draw the whole session: sky, sea, world, effects, trajectory. */
export function renderWorld(ctx, session, camera) {
  ctx.save();
  ctx.translate(camera.x, camera.y);
  ctx.scale(camera.scale, camera.scale);
  drawSky(ctx, session);
  drawSilhouettes(ctx);
  drawSeaBack(ctx, session);
  drawGround(ctx, session);
  drawBodies(ctx, session);
  drawSeaFront(ctx, session);
  drawEffects(ctx, session);
  drawTrajectory(ctx, session);
  drawElevationScale(ctx);
  ctx.restore();
}

// ---------------------------------------------------------------- sky

function drawSky(ctx, session) {
  const g = ctx.createLinearGradient(0, 0, 0, FIELD.waterY);
  g.addColorStop(0, PALETTE.skyTop);
  g.addColorStop(0.55, PALETTE.skyMid);
  g.addColorStop(1, PALETTE.skyLow);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, FIELD.width, FIELD.waterY);
  // The low sun, with a warm halo.
  const sunX = 1050;
  const sunY = 150;
  const halo = ctx.createRadialGradient(sunX, sunY, 10, sunX, sunY, 180);
  halo.addColorStop(0, 'rgba(255, 210, 125, 0.55)');
  halo.addColorStop(1, 'rgba(255, 210, 125, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(sunX - 180, sunY - 180, 360, 360);
  ctx.fillStyle = PALETTE.sun;
  ctx.beginPath();
  ctx.arc(sunX, sunY, 42, 0, Math.PI * 2);
  ctx.fill();
  // A few high clouds, lit from below.
  ctx.fillStyle = 'rgba(232, 155, 84, 0.35)';
  for (const [cx, cy, cw] of [[180, 90, 150], [420, 60, 110], [760, 110, 170]]) {
    ctx.beginPath();
    ctx.ellipse(cx, cy, cw, 10, 0, 0, Math.PI * 2);
    ctx.fill();
  }
}

// ------------------------------------------------------- silhouettes

function drawSilhouettes(ctx) {
  ctx.fillStyle = PALETTE.silhouette;
  // The harbour skyline stays at the far west, clear of the catapult
  // arm: warehouses, low and dark, with pitched roofs.
  const base = FIELD.groundY;
  ctx.fillRect(0, base - 70, 60, 70);
  ctx.fillRect(66, base - 48, 54, 48);
  ctx.beginPath();
  ctx.moveTo(0, base - 70); ctx.lineTo(30, base - 88); ctx.lineTo(60, base - 70);
  ctx.closePath(); ctx.fill();
  // The lighthouse at the east end, with its lamp.
  ctx.fillRect(1210, base - 170, 26, 170);
  ctx.fillRect(1204, base - 184, 38, 14);
  ctx.fillStyle = PALETTE.sun;
  ctx.beginPath();
  ctx.arc(1223, base - 190, 7, 0, Math.PI * 2);
  ctx.fill();
  // The lighthouse beam, faint.
  ctx.fillStyle = 'rgba(255, 210, 125, 0.10)';
  ctx.beginPath();
  ctx.moveTo(1223, base - 190);
  ctx.lineTo(1080, base - 260);
  ctx.lineTo(1080, base - 120);
  ctx.closePath();
  ctx.fill();
}

// ---------------------------------------------------------------- sea

function seaWaveY(x, t, layer) {
  return Math.sin(x * 0.012 + t * 1.4 + layer * 2.1) * 3
    + Math.sin(x * 0.03 - t * 0.9 + layer) * 1.5;
}

function drawSeaBack(ctx, session) {
  const t = session.time;
  // Back layer: the deep water, down to the bottom of the frame.
  ctx.fillStyle = PALETTE.seaMid;
  ctx.beginPath();
  ctx.moveTo(0, FIELD.waterY + seaWaveY(0, t, 0));
  for (let x = 0; x <= FIELD.width; x += 16) {
    ctx.lineTo(x, FIELD.waterY + seaWaveY(x, t, 0));
  }
  ctx.lineTo(FIELD.width, FIELD.height);
  ctx.lineTo(0, FIELD.height);
  ctx.closePath();
  ctx.fill();
  // A darker band where the water deepens.
  ctx.fillStyle = PALETTE.seaDeep;
  ctx.beginPath();
  ctx.moveTo(0, FIELD.waterY + 46);
  for (let x = 0; x <= FIELD.width; x += 16) {
    ctx.lineTo(x, FIELD.waterY + 46 + seaWaveY(x, t, 1) * 0.6);
  }
  ctx.lineTo(FIELD.width, FIELD.height);
  ctx.lineTo(0, FIELD.height);
  ctx.closePath();
  ctx.fill();
}

function drawSeaFront(ctx, session) {
  const t = session.time;
  // Front layer: a translucent skin over the waterline, so anything
  // submerged reads as under water, plus a foam line on the crest.
  ctx.fillStyle = 'rgba(28, 93, 110, 0.35)';
  ctx.beginPath();
  ctx.moveTo(0, FIELD.waterY + seaWaveY(0, t, 2));
  for (let x = 0; x <= FIELD.width; x += 16) {
    ctx.lineTo(x, FIELD.waterY + seaWaveY(x, t, 2));
  }
  ctx.lineTo(FIELD.width, FIELD.height);
  ctx.lineTo(0, FIELD.height);
  ctx.closePath();
  ctx.fill();
  ctx.strokeStyle = PALETTE.foam;
  ctx.lineWidth = 2;
  ctx.globalAlpha = 0.7;
  ctx.beginPath();
  for (let x = 0; x <= FIELD.width; x += 16) {
    const y = FIELD.waterY + seaWaveY(x, t, 2);
    if (x === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  }
  ctx.stroke();
  ctx.globalAlpha = 1;
}

// ------------------------------------------------------------ ground

function drawGround(ctx, session) {
  // The quay and the slabs the presets stand on: dark stone with a
  // brass edge where the player builds.
  ctx.fillStyle = '#232E3A';
  ctx.fillRect(0, FIELD.groundY, FIELD.width, FIELD.height - FIELD.groundY);
  ctx.fillStyle = PALETTE.brass;
  ctx.fillRect(0, FIELD.groundY, FIELD.width, 3);
  // The demolition line for the kiln, and the gap markers for the vault.
  if (session.contractId === 'kiln') {
    ctx.strokeStyle = PALETTE.stressHot;
    ctx.lineWidth = 3;
    ctx.setLineDash([10, 8]);
    ctx.beginPath();
    ctx.moveTo(session.preset.lineX, FIELD.groundY - 90);
    ctx.lineTo(session.preset.lineX, FIELD.groundY);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = PALETTE.stressHot;
    ctx.font = 'bold 13px Georgia, serif';
    ctx.fillText('DEMOLITION LINE', session.preset.lineX - 62, FIELD.groundY - 96);
  }
}

// ------------------------------------------------------------ bodies

/** The parts of a body to draw: a compound body draws each part. */
function drawableParts(body) {
  return body.parts.length > 1 ? body.parts.slice(1) : [body];
}

function drawBodies(ctx, session) {
  const bodies = M().Composite.allBodies(session.engine.world);
  for (const body of bodies) {
    if (body.isStatic) continue;
    for (const part of drawableParts(body)) {
      drawPart(ctx, part, session);
    }
  }
  // Static ground slabs and the fort are drawn as silhouettes too.
  for (const body of bodies) {
    if (!body.isStatic) continue;
    for (const part of drawableParts(body)) {
      drawPart(ctx, part, session);
    }
  }
  // The thermal stress glow goes ON TOP of the joints, not under them:
  // drawn first it is hidden behind the planks it is meant to light.
  drawStressGlow(ctx, session);
}

function drawPart(ctx, part, session) {
  const paint = KIND_PAINT[part.plugin.bw?.kind] ?? KIND_PAINT.wood;
  const verts = part.vertices;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(verts[0].x, verts[0].y);
  for (let i = 1; i < verts.length; i += 1) ctx.lineTo(verts[i].x, verts[i].y);
  ctx.closePath();
  ctx.fillStyle = paint.fill;
  ctx.fill();
  // Dark outline, then a warm rim-light on the top edge.
  ctx.strokeStyle = paint.edge;
  ctx.lineWidth = 1.5;
  ctx.stroke();
  ctx.strokeStyle = paint.rim;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(verts[0].x, verts[0].y);
  ctx.lineTo(verts[1].x, verts[1].y);
  ctx.stroke();
  // Rivets on steel, grain on wood, a cross on crates.
  if (part.plugin.bw?.kind === 'steel') {
    ctx.fillStyle = 'rgba(212, 163, 70, 0.8)';
    for (const v of [verts[0], verts[2]]) {
      ctx.beginPath();
      ctx.arc(v.x, v.y, 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (part.plugin.bw?.kind === 'wood') {
    ctx.strokeStyle = 'rgba(60, 30, 10, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(verts[0].x + 4, verts[0].y + 6);
    ctx.lineTo(verts[2].x - 4, verts[2].y - 6);
    ctx.stroke();
  }
  if (part.plugin.bw?.role === 'crate' || part.label === 'fling-crate') {
    ctx.strokeStyle = 'rgba(40, 20, 5, 0.6)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(verts[0].x, verts[0].y);
    ctx.lineTo(verts[2].x, verts[2].y);
    ctx.moveTo(verts[1].x, verts[1].y);
    ctx.lineTo(verts[3].x, verts[3].y);
    ctx.stroke();
  }
  // The blast charge: a brass keg with a fuse.
  if (part.plugin.bw?.kind === 'blast') {
    ctx.fillStyle = PALETTE.brass;
    ctx.beginPath();
    ctx.arc(part.position.x, part.position.y, 6, 0, Math.PI * 2);
    ctx.fill();
  }
  // The wrecking ball: dark iron with a brass band.
  if (part.plugin.bw?.role === 'ball') {
    ctx.fillStyle = PALETTE.brass;
    ctx.beginPath();
    ctx.arc(part.position.x, part.position.y - 14, 5, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

// ------------------------------------------------------- stress glow

function drawStressGlow(ctx, session) {
  // The stress sample keeps only the hottest link; the glow draws that
  // joint, warming from amber to red as its real strain grows.
  const stress = session.stress ?? sampleStress(session);
  const hot = stress?.hot;
  if (!hot || !hot.bodyA || !hot.bodyB) return;
  const strain = stress.max;
  if (strain < 0.0004) return;
  // 1% strain is full red; below that the glow warms from amber.
  const heat = Math.min(strain / 0.01, 1);
  const col = heat < 0.5
    ? `rgba(245, 158, 11, ${0.25 + heat})`
    : `rgba(255, 59, 31, ${0.25 + heat})`;
  ctx.strokeStyle = col;
  ctx.lineWidth = 3 + heat * 5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(hot.bodyA.position.x, hot.bodyA.position.y);
  ctx.lineTo(hot.bodyB.position.x, hot.bodyB.position.y);
  ctx.stroke();
}

// ------------------------------------------------------------ effects

function drawEffects(ctx, session) {
  const now = session.time;
  for (const fx of session.effects) {
    const age = (now - fx.at) / Math.max(fx.until - fx.at, 0.001);
    if (age < 0 || age > 1) continue;
    if (fx.kind === 'fireball') {
      const r = fx.r * (1 + age * 1.6);
      const g = ctx.createRadialGradient(fx.x, fx.y, 2, fx.x, fx.y, r);
      g.addColorStop(0, `rgba(255, 220, 120, ${0.9 - age * 0.7})`);
      g.addColorStop(0.5, `rgba(255, 120, 40, ${0.7 - age * 0.6})`);
      g.addColorStop(1, 'rgba(255, 59, 31, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, r, 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === 'shockwave') {
      ctx.strokeStyle = `rgba(240, 247, 244, ${0.85 - age * 0.8})`;
      ctx.lineWidth = 4 - age * 3;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.r * (0.3 + age * 1.4), 0, Math.PI * 2);
      ctx.stroke();
    } else if (fx.kind === 'smoke' || fx.kind === 'steam') {
      ctx.fillStyle = `rgba(220, 225, 225, ${0.35 - age * 0.3})`;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y - age * 30, fx.r * (0.6 + age), 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === 'foam') {
      ctx.fillStyle = `rgba(240, 247, 244, ${0.8 - age * 0.7})`;
      ctx.beginPath();
      ctx.arc(fx.x, FIELD.waterY - 2, fx.r * (0.5 + age), 0, Math.PI * 2);
      ctx.fill();
    } else if (fx.kind === 'poof') {
      ctx.fillStyle = `rgba(240, 247, 244, ${0.5 - age * 0.4})`;
      ctx.beginPath();
      ctx.arc(fx.x, fx.y, fx.r * (0.5 + age), 0, Math.PI * 2);
      ctx.fill();
    }
  }
  // The crane cable: a spring line from the jib tip to the ball.
  if (session.contractId === 'cove') {
    const tip = session.preset.jibTip;
    const ball = session.preset.ball;
    if (tip && ball) {
      ctx.strokeStyle = 'rgba(212, 163, 70, 0.9)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(tip.x, tip.y);
      // A slight sag, like a real cable under load.
      const midX = (tip.x + ball.position.x) / 2;
      const midY = (tip.y + ball.position.y) / 2 + 12;
      ctx.quadraticCurveTo(midX, midY, ball.position.x, ball.position.y);
      ctx.stroke();
    }
  }
}

// --------------------------------------------------------- trajectory

function drawTrajectory(ctx, session) {
  const trail = session.trail;
  if (!trail || trail.length < 2) return;
  ctx.strokeStyle = 'rgba(255, 210, 125, 0.95)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(trail[0].x, trail[0].y);
  for (const p of trail) ctx.lineTo(p.x, p.y);
  ctx.stroke();
  // The APEX label at the highest point of the arc.
  let apex = trail[0];
  for (const p of trail) if (p.y < apex.y) apex = p;
  ctx.fillStyle = PALETTE.sun;
  ctx.font = 'bold 14px Georgia, serif';
  ctx.fillText('APEX', apex.x + 10, apex.y - 10);
  const apexM = ((FIELD.groundY - apex.y) / PX_PER_M).toFixed(1);
  ctx.font = '12px Georgia, serif';
  ctx.fillText(`${apexM} m`, apex.x + 10, apex.y + 8);
}

// --------------------------------------------------- elevation scale

function drawElevationScale(ctx) {
  ctx.fillStyle = 'rgba(240, 247, 244, 0.85)';
  ctx.font = '11px Georgia, serif';
  ctx.strokeStyle = 'rgba(240, 247, 244, 0.6)';
  ctx.lineWidth = 1;
  for (let m = 0; m <= 28; m += 4) {
    const y = FIELD.groundY - m * PX_PER_M;
    ctx.beginPath();
    ctx.moveTo(8, y);
    ctx.lineTo(18, y);
    ctx.stroke();
    ctx.fillText(`${m}m`, 22, y + 4);
  }
}
