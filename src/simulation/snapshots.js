import { validateVehicles } from './vehicles.js';
import { validateRallies } from './rallies.js';
import { validateCampaignSnapshot } from './campaign-validation.js';
import { validAIDifficulty } from './ai-settings.js';
import { MIND_STANCES } from './ai-mind.js';
import { ALL_FACTIONS, FACTIONS, buildWorld, fingerprint, isMinorFaction } from './world.js';
import { createInfrastructure } from './economy.js';
import { buildingSettings, siteVariant, printsTracts } from './building-rules.js';
import { validateCombatSnapshot } from './combat-snapshots.js';
import { validateElectoralSnapshot } from './electoral-snapshots.js';
import { GamePhase } from './phases.js';
import { validateMatchSnapshot } from './match-snapshots.js';
import { populationByOrigin } from './territory.js';
import { spawnIntervalBoundsTicks } from './spawns.js';
import { CLOSURE_HOLD_SECONDS } from './closure-squads.js';
import { minorSlotEntry } from './minor-candidates.js';

/** Validate the entire snapshot before committing anything to the running simulation. */
export function validateSnapshot(next, simulation, nested = false) {
  const { config } = simulation;
  const fail = detail => { throw new Error(`État JSON incompatible : ${detail}.`); };
  const integer = (n, min = 0) => Number.isInteger(n) && n >= min;
  const finite = n => Number.isFinite(n) && n >= 0;
  if (!next || next.snapshot_version !== 14 || next.config_fingerprint !== fingerprint(config)) fail('ancienne sauvegarde incompatible avec la nouvelle carte et ses bâtiments fixes ; commencez une nouvelle partie');
  if (JSON.stringify(next.world) !== JSON.stringify(buildWorld(config))) fail('monde différent');
  if (!integer(next.tick) || !integer(next.seed, 1) || !integer(next.rng_state, 1) || next.rng_state > 0xffffffff) fail('horloge ou graine invalide');
  for (const field of ['next_npc_id', 'next_event_id', 'next_order_id', 'next_transaction_id', 'next_money_pickup_id', 'next_attack_id', 'next_projectile_id', 'next_power_id', 'next_temporary_id', 'next_hit_id', 'next_raid_id']) if (!integer(next[field], 1)) fail('compteur invalide');
  for (const field of ['candidates', 'npcs', 'events', 'buildings', 'building_slots', 'transactions', 'money_pickups', 'electorate', 'spawn_timers', 'attacks', 'projectiles', 'powers', 'temporary_units', 'hit_results']) if (!Array.isArray(next[field])) fail(`collection absente : ${field}`);
  if (next.candidates.length !== FACTIONS.length + (config.balance.minor_candidates.enabled === false ? 0 : config.layout.minor_candidates.length) || !Object.values(GamePhase).includes(next.phase) || typeof next.ai_enabled !== 'boolean') fail('phase ou contrôleurs invalides');
  // Les anciennes sauvegardes sans ces champs reprennent au niveau normal.
  if (next.ai_difficulty !== undefined && !validAIDifficulty(next.ai_difficulty)) fail('difficulté de l’IA invalide');
  if (!integer(next.days_remaining, config.prototype.time.minimum_days_remaining_for_milestone) || next.days_remaining > config.balance.time.starting_days_before_first_round) fail('jour invalide');
  validateCampaignSnapshot(next, config, fail);
  const infrastructure = createInfrastructure(next.world, config, { rng_state: next.seed });
  if (JSON.stringify(next.building_slots) !== JSON.stringify(infrastructure.slots) || next.buildings.length !== infrastructure.buildings.length) fail('emplacements différents');
  const ids = new Set();
  for (const entity of [...next.world.subzones, ...next.world.socialPoints, ...next.world.scenery, ...next.building_slots, ...next.buildings, ...next.candidates, ...next.npcs, ...next.money_pickups, ...next.temporary_units, ...next.attacks, ...next.projectiles, ...next.powers]) {
    if (typeof entity.id !== 'string' || ids.has(entity.id)) fail('ID absent ou dupliqué');
    ids.add(entity.id);
  }
  const candidateIds = new Set(ALL_FACTIONS.map(f => `candidate:${f}`));
  const actorIds = new Set([...candidateIds, ...next.npcs.filter(n => n.role === 'MILITANT').map(n => n.id)]);
  const validPosition = x => Number.isFinite(x) && x >= 0 && x < next.world.length;
  for (const pickup of next.money_pickups) if (!/^money:\d+$/.test(pickup.id) || Number(pickup.id.slice(6)) >= next.next_money_pickup_id
    || !validPosition(pickup.x) || !finite(pickup.height_ratio) || pickup.height_ratio > config.balance.money.starting_pickups.height_max_ratio
    || !integer(pickup.amount_cents, 1) || pickup.toss_origin_x !== undefined
      && (!validPosition(pickup.toss_origin_x) || !integer(pickup.toss_started_tick) || !integer(pickup.collect_after_tick, pickup.toss_started_tick + 1))) fail('billet au sol invalide');
  if (!FACTIONS.some(f => `candidate:${f}` === next.local_candidate_id)) fail('contrôle local inconnu');
  for (const candidate of next.candidates) {
    const objective = candidate.ai_objective;
    if (objective != null && (!next.world.subzones.some(z => z.id === objective.subzone_id)
      || !['SETUP', 'CONQUER', 'DEFEND', 'RECOVER', 'ATTACK', 'REGROUP'].includes(objective.purpose) || !integer(objective.expires_tick))) fail('objectif de l’IA invalide');
    const mind = candidate.ai_mind;
    if (mind != null && (!MIND_STANCES.includes(mind.stance) || mind.opponent_id !== null && !candidateIds.has(mind.opponent_id)
      || !integer(mind.since_tick) || !integer(mind.review_tick) || !integer(mind.hits))) fail('réflexion de l’IA invalide');
    if (!candidateIds.has(candidate.id) || candidate.id !== `candidate:${candidate.faction_id}` || candidate.role !== 'CANDIDAT') fail('candidat inconnu');
    if (!!candidate.minor !== isMinorFaction(candidate.faction_id) || candidate.minor && candidate.minor_subzone_id !== minorSlotEntry(config, candidate.faction_id)?.subzone_id) fail('candidat sans style invalide');
    if (!validPosition(candidate.x) || ![-1, 0, 1].includes(candidate.axis) || ![-1, 1].includes(candidate.facing) || typeof candidate.moving !== 'boolean'
      || typeof candidate.campaign_active !== 'boolean' || typeof candidate.interaction_active !== 'boolean') fail('candidat invalide');
    if (candidate.podium_site_id !== null && !next.buildings.some(b => b.id === candidate.podium_site_id && b.type === 'meeting')) fail('promontoire inconnu');
    for (const field of ['money', 'total_spent', 'total_earned', 'income_per_second', 'special_charge', 'electoral_damage_received', 'hits_received', 'refunds_received', 'resistance']) if (!finite(candidate[field])) fail('économie ou résistance du candidat invalide');
    if (candidate.total_spent > config.balance.money.campaign_spending_limit) fail('plafond de dépenses de campagne dépassé');
    if (!candidate.spending || ['BUILD', 'UPGRADE', 'PRINT'].some(k => !finite(candidate.spending[k]))) fail('dépenses invalides');
    if (candidate.purchase_latch_target_id !== null && !next.buildings.some(b => b.id === candidate.purchase_latch_target_id)) fail('interaction inconnue');
    const hold = candidate.purchase_hold;
    if (hold && (!next.buildings.some(b => b.id === hold.target_id) || !['CAPTURE', 'UPGRADE', 'PRINT', 'EQUIP', 'RAID', 'CLOSE', 'MEETING', 'POLL'].includes(hold.kind) || !finite(hold.cost)
      || !integer(hold.required_ticks, 1) || !integer(hold.elapsed_ticks) || hold.elapsed_ticks >= hold.required_ticks || typeof hold.key !== 'string')) fail('paiement invalide');
  }
  for (const actor of [...next.candidates, ...next.npcs]) {
    if (!Array.isArray(actor.persuasion_target_ids) || actor.persuasion_target_ids.length > config.balance.persuasion.max_simultaneous_targets_per_actor
      || actor.persuasion_target_ids.some(id => !next.npcs.some(n => n.id === id && n.role === 'NEUTRE' && n.persuasion?.actor_id === actor.id))) fail('conversation incohérente');
  }
  if (next.spawn_timers.length !== next.world.socialPoints.length) fail('timers absents');
  const timerPoints = new Set();
  for (const timer of next.spawn_timers) {
    const point = next.world.socialPoints.find(p => p.id === timer.social_point_id);
    const zone = next.world.subzones.find(z => z.id === timer.subzone_id);
    if (!point || !zone || point.subzone_id !== timer.subzone_id || timerPoints.has(point.id)) fail('point de spawn invalide');
    timerPoints.add(point.id);
    const bounds = spawnIntervalBoundsTicks(simulation, zone, point);
    if (!integer(timer.elapsed_ticks) || !integer(timer.interval_ticks, 1) || timer.elapsed_ticks >= timer.interval_ticks || !integer(timer.skipped_count)
      || timer.interval_ticks < bounds.min || timer.interval_ticks > bounds.max) fail('timer de spawn invalide');
  }
  const orderIds = new Set();
  const assigned = new Set();
  for (const building of next.buildings) {
    const expected = infrastructure.buildings.find(b => b.id === building.id);
    if (!expected) fail('bâtiment inconnu');
    const recruitment = building.guard_recruitment;
    if (recruitment && (!['melenchon', 'le_pen'].includes(recruitment.owner_id) || !Array.isArray(recruitment.slots)
      || new Set(recruitment.slots).size !== recruitment.slots.length || recruitment.slots.some(slot => ![0, 1, 2].includes(slot)))) fail('recrutement de garde invalide');
    for (const field of ['type', 'slot_id', 'x', 'subzone_id', 'biome_id', 'ownership_model', 'controls_zone', 'fixed_variant', 'label']) if (building[field] !== expected[field]) fail('bâtiment déplacé ou altéré');
    if (!Array.isArray(building.queue) || !integer(building.delivered_count) || !Number.isInteger(building.last_action_tick) || building.last_action_tick > next.tick) fail('état du bâtiment invalide');
    // Champ facultatif : une ancienne sauvegarde affiche directement le bon état du rideau.
    const shutter = building.shutter_transition;
    if (shutter != null && (!building.controls_zone || !integer(shutter.tick) || shutter.tick > next.tick
      || !finite(shutter.from) || shutter.from > 1)) fail('animation du rideau invalide');
    const settings = buildingSettings(config, building);
    if (!integer(building.level) || building.level > settings.max_level || !Number.isFinite(building.capture_progress) || !Number.isFinite(building.closure_progress)) fail('niveau ou progression invalide');
    if (building.ownership_model === 'neutral_service') {
      if (building.owner_id !== null || building.level !== 1 || building.state !== 'ACTIVE' || !building.active || !building.neutral) fail('service neutre invalide');
    } else if (building.state === 'NEUTRAL') {
      if (building.level !== 0 || building.owner_id !== null || building.active || !building.neutral) fail('site neutre invalide');
    } else if (building.state !== 'ACTIVE' || !ALL_FACTIONS.includes(building.owner_id) || building.level < 1 || !building.active || building.neutral) fail('propriété invalide');
    if (!integer(building.raid_ready_tick) || !integer(building.closure_ready_tick)) fail('délai de bâtiment invalide');
    if (['permanence', 'financement'].includes(building.type)) {
      if (!integer(building.stored_money_cents) || !integer(building.last_collection_cents)
        || building.last_collection_tick !== null && (!integer(building.last_collection_tick) || building.last_collection_tick > next.tick)
        || building.owner_id === null && building.stored_money_cents !== 0) fail('cagnotte de financement invalide');
    }
    if (building.type === 'faction' && building.variant !== (building.owner_id ? siteVariant(building, building.owner_id) : null)) fail('bâtiment factionnel invalide');
    if (!printsTracts(building) && building.queue.length) fail('file sur site incompatible');
    let unfinishedFound = false;
    for (const order of building.queue) {
      if (!/^order:\d+$/.test(order.id) || Number(order.id.slice(6)) >= next.next_order_id || orderIds.has(order.id) || order.service_id !== building.id) fail('ordre de production invalide');
      orderIds.add(order.id);
      const duration = simulation.secondsToTicks(config.balance.buildings.imprimerie.equipment_seconds_by_level[0]);
      if (!FACTIONS.includes(order.faction_id) || !finite(order.cost) || !integer(order.purchased_tick) || order.purchased_tick > next.tick || !integer(order.production_elapsed_ticks)) fail('commande d’impression invalide');
      if (order.state === 'READY') { if (order.production_elapsed_ticks !== duration || unfinishedFound) fail('production incohérente'); }
      else if (order.state === 'PRINTING') {
        if (unfinishedFound || order.production_elapsed_ticks < 1 || order.production_elapsed_ticks >= duration) fail('production simultanée invalide');
        unfinishedFound = true;
      } else if (order.state === 'QUEUED') { if (order.production_elapsed_ticks !== 0) fail('file invalide'); unfinishedFound = true; }
      else fail('état de production inconnu');
      if (order.assigned_npc_id !== null) {
        const npc = next.npcs.find(n => n.id === order.assigned_npc_id);
        if (!npc || npc.role !== 'SYMPATHISANT' || npc.faction_id !== order.faction_id || npc.task?.order_id !== order.id || assigned.has(npc.id)) fail('affectation incohérente');
        assigned.add(npc.id);
      }
    }
  }
  // Champ facultatif : CRS envoyés par un cabinet administratif (anciennes sauvegardes : aucun).
  if (next.closure_squads !== undefined) {
    if (!Array.isArray(next.closure_squads)) fail('escouades de CRS invalides');
    const targets = new Set();
    for (const squad of next.closure_squads) {
      const cabinet = next.buildings.find(b => b.id === squad?.cabinet_id);
      if (!squad || typeof squad !== 'object' || typeof squad.id !== 'string' || !next.buildings.some(b => b.id === squad.target_id) || !cabinet
        || !ALL_FACTIONS.includes(squad.faction_id) || squad.target_faction_id !== null && !ALL_FACTIONS.includes(squad.target_faction_id)
        || !finite(squad.cost) || !integer(squad.started_tick) || squad.started_tick > next.tick || !integer(squad.close_tick) || squad.close_tick < squad.started_tick
        || typeof squad.closed !== 'boolean' || (squad.closed ? !integer(squad.leave_tick) || squad.leave_tick > next.tick + simulation.secondsToTicks(CLOSURE_HOLD_SECONDS) : squad.leave_tick !== null)
        || !squad.closed && targets.has(squad.target_id)) fail('escouade de CRS invalide');
      if (!squad.closed) targets.add(squad.target_id);
    }
  }
  for (const zone of next.world.subzones) if (populationByOrigin(next, zone.id) > zone.max_npcs_by_origin) fail(`population d’origine supérieure au plafond de ${zone.id}`);
  if (next.npcs.length > config.layout.total_electors || next.phase !== GamePhase.CAMPAIGN && next.npcs.length !== config.layout.total_electors) fail('population électorale différente de 200');
  for (const npc of next.npcs) {
    if (!/^npc:\d+$/.test(npc.id) || Number(npc.id.slice(4)) >= next.next_npc_id) fail('compteur PNJ invalide');
    const origin = next.world.socialPoints.find(p => p.id === npc.origin_social_point_id);
    if (!origin || origin.biome_id !== npc.origin_biome_id || origin.subzone_id !== npc.origin_subzone_id) fail('origine PNJ invalide');
    const homeZone = next.world.subzones.find(z => z.id === npc.origin_subzone_id);
    if (npc.home_x !== undefined && !(Number.isFinite(npc.home_x) && npc.home_x >= homeZone.start && npc.home_x <= homeZone.end)) fail('place PNJ invalide');
    if (!validPosition(npc.x) || !validPosition(npc.roam_target_x) || ![-1, 1].includes(npc.facing) || !integer(npc.roam_wait_ticks) || typeof npc.moving !== 'boolean') fail('déplacement PNJ invalide');
    if (!['NEUTRE', 'SYMPATHISANT', 'MILITANT', 'SERVICE_D_ORDRE', 'DEMOBILISE'].includes(npc.role)) fail('rôle PNJ inconnu');
    if (['SYMPATHISANT', 'MILITANT', 'SERVICE_D_ORDRE'].includes(npc.role) ? !ALL_FACTIONS.includes(npc.faction_id) : npc.faction_id !== null) fail('faction PNJ invalide');
    if (npc.role === 'SERVICE_D_ORDRE' && (!config.layout.biomes.some(b => b.id === npc.guard_biome_id) || !validPosition(npc.guard_anchor_x))) fail('Service d’ordre invalide');
    if (npc.so_assignment && (!['h', 'f'].includes(npc.so_assignment.gender) || ![0, 1, 2].includes(npc.so_assignment.style))) fail('tenue de service d’ordre invalide');
    if (!finite(npc.hidden_durability) || !Number.isInteger(npc.converted_tick) || npc.converted_tick > next.tick || !Number.isInteger(npc.promoted_tick) || npc.promoted_tick > next.tick) fail('état PNJ invalide');
    if (!integer(npc.donation_cents) || (npc.role === 'SYMPATHISANT'
      ? !integer(npc.next_donation_tick) || npc.donation_cents > Math.round(config.balance.money.donation.base_eur * config.balance.money.donation.biome_multipliers[npc.origin_biome_id] * 100)
      : npc.next_donation_tick !== null || npc.donation_cents !== 0)) fail('don de sympathisant invalide');
    if (npc.handoff_until_tick !== undefined && !Number.isInteger(npc.handoff_until_tick)) fail('remise de don invalide');
    if (npc.meeting_target_id !== null && !next.buildings.some(b => b.id === npc.meeting_target_id && b.type === 'meeting' && b.meeting_candidate_id)) fail('ralliement de PNJ invalide');
    const p = npc.persuasion;
    if (p && (npc.role !== 'NEUTRE' || !actorIds.has(p.actor_id) || !integer(p.elapsed_ticks) || !integer(p.required_ticks, 1) || p.required_ticks <= p.elapsed_ticks)) fail('persuasion invalide');
    const task = npc.task;
    if (!task) continue;
    if (!validPosition(task.destination_x) || !next.world.subzones.some(z => z.id === task.destination_subzone_id)) fail('destination invalide');
    if (task.kind === 'COLLECT_TRACT') {
      if (npc.role !== 'SYMPATHISANT' || !assigned.has(npc.id) || !orderIds.has(task.order_id) || task.target_id !== task.service_id
        || !next.buildings.some(b => b.id === task.service_id && b.queue.some(o => o.id === task.order_id && o.assigned_npc_id === npc.id))
        || !['TRAVEL', 'WAIT_PRINT', 'PICKUP'].includes(task.phase) || !integer(task.elapsed_ticks)) fail('tâche de collecte invalide');
    } else if (task.kind === 'EXPAND') {
      if (npc.role !== 'MILITANT' || !integer(task.next_decision_tick) || !['TRAVEL', 'WAIT', 'RECRUIT'].includes(task.phase)
        || (task.target_id !== null && !next.npcs.some(n => n.id === task.target_id))) fail('tâche de Militant invalide');
    } else if (['DELIVER_DONATION', 'RETURN_DONATION'].includes(task.kind)) {
      if (npc.role !== 'SYMPATHISANT' || !['TRAVEL'].includes(task.phase)
        || task.kind === 'DELIVER_DONATION' && (!npc.donation_cents || !next.buildings.some(b => b.id === task.service_id && b.type === 'permanence'))
        || task.kind === 'RETURN_DONATION' && npc.donation_cents) fail('trajet de don invalide');
    } else if (['JOIN_RAID', 'JOIN_GUARD'].includes(task.kind)) {
      if (!(task.kind === 'JOIN_RAID' ? npc.role === 'SYMPATHISANT' : ['SYMPATHISANT', 'MILITANT'].includes(npc.role))
        || task.kind === 'JOIN_RAID' && (!/^raid:\d+$/.test(task.raid_id) || Number(task.raid_id.slice(5)) >= next.next_raid_id || ![-1, 1].includes(task.direction))
        || task.kind === 'JOIN_GUARD' && (!['h', 'f'].includes(task.gender) || ![0, 1, 2].includes(task.style))
        || task.target_id !== task.service_id || !next.buildings.some(b => b.id === task.service_id && b.type === 'faction')
        || !['TRAVEL', 'INSIDE'].includes(task.phase) || !integer(task.elapsed_ticks)) fail('recrue de raid invalide');
    } else if (task.kind === 'GUARD') {
      if (npc.role !== 'SERVICE_D_ORDRE' || !['GATHER', 'DEFEND', 'RAID', 'PRESSURE', 'POST', 'RETURN'].includes(task.phase)) fail('garde invalide');
      if (task.alert_until_tick !== undefined && !integer(task.alert_until_tick)) fail('alerte de garde invalide');
      if (task.formation_index !== undefined && !integer(task.formation_index)) fail('place de garde invalide');
      if (task.combat_side != null && ![-1, 1].includes(task.combat_side)) fail('approche de garde invalide');
      if (task.site_id != null && (!npc.raid || typeof task.site_id !== 'string')) fail('bâtiment de raid invalide');
    } else fail('tâche inconnue');
  }
  if (next.electorate.length !== next.world.subzones.length) fail('électorat incomplet');
  next.electorate.forEach((record, index) => {
    if (record.subzone_id !== next.world.subzones[index].id || !record.support
      || [...ALL_FACTIONS, 'neutral', 'pending'].some(key => !integer(record.support[key]))) fail('électorat invalide');
  });
  validateVehicles(next, fail, config);
  validateRallies(next, fail);
  validateCombatSnapshot(next, simulation, fail);
  validateElectoralSnapshot(next, config, fail);
  validateMatchSnapshot(next, simulation, fail, validateSnapshot, nested);
  return next;
}
