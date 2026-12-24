// Boss final : Emmanuel Macron, après l’élection gagnée.
// Trois phases dans le moteur de combat du mode Débat (DebateSimulation) :
//  1. Perron de l’Élysée : ligne de CRS (traversable en dash), Macron tire au flashball depuis le palier.
//  2. Dans le palais : « En même temps » (le vrai Macron est toujours celui de droite), Attal entre
//     par la gauche et Retailleau par la droite, tampon « 49.3 » qui tombe du ciel.
//  3. Perron : Brigitte défend Macron caché derrière la porte, baffes chargées qui font tomber du perron.
// Brigitte battue : l’hélicoptère se pose, Macron s’enfuit en criant « On se reverra ! ».
// Réglages : section "boss_macron" de donnees-jeu/game_balance.json.
import { DebateSimulation } from './debate-simulation.js';
import { createFighter, debateConfig, debateModeAICommands } from './debate-mode.js';
import { aiCombatCommands } from './ai-combat.js';
import { airborne, startPlatformFall } from './combat-actions.js';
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
export const BOSS_MAPS = Object.freeze({
  // Cour d’honneur : sol de gravier, trois marches puis le palier devant la porte (x ≈ 25,5).
  perron: { name: 'Perron de l’Élysée', ground_y_ratio: 0.8, fall_death_height: null, platforms: [
    { id: 'marche-1', x: 15.6, half_width: 0.8, height: 0.5 },
    { id: 'marche-2', x: 17.2, half_width: 0.8, height: 1.0 },
    { id: 'palier', x: 22.6, half_width: 4.6, height: 1.5 },
  ] },
  // Salon doré du palais : un seul plancher.
  palais: { name: 'Salon doré', ground_y_ratio: 0.82, fall_death_height: null, platforms: [] },
  // Haut du perron, vu de près : le vide de chaque côté (on tombe dans la cour).
  perron_haut: { name: 'Haut du perron', ground_y_ratio: 0.62, fall_death_height: -2.2, platforms: [
    { id: 'perron', x: 14, half_width: 8.5, height: 0 },
  ] },
});
export const BOSS_DOOR_X = { perron: 25.5, perron_haut: 19 };
/** Palier du perron (phase 1) : Macron ne le quitte pas. */
const LANDING = BOSS_MAPS.perron.platforms[2];
const CRS_LINE_X = 12.6;

/** Répliques : une scène = une suite de bulles, puis une action. */
const SCENES = {
  intro: { map: 'perron', lines: [
    ['macron', 'Tu crois que je vais laisser l’Élysée comme ça ?', 3],
    ['macron', 'CRS ! Personne ne franchit ce perron.', 2.2],
  ], next: 'fight' },
  palais: { map: 'palais', lines: [
    ['macron', 'Très bien… Suis-moi à l’intérieur, si tu l’oses.', 2.6],
  ], next: 'fight' },
  brigitte: { map: 'perron_haut', lines: [
    ['macron', 'Brigitte ! BRIGITTE !', 2],
    ['brigitte', 'Personne ne touche à mon Emmanuel.', 2.6],
  ], next: 'fight' },
  escape: { map: 'perron_haut', lines: [
    ['macron', 'On se reverra !', 3],
  ], duration: 7.5, next: 'won' },
};
/** Phrases de combat (bulles courtes, sans arrêter l’action). */
const SHOUTS = { shockwave: 'Je ne céderai rien !', split: 'En même temps !', stamp: '49.3 !', reload: 'Recharge…', slap: 'Tiens !' };

export class BossMatch {
  /** player : { faction, style } du candidat élu. */
  /** startAt : 'palais' ou 'brigitte' pour commencer directement à la phase 2 ou 3 (essais). */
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
        wave: 0, gun: null, splits: 0, next_split_tick: null, next_stamp_tick: null, stamps: [],
        slap: null, slap_ready_tick: 0, heli: null, fight_started_tick: null,
      },
    };
    this.setupStage('perron');
    this.startScene(['palais', 'brigitte'].includes(startAt) ? startAt : 'intro');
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
    Object.assign(boss, { stage_started_tick: s.tick, gun: null, slap: null, stamps: [], next_stamp_tick: null, next_split_tick: null, splits: 0, shout: null, heli: null });
    if (stage === 'perron') {
      const macron = this.bossFighter(BOSS_IDS.macron, 'macron', 24.2, this.rules.macron_hp.perron);
      s.candidates = [player, macron];
      boss.wave = 0; boss.segments.perron = 1;
    } else if (stage === 'palais') {
      const macron = this.bossFighter(BOSS_IDS.macron, 'macron', 21, this.rules.macron_hp.palais);
      s.candidates = [player, macron];
      boss.segments.palais = 1;
    } else {
      // Macron se cache derrière la porte : invisible et intouchable. Brigitte sort.
      const macron = this.bossFighter(BOSS_IDS.macron, 'macron', BOSS_DOOR_X.perron_haut, 1);
      macron.boss_hidden = true;
      const brigitte = this.bossFighter(BOSS_IDS.brigitte, 'brigitte', BOSS_DOOR_X.perron_haut, this.rules.brigitte_hp);
      s.candidates = [player, macron, brigitte];
      boss.segments.brigitte = 1; boss.slap_ready_tick = s.tick;
    }
    this.placeOnPlatforms();
  }
  placeOnPlatforms() {
    const s = this.state;
    for (const c of s.candidates) {
      const support = s.platforms.filter(p => Math.abs(c.x - p.x) <= p.half_width && p.height <= (c.id === BOSS_IDS.macron && s.stage === 'perron' ? LANDING.height : 0))
        .sort((a, b) => b.height - a.height)[0];
      if (support) { c.platform_id = support.id; c.combat.height = support.height; }
      else if (s.fall_death_height != null) throw new Error('Le point de départ doit être sur une plateforme.');
    }
  }
  /** Phase 1 : une ligne de CRS devant les marches, un de plus à chaque vague. */
  spawnCrsWave() {
    const s = this.state, macron = this.find(BOSS_IDS.macron), r = this.rules;
    s.temporary_units = s.temporary_units.filter(u => u.role !== 'CRS' || u.owner_id !== macron.id);
    const count = r.crs_waves[Math.min(s.boss.wave, r.crs_waves.length - 1)];
    for (let i = 0; i < count; i++) {
      const x = CRS_LINE_X + (i - (count - 1) / 2) * r.crs_spacing_units;
      const unit = { id: `temporary:${s.next_temporary_id++}`, power_id: null, owner_id: macron.id, role: 'CRS', faction_id: 'macron', team_id: BOSS_TEAM,
        temporary: true, expired: false, dash_through: true, hold_x: x, hold_facing: -1, follow_offset: 0,
        // Ils arrivent du palais en courant : départ près des marches.
        x: x + 2 + i * 0.35, facing: -1, moving: true, spawn_tick: s.tick, ready_tick: s.tick,
        expires_tick: 1e9, hidden_durability: r.crs_hidden_durability, combat: combatState(), persuasion_target_ids: [] };
      s.temporary_units.push(unit);
    }
    this.emit('BossCrsWave', { wave: s.boss.wave + 1, count });
  }

  // ——— Scènes (dialogues) ———

  startScene(id) {
    const s = this.state, scene = SCENES[id];
    if (scene.map && scene.map !== s.map_id && id !== 'escape') this.setupStage(id === 'brigitte' ? 'brigitte' : scene.map);
    let at = s.tick;
    const lines = scene.lines.map(([speaker, text, seconds]) => { const line = { speaker, text, from: at, to: at + this.secondsToTicks(seconds) }; at = line.to; return line; });
    const end = scene.duration ? s.tick + this.secondsToTicks(scene.duration) : at;
    s.phase = 'SCENE';
    s.boss.scene = { id, started_tick: s.tick, end_tick: end, lines, next: scene.next };
    for (const c of s.candidates) { c.axis = 0; c.moving = false; }
    if (id === 'escape') this.startEscape();
    this.emit('BossScene', { scene: id });
  }
  updateScene() {
    const s = this.state, scene = s.boss.scene;
    // Les coups en cours, les chutes et les reculs se terminent pendant les répliques.
    for (const c of s.candidates) if (!c.is_ko) { c.axis = 0; c.moving = false; }
    new DebateSimulation(this.config, s).step();
    s.eliminated_faction = null;
    if (scene.id === 'escape') this.updateEscape();
    if (s.tick < scene.end_tick) return;
    s.boss.scene = null;
    if (scene.next === 'won') { this.finish('WON'); return; }
    s.phase = 'FIGHT'; s.boss.fight_started_tick = s.tick;
    this.startFight();
  }
  /** Début du combat de la phase : premiers tirs, première vague, minuteries. */
  startFight() {
    const s = this.state, b = s.boss;
    if (s.stage === 'perron') { this.spawnCrsWave(); this.resetGun(this.secondsToTicks(0.8)); }
    if (s.stage === 'palais') { b.next_split_tick = s.tick + this.secondsToTicks(this.rules.split_after_seconds); b.next_stamp_tick = s.tick + this.secondsToTicks(this.rules.stamp.every_seconds); }
    if (s.stage === 'brigitte') b.slap_ready_tick = s.tick + this.secondsToTicks(0.6);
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
    if (s.phase === 'SCENE') { this.updateScene(); return; }
    if (s.phase === 'CONTINUE') {
      new DebateSimulation(this.config, s).step(); s.eliminated_faction = null;
      if (s.tick >= s.boss.continue_tick) {
        // Reprise au début de la phase en cours, vie pleine.
        const stage = s.stage;
        this.setupStage(stage);
        s.phase = 'FIGHT'; s.boss.fight_started_tick = s.tick; this.startFight();
      }
      return;
    }
    const sim = new DebateSimulation(this.config, s);
    for (const command of commands) this.applyCommand(command, sim);
    // Macron (et son double) n’utilise pas son ultime de candidat : son « En même temps » est scripté ici.
    for (const c of s.candidates) if (c.id === BOSS_IDS.macron || c.id === BOSS_IDS.double) c.special_charge = 0;
    for (const command of this.enemyCommands()) sim.applyCommand(command);
    this.updateBossScript(sim);
    sim.step();
    this.afterStep(sim);
  }

  // ——— Comportement des adversaires ———

  enemyCommands() {
    const s = this.state, player = this.playerFighter, out = [];
    if (!player || player.is_ko) return out;
    // Comme dans les beat’em up : seuls les plus proches attaquent (max_attackers), les autres tournent autour à distance.
    const fighters = s.candidates.filter(c => c.id !== s.local_candidate_id && !c.is_ko && !c.boss_hidden && c.id !== BOSS_IDS.brigitte);
    const attackers = new Set(fighters.sort((a, b) => Math.abs(a.x - player.x) - Math.abs(b.x - player.x)).slice(0, this.rules.max_attackers ?? fighters.length).map(c => c.id));
    for (const c of fighters) {
      if (!attackers.has(c.id)) {
        const gap = c.x - player.x, wait = this.rules.waiting_distance_units ?? 3.5;
        const axis = Math.abs(gap) < wait - 0.3 ? Math.sign(gap) || 1 : Math.abs(gap) > wait + 0.6 ? -Math.sign(gap) : 0;
        c.facing = Math.sign(-gap) || c.facing;
        out.push({ type: 'SetCampaignActive', candidateId: c.id, active: true }, { type: 'Move', candidateId: c.id, axis });
        continue;
      }
      // Les renforts se battent moins bien que Macron (réglage sbire_ai) : ils gênent plus qu’ils n’achèvent.
      if (c.id === BOSS_IDS.attal || c.id === BOSS_IDS.retailleau) { out.push(...debateModeAICommands({ ...s, ai_difficulty: this.rules.sbire_ai }, this.baseConfig, c.id)); continue; }
      if (c.id === BOSS_IDS.macron && s.stage === 'perron') { out.push(...this.macronPerronCommands(c, player)); continue; }
      // Palais : Macron et son double se battent au corps à corps.
      out.push(...aiCombatCommands(s, this.config, c, player, this.rules.melee_tempo.palais).filter(cmd => cmd.type !== 'Dash'));
    }
    return out;
  }
  /** Phase 1 : au corps à corps si le joueur l’a rejoint sur le palier, sinon il reste près de la porte. */
  macronPerronCommands(macron, player) {
    const onLanding = !airborne(player) && player.platform_id === LANDING.id || player.combat.height >= LANDING.height - 0.05 && Math.abs(player.x - LANDING.x) <= LANDING.half_width + 0.3;
    const keep = cmds => cmds.filter(cmd => !['Jump', 'Dash'].includes(cmd.type)).map(cmd => {
      if (cmd.type !== 'Move' || !cmd.axis) return cmd;
      const next = macron.x + cmd.axis * 0.3;
      return Math.abs(next - LANDING.x) > LANDING.half_width - 0.4 ? { ...cmd, axis: 0 } : cmd;
    });
    if (onLanding && !this.state.boss.gun?.firing) return keep(aiCombatCommands(this.state, this.config, macron, player, this.rules.melee_tempo.perron));
    // Il revient se poster devant la porte pour viser.
    const home = BOSS_DOOR_X.perron - 1.3;
    return keep([{ type: 'SetCampaignActive', candidateId: macron.id, active: true }, { type: 'Move', candidateId: macron.id, axis: Math.abs(macron.x - home) > 0.3 ? Math.sign(home - macron.x) : 0 }]);
  }
  resetGun(delay = 0) {
    const s = this.state;
    s.boss.gun = { shots: 0, aim_tick: s.tick + delay, lock_tick: null, fire_tick: null, aim_height: null, aim_x: null, firing: false, reload_until: null };
  }
  /** Flashball : visée (laser), verrouillage, tir ; recharge après chaque chargeur. */
  updateGun(macron, player) {
    const s = this.state, f = this.rules.flashball, gun = s.boss.gun;
    if (!gun) return;
    const near = Math.abs(player.x - macron.x) < 2.2 && Math.abs((player.combat.height || 0) - (macron.combat.height || 0)) < 0.6;
    if (gun.reload_until != null) {
      if (s.tick < gun.reload_until) return;
      this.resetGun();
    }
    if (s.tick < gun.aim_tick) return;
    // Au corps à corps, il range son arme.
    if (near || macron.combat.stun_ticks > 0 || macron.combat.attack_id) { if (gun.lock_tick != null) this.resetGun(this.secondsToTicks(0.6)); return; }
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
    gun.shots++; gun.lock_tick = null; gun.fire_tick = null; gun.firing = false;
    if (gun.shots >= f.shots_per_clip) { gun.reload_until = s.tick + this.secondsToTicks(f.reload_seconds); this.shout('macron', SHOUTS.reload, 1.2); }
    else gun.aim_tick = s.tick + this.secondsToTicks(f.between_shots_seconds);
  }
  updateBossScript(sim) {
    const s = this.state, player = this.playerFighter, macron = this.find(BOSS_IDS.macron);
    if (!player || player.is_ko) return;
    if (s.stage === 'perron' && macron && !macron.is_ko) this.updateGun(macron, player);
    if (s.stage === 'palais') { this.updateSplit(macron, player); this.updateStamps(sim, macron, player); }
    if (s.stage === 'brigitte') this.updateBrigitte(sim, player);
  }
  /** « En même temps » : deux Macron de part et d’autre du joueur ; le vrai est celui de droite. */
  updateSplit(macron, player) {
    const s = this.state, b = s.boss;
    if (!macron || macron.is_ko || b.next_split_tick == null || s.tick < b.next_split_tick || this.find(BOSS_IDS.double)) return;
    const d = this.rules.double_distance_units, bounds = s.debate_bounds;
    const left = Math.max(bounds.min, Math.min(bounds.max - 2 * d, player.x - d)), right = Math.min(bounds.max, left + 2 * d);
    Object.assign(macron, { x: right, facing: -1, axis: 0 });
    Object.assign(macron.combat, { knockback_velocity: 0, attack_id: null });
    const double = this.bossFighter(BOSS_IDS.double, 'macron', left, 1);
    double.boss_double = true; double.facing = 1;
    s.candidates.push(double);
    b.splits++; b.next_split_tick = null; b.split_tick = s.tick;
    this.shout('macron', SHOUTS.split, 1.6);
    this.emit('BossSplit', { real_x: right, double_x: left });
    // Premier dédoublement : il appelle ses renforts, Attal par la gauche, Retailleau par la droite.
    if (b.splits === 1) {
      const hp = this.rules.sbire_hp;
      const attal = this.bossFighter(BOSS_IDS.attal, 'attal', bounds.min, hp), retailleau = this.bossFighter(BOSS_IDS.retailleau, 'retailleau', bounds.max, hp);
      attal.facing = 1; retailleau.facing = -1;
      s.candidates.push(attal, retailleau);
      this.emit('BossReinforcements', {});
    }
  }
  /** Tampon « 49.3 » : son ombre suit le joueur, puis il tombe. */
  updateStamps(sim, macron, player) {
    const s = this.state, b = s.boss, r = this.rules.stamp;
    if (macron && !macron.is_ko && b.next_stamp_tick != null && s.tick >= b.next_stamp_tick) {
      b.stamps.push({ id: `stamp:${s.tick}`, x: player.x, warn_tick: s.tick, land_tick: s.tick + this.secondsToTicks(r.warning_seconds), landed: false });
      b.next_stamp_tick = s.tick + this.secondsToTicks(r.every_seconds);
      this.shout('macron', SHOUTS.stamp, 1.2);
    }
    for (const stamp of b.stamps) {
      // L’ombre suit le joueur pendant la première moitié de l’alerte.
      if (!stamp.landed && s.tick - stamp.warn_tick < (stamp.land_tick - stamp.warn_tick) / 2) stamp.x += Math.sign(player.x - stamp.x) * Math.min(Math.abs(player.x - stamp.x), 3 / this.hz);
      if (stamp.landed || s.tick < stamp.land_tick) continue;
      stamp.landed = true;
      this.emit('BossStampLanded', { x: stamp.x });
      if (macron && Math.abs(player.x - stamp.x) <= r.radius_units && (player.combat.height || 0) < 0.6)
        hit(sim, macron, player, { kind: 'STAMP', strong: true, ranged: true, damage: r.damage, knockback: 0, stun_seconds: r.stun_seconds,
          area_height: 0.5, area_radius: 1, direction: Math.sign(player.x - stamp.x) || 1 }, stamp.id);
    }
    b.stamps = b.stamps.filter(stamp => s.tick - stamp.land_tick < this.secondsToTicks(1.2));
  }
  /** Brigitte : marche vers le joueur, charge sa baffe (main qui brille), puis fonce. Ratée, elle souffle. */
  updateBrigitte(sim, player) {
    const s = this.state, b = s.boss, r = this.rules.slap, brigitte = this.find(BOSS_IDS.brigitte);
    if (!brigitte || brigitte.is_ko) { b.slap = null; return; }
    const d = player.x - brigitte.x;
    const slap = b.slap;
    if (!slap) {
      brigitte.axis = 0;
      if (brigitte.combat.stun_ticks > 0 || brigitte.combat.hitstop_ticks > 0 || airborne(brigitte)) return;
      brigitte.facing = Math.sign(d) || brigitte.facing;
      if (Math.abs(d) > r.range_units - 0.4) { brigitte.axis = Math.sign(d); return; }
      if (s.tick < b.slap_ready_tick) return;
      const double = brigitte.debate_hp / brigitte.debate_initial_hp <= r.double_below_ratio;
      b.slap = { phase: 'windup', start: s.tick, direction: brigitte.facing, remaining: double ? 2 : 1, hit: false };
      this.emit('BossSlapWindup', {});
      return;
    }
    brigitte.axis = 0;
    // Une baffe interrompue par un coup fort recommence plus tard.
    if (brigitte.combat.stun_ticks > 0 && slap.phase !== 'recovery' && brigitte.combat.last_hit?.strong) { b.slap = null; b.slap_ready_tick = s.tick + this.secondsToTicks(r.cooldown_seconds); return; }
    const age = s.tick - slap.start;
    if (slap.phase === 'windup') {
      brigitte.facing = slap.direction;
      if (age >= this.secondsToTicks(r.windup_seconds)) { slap.phase = 'lunge'; slap.start = s.tick; this.shout('brigitte', SHOUTS.slap, 0.8); }
      return;
    }
    if (slap.phase === 'lunge') {
      const ticks = this.secondsToTicks(r.lunge_seconds);
      brigitte.x = s.fall_death_height != null ? brigitte.x + slap.direction * r.lunge_units / ticks : Math.max(s.debate_bounds.min, Math.min(s.debate_bounds.max, brigitte.x + slap.direction * r.lunge_units / ticks));
      brigitte.moving = true;
      if (!slap.hit && Math.abs(player.x - brigitte.x) <= 0.95 && Math.sign(player.x - brigitte.x + slap.direction * 0.3) === slap.direction) {
        const result = hit(sim, brigitte, player, { kind: 'SLAP', strong: true, damage: r.damage, knockback: r.knockback, stun_seconds: r.stun_seconds, direction: slap.direction }, `slap:${slap.start}`);
        if (result) { slap.hit = true; this.emit('BossSlap', { x: player.x }); if (!airborne(player) && s.platforms.length) startPlatformFall(sim, player, null); }
      }
      if (s.tick - slap.start >= ticks) {
        slap.remaining--;
        if (slap.remaining > 0 && !slap.hit) { Object.assign(slap, { phase: 'windup', start: s.tick - this.secondsToTicks(r.windup_seconds * 0.55), direction: Math.sign(player.x - brigitte.x) || slap.direction }); return; }
        slap.phase = 'recovery'; slap.start = s.tick;
        slap.recovery_ticks = this.secondsToTicks(slap.hit ? r.cooldown_seconds : r.recovery_seconds);
      }
      return;
    }
    if (age >= slap.recovery_ticks) { b.slap = null; b.slap_ready_tick = s.tick + this.secondsToTicks(r.cooldown_seconds); }
  }

  // ——— Après chaque pas : dégâts, vagues, fin de phase ———

  afterStep(sim) {
    const s = this.state, b = s.boss, player = this.playerFighter;
    s.eliminated_faction = null;
    // Dash dans la ligne de CRS : on glisse entre les boucliers jusqu’à en être sorti (jamais coincé au milieu).
    if (player.dash_active && s.temporary_units.some(u => u.dash_through && !u.expired && Math.abs(u.x - player.x) < 0.75)) {
      player.dash_until_tick = Math.max(player.dash_until_tick, s.tick + 1);
      player.dash_invulnerable_until_tick = Math.max(player.dash_invulnerable_until_tick, s.tick + 1);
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
    else if (s.stage === 'palais' && macron.debate_hp <= 0) this.startScene('brigitte');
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
    if (b.wave >= waves - 1) { this.startScene('palais'); return; }
    macron.debate_hp = floor;
    b.wave++;
    // Onde de choc : le joueur dégringole des marches, Macron est intouchable un instant.
    const away = Math.sign(player.x - macron.x) || -1;
    player.combat.knockback_velocity = away * this.rules.shockwave_knockback;
    player.combat.stun_ticks = Math.max(player.combat.stun_ticks, this.secondsToTicks(0.6));
    player.combat.attack_id = null; player.dash_active = false;
    if (!airborne(player) && player.platform_id) startPlatformFall(sim, player, player.platform_id);
    macron.combat.invulnerable_until_tick = s.tick + this.secondsToTicks(this.rules.shockwave_invulnerable_seconds);
    b.shockwave_tick = s.tick;
    this.shout('macron', SHOUTS.shockwave, 1.8);
    this.emit('BossShockwave', { wave: b.wave });
    this.spawnCrsWave();
    this.resetGun(this.secondsToTicks(1.2));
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
    this.finish('LOST');
  }
  /** Fin : l’hélicoptère se pose sur la droite, Macron court y monter, puis s’envole. */
  startEscape() {
    const s = this.state, macron = this.find(BOSS_IDS.macron);
    s.boss.heli = { start: s.tick, x: 24.6 };
    s.projectiles = []; s.attacks = [];
    if (macron) Object.assign(macron, { boss_hidden: false, boss_fleeing: true, x: BOSS_DOOR_X.perron_haut, facing: 1, is_ko: false });
  }
  updateEscape() {
    const s = this.state, h = s.boss.heli, macron = this.find(BOSS_IDS.macron);
    if (!h || !macron) return;
    const t = (s.tick - h.start) / this.hz;
    // 0-2 s : descente ; 2-3,8 s : Macron court ; puis il est à bord.
    if (t >= 2 && !macron.boss_aboard) {
      macron.x = Math.min(h.x - 1.1, macron.x + 4.4 / this.hz); macron.moving = true; macron.facing = 1;
      if (macron.x >= h.x - 1.1) { macron.boss_aboard = true; macron.moving = false; this.emit('BossBoarded', {}); }
    }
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
