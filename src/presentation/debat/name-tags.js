// Étiquettes des noms au-dessus des têtes au Débat télé : seulement au début, pour ne pas encombrer le combat (aucune au boss final, choix de Théo).
const SHOWN_SECONDS = 3, FADE_SECONDS = 0.4;

/** Opacité d'une étiquette apparue depuis `seconds` : visible 3 s, puis fondu. */
export const tagOpacity = seconds => seconds < 0 ? 0 : Math.max(0, Math.min(1, 1 - (seconds - SHOWN_SECONDS) / FADE_SECONDS));

/** Débat télé : les noms accompagnent le 3-2-1 de la première manche, puis s'effacent quand le combat part. */
export function debateTagOpacity(state, hz, alpha = 0) {
  if (state.round_index !== 0) return 0;
  const digits = state.countdown_digit_ticks ?? SHOWN_SECONDS * hz;
  if (state.phase === 'COUNTDOWN') return tagOpacity((digits - state.countdown_ticks) / hz);
  return state.fight_started_tick == null ? 0 : tagOpacity((digits + state.tick + alpha - state.fight_started_tick) / hz);
}

/** Un autre humain joue aussi : chacun garde un repère au-dessus de son propre candidat. */
export const needsLocalMarker = state => state.candidates.some(c => c.remote_player && c.id !== state.local_candidate_id);

/** Petite flèche jaune, pointe vers la tête du joueur. */
export function drawLocalMarker(ctx, x, y, opacity) {
  ctx.save(); ctx.globalAlpha = opacity; ctx.lineJoin = 'round';
  ctx.beginPath(); ctx.moveTo(x - 8, y - 6); ctx.lineTo(x + 8, y - 6); ctx.lineTo(x, y + 5); ctx.closePath();
  ctx.strokeStyle = '#14162e'; ctx.lineWidth = 4; ctx.stroke();
  ctx.fillStyle = '#ffe275'; ctx.fill();
  ctx.restore();
}
