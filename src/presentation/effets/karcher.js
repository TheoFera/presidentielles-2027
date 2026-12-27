import { ultimateCharacterScale } from './ultimate-character-scale.js';

// Kärcher de Lisnard (style « Libéral ») : planche de 4 gestes et jet d'eau dessiné par le jeu.
// 0 masque et lance épaulée ; 1 et 2 arrose (alternés) ; 3 abaisse la lance.
export const KARCHER_SPRITE = 'ultimate-karcher-v1';
export const karcherAtlas = { sprite: KARCHER_SPRITE, isolated: true,
  // Hauteur debout ramenée à celle de sa garde de combat (302 / 337 sur ses planches).
  standingHeight: 684 * 302 / 337,
  frames: [[15,26,460,683,177,709],[517,43,557,666,730,709],[1105,42,508,667,1308,709],[1648,25,485,684,1830,709]] };

/** Geste du Kärcher selon l'âge du pouvoir : préparation, puis arrosage, puis lance abaissée. */
export function karcherPose(power, state, hz) {
  if (!power || state.tick < power.spray_tick) return 0;
  if (power.expires_tick - state.tick < hz * .18) return 3;
  return 1 + Math.floor((state.tick - power.spray_tick) / Math.max(1, Math.round(hz * .09))) % 2;
}

// Bout de la lance mesuré sur la planche (pixels devant et au-dessus du point d'ancrage des pieds),
// pour les gestes qui arrosent : le jet part exactement de la buse dessinée.
export const KARCHER_NOZZLES = { 1: [342, 389], 2: [304, 506] };

/** Jet : un faisceau bleu clair qui ondule, avec des gouttes et une gerbe d'éclaboussures au bout. */
export function drawKarcherJet(renderer, owner, power, state) {
  const { ctx, metrics: m, config } = renderer, hz = config.balance.simulation_architecture.fixed_tick_hz;
  const pose = karcherPose(power, state, hz);
  if (!KARCHER_NOZZLES[pose] || state.tick >= power.expires_tick || owner.is_ko) return;
  const s = config.balance.specials.karcher, dir = power.direction || 1, h = m.characterHeight;
  // Même échelle et même sol que la planche dessinée par drawUltimateCharacter.
  const scale = ultimateCharacterScale(karcherAtlas, pose, h, 'karcher'), [ahead, up] = KARCHER_NOZZLES[pose].map(v => v * scale);
  const startX = renderer.screenX(owner.x) + dir * ahead, y = m.groundY + h * (m.groundOffsetRatio ?? .06) - (owner.combat?.height || 0) * h - up;
  const length = Math.max(0, s.range * m.pixelsPerUnit - ahead), age = (state.tick - power.spray_tick) / hz;
  ctx.save();
  ctx.lineCap = 'round';
  for (const [width, color] of [[h * .1, '#bfe8ff88'], [h * .055, '#e9f8ffdd'], [h * .02, '#ffffff']]) {
    ctx.strokeStyle = color; ctx.lineWidth = width; ctx.beginPath(); ctx.moveTo(startX, y);
    for (let i = 1; i <= 12; i++) {
      const t = i / 12;
      ctx.lineTo(startX + dir * length * t, y + Math.sin(age * 28 + t * 9) * h * .025 * t + t * t * h * .12);
    }
    ctx.stroke();
  }
  ctx.fillStyle = '#d8f3ffcc';
  for (let i = 0; i < 14; i++) {
    const t = ((age * 3 + i / 14) % 1), spread = (i % 5 - 2) * h * .03 * t;
    ctx.beginPath(); ctx.arc(startX + dir * length * t, y + spread + t * t * h * .12, h * (.012 + .01 * (i % 3)), 0, Math.PI * 2); ctx.fill();
  }
  const endX = startX + dir * length, endY = y + h * .12;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9 - .5) * 2.2 + Math.sin(age * 20 + i) * .2, r = h * (.08 + .06 * ((age * 5 + i * .37) % 1));
    ctx.beginPath(); ctx.arc(endX - dir * Math.cos(a) * r, endY - Math.abs(Math.sin(a)) * r, h * .018, 0, Math.PI * 2); ctx.fill();
  }
  ctx.restore();
}
