// « Jupiter », attaque de Macron en phase 2 : le nuage, le cercle au sol, l’éclair et son impact.
// La simulation (updateJupiter dans boss-macron.js) décide de tout ; ici on ne fait que dessiner.

const reducedMotion = () => !!globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
// Planches mesurées. Poses (x, y, largeur, hauteur, appui x, appui y) : bras croisés, toge au vent, éclair naissant,
// éclair brandi, lancer, main vide, rire, genoux fléchis. La tête a la même taille dans toutes.
const CELL_W = 362, CELL_H = 424, FEET = 412, POSE_FEET = [188.7, 551, 912, 1284.7, 160.3, 523, 915.3, 1261.7];
const POSE = { calm: 0, wind: 1, summon: 2, aim: 3, throw: 4, empty: 5, laugh: 6, ride: 7 };
// Debout il mesure 354 px (tête de 125 px) sur cette planche : même taille à l’écran, tête et corps, que Macron debout au sol.
const POSE_SCALE = 0.976 / 354;
// Nuage calme et nuage chargé : même silhouette. Les pieds se posent un peu sous son bord.
const CLOUDS = [[48, 97, 628, 289], [772, 97, 628, 289]], CLOUD_SEAT = 0.2;
// Trois éclairs (le dernier nombre : x de la pointe), un grand et un petit impact.
const BOLTS = [[70, 26, 92, 672, 51], [294, 26, 106, 672, 68], [540, 26, 86, 672, 63]], IMPACTS = [[750, 400, 380, 298], [1184, 520, 218, 178]];

function sheet(renderer, id) {
  const image = renderer.assets.get(id);
  if (!image) void renderer.assets.load(id);
  return image;
}

/** Hauteur du nuage (base) à l’écran : en l’air, la tête de Macron nettement sous les barres de vie. */
function cloudLevel(renderer) {
  const { metrics: m, height } = renderer;
  return Math.min(m.groundY - m.characterHeight * 2.05, height * 0.2 + m.characterHeight * 1.2);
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
  // La nuit tombe sur le salon.
  ctx.fillStyle = `rgba(7, 11, 56, ${0.62 * dark})`; ctx.fillRect(0, 0, width, height);
  // Foudre : bref éclat dans la pièce, et le parquet reste éclairé un instant.
  const since = j.last_strike_tick == null ? 9 : (tick - j.last_strike_tick) / renderer.config.balance.simulation_architecture.fixed_tick_hz;
  if (since < 0.45) {
    if (since < 0.14 && !reducedMotion()) { ctx.fillStyle = `rgba(255, 240, 190, ${0.3 * (1 - since / 0.14)})`; ctx.fillRect(0, 0, width, height); }
    const reach = m.characterHeight * 1.9;
    ctx.save(); ctx.translate(renderer.screenX(j.strike_x), m.groundY); ctx.scale(1, 0.2); ctx.globalAlpha = 1 - since / 0.45;
    ctx.fillStyle = glow(ctx, reach, '255, 214, 90', 0.6); ctx.beginPath(); ctx.arc(0, 0, reach, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  }
  if (j.strike_tick == null) return;
  const x = cloudPlace(renderer, state, previous, alpha).x, r = renderer.config.balance.boss_macron.jupiter.radius_units * m.pixelsPerUnit;
  const charge = Math.min(1, Math.max(0, (tick - j.lock_tick) / (j.strike_tick - j.lock_tick)));
  // Jaune pendant la charge, puis il clignote la dernière demi-seconde : la foudre tombe.
  const urgent = (j.strike_tick - tick) / renderer.config.balance.simulation_architecture.fixed_tick_hz < 0.55, color = !urgent ? '#ffd24a' : Math.floor(state.tick / 4) % 2 ? '#ffffff' : '#ff5a3c';
  ctx.save(); ctx.translate(x, m.groundY); ctx.scale(1, 0.24);
  ctx.fillStyle = urgent ? 'rgba(255, 90, 60, .4)' : 'rgba(255, 210, 74, .22)'; ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
  // Un second cercle se resserre jusqu’au moment de la foudre.
  for (const [radius, w, ink] of [[r, 11, '#14162e'], [r, 6, color], [r * (1 - charge * 0.85), 5, color]]) {
    ctx.strokeStyle = ink; ctx.lineWidth = w; ctx.beginPath(); ctx.arc(0, 0, radius, 0, Math.PI * 2); ctx.stroke();
  }
  ctx.restore();
}

/** Lueur ronde autour de l’origine. */
function glow(ctx, radius, rgb, opacity) {
  const light = ctx.createRadialGradient(0, 0, 0, 0, 0, radius);
  light.addColorStop(0, `rgba(${rgb}, ${opacity})`); light.addColorStop(1, `rgba(${rgb}, 0)`);
  return light;
}
/** Pose selon le moment : il monte, file, fait naître l’éclair, le brandit, le lance, puis rit quand le nuage se recharge. */
function poseAt(j, tick, hz, since, charge, bolts) {
  if (j.land_tick != null || tick < j.storm_tick) return POSE.ride;
  if (j.strike_tick != null) return charge < 0.3 ? POSE.summon : j.strike_tick - tick > 0.1 * hz ? POSE.aim : POSE.throw;
  if (since < 0.3) return POSE.empty;
  if (j.gliding) return POSE.wind;
  if (j.shots >= bolts && since < 1.9) return POSE.laugh;
  return !reducedMotion() && Math.floor(tick / hz * 2.5) % 2 ? POSE.wind : POSE.calm;
}

/** Devant les personnages : l’éclair, l’impact, puis le nuage et Macron debout dessus. Renvoie la place de sa tête (pour ses bulles). */
export function drawJupiterFront(renderer, state, previous, alpha) {
  const j = state.boss.jupiter;
  if (!j) return null;
  const { ctx, metrics: m } = renderer, hz = renderer.config.balance.simulation_architecture.fixed_tick_hz, tick = state.tick + alpha;
  const clouds = sheet(renderer, 'boss-jupiter-nuage'), lightning = sheet(renderer, 'boss-jupiter-foudre'), poses = sheet(renderer, 'boss-macron-jupiter');
  const { x, y, shown } = cloudPlace(renderer, state, previous, alpha), h = m.characterHeight, since = j.last_strike_tick == null ? 9 : (tick - j.last_strike_tick) / hz;
  const charge = j.strike_tick == null ? Math.max(0, 1 - since / 0.35) : Math.min(1, Math.max(0, (tick - j.lock_tick) / (j.strike_tick - j.lock_tick)));
  const cloudWidth = h * 1.4, cloudHeight = cloudWidth * CLOUDS[0][3] / CLOUDS[0][2], cloudTop = y - cloudHeight * CLOUD_SEAT, side = j.facing || 1;
  if (lightning && since < 0.45) {
    const strikeX = renderer.screenX(j.strike_x), ground = m.groundY + h * 0.03;
    if (since < 0.24) {
      // Un dessin différent à chaque éclair, parfois retourné.
      const [sx, sy, w, height, tip] = BOLTS[j.shots % BOLTS.length], top = cloudTop + cloudHeight * 0.6, length = ground - top, stretch = length / height * 1.5;
      ctx.save(); ctx.translate(strikeX, top); ctx.scale(Math.floor(j.last_strike_tick / 7) % 2 ? -1 : 1, 1); ctx.globalAlpha = 1 - Math.max(0, since - 0.12) / 0.12;
      ctx.drawImage(lightning, sx, sy, w, height, -tip * stretch, 0, w * stretch, length); ctx.restore();
    }
    const [sx, sy, w, height] = IMPACTS[since < 0.2 ? 0 : 1], k = h * 1.5 / IMPACTS[0][2] * (since < 0.2 ? 0.8 + since : 1);
    ctx.save(); ctx.globalAlpha = 1 - (since / 0.45) ** 2;
    ctx.drawImage(lightning, sx, sy, w, height, strikeX - w * k / 2, ground - height * k, w * k, height * k); ctx.restore();
  }
  ctx.save(); ctx.globalAlpha = shown;
  // Lumière dorée derrière lui : discrète, plus vive pendant la charge.
  ctx.save(); ctx.translate(x, y - h * 0.5); ctx.fillStyle = glow(ctx, h * 0.95, '255, 205, 80', 0.2 + 0.4 * charge);
  ctx.beginPath(); ctx.arc(0, 0, h * 0.95, 0, Math.PI * 2); ctx.fill(); ctx.restore();
  // Le nuage respire, et tremble à peine quand il est chargé.
  const still = reducedMotion(), breath = still ? 0 : Math.sin(tick / hz * 2.2) * 0.02, shake = still || j.strike_tick == null ? 0 : Math.sin(tick * 1.9) * h * 0.012 * charge;
  if (clouds) {
    const width = cloudWidth * (1 + breath), height = cloudHeight * (1 - breath), place = [x + shake - width / 2, y - height * CLOUD_SEAT, width, height];
    ctx.drawImage(clouds, ...CLOUDS[0], ...place);
    if (charge > 0.02) { ctx.globalAlpha = shown * charge * (still ? 0.8 : 0.8 + 0.2 * Math.sin(tick * 0.9)); ctx.drawImage(clouds, ...CLOUDS[1], ...place); ctx.globalAlpha = shown; }
  }
  if (poses) {
    const index = poseAt(j, tick, hz, since, charge, renderer.config.balance.boss_macron.jupiter.bolts), k = h * POSE_SCALE, sx = index % 4 * CELL_W, row = Math.floor(index / 4);
    ctx.translate(x + shake, y); ctx.scale(side, 1);
    ctx.drawImage(poses, sx, row * 482.67, CELL_W, CELL_H, (sx - POSE_FEET[index]) * k, -FEET * k, CELL_W * k, CELL_H * k);
  }
  ctx.restore();
  return { x: x - h * 0.1, y: y - h * 1.05 };
}
