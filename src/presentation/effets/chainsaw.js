import { ultimateCharacterScale } from './ultimate-character-scale.js';

// Tronçonneuse administrative de Lisnard (style « Tronçonneuse ») : planche de 4 gestes dessinée par Codex
// sur sa tenue grise de président des maires. 0 démarre la tronçonneuse ; 1 et 2 fonce (alternés) ; 3 freine.
export const CHAINSAW_SPRITE = 'ultimate-chainsaw-v1';
// Les quatre figures sont bien séparées sur la planche : pas besoin de découpe isolée.
export const chainsawAtlas = { sprite: CHAINSAW_SPRITE,
  // Même hauteur debout que le Kärcher, dessiné au même cadrage (684 px pour 302 / 337 de sa garde).
  standingHeight: 692 * 302 / 337,
  frames: [[77,23,399,692,231,715],[476,61,576,652,864,713],[1069,65,548,649,1462,714],[1658,60,477,655,1956.5,715]] };

/** Geste selon l'âge du pouvoir : démarrage, course (deux foulées alternées), puis freinage. */
export function chainsawPose(power, state, hz) {
  if (!power || state.tick < power.charge_tick) return 0;
  if (state.tick >= power.stop_tick) return 3;
  return 1 + Math.floor((state.tick - power.charge_tick) / Math.max(1, Math.round(hz * .08))) % 2;
}

// Bout de la lame sur la planche (pixels devant et au-dessus du point d'appui) pour les gestes de course.
const BLADE_TIPS = { 1: [180, 268], 2: [150, 268] };

/** Sciure et éclats projetés derrière la lame, et traits de vitesse pendant la charge. */
export function drawChainsawTrail(renderer, owner, power, state) {
  const { ctx, metrics: m, config } = renderer, hz = config.balance.simulation_architecture.fixed_tick_hz;
  const pose = chainsawPose(power, state, hz);
  if (owner.is_ko || state.tick >= power.expires_tick) return;
  const dir = power.direction || 1, h = m.characterHeight, x = renderer.screenX(owner.x);
  const ground = m.groundY + h * (m.groundOffsetRatio ?? .06) - (owner.combat?.height || 0) * h;
  const age = (state.tick - power.started_tick) / hz;
  ctx.save();
  // Moteur qui tousse au démarrage : petites bouffées grises.
  if (pose === 0 || pose === 3) {
    ctx.fillStyle = '#9aa1a8aa';
    for (let i = 0; i < 3; i++) {
      const t = (age * 2.5 + i / 3) % 1;
      ctx.beginPath(); ctx.arc(x - dir * h * (.05 + t * .18), ground - h * (.45 + t * .2), h * (.03 + t * .04), 0, Math.PI * 2); ctx.fill();
    }
  }
  if (BLADE_TIPS[pose]) {
    const scale = ultimateCharacterScale(chainsawAtlas, pose, h, 'chainsaw'), [ahead, up] = BLADE_TIPS[pose].map(v => v * scale);
    const tipX = x + dir * ahead, tipY = ground - up;
    // Traits de vitesse derrière Lisnard.
    ctx.strokeStyle = '#ffffff99'; ctx.lineWidth = Math.max(1, h * .012); ctx.lineCap = 'round';
    for (let i = 0; i < 4; i++) {
      const y = ground - h * (.2 + i * .17), len = h * (.35 + ((age * 7 + i * .31) % 1) * .3);
      ctx.beginPath(); ctx.moveTo(x - dir * h * .3, y); ctx.lineTo(x - dir * (h * .3 + len), y); ctx.stroke();
    }
    // Sciure et étincelles qui jaillissent de la chaîne.
    for (let i = 0; i < 12; i++) {
      const t = (age * 4 + i / 12) % 1, spread = ((i * 7) % 5 - 2) * h * .035;
      ctx.fillStyle = i % 3 ? '#d9b27acc' : '#ffd24acc';
      ctx.beginPath(); ctx.arc(tipX - dir * h * .25 * t, tipY - h * .08 * t + spread * t + t * t * h * .15, h * (.008 + .006 * (i % 2)), 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.restore();
}
