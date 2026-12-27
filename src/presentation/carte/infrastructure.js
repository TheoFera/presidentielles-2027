import { localPoliticalPresence } from '../../simulation/strategic-sites.js';
import { nearestOffer, purchaseInteractionAvailable } from '../../simulation/economy.js';
import { buildingLabel, buildingSettings } from '../../simulation/building-rules.js';
import { drawMeetingPodium, meetingSpriteFrame } from './electoral.js';
import { drawIntegratedBuilding } from './fixed-world.js';
import { buildingAssetId, buildingGeometry } from './illustrated-buildings.js';
import { formatNumber } from '../interface/number-format.js';
import { formatEuros } from './money.js';

export function drawInfrastructure(renderer, state) {
  for (const building of state.buildings) {
    if (building.type === 'meeting') drawMeetingPodium(renderer, state, building);
    else drawIntegratedBuilding(renderer, state, building);
  }
}

/** `known` : l'offre la plus proche déjà calculée sur ce même état par drawSiteRequirements (sinon calculée ici). */
export function drawBanknote(renderer, state, known = undefined) {
  const { ctx, config, p } = renderer;
  const candidate = state.candidates.find(c => c.id === state.local_candidate_id);
  if (!purchaseInteractionAvailable(state, candidate)) return;
  const offer = known !== undefined ? known : nearestOffer(state, config, candidate);
  if (!offer) return;
  const building = state.buildings.find(b => b.id === offer.target_id);
  // Pendant un meeting, l'applaudimètre remplace le billet.
  if (building.type === 'meeting' && building.meeting_candidate_id) return;
  let x = renderer.screenX(offer.x ?? building.x);
  const w = p.infrastructure.banknote_width;
  const h = p.infrastructure.banknote_height;
  let y = Math.max(60, buildingGeometry(renderer, building).top - h - 24);
  if (building.type === 'meeting') {
    const frame = meetingSpriteFrame(renderer, state, building);
    if (frame) {
      const left = renderer.visibleWorld?.left ?? 0;
      const right = renderer.visibleWorld?.right ?? renderer.width;
      x = Math.max(left + w / 2 + 8, Math.min(right - w / 2 - 8, x));
      y = Math.max(40, frame.top - h - 8);
    }
  }
  ctx.save();
  const progress = offer.enabled && candidate.purchase_hold?.key === offer.key ? candidate.purchase_hold.elapsed_ticks / offer.required_ticks : 0;
  const left = (renderer.visibleWorld?.left ?? 0) + 112, right = (renderer.visibleWorld?.right ?? renderer.width) - 112;
  const infoX = Math.max(left, Math.min(right, x));
  let rowY = y - 25;
  // Titre seulement quand l'enseigne ne suffit pas (amélioration, tracts, sabotage…).
  if (offer.victim_id) {
    const victim = state.buildings.find(b => b.id === offer.victim_id);
    pill(ctx, infoX, rowY, `${offer.label} · ${buildingLabel(victim)}`, { ink: '#39483f', border: '#4d6648', font: '800 9px system-ui' });
    rowY += 24;
  } else if (offer.kind !== 'CAPTURE' || building.type === 'permanence' && !candidate.headquarters_site_id) {
    pill(ctx, infoX, rowY, offerTitle(offer, building, candidate), { ink: '#39483f', border: '#4d6648', font: '800 9px system-ui' });
    rowY += 24;
  }
  // Le prix, coché comme les soutiens ; la bulle se remplit pendant l'achat.
  const funded = offer.affordable !== false && offer.reason !== 'INSUFFICIENT_FUNDS';
  pill(ctx, infoX, rowY, `${funded ? '✓' : '✗'} ${formatCost(config, offer.cost)}`,
    { ink: funded ? '#2f4a30' : '#8a3a32', border: funded ? '#4d6648' : '#b98474', font: '800 11px system-ui', progress });
  rowY += 24;
  const need = presenceNeed(state, config, candidate, building, offer);
  if (need) {
    const ok = need.current >= need.required;
    drawPresenceRow(ctx, infoX, rowY, need, p.factions[candidate.faction_id]?.color, ok, `${ok ? '✓' : '✗'} ${need.current}/${need.required} soutiens autour`);
    rowY += 24;
  }
  const other = offer.reason && !['INSUFFICIENT_FUNDS', 'INSUFFICIENT_PRESENCE'].includes(offer.reason) ? reasonTexts[offer.reason] || 'Indisponible pour le moment' : null;
  if (other) pill(ctx, infoX, rowY, `✗ ${other}`, { ink: '#8a3a32', border: '#b98474' });
  ctx.restore();
}

const reasonTexts = {
  CAMPAIGN_BUDGET_EXCEEDED: 'Plafond de dépenses de campagne atteint', CANDIDATE_LIMIT: 'Vous en possédez déjà le maximum',
  GLOBAL_LIMIT: 'Vous avez déjà le maximum de tours', QUEUE_FULL: 'Pile de tracts pleine : attendez un sympathisant',
  NO_MILITANT: 'Aucun de vos militants dans ce biome',
  NO_SUPPORTER: 'Il faut 3 sympathisants libres',
  COOLDOWN: 'Pas encore prêt : patientez un peu', ADMINISTRATIVE_BAN: 'Meeting interdit pour vous (temporaire)',
  NOT_ON_STAGE: 'Sautez sur la scène pour lancer le meeting', NO_BUILDING: 'Aucune cible à portée',
};
const kindTitles = { PRINT: 'IMPRIMER DES TRACTS', POLL: 'PUBLIER UN SONDAGE', REBUILD: 'RECONSTRUIRE' };

function offerTitle(offer, building, candidate) {
  if (offer.kind === 'CAPTURE') return building.type === 'permanence' && !candidate.headquarters_site_id
    ? 'FONDER VOTRE QG ICI' : `PRENDRE : ${buildingLabel(building, candidate.faction_id).toUpperCase()}`;
  if (offer.kind === 'UPGRADE') return `AMÉLIORER → NIVEAU ${building.level + 1}`;
  return offer.label || kindTitles[offer.kind] || 'ACHETER';
}

function formatCost(config, cost) {
  return cost < 1 ? `${formatNumber(cost * 1000, 0)} €`
    : `${formatNumber(cost, config.balance.display.currency_precision_decimals)} ${config.balance.display.currency_label}`;
}

/** Soutiens exigés autour du bâtiment pour prendre ou améliorer ce bâtiment ; null si la règle ne s'applique pas. */
function presenceNeed(state, config, candidate, building, offer) {
  if (!['CAPTURE', 'UPGRADE', 'MEETING'].includes(offer.kind)) return null;
  const settings = buildingSettings(config, building, candidate.faction_id);
  const required = settings[`required_presence_N${offer.kind === 'UPGRADE' ? building.level + 1 : 1}`] || 0;
  return required > 0 ? { required, current: localPoliticalPresence(state, config, building, candidate.faction_id) } : null;
}

/** Étiquette papier centrée, avec une éventuelle barre de progression intégrée. */
function pill(ctx, x, y, text, { ink, border, font = '700 10px system-ui', progress = 0 }) {
  ctx.save();
  ctx.font = font; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 20, h = 19;
  ctx.fillStyle = '#fff4d6'; ctx.strokeStyle = border; ctx.lineWidth = 1.2;
  ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 9); ctx.fill();
  if (progress > 0) { ctx.fillStyle = '#b9d0a4'; ctx.beginPath(); ctx.roundRect(x - w / 2, y, w * Math.min(1, progress), h, 9); ctx.fill(); }
  ctx.beginPath(); ctx.roundRect(x - w / 2, y, w, h, 9); ctx.stroke();
  ctx.fillStyle = ink; ctx.fillText(text, x, y + h / 2 + 0.5);
  ctx.restore();
}

/** Petits personnages : un par soutien exigé, colorés quand le soutien est présent. */
function drawPawns(ctx, left, centerY, need, color) {
  const shown = Math.max(need.required, 1);
  for (let i = 0; i < shown; i++) {
    const px = left + i * 9 + 4;
    const filled = i < need.current;
    ctx.fillStyle = filled ? color || '#4d6648' : '#e6d8b5'; ctx.strokeStyle = filled ? '#263132' : '#a7977a'; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(px, centerY - 4, 2.6, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.roundRect(px - 3.5, centerY - 0.5, 7, 6, [3, 3, 1, 1]); ctx.fill(); ctx.stroke();
  }
  return shown * 9;
}

// Étiquettes « 1/2 soutiens » préparées une fois par contenu, à la résolution réelle de l'écran :
// avant, chaque image remesurait et redessinait texte, cadre et personnages.
const presenceRows = new Map();
function drawPresenceRow(ctx, x, y, need, color, ok, text) {
  const scale = Math.round(ctx.getTransform().a * 1000) / 1000;
  const key = `${text}:${need.required}:${need.current}:${color}:${ok}:${scale}`;
  let row = presenceRows.get(key);
  if (!row) {
    if (presenceRows.size > 64) presenceRows.clear();
    const canvas = document.createElement('canvas'), target = canvas.getContext('2d');
    target.font = '700 10px system-ui';
    const pawnsWidth = Math.max(need.required, 1) * 9;
    const w = pawnsWidth + target.measureText(text).width + 26, h = 19, pad = 2;
    canvas.width = Math.ceil((w + 2 * pad) * scale); canvas.height = Math.ceil((h + 2 * pad) * scale);
    target.setTransform(scale, 0, 0, scale, pad * scale, pad * scale);
    target.font = '700 10px system-ui'; target.textBaseline = 'middle';
    target.fillStyle = '#fff4d6'; target.strokeStyle = ok ? '#4d6648' : '#b98474'; target.lineWidth = 1.2;
    target.beginPath(); target.roundRect(0, 0, w, h, 9); target.fill(); target.stroke();
    drawPawns(target, 9, h / 2, need, color);
    target.textAlign = 'left'; target.fillStyle = ok ? '#2f4a30' : '#8a3a32';
    target.fillText(text, 15 + pawnsWidth, h / 2 + 0.5);
    row = { canvas, left: -w / 2 - pad, top: -pad, width: canvas.width / scale, height: canvas.height / scale };
    presenceRows.set(key, row);
  }
  ctx.drawImage(row.canvas, x + row.left, y + row.top, row.width, row.height);
}

/**
 * Repères permanents sur les bâtiments libres ou menacés : combien de soutiens il faut autour du bâtiment.
 */
export function drawSiteRequirements(renderer, state) {
  const { ctx, config, p, metrics: m, width } = renderer;
  const candidate = state.candidates.find(c => c.id === state.local_candidate_id);
  // Scène d'ouverture : pas de conditions d'achat à l'écran, la campagne n'a pas commencé.
  if (!candidate || candidate.eliminated || state.campaign_intro || !['CAMPAIGN', 'SECOND_ROUND_SPRINT'].includes(state.phase)) return;
  const color = p.factions[candidate.faction_id]?.color;
  const available = purchaseInteractionAvailable(state, candidate);
  const focus = available ? nearestOffer(state, config, candidate) : null;
  ctx.save();
  for (const building of state.buildings) {
    if (building.ownership_model !== 'capturable' || building.id === focus?.target_id) continue;
    const x = renderer.screenX(building.x);
    if (x < -80 || x > width + 80) continue;
    const open = ['EMPTY', 'NEUTRAL', 'CLOSED'].includes(building.state);
    const threatened = building.state === 'ACTIVE' && building.owner_id === candidate.faction_id && !building.headquarters && building.closure_progress > 0;
    if (!open && !threatened) continue;
    // Un bâtiment libre se prend avec les soutiens qui l'entourent ; un raid ferme le bâtiment quel que soit
    // le nombre de partisans : l'alerte d'un bâtiment menacé ne montre plus de seuil.
    const current = open ? localPoliticalPresence(state, config, building, candidate.faction_id) : 0;
    const required = open ? buildingSettings(config, building, candidate.faction_id).required_presence_N1 : 0;
    if (!required && !threatened) continue;
    const sprite = renderer.assets?.get(buildingAssetId(building, state.world));
    const y = Math.max(8, buildingGeometry(renderer, building, sprite).top - 26);
    const need = { required, current };
    if (threatened) {
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(state.tick * 0.3);
      drawPresenceRow(ctx, x, y, { required: 0, current: 0 }, color, false, '⚠ bâtiment menacé');
      ctx.globalAlpha = 1;
    } else drawPresenceRow(ctx, x, y, need, color, current >= required, `${current}/${required} soutiens`);
  }
  ctx.restore();
  // Le billet affiché juste après reprend cette offre (même état, rien n'a bougé entre les deux).
  return available ? focus : undefined;
}
