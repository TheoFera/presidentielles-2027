import { drawMinorExplosion } from './minor-explosions.js';
import { minorUltimateAtlases } from './minor-ultimate-art.js';
import { drawGeneral, speaking } from './silence-speech.js';
import { drawPowder, drawConfusedCandidates } from './macron-powder.js';
import { prepareAtlasFrames } from '../personnages/minor-sprite-images.js';
import { minorCombatAtlases } from '../personnages/minor-animation-sprites.js';
import { characterFrameScale } from '../personnages/character-scale.js';
import { minorUltimateGesture, minorBarrierPose } from './minor-ultimate-gestures.js';
import { combatDelta } from '../../simulation/combat-geometry.js';
import { CANDIDATE_SIZE } from '../personnages/candidate-size.js';
import { deliveryPlanePose, deliveryMissilePose, DELIVERY_SIZES } from './minor-delivery-flight.js';
import { sausageFlightPose, SAUSAGE_SIZE, SAUSAGE_HELD_ANGLE } from './minor-sausage-flight.js';

function frameImage(renderer, atlas, index) {
  const image = renderer.assets.get(atlas.sprite);
  if (!image) { void renderer.assets.load(atlas.sprite); return null; }
  return prepareAtlasFrames(image, atlas)[index];
}

function prop(renderer, index, x, y, width, angle = 0, direction = 1, atlas = minorUltimateAtlases.props, anchor = [.5, .5]) {
  const frame = frameImage(renderer, atlas, index);
  if (!frame) return;
  const { ctx } = renderer;
  const h = width * frame.height / frame.width;
  ctx.save(); ctx.translate(x, y); ctx.rotate(angle); ctx.scale(direction, 1);
  ctx.drawImage(frame, -width * anchor[0], -h * anchor[1], width, h); ctx.restore();
}

function handPoint(renderer, entity, x, atlas, index, direction) {
  const [hx, hy] = atlas.hands[index], [, , , , px, py] = atlas.frames[index], m = renderer.metrics;
  const k = characterFrameScale(atlas, index, m.characterHeight);
  return { x: x + (hx - px) * k * direction,
    y: m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06) - (entity.combat?.height || 0) * m.characterHeight + (hy - py) * k };
}

// Les doigts repassent devant l'objet tenu ; la prise reste lisible, même dans la foule.
function handGrip(renderer, atlas, index, hand, direction) {
  const image = frameImage(renderer, atlas, index);
  if (!image) return;
  const [hx, hy] = atlas.hands[index], [sx, sy, sw, sh] = atlas.frames[index];
  const k = characterFrameScale(atlas, index, renderer.metrics.characterHeight), radius = 18;
  const sourceX = image.width / sw, sourceY = image.height / sh, ctx = renderer.ctx;
  ctx.save(); ctx.translate(hand.x, hand.y); ctx.scale(direction, 1);
  ctx.drawImage(image, (hx - sx - radius) * sourceX, (hy - sy - radius) * sourceY,
    radius * 2 * sourceX, radius * 2 * sourceY, -radius * k, -radius * k, radius * 2 * k, radius * 2 * k);
  ctx.restore();
}

function body(renderer, entity, x, atlas, index) {
  const image = frameImage(renderer, atlas, index);
  if (!image) return false;
  const { ctx, metrics: m } = renderer;
  const [sx, sy, sw, sh, px, py] = atlas.frames[index];
  const k = characterFrameScale(atlas, index, m.characterHeight);
  const ground = m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06);
  ctx.save(); ctx.fillStyle = '#26313230'; ctx.beginPath(); ctx.ellipse(x, ground, m.characterHeight * .22, 3, 0, 0, Math.PI * 2); ctx.fill();
  ctx.translate(x, ground - (entity.combat?.height || 0) * m.characterHeight); ctx.scale(entity.facing < 0 ? -1 : 1, 1);
  ctx.drawImage(image, (sx - px) * k, (sy - py) * k, sw * k, sh * k); ctx.restore();
  return true;
}

/** Gestes propres aux ultimes ; les coups, sauts et esquives restent pilotés par la simulation. */
export function drawMinorUltimateCandidate(renderer, entity, x, state) {
  if (!entity.minor || entity.is_ko || entity.eliminated || entity.combat?.stun_ticks) return false;
  const hz = renderer.config.balance.simulation_architecture.fixed_tick_hz;
  const attack = state.attacks.find(a => a.id === entity.combat.attack_id);
  const power = state.powers.find(p => p.owner_id === entity.id && p.expires_tick > state.tick);
  if (speaking(power, state.tick)) return drawGeneral(renderer, entity, x, state, power);
  const gesture = power && !entity.dash_active && (!attack || attack.kind === 'SPECIAL')
    && (power.kind !== 'TOOLS' || entity.combat.jump_tick == null)
    ? minorUltimateGesture(power, state.tick, hz, renderer.config.balance.minor_ultimates, Math.abs(combatDelta(state, power.x, entity.x))) : null;
  if (gesture) {
    const atlas = minorUltimateAtlases[gesture.atlas], direction = power.kind === 'SAUSAGE' && power.returning
      ? (power.catch_direction || power.direction) : power.direction;
    return body(renderer, { ...entity, facing: direction }, x, atlas, gesture.index);
  }
  if (entity.ultimate_effect?.kind === 'TOOLS' && entity.ultimate_effect.expires_tick > state.tick) {
    let index = entity.moving ? Math.floor(state.tick / (hz * .18)) % 2 : 0;
    if (entity.dash_active) index = 6;
    else if (entity.combat.jump_tick != null) index = 7;
    if (attack?.tool) {
      const active = attack.elapsed_ticks >= attack.windup_ticks;
      index = attack.tool === 'HAMMER' ? active ? 5 : 4 : active ? 2 : 3;
    }
    return body(renderer, entity, x, minorUltimateAtlases.tools, index);
  }
  // Riner en kimono : la prise suit les phases de l'attaque, sinon la garde en kimono.
  // La projection se termine en kimono même si l'ippon vient de mettre fin à l'effet.
  if (attack?.ippon && !entity.dash_active && entity.combat.jump_tick == null) {
    const throwing = attack.elapsed_ticks >= attack.windup_ticks;
    const index = throwing ? attack.elapsed_ticks < attack.windup_ticks + attack.active_ticks + 3 ? 2 : 3
      : attack.elapsed_ticks < attack.windup_ticks / 2 ? 0 : 1;
    // Une fois l'adversaire chargé, Riner s'est retourné : il projette vers l'autre côté.
    return body(renderer, throwing ? { ...entity, facing: -attack.direction } : entity, x, minorUltimateAtlases.ippon, index);
  }
  // Le reste du temps, Riner garde ses gestes ordinaires, dessinés en kimono (minorSheetFaction) ;
  // le nuage d'habillage (dessiné par-dessus) cache le changement de tenue.
  if (attack?.kind === 'SPECIAL' && power?.kind === 'BARRIER') {
    const atlas = minorCombatAtlases[entity.faction_id];
    return body(renderer, entity, x, atlas, attack.elapsed_ticks < attack.windup_ticks ? 2 : 3);
  }
  return false;
}

function confetti(renderer, x, y, progress, radius, count = 24) {
  const { ctx } = renderer;
  ctx.save(); ctx.globalAlpha *= Math.max(0, 1 - progress);
  const colors = ['#fff4ce', '#e65b65', '#7ebed8', '#f2d15f'];
  for (let i = 0; i < count; i++) {
    const angle = i * 2.39996, distance = radius * progress * (.4 + (i % 7) / 10);
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance + radius * progress * progress * .4, 5, 3);
  }
  ctx.restore();
}

export function drawMinorUltimateEffects(renderer, state) {
  const { ctx, config, metrics: m } = renderer, b = config.balance.minor_ultimates;
  const hz = config.balance.simulation_architecture.fixed_tick_hz;
  const ground = m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06);
  ctx.save();
  for (const p of state.powers) {
    const x = renderer.screenX(p.x), age = (state.tick - p.started_tick) / hz;
    if (p.kind === 'SAUSAGE' || p.kind === 'SATCHEL') {
      const owner = state.candidates.find(c => c.id === p.owner_id), attack = state.attacks.find(a => a.id === owner?.combat?.attack_id);
      const gesture = owner && !owner.is_ko && !owner.eliminated && !owner.combat?.stun_ticks && !owner.dash_active && (!attack || attack.kind === 'SPECIAL')
        ? minorUltimateGesture(p, state.tick, hz, b, Math.abs(combatDelta(state, p.x, owner.x))) : null;
      if (gesture?.held) {
        const direction = p.catch_direction || p.direction, sausage = p.kind === 'SAUSAGE';
        const atlas = minorUltimateAtlases[gesture.atlas];
        const hand = handPoint(renderer, owner, renderer.screenX(owner.x), atlas, gesture.index, direction);
        prop(renderer, sausage ? 0 : 3, hand.x, hand.y, m.characterHeight * (sausage ? SAUSAGE_SIZE : .32),
          (sausage ? gesture.index === 1 ? -.6 : SAUSAGE_HELD_ANGLE : gesture.index === 1 ? -.35 : .1) * direction, direction,
          sausage ? minorUltimateAtlases.sausage : minorUltimateAtlases.props, sausage ? [.5, .5] : [.5, .05]);
        handGrip(renderer, atlas, gesture.index, hand, direction);
      }
    }
    if (p.kind === 'POWDER') { drawPowder(renderer, p, state, ground, b.powder); continue; }
    if (p.kind === 'FLUTE') { drawFluteNotes(renderer, p, state, x, ground, age); continue; }
    // Villepin devient le Général, puis redevient lui-même : le même nuage aux deux bouts du discours.
    if (p.kind === 'SILENCE') { drawKimonoPuff(renderer, state, p, speaking(p, state.tick) ? age : (state.tick - p.speech_end_tick) / hz, ground); continue; }
    // Riner enfile son kimono, Édouard Philippe son costume de super-héros, dans le même nuage.
    if (p.kind === 'IPPON' || p.kind === 'EUROPE' && state.candidates.find(c => c.id === p.owner_id)?.minor) { drawKimonoPuff(renderer, state, p, age, ground); continue; }
    if (p.kind === 'SAUSAGE') {
      if (!p.launched || p.caught_tick != null) continue;
      const owner = state.candidates.find(c => c.id === p.owner_id);
      let pose = { x, y: ground - p.height * m.characterHeight, angle: 0 };
      if (owner) {
        const atlas = minorUltimateAtlases.sausageThrow;
        const launchX = p.launch_x ?? owner.x, launchHeight = p.launch_height || 0;
        const release = handPoint(renderer, { combat: { height: launchHeight } }, renderer.screenX(launchX), atlas, 3, p.direction);
        const catchHand = handPoint(renderer, owner, renderer.screenX(owner.x), atlas, 6, p.catch_direction || p.direction);
        pose = sausageFlightPose(p, state.tick, hz, b.sausage, {
          x, y: pose.y, release, catchHand,
          releaseOrigin: { x: renderer.screenX(launchX + p.direction * b.sausage.release_offset), y: ground - (launchHeight + b.sausage.height) * m.characterHeight },
          ownerOrigin: { x: renderer.screenX(owner.x), y: ground - ((owner.combat.height || 0) + b.sausage.height) * m.characterHeight },
          distance: Math.abs(combatDelta(state, p.x, owner.x)), turnDistance: Math.abs(combatDelta(state, p.turn_x ?? p.x, owner.x)),
        });
      }
      prop(renderer, 0, pose.x, pose.y, m.characterHeight * SAUSAGE_SIZE, pose.angle, p.direction, minorUltimateAtlases.sausage);
    } else if (p.kind === 'DELIVERY') {
      if (age < b.delivery.call_seconds) continue;
      const screenX = x => renderer.screenX(x);
      const plane = deliveryPlanePose(p, state.tick, hz, b.delivery, m, screenX);
      if (plane.visible) {
        ctx.strokeStyle = '#c5d5eaaa'; ctx.lineWidth = 3; ctx.beginPath();
        for (let n = 5; n >= 0; n--) {
          const previous = deliveryPlanePose(p, state.tick - n, hz, b.delivery, m, screenX);
          const tailX = previous.x - p.direction * Math.cos(previous.angle) * previous.width * .36;
          const tailY = previous.y - p.direction * Math.sin(previous.angle) * previous.width * .36;
          ctx[n === 5 ? 'moveTo' : 'lineTo'](tailX, tailY);
        }
        ctx.stroke();
      }
      for (const drop of p.impacts) {
        const dx = renderer.screenX(drop.x), remaining = (drop.tick - state.tick) / hz, floor = ground - (drop.height || 0) * m.characterHeight;
        if (remaining > 0) {
          ctx.strokeStyle = '#edcf6dbb'; ctx.lineWidth = 2; ctx.setLineDash([5, 5]);
          ctx.beginPath(); ctx.ellipse(dx, floor, b.delivery.radius * m.pixelsPerUnit, 8, 0, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
          const missile = deliveryMissilePose(p, drop, state.tick, hz, b.delivery, m, screenX);
          if (missile.visible) {
            const length = m.characterHeight * DELIVERY_SIZES.missile, ux = Math.cos(missile.angle), uy = Math.sin(missile.angle);
            const tailX = missile.x - ux * length * .95, tailY = missile.y - uy * length * .95;
            ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = '#fff2d4bb'; ctx.lineWidth = 3;
            ctx.beginPath(); ctx.moveTo(tailX - ux * length * .6, tailY - uy * length * .6); ctx.lineTo(tailX, tailY); ctx.stroke();
            ctx.strokeStyle = '#e8a446'; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
            // Le nez est le point de trajectoire : il rejoint le sol exactement au tick des dégâts.
            prop(renderer, 0, missile.x, missile.y, length, missile.angle, 1, minorUltimateAtlases.missile, [1, .5]);
          }
        } else if (remaining <= 0 && remaining > -.8) drawMinorExplosion(renderer, dx, floor - m.characterHeight * .06, -remaining / .8, b.delivery.radius * m.pixelsPerUnit, false, floor);
      }
      // Les missiles sortent de sous les ailes, puis deviennent visibles en s'écartant de l'avion.
      if (plane.visible) {
        prop(renderer, 0, plane.x, plane.y, plane.width, plane.angle - p.direction * minorUltimateAtlases.plane.headingAngle, p.direction, minorUltimateAtlases.plane);
      }
    } else if (p.kind === 'BARRIER') {
      const { progress, reveal, height } = minorBarrierPose(p, state.tick, hz, b.barrier, m.characterHeight);
      const atlas = minorUltimateAtlases.barrier, [, , sw, sh] = atlas.frames[0], width = height * sw / sh;
      const y = ground - p.base_height * m.characterHeight;
      // Bascule sur le bord du pied côté chute : le panneau ne traverse pas le sol.
      ctx.save(); ctx.translate(x + p.direction * width / 2, y); ctx.rotate(p.direction * progress * Math.PI / 2);
      ctx.beginPath(); ctx.rect(-width * 2, -height * reveal, width * 4, height * reveal + 2); ctx.clip();
      prop(renderer, 0, -p.direction * width / 2, -height / 2, width, 0, 1, atlas); ctx.restore();
      if (progress >= 1) confetti(renderer, x + p.direction * height / 2, y, (state.tick - p.fall_tick - hz * b.barrier.fall_seconds) / (hz * .6), height * .4, 10);
    } else if (p.kind === 'SATCHEL' && p.launched) {
      const y = ground - p.height * m.characterHeight - m.characterHeight * .13;
      if (p.detonated_tick != null) {
        const progress = (state.tick - p.detonated_tick) / (hz * .7);
        drawMinorExplosion(renderer, x, y, progress, b.satchel.radius * m.pixelsPerUnit, true, ground - (p.landing_height || 0) * m.characterHeight);
      } else {
        const flightAge = (state.tick - p.launch_tick) / hz;
        let bagX = x, bagY = y;
        const owner = state.candidates.find(c => c.id === p.owner_id);
        if (owner && flightAge < .12 && !p.landed) {
          const hand = handPoint(renderer, owner, renderer.screenX(owner.x), minorUltimateAtlases.satchelThrow, 3, p.direction);
          const frame = minorUltimateAtlases.props.frames[3];
          const blend = Math.max(0, 1 - flightAge / .12), heldOffset = m.characterHeight * .32 * frame[3] / frame[2] * .45;
          bagX += (hand.x - x) * blend; bagY += (hand.y + heldOffset - y) * blend;
        }
        prop(renderer, 3, bagX, bagY, m.characterHeight * .32, (p.landed ? Math.sin(age * 3) * .035 : flightAge * 5) * p.direction, p.direction);
        ctx.fillStyle = Math.floor(age * 5) % 2 ? '#e35a4b' : '#ffe795'; ctx.beginPath(); ctx.arc(bagX, bagY - m.characterHeight * .18, 3, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  drawConfusedCandidates(renderer, state, ground);
  ctx.restore();
}

/** Mélodie de Durif : une vague de notes dorées et violettes qui ondule en avançant. */
function drawFluteNotes(renderer, p, state, x, ground, age) {
  const { ctx, metrics: m } = renderer, h = m.characterHeight;
  const owner = state.candidates.find(c => c.id === p.owner_id);
  ctx.save(); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineWidth = 3; ctx.strokeStyle = '#23201e';
  // Avant le départ, quelques notes s'échappent de la flûte ; ensuite la vague avance.
  const origin = p.launched ? x : renderer.screenX(owner?.x ?? p.x) + p.direction * h * .5;
  const count = p.launched ? 7 : 3;
  for (let i = 0; i < count; i++) {
    // Sur place, les notes sortent devant la flûte et s'éloignent de son visage.
    const back = p.launched ? i * h * .16 : -(i + (age * 2) % 1) * h * .14;
    const nx = origin - p.direction * back;
    // La traîne de la vague ne repasse pas sur Durif.
    if (p.launched && owner && (nx - renderer.screenX(owner.x)) * p.direction < h * .45) continue;
    const ny = ground - (p.height ?? .7) * h - Math.sin(age * 9 + i * 1.3) * h * .12 - (i % 3) * h * .1;
    ctx.font = `900 ${Math.round(h * (.22 - i * .012))}px system-ui, sans-serif`;
    ctx.fillStyle = i % 2 ? '#b98be6' : '#f3c94a';
    const glyph = i % 3 === 1 ? '♫' : '♪';
    ctx.strokeText(glyph, nx, ny); ctx.fillText(glyph, nx, ny);
  }
  ctx.restore();
}

/** Habillage de Riner : un tourbillon de nuages blancs et de traits de vitesse, le temps d'enfiler le kimono. */
const KIMONO_PUFF_SECONDS = .4;
function drawKimonoPuff(renderer, state, power, age, ground) {
  if (age >= KIMONO_PUFF_SECONDS) return;
  const owner = state.candidates.find(c => c.id === power.owner_id);
  if (!owner || owner.is_ko) return;
  const { ctx, metrics: m } = renderer, progress = age / KIMONO_PUFF_SECONDS, ease = 1 - (1 - progress) ** 2;
  const size = m.characterHeight * (CANDIDATE_SIZE[owner.faction_id] || 1), x = renderer.screenX(owner.x);
  const cy = ground - (owner.combat?.height || 0) * m.characterHeight - size * .5;
  ctx.save();
  const fade = (1 - progress) ** 1.5;
  // Traits de vitesse qui tournent autour du corps.
  ctx.strokeStyle = '#fffaf0'; ctx.lineCap = 'round'; ctx.lineWidth = Math.max(1.5, size * .02);
  for (let i = 0; i < 6; i++) {
    const a = i * Math.PI / 3 + progress * 4.5, r = size * (.36 + ease * .1);
    ctx.globalAlpha = .85 * fade;
    ctx.beginPath(); ctx.ellipse(x, cy, r, r * 1.25, 0, a, a + .7); ctx.stroke();
  }
  // Bouffées blanches : denses au début pour couvrir le changement, puis elles s'écartent et s'effacent.
  for (let i = 0; i < 10; i++) {
    const a = i * Math.PI / 5 + .3, d = size * (.16 + ease * .3), puff = size * (.15 + ease * .05) * (1 + (i % 3) * .15);
    ctx.globalAlpha = .82 * fade;
    ctx.fillStyle = i % 2 ? '#ffffff' : '#ece6da';
    ctx.beginPath(); ctx.ellipse(x + Math.cos(a) * d * .8, cy + Math.sin(a) * d * 1.2, puff, puff * .85, 0, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
