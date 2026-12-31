import { DebateSimulation } from './debate-simulation.js';
import { aiCombatCommands } from './ai-combat.js';
import { aiNoise, aiSettings } from './ai-settings.js';
import { airborne } from './combat-actions.js';
import { campaignStyles, isCampaignStyleUnlocked, isMinorCandidateUnlocked } from './campaign-styles.js';
import { combatState } from './combat-state.js';
import { initializeMobileCombat } from './mobile-combat.js';
import { ALL_FACTIONS, isMinorFaction } from './world.js';
import { arenaNavigationCommands, edgeEscapeCommands, fallSafeCommands } from './debate-navigation.js';
import { copyStateSharing } from '../network/state-stream.js';
import { MINOR_ULTIMATES, invisibleToEnemies, isConfused, mirrorCommand } from './minor-ultimate-catalog.js';

const clone = value => JSON.parse(JSON.stringify(value));

/** Formats proposés dans le menu : nombre de combattants dans le débat. */
export const DEBATE_FORMATS = Object.freeze({ '1v1': 2, '1v1v1': 3 });
export { BETATEST_NICKNAME, isBetatestProfile } from './campaign-styles.js';

/** Les candidats mineurs ont une tenue de base et leur propre ultime. */
export function debateStyles(config, faction) {
  if (isMinorFaction(faction)) return [{ id: `${faction}_standard`, name: 'Tenue de base', ultimate: MINOR_ULTIMATES[faction],
    summary: MINOR_ULTIMATES[faction].summary,
    skin: { accent: config.prototype.presentation.factions[faction].color } }];
  return campaignStyles(config, faction);
}

/** Styles jouables en Débat par ce profil : ceux débloqués (candidats mineurs compris), ou tous pour « betatest ». */
export function debateStyleAvailable(config, profile, faction, styleId) {
  return debateStyles(config, faction).some(s => s.id === styleId) && (isMinorFaction(faction) ? isMinorCandidateUnlocked(profile, faction) : isCampaignStyleUnlocked(profile, faction, styleId));
}

/** Renvoie un message d’erreur lisible, ou null si le combat peut commencer. */
export function debateSetupError(config, setup, profile = null) {
  const count = DEBATE_FORMATS[setup?.format];
  if (!count) return 'Choisissez 1 contre 1 ou 1 contre 1 contre 1.';
  if (!config.balance.debate_mode.maps[setup.map]) return 'Choisissez une carte.';
  if (!Array.isArray(setup.fighters) || setup.fighters.length !== count) return `Il faut ${count} combattants.`;
  const seen = new Set();
  for (const [index, fighter] of setup.fighters.entries()) {
    if (!fighter?.faction) return index ? 'Choisissez le candidat de l’IA.' : 'Choisissez votre candidat.';
    if (!ALL_FACTIONS.includes(fighter.faction)) return 'Candidat inconnu.';
    if (!debateStyles(config, fighter.faction).some(s => s.id === fighter.style)) return 'Choisissez un style pour chaque combattant.';
    // En solo, le joueur ne combat qu’avec ou contre des candidats qu’il a débloqués (l’IA aussi).
    if (profile && !debateStyleAvailable(config, profile, fighter.faction, fighter.style)) return index ? 'Ce candidat n’est pas encore débloqué : l’IA ne peut pas le jouer.' : 'Ce style n’est pas encore débloqué.';
    const key = `${fighter.faction}:${fighter.style}`;
    if (seen.has(key)) return 'Un même candidat peut revenir, mais avec un autre style.';
    seen.add(key);
  }
  return null;
}

/** Thèmes des rounds : ceux du salon s’ils sont valides, sinon tirés de la graine (identiques chez tous les joueurs). */
export function debateThemes(config, setup) {
  const mode = config.balance.debate_mode, pool = mode.themes.map(t => t.id);
  const count = Math.min(mode.rounds, pool.length);
  if (Array.isArray(setup.themes) && setup.themes.length === count && new Set(setup.themes).size === count
    && setup.themes.every(id => pool.includes(id))) return [...setup.themes];
  let x = Number(setup.seed) >>> 0 || 1;
  for (let i = pool.length - 1; i > 0; i--) {
    x ^= x << 13; x ^= x >>> 17; x ^= x << 5; x >>>= 0;
    const j = x % (i + 1); [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, count);
}

/** Identifiants des combattants, dans l’ordre : le deuxième Mélenchon devient « candidate:melenchon:2 ». */
export function debateFighterIds(fighters) {
  const counts = {};
  return fighters.map(f => {
    counts[f.faction] = (counts[f.faction] || 0) + 1;
    return counts[f.faction] === 1 ? `candidate:${f.faction}` : `candidate:${f.faction}:${counts[f.faction]}`;
  });
}

/**
 * Débat multijoueur : un combattant par joueur (ordre des places), plus une IA
 * quand deux joueurs choisissent le 1 contre 1 contre 1. L’IA prend de préférence
 * un candidat absent, avec un style libre.
 */
export function multiplayerDebateSetup(config, room, { format = '1v1', map = config.balance.debate_mode.default_map } = {}) {
  const fighters = [...room.players].sort((a, b) => a.slot - b.slot).map(p => ({ faction: p.faction, style: p.style, player: p.id }));
  const count = Math.max(fighters.length, DEBATE_FORMATS[format] ?? 2);
  while (fighters.length < count) {
    const free = faction => debateStyles(config, faction).find(s => !fighters.some(f => f.faction === faction && f.style === s.id));
    const faction = [...ALL_FACTIONS].sort((a, b) => fighters.filter(f => f.faction === a).length - fighters.filter(f => f.faction === b).length).find(free);
    fighters.push({ faction, style: free(faction).id, player: null });
  }
  return { format: count === 3 ? '1v1v1' : '1v1', map, fighters };
}

/** Réglages du combat de débat : ceux de la campagne, avec un dash plus long.
 * La caméra fixe du débat rend le dash de campagne visuellement trop court. */
const debateConfigs = new WeakMap();
export function debateConfig(config) {
  if (!debateConfigs.has(config)) debateConfigs.set(config, { ...config, balance: { ...config.balance,
    dash: { ...config.balance.dash, distance: config.balance.debate_mode.dash_distance } } });
  return debateConfigs.get(config);
}

export function createFighter(config, fighter, id, x, width) {
  // Même réserve de vie qu’en campagne.
  const hp = config.balance.candidate_combat.resistance_max;
  const c = {
    id, team_id: id, role: 'CANDIDAT', faction_id: fighter.faction, minor: isMinorFaction(fighter.faction), current_campaign_style: isMinorFaction(fighter.faction) ? null : fighter.style, eliminated: false,
    x, axis: 0, facing: x > width / 2 ? -1 : 1, moving: false, campaign_active: true, interaction_active: false,
    persuasion_target_ids: [], special_charge: 0, podium_site_id: null, platform_id: null, vehicle: null,
    combat: combatState(), electoral_damage_received: 0, hits_received: 0, resistance: config.balance.candidate_combat.resistance_max,
    is_ko: false, disappeared: false, ko_started_tick: -1, purchase_hold: null, money: 0,
    style_hold: null, style_interaction_held: false, ultimate_effect: null, bardella_form: false, bardellisation_used: false,
    debate_hp: hp, debate_initial_hp: hp, damage_dealt: 0,
    // Débat multijoueur : combattant piloté par un autre joueur humain.
    remote_player: !!fighter.player,
  };
  initializeMobileCombat({ config }, c);
  return c;
}

/**
 * Combat de débat autonome : pas de monde de campagne, pas d’électeurs.
 * Réutilise tel quel le moteur de combat de la campagne (DebateSimulation).
 */
export class DebateMatch {
  constructor(config, setup, profile = null) {
    const error = debateSetupError(config, setup, profile);
    if (error) throw new Error(error);
    this.config = debateConfig(config); this.baseConfig = config; this.setup = clone(setup);
    this.hz = config.balance.simulation_architecture.fixed_tick_hz;
    const b = config.balance.first_round_debate, mode = config.balance.debate_mode, map = mode.maps[setup.map];
    const seed = Number(setup.seed) >>> 0 || 1;
    const candidates = this.createCandidates();
    this.state = {
      mode: 'DEBATE', phase: 'COUNTDOWN', format: setup.format, map_id: setup.map, map_name: map.name,
      tick: 0, seed, rng_state: seed, world: { length: b.width_units }, ai_enabled: true,
      ai_difficulty: setup.difficulty ?? config.balance.ai?.difficulty ?? 'normal',
      debate_bounds: { min: b.edge_margin, max: b.width_units - b.edge_margin },
      platforms: clone(map.platforms),
      fall_death_height: map.fall_death_height ?? null,
      // Même saut qu’en campagne : les arènes règlent leurs plateformes, pas le saut.
      platform_jump: map.platforms.length ? { height: config.balance.candidate_combat.jump_height_ratio,
        duration_seconds: config.balance.candidate_combat.jump_duration_seconds } : null,
      candidates, npcs: [], buildings: [], electorate: [], campaign_events: [],
      attacks: [], projectiles: [], powers: [], temporary_units: [], hit_results: [], events: [],
      next_attack_id: 1, next_projectile_id: 1, next_power_id: 1, next_temporary_id: 1, next_hit_id: 1, next_event_id: 1, next_raid_id: 1,
      eliminated_faction: null, hit_count: 0, candidate_hit_count: 0,
      campaign_hit_damage: true,
      // Toujours 3 rounds, un thème chacun ; un round bonus départage une égalité.
      rounds: debateThemes(config, setup).map(theme => ({ theme, winner_id: null, bonus: false })), round_index: 0,
      countdown_ticks: this.countdownTicks(), countdown_digit_ticks: this.secondsToTicks(mode.countdown_seconds),
      round_started_tick: null, fight_started_tick: null, round_over_tick: null,
      winner_id: null, finished_tick: null, ko_order: [], standings: null,
      local_candidate_id: candidates[0].id,
    };
    this.placeOnPlatforms();
  }
  secondsToTicks(s) { return Math.ceil(s * this.hz - 1e-9); }
  countdownTicks() { const mode = this.config.balance.debate_mode; return this.secondsToTicks(mode.theme_intro_seconds + mode.countdown_seconds); }
  createCandidates() {
    const b = this.baseConfig.balance.first_round_debate, fighters = this.setup.fighters;
    const places = fighters.length === 2 ? [0.25, 0.75] : [0.18, 0.5, 0.82];
    const ids = debateFighterIds(fighters);
    return fighters.map((fighter, i) => ({ ...createFighter(this.baseConfig, fighter, ids[i], places[i] * b.width_units, b.width_units), rounds_won: 0 }));
  }
  placeOnPlatforms() {
    const s = this.state;
    if (s.fall_death_height != null) for (const c of s.candidates) {
      const support = s.platforms.filter(p => Math.abs(c.x - p.x) <= p.half_width && p.height <= 0).sort((a, b) => b.height - a.height)[0];
      if (!support) throw new Error('Le point de départ doit être sur une plateforme.');
      c.platform_id = support.id; c.combat.height = support.height;
    }
  }
  emit(type, data) {
    this.state.events.push({ ...data, type, id: `event:${this.state.next_event_id++}`, tick: this.state.tick });
    if (this.state.events.length > this.config.prototype.debug.event_history_limit) this.state.events.shift();
  }
  // Copie pour l'affichage et le réseau : seules les parties modifiées depuis la copie précédente
  // sont recopiées (le reste est partagé avec elle). Ces copies ne doivent jamais être modifiées.
  getState() { return this.copy = copyStateSharing(this.state, this.copy ?? null); }
  applyCommand(command, debate = new DebateSimulation(this.config, this.state)) {
    const s = this.state;
    if (s.phase !== 'FIGHT') return;
    const c = s.candidates.find(c => c.id === command?.candidateId);
    if (!c || c.is_ko) return;
    if (['Move', 'Attack', 'SetCampaignActive', 'PressAttack', 'ReleaseAttack', 'CancelAttack', 'Jump', 'Dash', 'ActivateUltimate'].includes(command.type)) debate.applyCommand(command);
  }
  step(commands = []) {
    const s = this.state;
    if (s.phase === 'OVER') {
      // Quelques secondes de plus, sans commandes : les coups en cours et la chute du KO se terminent.
      if (s.tick - s.finished_tick < this.secondsToTicks(6)) { new DebateSimulation(this.config, s).step(); this.hideFallenBodies(); }
      return;
    }
    if (s.phase === 'ROUND_OVER') {
      // Le K.O. se termine à l’écran, puis tout repart à zéro pour le thème suivant.
      if (s.tick - s.round_over_tick < this.secondsToTicks(this.config.balance.debate_mode.round_end_seconds)) { new DebateSimulation(this.config, s).step(); this.hideFallenBodies(); }
      else this.startRound(s.round_index + 1);
      return;
    }
    if (s.phase === 'COUNTDOWN') {
      if (s.round_started_tick == null) {
        const round = s.rounds[s.round_index];
        s.round_started_tick = s.tick;
        this.emit('DebateRoundStarted', { round: s.round_index + 1, theme: round.theme, bonus: round.bonus });
      }
      s.tick++;
      if (--s.countdown_ticks <= 0) { s.phase = 'FIGHT'; s.fight_started_tick = s.tick; this.emit('DebateFightStarted', {}); }
      return;
    }
    const debate = new DebateSimulation(this.config, s);
    for (const command of commands) this.applyCommand(command, debate);
    debate.step();
    this.resolveKnockouts();
  }
  /** Un corps K.-O. qui glisse ou tombe dans le vide disparaît au même niveau que les vivants. */
  hideFallenBodies() {
    const s = this.state;
    if (s.fall_death_height != null) for (const c of s.candidates) if (c.is_ko && !c.disappeared && c.combat.height <= s.fall_death_height) c.disappeared = true;
  }
  resolveKnockouts() {
    const s = this.state;
    for (const hit of s.hit_results) if (hit.tick === s.tick && hit.score_damage) {
      const source = s.candidates.find(c => c.id === hit.source_id) || s.candidates.find(c => c.id === s.temporary_units.find(t => t.id === hit.source_id)?.owner_id);
      if (source) source.damage_dealt += hit.score_damage;
    }
    this.hideFallenBodies();
    for (const c of s.candidates) if (!c.is_ko) {
      if (s.fall_death_height != null && c.combat.height <= s.fall_death_height) {
        c.debate_hp = 0; c.ko_reason = 'FALL'; c.disappeared = true;
        this.emit('DebateFall', { candidate_id: c.id });
      }
      if (c.debate_hp > 0) continue;
      Object.assign(c, { is_ko: true, axis: 0, moving: false, campaign_active: false, ko_started_tick: s.tick, platform_id: null });
      s.ko_order.push(c.id);
      this.emit('DebateKnockout', { candidate_id: c.id, reason: c.ko_reason ?? 'DAMAGE' });
    }
    // Le moteur s’arrête au premier KO (règle du premier tour) : ici le combat continue.
    s.eliminated_faction = null;
    const alive = s.candidates.filter(c => !c.is_ko);
    if (alive.length <= 1) this.finishRound(alive[0]?.id ?? null);
  }
  finishRound(winnerId) {
    const s = this.state, round = s.rounds[s.round_index];
    round.winner_id = winnerId;
    for (const c of s.candidates) {
      if (c.id === winnerId) c.rounds_won++;
      if (!c.is_ko) { c.axis = 0; c.moving = false; }
    }
    this.emit('DebateRoundFinished', { round: s.round_index + 1, winner_id: winnerId });
    if (s.round_index < s.rounds.length - 1) { s.phase = 'ROUND_OVER'; s.round_over_tick = s.tick; return; }
    // Égalité en tête après les 3 thèmes (1-1-1, ou round nul) : un seul round bonus.
    const best = Math.max(...s.candidates.map(c => c.rounds_won));
    if (!round.bonus && s.candidates.filter(c => c.rounds_won === best).length > 1) {
      s.rounds.push({ theme: this.config.balance.debate_mode.bonus_theme.id, winner_id: null, bonus: true });
      s.phase = 'ROUND_OVER'; s.round_over_tick = s.tick; return;
    }
    // Classement : rounds gagnés, puis dégâts infligés sur tout le débat.
    const order = s.candidates.map((c, i) => ({ c, i })).sort((a, b) => b.c.rounds_won - a.c.rounds_won || b.c.damage_dealt - a.c.damage_dealt || a.i - b.i);
    const [first, second] = order;
    s.standings = order.map(o => o.c.id);
    s.phase = 'OVER'; s.finished_tick = s.tick;
    s.winner_id = second && first.c.rounds_won === second.c.rounds_won && first.c.damage_dealt === second.c.damage_dealt ? null : first.c.id;
    this.emit('DebateFinished', { winner_id: s.winner_id });
  }
  /** Nouveau round : vie, positions, dash et ultime remis à zéro ; seuls les rounds gagnés et les dégâts restent. */
  startRound(index) {
    const s = this.state, before = new Map(s.candidates.map(c => [c.id, c]));
    s.candidates = this.createCandidates().map(c => Object.assign(c, { rounds_won: before.get(c.id).rounds_won, damage_dealt: before.get(c.id).damage_dealt }));
    Object.assign(s, { phase: 'COUNTDOWN', round_index: index, countdown_ticks: this.countdownTicks(), round_started_tick: null, fight_started_tick: null,
      round_over_tick: null, ko_order: [], eliminated_faction: null, attacks: [], projectiles: [], powers: [], temporary_units: [] });
    this.placeOnPlatforms();
  }
}

// ——— IA du mode Débat ———

const standingHeight = actor => airborne(actor) ? Math.max(0, actor.combat.jump_base ?? 0) : actor.combat.height;

/** Adversaire visé : proche, à portée de hauteur, affaibli, avec une variation stable par période. */
export function debateModeTarget(state, config, c) {
  const period = Math.floor(state.tick / Math.max(1, Math.round(config.balance.debate_mode.ai_retarget_seconds * config.balance.simulation_architecture.fixed_tick_hz)));
  const options = state.candidates.filter(t => t.id !== c.id && !t.is_ko && !invisibleToEnemies(t, state.tick) && (t.team_id ?? t.faction_id) !== (c.team_id ?? c.faction_id));
  // En 1 contre 1 contre 1, une cible déjà assaillie par un autre attire moins : pas d’acharnement à deux.
  const pressure = t => state.candidates.filter(o => o.id !== c.id && o.id !== t.id && !o.is_ko && o.combat.target_id === t.id).length * 2.5;
  return options.map(t => ({ t, rank: Math.abs(t.x - c.x) * 0.65 + Math.abs(standingHeight(t) - standingHeight(c)) * 3 + t.debate_hp * 0.04 + pressure(t)
    - (t.combat.target_id === c.id ? 0.8 : 0) + aiNoise(state.seed, `${c.id}:${t.id}:${period}`) * config.balance.first_round_debate.ai_variation_units }))
    .sort((a, b) => a.rank - b.rank || a.t.id.localeCompare(b.t.id))[0]?.t || null;
}

/** Monter vers un adversaire perché, ou redescendre vers lui. null : même niveau, combat normal. */
function platformCommands(state, config, c, target) {
  if (!state.platforms?.length) return null;
  const base = [{ type: 'SetCampaignActive', candidateId: c.id, active: true }];
  const move = goal => ({ type: 'Move', candidateId: c.id, axis: Math.abs(goal - c.x) < 0.25 ? 0 : Math.sign(goal - c.x) });
  const reach = state.platform_jump.height * 0.92;
  const mine = standingHeight(c), theirs = standingHeight(target);
  const targetPlatform = state.platforms.find(p => p.id === target.platform_id);
  // Pupitre à viser pour monter : celui de l’adversaire, ou un pupitre intermédiaire.
  const step = targetPlatform && targetPlatform.height > mine + 0.01 && (targetPlatform.height - mine <= reach ? targetPlatform
    : state.platforms.filter(p => p.height > mine + 0.01 && p.height - mine <= reach)
      .sort((a, b) => Math.abs(a.x - targetPlatform.x) - Math.abs(b.x - targetPlatform.x))[0]);
  if (airborne(c)) {
    // En l’air : viser le pupitre choisi, et frapper si l’adversaire passe à portée.
    // Frapper en l’air plonge vers le bas : jamais tant que ses pieds sont au-dessus des nôtres,
    // sinon le coup fait retomber avant d’avoir atteint son pupitre.
    const commands = [...base, move(step ? step.x : target.x)];
    if (Math.abs(target.x - c.x) <= config.balance.candidate_combat.light_range && target.combat.height <= c.combat.height
      && c.combat.height - target.combat.height < 0.7) commands.push({ type: 'Attack', candidateId: c.id, direction: Math.sign(target.x - c.x) || c.facing });
    return commands;
  }
  if (Math.abs(theirs - mine) < 0.5) return null;
  if (c.combat.stun_ticks || c.combat.attack_id || c.combat.press_tick != null || c.dash_active) return [...base, { type: 'Move', candidateId: c.id, axis: 0 }];
  if (theirs < mine) {
    // Adversaire plus bas : marcher dans le vide vers lui, en passant par le bord du pupitre s’il est juste dessous.
    const own = state.platforms.find(p => p.id === c.platform_id);
    if (own && Math.abs(target.x - own.x) <= own.half_width + 0.6) return [...base, move(own.x + (Math.sign(target.x - c.x) || c.facing) * (own.half_width + 0.5))];
    return [...base, move(target.x)];
  }
  if (!step) return null;
  // Sauter à proximité du pupitre visé, ou depuis le bord de son propre pupitre.
  const own = state.platforms.find(p => p.id === c.platform_id);
  const direction = Math.sign(step.x - c.x);
  const atEdge = own && direction && Math.abs(own.x + direction * own.half_width - c.x) < 0.4;
  const close = Math.abs(step.x - c.x) <= step.half_width + 1.1;
  return close || atEdge ? [...base, move(step.x), { type: 'Jump', candidateId: c.id }] : [...base, move(step.x)];
}

export function debateModeAICommands(state, baseConfig, candidateId) {
  const config = debateConfig(baseConfig);
  const c = state.candidates.find(c => c.id === candidateId);
  if (!c || c.is_ko || state.phase !== 'FIGHT') return [];
  const target = debateModeTarget(state, config, c);
  if (!target) return fallSafeCommands(state, config, c, [{ type: 'Move', candidateId, axis: 0 }]);
  // Sur une arène à trous, chaque choix passe par le contrôle anti-chute.
  const wanted = arenaNavigationCommands(state, config, c, target) || edgeEscapeCommands(state, config, c, target)
    || platformCommands(state, config, c, target) || aiCombatCommands(state, config, c, target);
  if (!isConfused(c, state.tick)) return fallSafeCommands(state, config, c, wanted);
  // Poudre de perlimpinpin : l'ordinateur se trompe de sens comme un joueur, puis s'y habitue (plus vite en Difficile).
  // Le contrôle anti-chute porte sur ce qui sera vraiment exécuté ; la simulation inverse ensuite les commandes.
  const adapted = state.tick - c.combat.confused_tick >= 3 * aiSettings(state, config).reaction_seconds * config.balance.simulation_architecture.fixed_tick_hz;
  return fallSafeCommands(state, config, c, adapted ? wanted : wanted.map(mirrorCommand)).map(mirrorCommand);
}
