// « Jupiter », attaque de Macron en phase 2 : le nuage, le cercle au sol, l’éclair et son impact.
// La simulation (updateJupiter dans boss-macron.js) décide de tout ; ici on ne fait que dessiner.

const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// Planches mesurées (x, y, largeur, hauteur, appui x, appui y).
const POSES = [[13,266,517,314,271,573],[553,112,522,461,811,573],[1098,269,518,304,1356,573],[1639,266,522,314,1897,573]];
// Tête de 190 px sur cette planche : même taille à l’écran que Macron debout.
const POSE_SCALE = 0.352 / 190;
// Creux du nuage où il s’allonge, et pointe de l’éclair, en part de leur largeur ou hauteur.
const CLOUD = [33,254,1052,318], CLOUD_SEAT = 0.36, BOLT = [1170,9,338,705], BOLT_TIP = 0.21, IMPACT = [1577,142,558,435];

function sheet(renderer, id) {
  const image = renderer.assets.get(id);
  if (!image) void renderer.assets.load(id);
  return image;
}

/** Hauteur du nuage (base) à l’écran : haut dans le ciel, la tête de Macron juste sous les barres de vie. */
function cloudLevel(renderer) {
  const { metrics: m, height } = renderer;
  return Math.min(m.groundY - m.characterHeight * 2.05, height * 0.17 + m.characterHeight * 0.8);
}
function cloudPlace(renderer, state, previous, alpha) {
  const j = state.boss.jupiter, m = renderer.metrics, old = previous?.boss?.jupiter?.x ?? j.x, tick = state.tick + alpha;
  const rise = Math.min(1, Math.max(0, (tick - j.start) / (j.storm_tick - j.start)));
  const fall = j.land_tick == null ? 0 : Math.min(1, Math.max(0, (tick - j.descend_tick) / (j.land_tick - j.descend_tick)));
  const height = (1 - (1 - rise) ** 2) * (1 - fall * fall), level = cloudLevel(renderer), ground = m.groundY - m.characterHeight * 0.1;
  const bob = reducedMotion() ? 0 : Math.sin(tick * 0.07) * 4 * height;
  return { x: renderer.screenX(old + (j.x - old) * alpha), y: ground + (level - ground) * height + bob, shown: Math.min(1, rise * 4) };
}

/** Sous les personnages : le salon s’assombrit et un cercle montre où l’éclair va tomber. */
export function drawJupiterBack(renderer, state, previous, alpha) {
  const j = state.boss.jupiter;
  if (!j) return;
  const { ctx, metrics: m, width, height } = renderer, tick = state.tick + alpha;
  const dark = Math.min(1, (tick - j.start) / (j.storm_tick - j.start)) * (j.land_tick == null ? 1 : Math.max(0, (j.land_tick - tick) / (j.land_tick - j.descend_tick)));
  ctx.fillStyle = `rgba(16, 18, 58, ${0.34 * dark})`; ctx.fillRect(0, 0, width, height);
  if (j.strike_tick == null) return;
  const x = cloudPlace(renderer, state, previous, alpha).x, r = renderer.config.balance.boss_macron.jupiter.radius_units * m.pixelsPerUnit;
  const charge = Math.min(1, Math.max(0, (tick - j.lock_tick) / (j.strike_tick - j.lock_tick)));
  // Jaune pendant la charge, puis il clignote : la foudre tombe.
  const urgent = charge > 0.45, color = !urgent ? '#ffd24a' : Math.floor(state.tick / 4) % 2 ? '#ffffff' : '#ff5a3c';
  ctx.save(); ctx.translate(x, m.groundY); ctx.scale(1, 0.24);
  ctx.fillStyle = urgent ? 'rgba(255, 90, 60, .4)' : 'rgba(255, 210, 74, .22)'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  // Un second cercle se resserre jusqu’au moment de la foudre.
  for (const [radius, w, ink] of [[r, 11, '#14162e'], [r, 6, color], [r * (1 - charge * 0.85), 5, color]]) {
    ctx.strokeStyle = ink; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

/** Devant les personnages : le nuage et Macron allongé, l’éclair, l’impact. Renvoie la place de sa tête (pour ses bulles). */
export function drawJupiterFront(renderer, state, previous, alpha) {
  const j = state.boss.jupiter;
  if (!j) return null;
  const { ctx, metrics: m } = renderer, hz = renderer.config.balance.simulation_architecture.fixed_tick_hz, tick = state.tick + alpha;
  const effects = sheet(renderer, 'boss-jupiter-effets'), poses = sheet(renderer, 'boss-macron-jupiter');
  const { x, y, shown } = cloudPlace(renderer, state, previous, alpha), h = m.characterHeight, since = j.last_strike_tick == null ? 9 : (tick - j.last_strike_tick) / hz;
  const cloudWidth = h * 1.75, cloudHeight = cloudWidth * CLOUD[3] / CLOUD[2];
  if (effects && since < 0.45) {
    const strikeX = renderer.screenX(j.strike_x), ground = m.groundY + h * 0.03;
    if (since < 0.22) {
      const top = y + cloudHeight * 0.3, length = ground - top, boltWidth = Math.min(length * BOLT[2] / BOLT[3], h * 0.8);
      ctx.save(); ctx.globalAlpha = 1 - Math.max(0, since - 0.12) / 0.1;
      ctx.drawImage(effects, ...BOLT, strikeX - boltWidth * BOLT_TIP, top, boltWidth, length); ctx.restore();
    }
    const width = h * (1.15 + since * 0.8), impactHeight = width * IMPACT[3] / IMPACT[2];
    ctx.save(); ctx.globalAlpha = 1 - (since / 0.45) ** 2;
    ctx.drawImage(effects, ...IMPACT, strikeX - width / 2, ground - impactHeight, width, impactHeight); ctx.restore();
  }
  ctx.save(); ctx.globalAlpha = shown;
  if (effects) ctx.drawImage(effects, ...CLOUD, x - cloudWidth / 2, y - cloudHeight * CLOUD_SEAT, cloudWidth, cloudHeight);
  const pose = POSES[j.land_tick != null ? 3 : since < 0.4 ? 2 : j.strike_tick != null ? 1 : 0], k = h * POSE_SCALE;
  if (poses) { const [sx, sy, w, ph, ax, ay] = pose; ctx.drawImage(poses, sx, sy, w, ph, x + (sx - ax) * k, y + (sy - ay) * k, w * k, ph * k); }
  ctx.restore();
  // Éclairs restants, au bord du nuage : le joueur sait combien il en reste à éviter.
  const left = renderer.config.balance.boss_macron.jupiter.bolts - j.shots;
  if (effects && j.land_tick == null) for (let i = 0; i < left; i++) {
    const height = h * 0.34, width = height * Math.max(0.5, BOLT[2] / BOLT[3]);
    ctx.drawImage(effects, ...BOLT, x + (i - (left - 1) / 2) * h * 0.26 - width / 2, y + cloudHeight * 0.32, width, height);
  }
  return { x: x - h * 0.35, y: y - h * 0.72 };
}
