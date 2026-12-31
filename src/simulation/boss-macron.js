// Boss final : Emmanuel Macron, après l’élection gagnée.
// Trois phases dans le moteur de combat du mode Débat (DebateSimulation) :
//  1. Perron de l’Élysée : ligne de CRS (traversable en dash), Macron tire au flashball et recule d’une marche par vague.
//  2. Dans le palais : « En même temps » (le vrai Macron est toujours celui de droite), Attal entre
//     par la porte de gauche et Retailleau par celle de droite. À chaque tiers de vie perdu, « Jupiter » : Macron
//     s’allonge sur un nuage, intouchable, et lance trois éclairs sur ce qui se trouve dessous.
//  3. Haut du perron : Brigitte défend Macron caché derrière le vase, baffes armées qui font tomber du perron.
// Brigitte battue : l’hélicoptère se pose, Macron s’enfuit en criant « On se reverra ! ».
// Entre les phases, des scènes jouées par les personnages eux-mêmes (marches, entrées par les portes, fondus).
// Réglages : section "boss_macron" de donnees-jeu/game_balance.json.
import { DebateSimulation } from './debate-simulation.js';
import { createFighter, debateConfig, debateModeAICommands } from './debate-mode.js';
import { aiCombatCommands } from './ai-combat.js';
import { airborne, diving, startPlatformFall } from './combat-actions.js';
import { startNpcAttack } from './combat.js';
import { combatState, hit } from './combat-state.js';
import { isMinorFaction } from './world.js';
import { copyStateSharing } from '../network/state-stream.js';

const clone = value => JSON.parse(JSON.stringify(value));

export const BOSS_TEAM = 'elysee';
export const BOSS_IDS = Object.freeze({ macron: 'boss:macron', double: 'boss:macron:double', attal: 'boss:attal', retailleau: 'boss:retailleau', brigitte: 'boss:brigitte' });
/** Noms affichés et couleurs des personnages propres au boss (absents de la campagne). */
export const BOSS_FACTIONS = Object.freeze({
  macron: { name: 'Macron', fullName: 'Emmanuel Macron', symbol: 'EM', color: '#f4b21c' },
  brigitte: { name: 'Brigitte', fullName: 'Brigitte Macron', symbol: 'B', color: '#e8657f' },
});

/** Les trois décors. Largeur commune : celle du débat (28 unités), bords à 1,2. */
// Géométrie calée sur les décors peints (1672 × 941 px, 28 unités de large ; 1 unité de hauteur = 169,4 px).
/** Perron : une pente douce et régulière monte du gravier (from) au palier (to, hauteur height).
 * Le moteur du débat ne connaît que des plateformes plates : la pente est découpée en fines tranches
 * (moins de 3 pixels de haut chacune), et les pieds suivent la tranche sous eux (voir perronFooting). */
export const PERRON_RAMP = Object.freeze({ from: 5.61, to: 18.59, height: 0.75, slices: 48 });
const rampPlatforms = ({ from, to, height, slices }) => Array.from({ length: slices }, (_, i) => {
  const w = (to - from) / slices;
  return { id: `pente-${i}`, x: from + (i + 0.5) * w, half_width: w / 2, height: +(height * (i + 0.5) / slices).toFixed(4) };
});
export const BOSS_MAPS = Object.freeze({
  // Cour d’honneur : gravier, pente douce puis le palier au tapis rouge devant la porte.
  perron: { name: 'Perron de l’Élysée', asset: 'boss-perron', ground_y_ratio: 0.8767, fall_death_height: null, platforms: [
    ...rampPlatforms(PERRON_RAMP),
    { id: 'palier', x: (PERRON_RAMP.to + 28) / 2, half_width: (28 - PERRON_RAMP.to) / 2, height: PERRON_RAMP.height },
  ] },
  // Salon d’apparat du palais : parquet, une porte de chaque côté. Les pieds se posent sur le parquet, devant la plinthe.
  palais: { name: 'Salon d’apparat', asset: 'boss-palais', ground_y_ratio: 0.865, fall_death_height: null, platforms: [] },
  // Haut du perron, vu de près : le vide de chaque côté (on tombe dans la cour).
  perron_haut: { name: 'Haut du perron', asset: 'boss-perron-haut', ground_y_ratio: 0.8395, fall_death_height: -2.2, platforms: [
    { id: 'perron', x: 13.995, half_width: 10.05, height: 0 },
  ] },
});
export const BOSS_DOOR_X = { perron: 22.4, perron_haut: 16.4 };
/** Phase 3 : Macron accroupi derrière le grand vase (à droite de la porte). */
export const BOSS_HIDE_X = 19.55;
/** Phase 1 : à chaque vague, Macron se poste plus haut sur la pente et la ligne de CRS remonte devant lui.
 * Il reste dans sa zone (x ± half_width) : bas de la pente, haut de la pente, puis le palier. */
const PERRON_POSTS = [{ x: 10.9, half_width: 2.1 }, { x: 15.2, half_width: 2.1 }, { x: 20.2, half_width: 3.6 }];
const CRS_LINES = [6.4, 9.0, 13.0];
/** Portes du salon d’apparat (gauche, droite). */
const PALAIS_DOORS = { left: 2.4, right: 25.6 };
// Le joueur commence la phase 2 au centre du salon ; les renforts se placent à cette distance au-delà des deux Macron.
const PALAIS_CENTER = 14, HELPER_GAP = 3;
/** Vitesse de marche des candidats (unités par seconde). */
const WALK = 4.4;

/** Scènes : répliques (qui, texte, début, durée en secondes) et actions minutées des personnages.
 * `next` : 'fight' (début de phase), 'resume' (reprise du combat en cours), 'won', 'lost' ou une autre scène. */
const SCENES = {
  // Le générique de la fausse fin défile par-dessus : le candidat arrive, Macron sort du palais.
  intro: { map: 'perron', duration: 11.5, cinema: true, lines: [
    ['macron', '… Pas si vite.', 4.7, 1.5],
    ['macron', 'Tu croyais que j’allais laisser l’Élysée comme ça ?', 6.3, 3],
    ['macron', 'CRS ! Ne le laissez pas franchir ce perron.', 9.3, 2.2],
  ], cues: [
    [0, m => { m.place(m.playerFighter, -1.2, { facing: 1 }); m.walk(m.playerFighter, 3.8, { speed: 2.4, delay: 0.6 });
      m.place(m.macron, BOSS_DOOR_X.perron, { alpha: 0, facing: -1 }); }],
    [4.5, m => { m.fade(m.macron, 1, 0.4); m.walk(m.macron, PERRON_POSTS[0].x, { delay: 0.2, face: -1 }); }],
    [9.3, m => m.regroupCrs(0)],
  ], next: 'fight' },
  // Entre deux vagues : Macron remonte d’une marche, les CRS aussi, le joueur est remis devant la ligne.
  vague: { map: 'perron', duration: 2.8, lines: [
    ['macron', 'Je ne céderai rien !', 0, 1.8],
  ], cues: [
    [0, m => { m.walk(m.macron, PERRON_POSTS[m.state.boss.wave].x, { face: -1 }); m.regroupCrs(m.state.boss.wave); }],
  ], next: 'resume' },
  // Macron lance sa réplique face au joueur, puis rentre dans le palais en marchant ; le joueur le suit, puis fondu.
  vers_palais: { map: 'perron', duration: 6.6, cinema: true, lines: [
    ['macron', 'Très bien… Suis-moi à l’intérieur, si tu l’oses.', 0, 2.4],
  ], cues: [
    [0, m => { const macron = m.macron; m.keepStanding(macron); m.crsStandAside(); macron.facing = Math.sign(m.playerFighter.x - macron.x) || -1; }],
    [2.4, m => m.walk(m.macron, BOSS_DOOR_X.perron, { speed: 2.6, within: 2.2, exit: true })],
    [2.9, m => m.walk(m.playerFighter, BOSS_DOOR_X.perron, { exit: true, within: 2.6, behind: m.macron })],
    // Fondu dès que le joueur a passé la porte (au plus tard à 6 s).
    [6.0, m => m.fadeOutScene()],
  ], fade_on_player_exit: true, next: 'palais' },
  // « En même temps » (redédoublement en plein combat) : le double sort de Macron, chacun file à sa place.
  dedoublement: { duration: 1.9, lines: [], cues: [
    [0, m => m.playSplit()],
  ], next: 'resume' },
  // Dans le salon, Macron attend déjà le joueur, en garde. Le joueur s’arrête au centre ; après sa réplique, Macron
  // se dédouble de part et d’autre de lui, et Attal (porte de gauche) et Retailleau (porte de droite) l’encadrent.
  palais: { map: 'palais', duration: 5.6, cinema: true, lines: [
    ['macron', 'Tu vas comprendre le vrai sens du « En même temps » !', 1.2, 2.6],
  ], cues: [
    [0, m => { m.screenFade(0, 0.7, 1);
      m.place(m.playerFighter, PALAIS_DOORS.left, { alpha: 0, facing: 1 }); m.fade(m.playerFighter, 1, 0.3); m.walk(m.playerFighter, PALAIS_CENTER, {});
      m.place(m.macron, PALAIS_CENTER + 4.6, { facing: -1 }); }],
    [0.9, m => { m.macron.scripted_guard = true; }],
    [3.8, m => { m.createSplit(m.macron, m.playerFighter, { emit: true }); m.playSplit(); }],
  ], next: 'fight' },
  // Macron s’enfuit dehors en appelant Brigitte ; ses renforts repartent par leur porte.
  sortie_palais: { map: 'palais', duration: 3.4, cinema: true, lines: [
    ['macron', 'Brigitte ! BRIGITTE !', 0.8, 1.8],
  ], cues: [
    [0, m => { m.stagger(m.macron); m.dismissHelpers(); }],
    [0.8, m => m.walk(m.macron, PALAIS_DOORS.right, { speed: 7, exit: true })],
    [1.2, m => m.walk(m.playerFighter, PALAIS_DOORS.right, { exit: true, within: 1.6, behind: m.macron })],
    [2.8, m => m.screenFade(1, 0.6)],
  ], next: 'brigitte' },
  // Haut du perron : chacun est déjà à sa place au retour de l’image (joueur à gauche, Brigitte au milieu, en garde) ;
  // Macron sort du palais en courant et se cache derrière le vase, à droite, puis Brigitte lance sa réplique.
  brigitte: { map: 'perron_haut', duration: 4.6, cinema: true, lines: [
    ['brigitte', 'Personne ne touche à mon Emmanuel.', 1.6, 2.6],
  ], cues: [
    [0, m => { m.screenFade(0, 0.6, 1);
      m.place(m.brigitte, 14.4, { facing: -1 });
      m.place(m.playerFighter, 11, { facing: 1 });
      const macron = m.macron; macron.boss_hidden = false;
      m.place(macron, BOSS_DOOR_X.perron_haut, { alpha: 0, facing: 1 }); m.fade(macron, 1, 0.2, 0.4); m.walk(macron, BOSS_HIDE_X, { speed: 6, delay: 0.4, hide: true }); }],
  ], next: 'fight' },
  // Brigitte battue : l’hélicoptère se pose, Macron sort de sa cachette, court, monte à bord et s’envole.
  escape: { map: 'perron_haut', duration: 8.6, cinema: true, lines: [
    ['macron', 'On se reverra !', 4.3, 1.6],
  ], cues: [
    [0, m => m.startEscape()],
    [0.6, m => m.emit('BossHelicopter', { arriving: true })],
    [6, m => m.emit('BossHelicopter', { arriving: false })],
    [3, m => { m.macron.boss_hidden = false; m.macron.facing = 1; }],
    [3.3, m => m.walk(m.macron, BOSS_HELI_X - 2.6, { speed: 5, face: -1 })],
    [5.6, m => { m.macron.facing = 1; m.fade(m.macron, 0, 0.3); }],
    [5.9, m => { m.macron.boss_aboard = true; m.emit('BossBoarded', {}); }],
    [6.2, m => { const p = m.playerFighter; if (p.x < HELI_CLEAR_X) m.walk(p, Math.min(p.x + 2.5, HELI_CLEAR_X), { speed: 2.4, face: 1 }); }],
  ], next: 'won' },
  // Un seul essai : K.-O., les adversaires se tournent vers le joueur, puis l’écran de fin.
  defaite: { duration: 2.2, lines: [], cues: [
    [0, m => { for (const c of m.state.candidates) if (c.boss && !c.is_ko && !c.boss_hidden) c.facing = Math.sign(m.playerFighter.x - c.x) || c.facing; }],
  ], next: 'lost' },
};
// Actions dans l’ordre chronologique, quel que soit l’ordre d’écriture.
for (const scene of Object.values(SCENES)) scene.cues.sort((a, b) => a[0] - b[0]);
export const BOSS_HELI_X = 23.2;
/** Le joueur reste à gauche de l’hélicoptère posé (son nez arrive vers BOSS_HELI_X − 4,4). */
const HELI_CLEAR_X = BOSS_HELI_X - 5.6;
/** Noir de l’écran (0 à 1) au tick donné, pendant les changements de décor. */
export function screenFadeAt(state, tick) {
  const f = state.boss?.fade;
  if (!f) return 0;
  const k = f.end > f.start ? Math.max(0, Math.min(1, (tick - f.start) / (f.end - f.start))) : 1;
  return f.from + (f.to - f.from) * k;
}
/** Phrases de combat (bulles courtes, sans arrêter l’action). */
const SHOUTS = { reload: 'Recharge…', slap: 'Tiens !', jupiter: 'Par Jupiter !' };

export class BossMatch {
  /** player : { faction, style } du candidat élu. */
  /** startAt : 'palais', 'brigitte' (ou 'fuite') pour commencer directement à la phase 2 ou 3 (essais). */
  constructor(config, player, { seed = 1, difficulty, startAt = null } = {}) {
    if (!player?.faction) throw new Error('Le boss final a besoin du candidat élu.');
    this.baseConfig = config; this.config = debateConfig(config);
    this.rules = config.balance.boss_macron;
    this.hz = config.balance.simulation_architecture.fixed_tick_hz;
    this.player = { faction: player.faction, style: player.style ?? null };
    const b = config.balance.first_round_debate;
    seed = Number(seed) >>> 0 || 1;
    this.state = {
      mode: 'BOSS', phase: 'SCENE', stage: 'perron', map_id: 'perron', map_name: BOSS_MAPS.perron.name,
      tick: 0, seed, rng_state: seed, world: { length: b.width_units }, ai_enabled: true,
      ai_difficulty: difficulty ?? config.balance.ai?.difficulty ?? 'normal',
      debate_bounds: { min: b.edge_margin, max: b.width_units - b.edge_margin },
      platforms: [], fall_death_height: null, platform_jump: null,
      candidates: [], npcs: [], buildings: [], electorate: [], campaign_events: [],
      attacks: [], projectiles: [], powers: [], temporary_units: [], hit_results: [], events: [],
      next_attack_id: 1, next_projectile_id: 1, next_power_id: 1, next_temporary_id: 1, next_hit_id: 1, next_event_id: 1, next_raid_id: 1,
      eliminated_faction: null, hit_count: 0, candidate_hit_count: 0, campaign_hit_damage: true,
      local_candidate_id: `candidate:${player.faction}`,
      boss: {
        continues_left: this.rules.continues, outcome: null,
        // Barre de vie : un segment par phase (perron, palais, Brigitte).
        segments: { perron: 1, palais: 1, brigitte: 1 },
        scene: null, shout: null, stage_started_tick: 0,
        wave: 0, gun: null, splits: 0, next_split_tick: null, jupiter: null, jupiter_count: 0,
        slap: null, slap_ready_tick: 0, heli: null, fight_started_tick: null,
      },
    };
    this.setupStage('perron');
    // Essai de la fuite : Brigitte déjà battue.
    if (startAt === 'fuite') { this.setupStage('brigitte'); this.brigitte.is_ko = true; this.startScene('escape'); }
    else this.startScene(['palais', 'brigitte'].includes(startAt) ? startAt : 'intro');
  }
  secondsToTicks(s) { return Math.ceil(s * this.hz - 1e-9); }
  emit(type, data) {
    this.state.events.push({ ...data, type, id: `event:${this.state.next_event_id++}`, tick: this.state.tick });
    if (this.state.events.length > this.config.prototype.debug.event_history_limit) this.state.events.shift();
  }
  // Copie pour l’affichage : seules les parties modifiées sont recopiées (voir DebateMatch).
  getState() { return this.copy = copyStateSharing(this.state, this.copy ?? null); }
  get playerFighter() { return this.state.candidates.find(c => c.id === this.state.local_candidate_id); }
  find(id) { return this.state.candidates.find(c => c.id === id); }

  // ——— Mise en place ———

  /** Personnage du camp de l’Élysée, avec une réserve de vie propre. */
  bossFighter(id, faction, x, hp) {
    const fighter = createFighter(this.baseConfig, { faction: isMinorFaction(faction) ? faction : 'philippe', style: null }, id, x, this.state.world.length);
    return Object.assign(fighter, { faction_id: faction, minor: true, current_campaign_style: null, team_id: BOSS_TEAM, boss: true,
      debate_hp: hp, debate_initial_hp: hp, facing: x > this.playerFighter?.x ? -1 : 1 });
  }
  setupStage(stage) {
    const s = this.state, map = BOSS_MAPS[stage === 'brigitte' ? 'perron_haut' : stage];
    const mapId = stage === 'brigitte' ? 'perron_haut' : stage;
    Object.assign(s, { stage, map_id: mapId, map_name: map.name, platforms: clone(map.platforms), fall_death_height: map.fall_death_height,
      platform_jump: map.platforms.length ? { height: this.baseConfig.balance.candidate_combat.jump_height_ratio, duration_seconds: this.baseConfig.balance.candidate_combat.jump_duration_seconds } : null,
      attacks: [], projectiles: [], powers: [], temporary_units: [], eliminated_faction: null });
    const hp = this.baseConfig.balance.candidate_combat.resistance_max;
    const player = createFighter(this.baseConfig, this.player, s.local_candidate_id, stage === 'palais' ? 4 : stage === 'brigitte' ? 8 : 3, s.world.length);
    Object.assign(player, { team_id: 'joueur', debate_hp: hp, debate_initial_hp: hp, facing: 1 });
    const boss = s.boss;
    Object.assign(boss, { stage_started_tick: s.tick, gun: null, slap: null, next_split_tick: null, splits: 0, jupiter: null, jupiter_count: 0, shout: null, heli: null });
    if (stage === 'perron') {
      const macron = this.bossFighter(BOSS_IDS.macron, 'macron', BOSS_DOOR_X.perron, this.rules.macron_hp.perron);
      s.candidates = [player, macron];
      boss.wave = 0; boss.segments.perron = 1;
    } else if (stage === 'palais') {
      const macron = this.bossFighter(BOSS_IDS.macron, 'macron', 21, this.rules.macron_hp.palais);
      s.candidates = [player, macron];
      boss.segments.palais = 1;
    } else {
      // Macron se cache derrière la porte : invisible et intouchable. Brigitte sort.
      const macron = this.bossFighter(BOSS_IDS.macron, 'macron', BOSS_HIDE_X, 1);
      macron.boss_hidden = true;
      const brigitte = this.bossFighter(BOSS_IDS.brigitte, 'brigitte', BOSS_DOOR_X.perron_haut, this.rules.brigitte_hp);
      s.candidates = [player, macron, brigitte];
      boss.segments.brigitte = 1; boss.slap_ready_tick = s.tick;
    }
    this.placeOnPlatforms();
    // Les adversaires regardent le joueur dès la première image.
    for (const c of s.candidates) if (c.boss) c.facing = Math.sign(s.candidates[0].x - c.x) || -1;
  }
  placeOnPlatforms() {
    const s = this.state;
    for (const c of s.candidates) {
      const support = s.platforms.filter(p => Math.abs(c.x - p.x) <= p.half_width && p.height <= (s.stage === 'perron' ? Infinity : 0))
        .sort((a, b) => b.height - a.height)[0];
      if (support) { c.platform_id = support.id; c.combat.height = support.height; }
      else if (s.fall_death_height != null) throw new Error('Le point de départ doit être sur une plateforme.');
    }
  }
  /** Phase 1 : ligne de CRS de la vague `wave`. Ceux encore debout remontent à leur nouveau poste,
   * les renforts sortent de la porte du palais en courant. */
  /** Nouvelle ligne de CRS pour la vague : la relève sort du palais (à droite du joueur s'il est plus loin),
   * descend les marches au pas de course et repousse le joueur devant la ligne, sans le blesser.
   * Les CRS de la vague précédente rentrent dans le palais. */
  regroupCrs(wave) {
    const s = this.state, macron = this.macron, r = this.rules, player = this.playerFighter;
    const mine = u => u.role === 'CRS' && u.owner_id === macron.id;
    s.temporary_units = s.temporary_units.filter(u => !mine(u) || !u.expired);
    // Les CRS encore debout restent : ils remontent prendre les places de droite de la nouvelle ligne,
    // et la relève sortie du palais complète la ligne jusqu'à l'effectif de la vague (crs_waves) : elle prend
    // les places de gauche, en descendant, et repousse le joueur devant la ligne.
    const survivors = s.temporary_units.filter(mine).sort((a, b) => a.x - b.x);
    const total = Math.max(r.crs_waves[Math.min(wave, r.crs_waves.length - 1)], survivors.length), line = CRS_LINES[Math.min(wave, CRS_LINES.length - 1)];
    const slots = Array.from({ length: total }, (_, i) => line + (i - (total - 1) / 2) * r.crs_spacing_units);
    const count = total - survivors.length;
    survivors.forEach((u, i) => {
      const x = slots[count + i];
      u.combat.attack_id = null; u.hold_x = x; u.post_x = x; u.hold_facing = -1;
      u.ready_tick = s.tick + this.secondsToTicks(Math.abs(u.x - x) / r.crs_run_speed + 0.2);
      this.walk(u, x, { speed: r.crs_run_speed, face: -1 });
    });
    const from = Math.min(27.4, Math.max(BOSS_DOOR_X.perron, (player?.x ?? 0) + 1.4));
    for (let i = 0; i < count; i++) {
      // Le premier sorti va le plus loin (à gauche) : la relève descend en file sans se croiser.
      const x = slots[i], delay = 0.18 * i;
      const unit = { id: `temporary:${s.next_temporary_id++}`, power_id: null, owner_id: macron.id, role: 'CRS', faction_id: 'macron', team_id: BOSS_TEAM,
        temporary: true, expired: false, dash_through: true, hold_facing: -1, follow_offset: 0,
        x: from, facing: -1, moving: true, spawn_tick: s.tick, ready_tick: s.tick + this.secondsToTicks(delay + Math.abs(from - x) / r.crs_run_speed),
        expires_tick: 1e9, hidden_durability: r.crs_hidden_durability, attack_damage: r.crs_damage, attack_cooldown_seconds: r.crs_cooldown_seconds, attack_range: r.crs_attack_range, combat: combatState(), persuasion_target_ids: [], boss_alpha: 0, hold_x: x, post_x: x };
      this.fade(unit, 1, 0.3, delay);
      this.walk(unit, x, { speed: r.crs_run_speed, delay, face: -1 });
      s.temporary_units.push(unit);
    }
    this.emit('BossCrsWave', { wave: wave + 1, count: total, added: count });
  }
  /** Pendant une scène, la relève qui descend pousse le joueur devant elle (aucun dégât). */
  pushPlayerByCrs() {
    const s = this.state, p = this.playerFighter;
    if (!p || p.is_ko || s.stage !== 'perron') return;
    let pushed = false;
    // Assez loin pour être hors de portée des matraques (portée des CRS ≈ 1,85).
    const reach = this.rules.crs_push_units ?? 2.6;
    for (const u of s.temporary_units) {
      const t = u.script_to;
      if (u.role !== 'CRS' || u.expired || u.boss_leaving || !t || t.x >= u.x || s.tick < t.start) continue;
      if (p.x > u.x - reach && p.x < u.x + 0.6) { p.x = u.x - reach; pushed = true; }
    }
    // Repoussé, le joueur recule en marchant face aux boucliers (animation de marche, pas une pose figée).
    if (!pushed) { if (p.boss_pushed) { p.boss_pushed = false; p.moving = false; } return; }
    p.script_to = null; p.facing = 1; p.moving = true; p.boss_pushed = true;
    this.supportActor(p);
  }
  /** Fin de la phase 1 : les CRS restants se rangent à droite de la porte pour laisser passer. */
  crsStandAside() {
    const crs = this.state.temporary_units.filter(u => u.role === 'CRS' && !u.expired).sort((a, b) => a.x - b.x);
    // Les CRS restent figés à leur place (Théo) : ils regardent leur patron partir, sans frapper.
    crs.forEach(u => { u.ready_tick = 1e9; u.combat.attack_id = null; u.script_to = null; u.moving = false; u.hold_x = u.x; });
  }
  /** Fin de la phase 2 : le double s’évanouit, Attal et Retailleau repartent par leur porte. */
  dismissHelpers() {
    const s = this.state;
    s.candidates = s.candidates.filter(c => c.id !== BOSS_IDS.double);
    s.attacks = s.attacks.filter(a => a.owner_id !== BOSS_IDS.double);
    for (const [id, door] of [[BOSS_IDS.attal, PALAIS_DOORS.left], [BOSS_IDS.retailleau, PALAIS_DOORS.right]]) {
      const c = this.find(id);
      if (c && !c.is_ko) this.walk(c, door, { exit: true });
    }
  }

  // ——— Scènes : répliques et personnages qui marchent, entrent et sortent ———

  get macron() { return this.find(BOSS_IDS.macron); }
  get brigitte() { return this.find(BOSS_IDS.brigitte); }
  /** Pose un personnage (hors de l’écran, dans une porte…) ; alpha 0 = encore dans l’ombre. */
  place(actor, x, { alpha = 1, facing } = {}) {
    if (!actor) return;
    Object.assign(actor, { x, axis: 0, moving: false, boss_alpha: alpha, boss_fade: null, script_to: null });
    if (facing) actor.facing = facing;
    Object.assign(actor.combat, { knockback_velocity: 0, attack_id: null, jump_tick: null });
    this.supportActor(actor);
  }
  /** Marche scriptée, avec la vraie animation de marche. `exit` : s’efface en arrivant (porte) ;
   * `within` : vitesse relevée pour arriver en au plus ce nombre de secondes ; `hide` : se cache en arrivant. */
  walk(actor, x, { speed = WALK, delay = 0, face = null, backwards = false, exit = false, hide = false, within = null, behind = null } = {}) {
    if (!actor) return;
    if (within) speed = Math.min(8, Math.max(speed, Math.abs(x - actor.x) / within));
    // behind : suit ce personnage sans jamais le doubler, tant qu'il est à l'écran.
    actor.script_to = { x, speed, start: this.state.tick + this.secondsToTicks(delay), face, backwards, exit, hide, behind: behind?.id ?? null };
  }
  fade(actor, to, seconds, delay = 0) {
    if (!actor) return;
    const from = actor.boss_alpha ?? 1;
    actor.boss_fade = { to, start: this.state.tick + this.secondsToTicks(delay), step: (to - from) / Math.max(1, this.secondsToTicks(seconds)) };
  }
  /** Fin de scène en fondu au noir (une seule fois) : la scène se termine avec lui. */
  fadeOutScene() {
    const scene = this.state.boss.scene;
    if (!scene || scene.fading_out) return;
    scene.fading_out = true;
    this.screenFade(1, 0.6);
    scene.end_tick = Math.min(scene.end_tick, this.state.tick + this.secondsToTicks(0.7));
  }
  /** Fondu de tout l’écran au noir (1) ou depuis le noir (0). */
  screenFade(to, seconds, from = null) {
    const s = this.state, current = from ?? screenFadeAt(s, s.tick);
    s.boss.fade = { from: current, to, start: s.tick, end: s.tick + this.secondsToTicks(seconds) };
  }
  /** Coup encaissé : pose de coup reçu un court instant. */
  stagger(actor) {
    if (!actor) return;
    this.keepStanding(actor);
    actor.combat.stun_ticks = this.secondsToTicks(0.8);
  }
  /** Vaincu pour cette phase mais toujours debout (à 0, il serait dessiné à terre). */
  keepStanding(actor) { if (actor) { actor.debate_hp = Math.max(actor.debate_hp, 1); actor.combat.attack_id = null; actor.combat.stun_ticks = 0; } }
  /** Sur les marches du perron, les pieds suivent la marche sous eux (pas de chute d’une marche à l’autre). */
  supportActor(actor) {
    const s = this.state;
    if (!s.platforms.length || actor.is_ko) return;
    const top = s.platforms.filter(p => Math.abs(actor.x - p.x) <= p.half_width).sort((a, b) => b.height - a.height)[0];
    actor.combat.height = top?.height ?? 0; actor.combat.jump_tick = null;
    if (actor.role === 'CANDIDAT' || actor.platform_id !== undefined) actor.platform_id = top?.id ?? null;
  }
  updateScripts() {
    const s = this.state;
    for (const a of [...s.candidates, ...s.temporary_units]) {
      const f = a.boss_fade;
      if (f && s.tick >= f.start) {
        a.boss_alpha = Math.max(0, Math.min(1, (a.boss_alpha ?? 1) + f.step));
        if (f.step >= 0 ? a.boss_alpha >= f.to : a.boss_alpha <= f.to) { a.boss_alpha = f.to; a.boss_fade = null; if (a.boss_leaving && !a.boss_alpha) a.expired = true; }
      }
      const t = a.script_to;
      if (!t) continue;
      if (s.tick < t.start) { a.moving = false; continue; }
      const d = t.x - a.x, step = t.speed / this.hz;
      const lead = t.behind && this.find(t.behind);
      // Il attend aussi s'il est plus près de la porte que celui qu'il suit (déjà passé devant lui) : il ne la franchit pas le premier.
      if (lead && (lead.boss_alpha ?? 1) > 0.05 && !lead.boss_hidden && !lead.boss_aboard
        && ((lead.x - a.x) * Math.sign(d) < 1.4 + step || Math.abs(d) < Math.abs(t.x - lead.x) + 1.4)) {
        a.moving = false; a.axis = 0; a.facing = Math.sign(d) || a.facing; continue;
      }
      if (Math.abs(d) <= step) {
        a.x = t.x; a.moving = false; a.axis = 0; a.script_to = null;
        if (t.face) a.facing = t.face;
        if (t.exit) this.fade(a, 0, 0.3);
        if (t.hide) a.boss_hidden = true;
      } else { a.x += Math.sign(d) * step; a.moving = true; a.facing = t.backwards ? -Math.sign(d) : Math.sign(d); }
      if (s.stage === 'perron' || a.role === 'CANDIDAT') this.supportActor(a);
    }
    // Les CRS courent sur les marches : leurs pieds suivent la marche.
    if (s.stage === 'perron') for (const u of s.temporary_units) if (u.role === 'CRS' && !u.expired && !u.script_to) this.supportActor(u);
  }

  startScene(id) {
    const s = this.state, scene = SCENES[id];
    if (scene.map && scene.map !== s.map_id) this.setupStage(scene.map === 'perron_haut' ? 'brigitte' : scene.map);
    const at = sec => s.tick + this.secondsToTicks(sec);
    const lines = scene.lines.map(([speaker, text, start, seconds]) => ({ speaker, text, from: at(start), to: at(start + seconds) }));
    s.phase = 'SCENE';
    s.boss.scene = { id, started_tick: s.tick, end_tick: at(scene.duration), lines, next: scene.next, cue: 0, cinema: !!scene.cinema };
    s.projectiles = [];
    for (const c of s.candidates) {
      if (!c.is_ko) { c.axis = 0; c.moving = false; }
      // Un coup chargé en cours est annulé : son relâchement arrive pendant la scène, où les commandes sont ignorées,
      // et le personnage resterait sinon figé dans la pose du coup de pied chargé.
      Object.assign(c.combat, { press_tick: null, press_delay_ticks: 0, charge_active: false, press_airborne: false, attack_id: null });
      // Personne ne prend de coup pendant une scène.
      c.combat.invulnerable_until_tick = Math.max(c.combat.invulnerable_until_tick || 0, s.boss.scene.end_tick);
    }
    this.emit('BossScene', { scene: id });
    this.runCues();
  }
  skipLine() {
    const s = this.state, scene = s.boss.scene;
    // La réplique de fin de phase 1 se joue toujours en entier : les derniers coups du joueur la coupaient.
    if (!scene || scene.id === 'vague' || scene.id === 'vers_palais' || scene.id === 'intro' && s.tick - scene.started_tick < this.secondsToTicks(5.4)) return;
    // Le coup qui gagne une phase est souvent suivi d’autres frappes : la première seconde d’une scène ne se passe pas.
    if (s.tick - scene.started_tick < this.secondsToTicks(1)) return;
    // Ni pendant une marche ou un fondu : avancer d’un coup ferait disparaître tout le monde sans transition.
    if ([...s.candidates, ...s.temporary_units].some(a => a.script_to && !a.boss_hidden || a.boss_fade) || s.tick < (s.boss.fade?.end ?? -1)) return;
    const line = scene.lines.find(l => s.tick >= l.from && s.tick < l.to);
    if (!line) return;
    let guard = this.secondsToTicks(6);
    while (s.boss.scene === scene && s.tick < line.to && guard-- > 0) this.updateScene();
  }
  /** Actions de la scène dont l’heure est venue (celles de l’instant 0 dès le début de la scène). */
  runCues() {
    const s = this.state, scene = s.boss.scene, cues = SCENES[scene.id].cues;
    while (s.boss.scene === scene && scene.cue < cues.length && s.tick - scene.started_tick >= this.secondsToTicks(cues[scene.cue][0])) cues[scene.cue++][1](this);
  }
  updateScene() {
    const s = this.state, scene = s.boss.scene;
    this.runCues();
    if (s.boss.scene !== scene) return;
    // Pendant une scène, le moteur ne déplace pas les personnages (bords, corps qui se repoussent) :
    // seuls bougent les marches scriptées, les reculs (onde de choc) et les sauts en cours.
    const held = a => a.script_to || a.role === 'CANDIDAT' && Math.abs(a.combat.knockback_velocity) <= 0.02 && !airborne(a);
    const scripted = [...s.candidates, ...s.temporary_units].filter(held).map(a => [a, a.x]);
    for (const c of s.candidates) if (!c.is_ko && !c.script_to) { c.axis = 0; c.moving = false; }
    const grounded = this.groundedOnPerron();
    new DebateSimulation(this.config, s).step();
    s.eliminated_faction = null;
    for (const [a, x] of scripted) { a.x = x; a.axis = 0; }
    // Un corps K.-O. qui glisse sur la pente reste posé dessus (il ne « tombe » pas de la rampe).
    this.perronFooting(grounded);
    this.updateScripts();
    this.pushPlayerByCrs();
    if (SCENES[scene.id].fade_on_player_exit && (this.playerFighter?.boss_alpha ?? 1) <= 0) this.fadeOutScene();
    if (s.tick < scene.end_tick) return;
    s.boss.scene = null;
    for (const a of [...s.candidates, ...s.temporary_units]) if (a.script_to) { a.x = a.script_to.x; if (a.script_to.hide) a.boss_hidden = true; a.script_to = null; a.moving = false; }
    // La relève de la vague précédente est rentrée dans le palais.
    for (const u of s.temporary_units) if (u.boss_leaving) u.expired = true;
    s.temporary_units = s.temporary_units.filter(u => !u.boss_leaving);
    if (scene.next === 'won') { this.finish('WON'); return; }
    if (scene.next === 'lost') { this.finish('LOST'); return; }
    if (SCENES[scene.next]) { this.startScene(scene.next); return; }
    s.phase = 'FIGHT';
    // Après le double (en plein combat), on enchaîne ; sinon on attend le joueur : au moins une seconde pour comprendre,
    // puis le combat part à son premier geste (gauche, droite, frapper, sauter…).
    if (scene.id === 'dedoublement') { this.beginFight(scene.next); return; }
    s.boss.waiting = { next: scene.next, min_tick: s.tick + this.secondsToTicks(this.rules.wait_seconds ?? 1) };
    if (scene.next !== 'resume') s.boss.fight_started_tick = s.tick;
  }
  beginFight(next) {
    const s = this.state;
    s.boss.waiting = null;
    // Même chose au premier geste : une charge commencée pendant l’attente ne reste pas bloquée.
    const p = this.playerFighter; if (p && !p.combat.attack_id) Object.assign(p.combat, { press_tick: null, press_delay_ticks: 0, charge_active: false, press_airborne: false });
    if (next === 'resume') { if (s.stage === 'perron') this.resetGun(this.secondsToTicks(0.6)); return; }
    s.boss.fight_started_tick ??= s.tick;
    this.startFight();
  }
  /** Début du combat de la phase : premiers tirs, première vague, minuteries. */
  startFight() {
    const s = this.state, b = s.boss;
    if (s.stage === 'perron') {
      if (!s.temporary_units.some(u => u.role === 'CRS' && !u.expired)) this.regroupCrs(b.wave);
      this.resetGun(this.secondsToTicks(0.8));
    }
    if (s.stage === 'palais') { if (this.macron) this.macron.scripted_guard = false; b.next_split_tick = this.find(BOSS_IDS.double) ? null : s.tick + this.secondsToTicks(this.rules.split_after_seconds); }
    if (s.stage === 'brigitte') { b.slap_ready_tick = s.tick + this.secondsToTicks(0.6); const m = this.macron; if (m) Object.assign(m, { x: BOSS_HIDE_X, boss_hidden: true }); }
    this.emit('BossFightStarted', { stage: s.stage });
  }
  shout(speaker, text, seconds = 1.4) { this.state.boss.shout = { speaker, text, until: this.state.tick + this.secondsToTicks(seconds) }; }

  // ——— Pas de simulation ———

  applyCommand(command, sim) {
    const s = this.state;
    if (s.phase !== 'FIGHT' || command?.candidateId !== s.local_candidate_id) return;
    const c = this.playerFighter;
    if (!c || c.is_ko) return;
    if (['Move', 'Attack', 'SetCampaignActive', 'PressAttack', 'ReleaseAttack', 'CancelAttack', 'Jump', 'Dash', 'ActivateUltimate'].includes(command.type)) sim.applyCommand(command);
  }
  /** commands : gestes du joueur (les adversaires sont pilotés ici). */
  step(commands = []) {
    const s = this.state;
    if (s.phase === 'OVER') { s.tick++; return; }
    if (s.phase === 'SCENE') {
      this.updateScene();
      // Frapper fait passer la réplique en cours (la scène avance jusqu’à sa fin).
      if (commands.some(c => c.candidateId === s.local_candidate_id && ['Attack', 'PressAttack'].includes(c.type))) this.skipLine();
      return;
    }
    if (s.phase === 'CONTINUE') {
      const grounded = this.groundedOnPerron();
      new DebateSimulation(this.config, s).step(); this.perronFooting(grounded); s.eliminated_faction = null;
      if (s.tick >= s.boss.continue_tick) {
        // Reprise au début de la phase en cours, vie pleine.
        const stage = s.stage;
        this.setupStage(stage);
        s.phase = 'FIGHT'; s.boss.fight_started_tick = s.tick; this.startFight();
      }
      return;
    }
    if (s.boss.waiting) {
      const go = commands.some(c => c.candidateId === s.local_candidate_id && (c.type === 'Move' ? !!c.axis : ['Attack', 'PressAttack', 'Jump', 'Dash', 'ActivateUltimate'].includes(c.type)));
      if (!go || s.tick < s.boss.waiting.min_tick) { this.idleStep(); return; }
      this.beginFight(s.boss.waiting.next);
    }
    const sim = new DebateSimulation(this.config, s);
    for (const command of commands) this.applyCommand(command, sim);
    // Macron (et son double) n’utilise pas son ultime de candidat : son « En même temps » est scripté ici.
    for (const c of s.candidates) if (c.id === BOSS_IDS.macron || c.id === BOSS_IDS.double) c.special_charge = 0;
    for (const command of this.enemyCommands()) sim.applyCommand(command);
    this.updateBossScript(sim);
    this.grounded = this.groundedOnPerron();
    sim.step();
    this.faceBackHits();
    this.afterStep(sim);
  }
  /** Frappé dans le dos (souvent par un CRS dépassé) : le candidat se retourne vers celui qui le frappe, sinon
   * l’image de recul le montrerait penché vers l’arrière… tout en glissant vers l’avant. */
  faceBackHits() {
    const s = this.state;
    for (const c of s.candidates) {
      const h = c.combat?.last_hit;
      if (h?.tick === s.tick && h.target_id === c.id && h.direction === c.facing && c.combat.stun_ticks > 0) c.boss_turned = -h.direction;
      // Tant qu’il encaisse (étourdi ou repoussé), il reste tourné ainsi, même si le joueur tient une direction.
      if (c.boss_turned && (c.combat.stun_ticks > 0 || Math.abs(c.combat.knockback_velocity) > 0.02)) c.facing = c.boss_turned;
      else c.boss_turned = null;
    }
  }

  /** Attente du premier geste : personne n’attaque ni ne bouge, mais le moteur tourne pour que chacun garde
   * son animation de garde (sinon tout le monde reste figé sur une image). */
  /** Perron en pente : avant chaque pas, on note qui a les pieds sur le sol (pas en saut ni en plongeon). */
  groundedOnPerron() {
    const s = this.state;
    if (s.stage !== 'perron') return null;
    return new Map(s.candidates.filter(c => !airborne(c) && !diving(c)).map(c => [c.id, c.combat.height || 0]));
  }
  /** Perron en pente : les pieds suivent la pente, en montée comme en descente, sans sauter ni tomber.
   * Le moteur du débat ferait « tomber » d’une tranche à la suivante en descendant : on annule cette petite chute.
   * Les CRS, eux, restent toujours sur la tranche sous leurs pieds (le moteur les remettrait au sol). */
  perronFooting(grounded = null) {
    const s = this.state;
    if (s.stage !== 'perron') return;
    for (const c of s.candidates) {
      // Corps K.-O. : il retombe sur la pente et y reste (le moteur le ferait passer à travers les tranches).
      if (c.is_ko && !c.disappeared) {
        const top = this.surfaceAt(c.x);
        if (airborne(c) && (c.combat.height || 0) > top + 1e-3) continue;
        Object.assign(c.combat, { height: top, jump_tick: null, dive_tick: null, drop_through_id: null });
        continue;
      }
      if (diving(c)) continue;
      const c0 = c.combat;
      if (airborne(c)) {
        // Une chute qui vient de commencer depuis le sol (et non un saut, qui part de la hauteur des pieds) : annulée.
        const before = grounded?.get(c.id);
        if (before == null || (c0.jump_base ?? before) >= before - 1e-6) continue;
        Object.assign(c0, { jump_tick: null, drop_through_id: null });
      }
      this.supportActor(c);
    }
    for (const u of s.temporary_units) if (u.role === 'CRS' && !u.expired) this.supportActor(u);
    // Ultimes qui filent au ras du sol (vague, bulle) : ils suivent la pente, en montée comme en descente.
    for (const p of s.projectiles) if (p.surface_height != null) p.surface_height = this.surfaceAt(p.x);
  }
  /** Hauteur du sol du perron sous x (pente ou palier ; 0 sur le gravier). */
  surfaceAt(x) {
    return this.state.platforms.filter(p => Math.abs(x - p.x) <= p.half_width).reduce((h, p) => Math.max(h, p.height), 0);
  }
  idleStep() {
    const s = this.state;
    for (const c of s.candidates) { c.axis = 0; c.moving = false; }
    for (const u of s.temporary_units) if (u.role === 'CRS' && !u.expired) { u.ready_tick = Math.max(u.ready_tick ?? 0, s.tick + 2); u.moving = false; u.combat.attack_id = null; }
    const grounded = this.groundedOnPerron();
    new DebateSimulation(this.config, s).step();
    // Sans cela, les CRS de la nouvelle ligne seraient dessinés au pied de la pente pendant l’attente.
    this.perronFooting(grounded);
    s.eliminated_faction = null;
  }

  // ——— Comportement des adversaires ———

  enemyCommands() {
    const s = this.state, player = this.playerFighter, out = [];
    if (!player || player.is_ko) return out;
    // Seuls les plus proches attaquent (max_attackers) ; les autres attendent à distance. Au palais, tous se battent.
    const fighters = s.candidates.filter(c => c.id !== s.local_candidate_id && !c.is_ko && !c.boss_hidden && c.id !== BOSS_IDS.brigitte);
    const attackers = new Set(fighters.sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x)).slice(0, this.rules.max_attackers ?? fighters.length).map(c => c.id));
    for (const c of fighters) {
      if (!attackers.has(c.id)) {
        // Ceux qui attendent leur tour ne collent pas aux pas du joueur (sinon tout le monde glisse dans le même sens,
        // comme des hologrammes) : chacun a sa distance, et ne bouge que s'il est franchement trop près ou trop loin.
        const gap = c.x - player.x, wait = (this.rules.waiting_distance_units ?? 3.5) + (c.id === BOSS_IDS.double ? 0.8 : c.id === BOSS_IDS.retailleau ? 1.6 : 0);
        const far = Math.abs(gap) > wait + 2.4, near = Math.abs(gap) < wait - 1.4;
        if (far || near) c.boss_repositioning = true;
        else if (Math.abs(Math.abs(gap) - wait) < 0.3) c.boss_repositioning = false;
        const axis = !c.boss_repositioning ? 0 : Math.abs(gap) < wait ? Math.sign(gap) || 1 : -Math.sign(gap);
        c.facing = Math.sign(-gap) || c.facing;
        out.push({ type: 'SetCampaignActive', candidateId: c.id, active: true }, { type: 'Move', candidateId: c.id, axis });
        continue;
      }
      // Pendant l’orage de Jupiter, Attal et Retailleau s’écartent du nuage : le joueur n’a plus que la foudre à éviter.
      if (s.boss.jupiter?.land_tick === null && (c.id === BOSS_IDS.attal || c.id === BOSS_IDS.retailleau)) {
        const gap = c.x - s.boss.jupiter.x, side = Math.sign(gap) || 1, near = Math.abs(gap) < this.rules.jupiter.shelter_units;
        out.push({ type: 'SetCampaignActive', candidateId: c.id, active: true }, { type: 'Move', candidateId: c.id, axis: near ? side : 0 });
        continue;
      }
      // Attal et Retailleau se battent comme dans la campagne (même IA, même difficulté que la partie).
      if (c.id === BOSS_IDS.attal || c.id === BOSS_IDS.retailleau) { out.push(...this.spaced(c, player, fighters, debateModeAICommands(s, this.baseConfig, c.id))); continue; }
      if (c.id === BOSS_IDS.macron && s.stage === 'perron') { out.push(...this.macronPerronCommands(c, player)); continue; }
      // Palais : Macron et son double se battent au corps à corps.
      out.push(...this.spaced(c, player, fighters, aiCombatCommands(s, this.config, c, player, this.rules.melee_tempo.palais).filter(cmd => cmd.type !== 'Dash')));
    }
    return out;
  }
  /** Palais : pas de tas sur le joueur. Si un allié est déjà entre lui et le joueur, tout près, il n’avance plus (et recule s’il le colle). */
  spaced(c, player, fighters, commands) {
    const gap = this.rules.crowd_gap_units ?? 0, side = Math.sign(c.x - player.x) || 1;
    if (!gap) return commands;
    const ahead = fighters.filter(o => o !== c && Math.sign(o.x - player.x) === side && Math.abs(o.x - player.x) < Math.abs(c.x - player.x));
    const closest = ahead.reduce((best, o) => Math.min(best, Math.abs(c.x - o.x)), Infinity);
    if (closest >= gap) return commands;
    const axis = closest < gap * 0.6 ? side : 0;
    return commands.map(cmd => cmd.type === 'Move' && cmd.axis === -side ? { ...cmd, axis } : cmd);
  }
  /** Phase 1 : au corps à corps si le joueur l’a rejoint, sinon il revient à son poste (plus haut à chaque vague) pour viser. */
  macronPerronCommands(macron, player) {
    const post = PERRON_POSTS[Math.min(this.state.boss.wave, PERRON_POSTS.length - 1)];
    // Phase 1 : Macron ne se bat pas au corps à corps (choix de Théo) ; il ne fait que tirer au lanceur,
    // et regagne son poste s’il en a été poussé.
    return [{ type: 'SetCampaignActive', candidateId: macron.id, active: true }, { type: 'Move', candidateId: macron.id, axis: Math.abs(macron.x - post.x) > 0.3 ? Math.sign(post.x - macron.x) : 0 }];
  }
  resetGun(delay = 0) {
    const s = this.state;
    s.boss.gun = { shots: 0, aim_tick: s.tick + delay, lock_tick: null, fire_tick: null, aim_height: null, aim_x: null, firing: false, reload_until: null, last_shot_tick: null };
  }
  /** Flashball : visée (laser), verrouillage, tir ; recharge après chaque chargeur. */
  updateGun(macron, player) {
    const s = this.state, f = this.rules.flashball, gun = s.boss.gun;
    if (!gun) return;
    if (gun.reload_until != null) {
      if (s.tick < gun.reload_until) return;
      this.resetGun();
    }
    if (s.tick < gun.aim_tick) return;
    // Frappé, il perd sa visée ; de près, il continue de viser (un tir à bout portant s’esquive en sautant).
    if (macron.combat.stun_ticks > 0 || macron.combat.frozen || macron.combat.attack_id) { if (gun.lock_tick != null) this.resetGun(this.secondsToTicks(0.6)); return; }
    if (gun.lock_tick == null) {
      gun.firing = true;
      gun.lock_tick = s.tick + this.secondsToTicks(f.aim_seconds - f.lock_seconds); gun.fire_tick = s.tick + this.secondsToTicks(f.aim_seconds);
    }
    macron.facing = Math.sign(player.x - macron.x) || macron.facing;
    if (s.tick < gun.lock_tick) { gun.aim_x = player.x; gun.aim_height = (player.combat.height || 0) + 0.55; return; }
    if (s.tick < gun.fire_tick) return;
    s.projectiles.push({ id: `projectile:${s.next_projectile_id++}`, power_id: null, owner_id: macron.id, faction_id: macron.faction_id,
      kind: 'FLASHBALL', x: macron.x + macron.facing * 0.5, aim_origin_x: macron.x + macron.facing * 0.5, direction: macron.facing, speed: f.speed, remaining_range: s.world.length,
      launch_height: (macron.combat.height || 0) + 0.62, area_height: gun.aim_height, area_radius: f.radius, aim_x: gun.aim_x,
      hit_ids: [], damage: f.damage, knockback: f.knockback, stun_seconds: f.stun_seconds, strong: true, ranged: true });
    this.emit('BossFlashball', {});
    gun.shots++; gun.lock_tick = null; gun.fire_tick = null; gun.firing = false; gun.last_shot_tick = s.tick;
    if (gun.shots >= f.shots_per_clip) { gun.reload_until = s.tick + this.secondsToTicks(f.reload_seconds); this.shout('macron', SHOUTS.reload, 1.2); }
    else gun.aim_tick = s.tick + this.secondsToTicks(f.between_shots_seconds);
  }
  updateBossScript(sim) {
    const s = this.state, player = this.playerFighter, macron = this.find(BOSS_IDS.macron);
    if (!player || player.is_ko) return;
    if (s.stage === 'perron' && macron && !macron.is_ko) this.updateGun(macron, player);
    if (s.stage === 'perron') this.chaseWithCrs(player);
    if (s.stage === 'palais') { this.updateSplit(macron, player); this.updateJupiter(sim, macron, player); }
    if (s.stage === 'brigitte') this.updateBrigitte(sim, player);
  }
  /** Phase 1 : une ligne de CRS franchie ne laisse pas filer le joueur. Les CRS dépassés se retournent et le
   * poursuivent vers le haut du perron, un peu moins vite que lui (crs_chase_speed), en file derrière lui.
   * S’il redescend devant leur poste, ils y retournent. */
  chaseWithCrs(player) {
    const s = this.state, step = (this.rules.crs_chase_speed ?? 3.4) / this.hz;
    const crs = s.temporary_units.filter(u => u.role === 'CRS' && !u.expired && !u.boss_leaving && !u.script_to && u.post_x != null && s.tick >= (u.ready_tick || 0));
    const passed = crs.filter(u => player.x > u.post_x + 0.2).sort((a, b) => b.x - a.x);
    for (const u of crs) {
      const rank = passed.indexOf(u);
      const goal = rank < 0 ? u.post_x : Math.max(u.post_x, player.x - 1.1 - rank * 0.55);
      u.hold_x = u.x + Math.max(-step, Math.min(step, goal - u.x));
      u.hold_facing = rank < 0 ? -1 : 1;
    }
  }
  /** « En même temps » en plein combat : deux Macron de part et d’autre du joueur ; le vrai est celui de droite. */
  updateSplit(macron, player) {
    const s = this.state, b = s.boss;
    if (!macron || macron.is_ko || b.next_split_tick == null || s.tick < b.next_split_tick || this.find(BOSS_IDS.double)) return;
    this.createSplit(macron, player);
    this.startScene('dedoublement');
  }
  /** Crée le double (dans Macron, invisible) et, au premier dédoublement, Attal et Retailleau à leur porte (invisibles). */
  createSplit(macron, player) {
    const s = this.state, b = s.boss;
    const d = this.rules.double_distance_units, bounds = s.debate_bounds;
    const center = player.script_to?.x ?? player.x;
    const left = Math.max(bounds.min, Math.min(bounds.max - 2 * d, center - d)), right = Math.min(bounds.max, left + 2 * d);
    Object.assign(macron.combat, { knockback_velocity: 0, attack_id: null });
    // Le double sort du vrai Macron (fondu), puis chacun file à sa place : le vrai toujours à droite.
    const double = this.bossFighter(BOSS_IDS.double, 'macron', macron.x, 1);
    // Le double frappe moins fort que Macron (sbire_damage_ratio) : c’est une illusion, il disparaît au premier coup.
    Object.assign(double, { boss_double: true, facing: 1, boss_alpha: 0, debate_damage_multiplier: this.rules.sbire_damage_ratio ?? 1 });
    s.candidates.push(double);
    b.splits++; b.next_split_tick = null; b.split_tick = s.tick;
    // Premier dédoublement : il appelle ses renforts, Attal par la porte de gauche, Retailleau par celle de droite.
    const helpers = b.splits === 1;
    if (helpers) {
      // Autant de vie que leur candidat dans la campagne, et les mêmes coups (choix de Théo : tous ensemble, à pleine force).
      const hp = this.baseConfig.balance.candidate_combat.resistance_max;
      const attal = this.bossFighter(BOSS_IDS.attal, 'attal', PALAIS_DOORS.left, hp), retailleau = this.bossFighter(BOSS_IDS.retailleau, 'retailleau', PALAIS_DOORS.right, hp);
      Object.assign(attal, { facing: 1, boss_alpha: 0 }); Object.assign(retailleau, { facing: -1, boss_alpha: 0 });
      s.candidates.push(attal, retailleau);
    }
    b.split_plan = { left, right, helpers, helper_left: Math.max(bounds.min, left - HELPER_GAP), helper_right: Math.min(bounds.max, right + HELPER_GAP) };
    this.emit('BossSplit', { real_x: right, double_x: left });
    if (helpers) this.emit('BossReinforcements', {});
  }
  /** « Jupiter » : un tiers de vie vient d’être perdu (même un gros ultime ne saute pas cette étape). */
  jupiterDue(macron) {
    const b = this.state.boss, limit = this.rules.jupiter.hp_thresholds[b.jupiter_count];
    return !b.jupiter && limit != null && macron.debate_hp <= macron.debate_initial_hp * limit;
  }
  /** Macron monte sur son nuage : intouchable (caché du combat), le double s’évanouit. */
  startJupiter(macron) {
    const s = this.state, b = s.boss, r = this.rules.jupiter, double = this.find(BOSS_IDS.double);
    macron.debate_hp = Math.max(macron.debate_hp, macron.debate_initial_hp * r.hp_thresholds[b.jupiter_count]);
    if (double) {
      s.candidates = s.candidates.filter(c => c !== double);
      this.emit('BossDoublePopped', { x: double.x });
    }
    s.attacks = s.attacks.filter(a => a.owner_id !== macron.id && a.owner_id !== BOSS_IDS.double);
    Object.assign(macron, { boss_hidden: true, axis: 0, moving: false, dash_active: false });
    macron.combat = { ...combatState(), height: 0 };
    b.next_split_tick = null; b.jupiter_count++;
    b.jupiter = { x: macron.x, start: s.tick, storm_tick: s.tick + this.secondsToTicks(r.rise_seconds), shots: 0,
      aim_tick: null, lock_tick: null, strike_tick: null, last_strike_tick: null, descend_tick: null, land_tick: null, land_x: null };
    this.emit('BossJupiter', { x: macron.x });
    this.shout('macron', SHOUTS.jupiter, 1.4);
    this.updateSegments(macron, null);
  }
  /** Le nuage glisse au-dessus du joueur, s’arrête (cercle au sol), puis l’éclair tombe droit dessous.
   * Il frappe tout le monde sous le nuage : attirer Attal ou Retailleau dessous les blesse aussi. */
  updateJupiter(sim, macron, player) {
    const s = this.state, b = s.boss, j = b.jupiter, r = this.rules.jupiter, bounds = s.debate_bounds;
    if (!j || !macron) return;
    const glide = (goal, speed) => { const step = speed / this.hz; j.x += Math.max(-step, Math.min(step, goal - j.x)); j.x = Math.max(bounds.min, Math.min(bounds.max, j.x)); };
    if (j.land_tick != null) {
      glide(j.land_x, r.landing_distance_units / r.descend_seconds);
      macron.x = j.x;
      if (s.tick < j.land_tick) return;
      Object.assign(macron, { boss_hidden: false, facing: Math.sign(player.x - macron.x) || -1 });
      b.jupiter = null; b.next_split_tick = s.tick + this.secondsToTicks(r.resplit_seconds);
      this.emit('BossJupiterLanded', { x: macron.x });
      return;
    }
    if (s.tick < j.storm_tick) return;
    if (j.strike_tick == null) {
      if (j.shots >= r.bolts) {
        if (s.tick - j.last_strike_tick < this.secondsToTicks(r.between_seconds)) return;
        // Il redescend à distance du joueur, du côté où il y a le plus de place.
        const side = player.x < (bounds.min + bounds.max) / 2 ? 1 : -1;
        j.land_x = player.x + side * r.landing_distance_units; j.descend_tick = s.tick; j.land_tick = s.tick + this.secondsToTicks(r.descend_seconds);
        return;
      }
      if (j.last_strike_tick != null && s.tick - j.last_strike_tick < this.secondsToTicks(r.between_seconds)) return;
      j.aim_tick = s.tick; j.lock_tick = s.tick + this.secondsToTicks(r.aim_seconds); j.strike_tick = j.lock_tick + this.secondsToTicks(r.lock_seconds);
      this.emit('BossJupiterAim', { x: j.x });
    }
    macron.x = j.x;
    if (s.tick < j.lock_tick) { glide(player.x, r.follow_speed); return; }
    if (s.tick < j.strike_tick) return;
    j.shots++; j.last_strike_tick = s.tick; j.strike_x = j.x; j.aim_tick = j.lock_tick = j.strike_tick = null;
    // La foudre n’est du camp de personne : elle a sa propre « équipe » pour pouvoir toucher tous ceux qui sont dessous.
    const bolt = { id: 'boss:foudre', role: 'FOUDRE', faction_id: 'macron', team_id: 'foudre', x: j.x, facing: 1, combat: combatState() };
    for (const target of [...s.candidates]) {
      const d = target.x - j.x;
      if (Math.abs(d) > r.radius_units) continue;
      hit(sim, bolt, target, { kind: 'LIGHTNING', ultimate: true, ranged: true, exact_damage: true, damage: r.damage, knockback: r.knockback, stun_seconds: r.stun_seconds,
        strong: true, no_hitstop: true, electoral_damage: 0, area_height: 1, area_radius: 10, direction: Math.sign(d) || 1 }, `foudre:${s.tick}`);
    }
    this.emit('BossLightning', { x: j.x });
  }
  /** Mouvements du dédoublement : le double apparaît et file à gauche, Macron à droite ; les renforts entrent et encadrent. */
  playSplit() {
    const p = this.state.boss.split_plan, double = this.find(BOSS_IDS.double);
    this.fade(double, 1, 0.4); this.walk(this.macron, p.right, { speed: 6, face: -1 }); this.walk(double, p.left, { speed: 6, face: 1 });
    if (!p.helpers) return;
    const attal = this.find(BOSS_IDS.attal), retailleau = this.find(BOSS_IDS.retailleau);
    this.fade(attal, 1, 0.4, 0.3); this.walk(attal, p.helper_left, { face: 1, delay: 0.3 });
    this.fade(retailleau, 1, 0.4, 0.3); this.walk(retailleau, p.helper_right, { face: -1, delay: 0.3 });
  }
  /** Brigitte : marche vers le joueur, arme sa baffe (main qui brille), puis frappe en avançant d’un pas.
   * La baffe est un vrai coup du moteur : mêmes poses que les coups des autres candidats (armer, frapper, revenir). */
  updateBrigitte(sim, player) {
    const s = this.state, b = s.boss, r = this.rules.slap, brigitte = this.find(BOSS_IDS.brigitte);
    if (!brigitte || brigitte.is_ko) { b.slap = null; return; }
    const d = player.x - brigitte.x;
    let slap = b.slap;
    const attack = slap && s.attacks.find(a => a.id === slap.attack_id && brigitte.combat.attack_id === a.id);
    if (slap && !attack) {
      // Coup terminé, ou interrompu par un coup du joueur : seconde baffe sous 30 % de vie, sinon elle souffle.
      if (slap.remaining > 1 && !slap.hit && !slap.interrupted && brigitte.combat.stun_ticks <= 0 && !brigitte.combat.frozen) { this.startSlap(sim, brigitte, player, slap.remaining - 1, r.windup_seconds * 0.55); return; }
      b.slap = null; b.slap_ready_tick = s.tick + this.secondsToTicks(slap.hit ? r.cooldown_seconds : r.recovery_seconds);
      return;
    }
    if (!slap) {
      brigitte.axis = 0;
      if (brigitte.combat.frozen || brigitte.combat.stun_ticks > 0 || brigitte.combat.hitstop_ticks > 0 || airborne(brigitte) || brigitte.combat.attack_id) return;
      brigitte.facing = Math.sign(d) || brigitte.facing;
      if (Math.abs(d) > r.range_units - 0.4) { brigitte.axis = Math.sign(d); return; }
      if (s.tick < b.slap_ready_tick) return;
      const double = brigitte.debate_hp / brigitte.debate_initial_hp <= r.double_below_ratio;
      this.startSlap(sim, brigitte, player, double ? 2 : 1, r.windup_seconds);
      return;
    }
    brigitte.axis = 0;
    if (brigitte.combat.stun_ticks > 0) slap.interrupted = true;
    const strikeAt = attack.windup_ticks;
    if (attack.elapsed_ticks === strikeAt) this.shout('brigitte', SHOUTS.slap, 0.8);
    // Pendant la frappe, elle avance d’un grand pas (et peut tomber du perron si elle rate près du bord).
    if (attack.elapsed_ticks >= strikeAt && attack.elapsed_ticks < strikeAt + attack.active_ticks && !attack.hit_ids.length) {
      // Elle s’arrête au contact (à 0,7 unité) au lieu de traverser le joueur.
      const ahead = (player.x - brigitte.x) * attack.direction;
      const step = Math.min(r.lunge_units / attack.active_ticks, ahead > 0 ? Math.max(0, ahead - 0.7) : r.lunge_units / attack.active_ticks);
      const next = brigitte.x + attack.direction * step;
      brigitte.x = s.fall_death_height != null ? next : Math.max(s.debate_bounds.min, Math.min(s.debate_bounds.max, next));
      brigitte.moving = true;
    }
    if (!slap.hit && attack.hit_ids.includes(player.id)) {
      slap.hit = true; this.emit('BossSlap', { x: player.x });
      if (!airborne(player) && s.platforms.length) startPlatformFall(sim, player, null);
    }
  }
  /** Lance une baffe : coup léger 1 puis 2 (deux mains différentes) quand elle les enchaîne. */
  startSlap(sim, brigitte, player, remaining, windupSeconds) {
    const s = this.state, r = this.rules.slap;
    brigitte.facing = Math.sign(player.x - brigitte.x) || brigitte.facing;
    brigitte.combat.cooldown_ticks = 0;
    const attack = startNpcAttack(sim, brigitte, 'CANDIDATE', {
      step: remaining > 1 ? 1 : 2, strong: true, range: r.reach_units, damage: r.damage, knockback: r.knockback, stun_seconds: r.stun_seconds,
      windup_ticks: this.secondsToTicks(windupSeconds), active_ticks: this.secondsToTicks(r.lunge_seconds), recovery_ticks: this.secondsToTicks(r.strike_recovery_seconds),
      cooldown_seconds: 0, boss_slap: true,
    });
    if (!attack) { s.boss.slap = null; return; }
    s.boss.slap = { attack_id: attack.id, start: s.tick, direction: attack.direction, remaining, hit: false, interrupted: false, windup_ticks: attack.windup_ticks };
    this.emit('BossSlapWindup', {});
  }

  // ——— Après chaque pas : dégâts, vagues, fin de phase ———

  afterStep(sim) {
    const s = this.state, b = s.boss, player = this.playerFighter;
    s.eliminated_faction = null;
    this.perronFooting(this.grounded);
    // Dash dans la ligne de CRS : on glisse entre les boucliers jusqu’à en être sorti (jamais coincé au milieu).
    if (player.dash_active && s.temporary_units.some(u => u.dash_through && !u.expired && Math.abs(u.x - player.x) < 0.75)) {
      player.dash_until_tick = Math.max(player.dash_until_tick, s.tick + 1);
      player.dash_invulnerable_until_tick = Math.max(player.dash_invulnerable_until_tick, s.tick + 1);
    }
    // Saut qui retombe au milieu des boucliers : on finit de l'autre côté (jamais coincé dans la ligne).
    const line = s.temporary_units.filter(u => u.dash_through && !u.expired);
    if (line.length && !player.dash_active && player.combat.jump_tick == null) {
      const xs = line.map(u => u.x), min = Math.min(...xs), max = Math.max(...xs), r = this.config.balance.specials.philippe_crs_wall.interception_radius;
      if (player.x > min - r + 0.05 && player.x < max + r - 0.05 && player.x > min) player.x = max + r;
    }
    // Brigitte marche moins vite que les candidats : on corrige son pas.
    const brigitte = this.find(BOSS_IDS.brigitte);
    if (brigitte && brigitte.axis && brigitte.moving && !brigitte.is_ko && !b.slap) brigitte.x -= brigitte.axis * (this.config.prototype.movement.candidate_speed_units_per_second - this.rules.slap.walk_speed) / this.hz;
    // Le double de « En même temps » disparaît au premier coup.
    const double = this.find(BOSS_IDS.double);
    if (double && (double.debate_hp < 1 || double.is_ko)) {
      s.candidates = s.candidates.filter(c => c !== double);
      s.attacks = s.attacks.filter(a => a.owner_id !== double.id);
      b.next_split_tick = s.tick + this.secondsToTicks(this.rules.resplit_seconds);
      this.emit('BossDoublePopped', { x: double.x });
    }
    // Chutes dans le vide (haut du perron).
    for (const c of s.candidates) if (!c.is_ko && !c.boss_hidden && s.fall_death_height != null && c.combat.height <= s.fall_death_height) {
      c.debate_hp = 0; c.ko_reason = 'FALL'; c.disappeared = true; this.emit('DebateFall', { candidate_id: c.id });
    }
    for (const c of s.candidates) if (!c.is_ko && c.debate_hp <= 0 && !c.boss_hidden) {
      if (c.id === BOSS_IDS.macron) continue;
      Object.assign(c, { is_ko: true, axis: 0, moving: false, campaign_active: false, ko_started_tick: s.tick, platform_id: null });
      this.emit('DebateKnockout', { candidate_id: c.id, reason: c.ko_reason ?? 'DAMAGE' });
    }
    // Corps tombés dans le vide : plus dessinés.
    if (s.fall_death_height != null) for (const c of s.candidates) if (c.is_ko && c.combat.height <= s.fall_death_height) c.disappeared = true;
    const macron = this.find(BOSS_IDS.macron);
    this.updateSegments(macron, brigitte);
    if (player.is_ko) { this.playerDown(); return; }
    if (s.stage === 'perron') this.perronProgress(sim, macron, player);
    else if (s.stage === 'palais' && this.jupiterDue(macron)) this.startJupiter(macron);
    else if (s.stage === 'palais' && macron.debate_hp <= 0) this.startScene('sortie_palais');
    else if (s.stage === 'brigitte' && brigitte?.is_ko) { b.slap = null; this.startScene('escape'); }
  }
  updateSegments(macron, brigitte) {
    const b = this.state.boss, s = this.state;
    if (s.stage === 'perron') b.segments.perron = Math.max(0, macron.debate_hp / macron.debate_initial_hp);
    if (s.stage === 'palais') { b.segments.perron = 0; b.segments.palais = Math.max(0, macron.debate_hp / macron.debate_initial_hp); }
    if (s.stage === 'brigitte') { b.segments.perron = 0; b.segments.palais = 0; b.segments.brigitte = brigitte ? Math.max(0, brigitte.debate_hp / brigitte.debate_initial_hp) : 0; }
  }
  /** Phase 1 en trois vagues : à chaque tiers de vie perdu, Macron repousse le joueur et rappelle des CRS. */
  perronProgress(sim, macron, player) {
    const s = this.state, b = s.boss, waves = this.rules.crs_waves.length;
    const floor = macron.debate_initial_hp * (waves - 1 - b.wave) / waves;
    if (macron.debate_hp > floor + 1e-9) return;
    if (b.wave >= waves - 1) { this.startScene('vers_palais'); return; }
    macron.debate_hp = floor;
    b.wave++;
    // Macron recule d'une marche en criant (léger tremblement) : plus de projection du joueur, qui redescend en marchant.
    player.combat.attack_id = null; player.dash_active = false;
    macron.combat.invulnerable_until_tick = s.tick + this.secondsToTicks(this.rules.shockwave_invulnerable_seconds);
    b.shockwave_tick = s.tick;
    b.gun = null;
    this.emit('BossShockwave', { wave: b.wave });
    // Il remonte d’une marche, les CRS aussi, le joueur est remis devant leur ligne.
    this.startScene('vague');
  }
  playerDown() {
    const s = this.state, b = s.boss;
    if (b.continues_left > 0) {
      b.continues_left--;
      s.phase = 'CONTINUE'; b.continue_tick = s.tick + this.secondsToTicks(this.rules.continue_seconds);
      b.slap = null; b.gun = null;
      this.emit('BossContinue', { left: b.continues_left });
      return;
    }
    b.slap = null; b.gun = null;
    this.startScene('defaite');
  }
  /** Fuite : l’hélicoptère descend (1 à 3 s de la scène), se pose, puis décolle (6,2 s). */
  startEscape() {
    const s = this.state, macron = this.macron;
    s.boss.heli = { start: s.tick + this.secondsToTicks(1), takeoff: s.tick + this.secondsToTicks(6.2), x: BOSS_HELI_X };
    s.projectiles = []; s.attacks = []; s.boss.slap = null;
    if (macron) Object.assign(macron, { boss_hidden: true, boss_fleeing: true, x: BOSS_HIDE_X, facing: -1, is_ko: false, boss_alpha: 1 });
    // L’hélicoptère se pose là où était le joueur ? Il recule pour lui laisser la place.
    const p = this.playerFighter;
    if (p && !p.is_ko && p.x > HELI_CLEAR_X) this.walk(p, HELI_CLEAR_X, { speed: 3, backwards: true, face: 1 });
  }
  /** Abandon depuis la pause : défaite immédiate (Macron n'est pas débloqué, l'élection reste gagnée). */
  abandon() {
    const s = this.state;
    if (s.phase === 'OVER') return;
    Object.assign(s.boss, { abandoned: true, slap: null, gun: null, waiting: null });
    this.finish('LOST');
  }
  finish(outcome) {
    const s = this.state;
    s.phase = 'OVER'; s.boss.outcome = outcome; s.boss.finished_tick = s.tick;
    this.emit('BossFinished', { outcome });
  }
}

/** Le joueur a-t-il le droit de jouer le boss ? Seulement en solo, après une élection gagnée au second tour (ou dès le premier). */
export function bossEligible(state, { multiplayer = false } = {}) {
  if (multiplayer || state?.phase !== 'RESULTS' || !state.result) return false;
  return state.result.winner === state.local_candidate_id.split(':')[1];
}
