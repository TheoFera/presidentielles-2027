import test from 'node:test';
import assert from 'node:assert/strict';
import { campaignConfig } from '../scripts/validate-campaign.mjs';
import { GameSimulation } from '../src/simulation/game-simulation.js';
import { DebateSimulation } from '../src/simulation/debate-simulation.js';
import { CAMPAIGN_STYLES, CampaignStyleSystem } from '../src/simulation/campaign-styles.js';
import { attackInput, beginCombatTick, requestAttack, activateUltimate, updateCombat, ultimateBlockedReason } from '../src/simulation/combat.js';
import { hit, combatState } from '../src/simulation/combat-state.js';
import { requestDash, successfulNormalHit } from '../src/simulation/mobile-combat.js';
import { withEuropeUltimate } from './reserve-ultimates.js';

function setup(faction = 'melenchon', index = 0) {
  const sim = new GameSimulation((() => { const config = campaignConfig(); config.balance.minor_candidates.enabled = false; return config; })(), 42);
  sim.state.npcs = []; sim.state.ai_enabled = false;
  // Les essais de combat commencent avec des candidats encore en lice.
  for (const fighter of sim.state.candidates) sim.state.actualGameState.national_support[fighter.faction_id] = 1;
  const c = sim.state.candidates.find(c => c.faction_id === faction);
  CampaignStyleSystem.select(sim, c, CAMPAIGN_STYLES[faction][index].id, true);
  sim.state.candidates.forEach((a, i) => { a.x = 100 + i * 100; a.axis = 0; a.money = 0; });
  return { sim, c, enemy: sim.state.candidates.find(a => a !== c) };
}
function ticks(sim, n, attacks = false) { for (let i = 0; i < n; i++) { sim.state.tick++; beginCombatTick(sim); if (attacks) updateCombat(sim); } }
for (const faction of Object.keys(CAMPAIGN_STYLES)) {
  test(`${faction} : 3 esquives, distance et recharge séquentielle exacte`, () => {
    const { sim, c } = setup(faction), start = c.x;
    assert.equal(c.dash_charges, 3);
    for (const direction of [-1, 1, -1]) { requestDash(sim, c, direction); assert.equal(c.dash_active, true); ticks(sim, 9); }
    assert.ok(Math.abs(c.x - start + sim.config.balance.dash.distance) < 1e-9); assert.equal(c.dash_charges, 0);
    requestDash(sim, c, 1); assert.equal(c.dash_active, false);
    ticks(sim, 92); assert.equal(c.dash_charges, 0); ticks(sim, 1); assert.equal(c.dash_charges, 1);
    ticks(sim, 120); assert.equal(c.dash_charges, 2); ticks(sim, 120); assert.equal(c.dash_charges, 3);
  });
  test(`${faction} : invulnérabilité 4 ticks, puis dégâts pendant la fin du dash`, () => {
    const { sim, c, enemy } = setup(faction); requestDash(sim, c, 1);
    for (let i = 1; i <= 4; i++) { ticks(sim, 1); assert.equal(hit(sim, enemy, c, { damage: 10, knockback: 4 }, `test:${i}`), null); }
    assert.equal(c.resistance, sim.config.balance.candidate_combat.resistance_max); assert.equal(c.combat.stun_ticks, 0);
    ticks(sim, 1); assert.ok(hit(sim, enemy, c, { damage: 10, knockback: 4 }, 'test:5')); assert.equal(Math.abs(c.combat.knockback_velocity), 4);
  });
}
test('Restrictions : KO, stun, attaque, Meeting, sélection et débat interdit', () => {
  for (const reason of ['ko','stun','attack','meeting','style','debate']) {
    const { sim, c } = setup();
    if (reason === 'ko') c.is_ko = true;
    if (reason === 'stun') c.combat.stun_ticks = 5;
    if (reason === 'attack') c.combat.attack_id = 'test';
    if (reason === 'meeting') c.crisis_meeting_id = 'test';
    if (reason === 'hold') c.purchase_hold = {};
    if (reason === 'style') sim.state.campaign_style_selection = {};
    if (reason === 'debate') { sim.state.debate_bounds = {}; sim.config.balance.dash.allowed_in_debate = false; }
    requestDash(sim, c, 1); assert.equal(c.dash_charges, 3, reason);
  }
});
test('Dash prioritaire sur un achat en cours, sans charge : son à vide', () => {
  const { sim, c } = setup(); c.purchase_hold = {};
  requestDash(sim, c, 1); assert.equal(c.dash_active, true); assert.equal(c.purchase_hold, null);
  const empty = setup(); const events = []; empty.sim.emit = (type, data) => events.push(type); empty.c.dash_charges = 0;
  requestDash(empty.sim, empty.c, 1); assert.deepEqual(events, ['DashUnavailable']);
});
test('Dash demandé trop tôt : gardé en mémoire un court instant', () => {
  const { sim, c } = setup(); c.combat.stun_ticks = 2;
  requestDash(sim, c, -1); assert.equal(c.dash_active, false);
  ticks(sim, 3); assert.equal(c.dash_active, true); assert.equal(c.dash_direction, -1); assert.equal(c.dash_charges, 2);
  const late = setup(); late.c.combat.stun_ticks = 30;
  requestDash(late.sim, late.c, 1); ticks(late.sim, 31); assert.equal(late.c.dash_active, false); assert.equal(late.c.dash_charges, 3);
});
test('Décharge linéaire : 100 ou 60 %, stable 10 s, zéro à 15 s ; nouveau hit interrompt', () => {
  for (const value of [10, 6]) {
    const { sim, c, enemy } = setup(); sim.applyCommand({ type:'DebugSetUltimateCharge', candidateId:c.id, value });
    ticks(sim, 300); assert.equal(c.special_charge, value);
    ticks(sim, 60); assert.ok(Math.abs(c.special_charge - value * .6) < 1e-10);
    const restored = setup().sim; restored.importSnapshot(sim.exportSnapshot()); ticks(restored, 90); ticks(sim, 90);
    assert.deepEqual(restored.state, sim.state); assert.equal(c.special_charge, 0);
    sim.applyCommand({ type:'DebugFillSpecial', candidateId:c.id }); ticks(sim, 360);
    successfulNormalHit(sim, c, enemy, { step:1 }); assert.equal(c.special_charge, 7);
    ticks(sim, 300); assert.equal(c.special_charge, 7); ticks(sim, 150); assert.equal(c.special_charge, 0);
  }
});
test('Combo : 1, 2, finisher fort puis retour au premier coup', () => {
  const { sim, c, enemy } = setup(); const knockbacks = [];
  for (let i = 1; i <= 3; i++) {
    c.combat.attack_id = null; c.combat.hitstop_ticks = 0; c.combat.stun_ticks = 0;
    enemy.x = c.x + 1; enemy.combat = combatState();
    requestAttack(sim, c); ticks(sim, 1, true);
    const attack = sim.state.attacks.find(a => a.owner_id === c.id); assert.equal(attack.step, i); knockbacks.push(attack.knockback);
    ticks(sim, 17, true);
  }
  assert.ok(knockbacks[2] > knockbacks[1] * 2); assert.equal(c.special_charge, 4);
  ticks(sim, sim.secondsToTicks(sim.config.balance.candidate_combat.combo_reset_seconds) + 2, true);
  requestAttack(sim, c); ticks(sim, 1, true); assert.equal(c.combat.combo_step, 1);
});
test('Ultis : la vague fait tomber ; en débat d’événement, les dégâts fixes suivent le barème', () => {
  const { sim, c, enemy } = setup('le_pen');
  hit(sim, c, enemy, { kind: 'WAVE', damage: 18, knockback: 8, ranged: true, strong: true }, 'test:vague');
  assert.notEqual(enemy.combat.knockdown_tick ?? null, null);
  const d = setup('philippe'); d.sim.state.debate_bounds = { min: 0, max: 28 }; d.enemy.debate_hp = 20;
  hit(d.sim, d.c, d.enemy, { kind: 'EUROPE_DASH', exact_damage: true, ranged: true, damage: 15, knockback: 0 }, 'test:dash');
  const k = d.sim.config.balance;
  assert.ok(Math.abs(d.enemy.debate_hp - (20 - 15 * k.first_round_debate.damage.light_1 / k.candidate_combat.light_hit_hidden_damage)) < 1e-9);
});
test('Bardella : charge pleine sans activation = KO ; armé 30 s = relève ; changement annule', () => {
  const a = setup('le_pen',2); a.c.special_charge = 10;
  hit(a.sim,a.enemy,a.c,{damage:999,knockback:0},'test:ko'); assert.equal(a.c.is_ko,true); assert.equal(a.c.bardella_form,false);
  const b = setup('le_pen',2); b.c.special_charge = 10; activateUltimate(b.sim,b.c); ticks(b.sim,900,true);
  assert.equal(b.c.bardella_guardian_armed,true); assert.equal(b.c.special_charge,0);
  hit(b.sim,b.enemy,b.c,{damage:999,knockback:0},'test:ko'); assert.equal(b.c.bardella_form,true); assert.equal(b.c.is_ko,false);
  // Relève à moitié de vie, puis un court instant intouchable.
  assert.equal(b.c.resistance,50); assert.equal(hit(b.sim,b.enemy,b.c,{damage:10,knockback:0},'test:relève'),null);
  const c = setup('le_pen',2); c.c.special_charge = 10; activateUltimate(c.sim,c.c);
  CampaignStyleSystem.select(c.sim,c.c,CAMPAIGN_STYLES.le_pen[0].id,true); assert.equal(c.c.bardella_guardian_armed,false);
});
for (const [faction, styles] of Object.entries(CAMPAIGN_STYLES)) for (let i=0;i<styles.length;i++) {
  test(`${styles[i].ultimate.name} : commande R prioritaire pendant un coup, refus pendant le stun`, () => {
    const { sim, c } = setup(faction, i); c.special_charge = 10;
    requestAttack(sim, c); ticks(sim, 1, true);
    c.combat.stun_ticks = 2;
    assert.match(ultimateBlockedReason(sim, c), /étourdi/);
    sim.applyCommand({ type: 'ActivateUltimate', candidateId: c.id });
    assert.equal(c.special_charge, 10);
    c.combat.stun_ticks = 0;
    assert.ok(c.combat.attack_id);
    assert.equal(ultimateBlockedReason(sim, c), null);
    sim.applyCommand({ type: 'ActivateUltimate', candidateId: c.id });
    assert.equal(c.special_charge, 0);
    if (styles[i].ultimate.kind === 'BARDELLA') assert.equal(c.bardella_guardian_armed, true);
    else assert.ok(sim.state.powers.some(p => p.kind === styles[i].ultimate.kind));
  });
  test(`${styles[i].ultimate.name} : aucune activation sur attaque, commande manuelle en débat`, () => {
    const { sim, c } = setup(faction,i); c.special_charge=10;
    requestAttack(sim,c); ticks(sim,30,true); assert.equal(c.special_charge,10); assert.equal(sim.state.powers.length,0); assert.equal(c.bardella_guardian_armed,false);
    const debate = new DebateSimulation(sim.config,DebateSimulation.create(sim.config,sim.state)); const actor = debate.state.candidates.find(a=>a.id===c.id);
    debate.applyCommand({type:'ActivateUltimate',candidateId:c.id}); assert.equal(actor.special_charge,0);
    assert.equal(actor.bardella_guardian_armed,styles[i].ultimate.kind==='BARDELLA');
  });
}
test('Sauvegarde de dash et validation atomique des champs', () => {
  const { sim, c } = setup(); requestDash(sim,c,-1); ticks(sim,2);
  const restored = setup().sim; restored.importSnapshot(sim.exportSnapshot()); ticks(sim,140); ticks(restored,140); assert.deepEqual(restored.state,sim.state);
  const invalid=sim.getState(); invalid.candidates[0].dash_charges=99; const before=sim.exportSnapshot(); assert.throws(()=>sim.importSnapshot(invalid)); assert.equal(sim.exportSnapshot(),before);
});

test('Cibles valides : unités adverses, invocation configurable ; alliés et décor exclus', () => {
  for (const [role, temporary, allied, enabled, expected] of [
    ['SYMPATHISANT',false,false,true,1], ['MILITANT',false,false,true,1], ['SERVICE_D_ORDRE',false,false,true,1],
    ['ZEMMOUR',true,false,true,1], ['ZEMMOUR',true,false,false,0], ['HOLOGRAMME',true,true,true,0], ['SYMPATHISANT',false,true,true,0],
  ]) {
    const {sim,c}=setup(); sim.config.balance.special_charge.enemy_summons_charge=enabled;
    const target={id:'test:unit',role,faction_id:allied?c.faction_id:'le_pen',temporary,expired:false,x:c.x+1,facing:-1,hidden_durability:100,combat:combatState(),expires_tick:99999,ready_tick:99999,owner_id:c.id};
    (temporary?sim.state.temporary_units:sim.state.npcs).push(target);
    requestAttack(sim,c);ticks(sim,15,true);assert.equal(c.special_charge,expected,role);
  }
});
test('Dash : limites du débat conservées et recharge suspendue en debug', () => {
  const {sim,c}=setup(); const debate=new DebateSimulation(sim.config,DebateSimulation.create(sim.config,sim.state));
  const actor=debate.state.candidates.find(a=>a.id===c.id);actor.x=debate.state.debate_bounds.max-.2;
  debate.applyCommand({type:'Dash',candidateId:c.id,direction:1});for(let i=0;i<9;i++)debate.step();
  assert.equal(actor.x,debate.state.debate_bounds.max);
  debate.applyCommand({type:'DebugDisableDashRecharge',candidateId:c.id,disabled:true});for(let i=0;i<140;i++)debate.step();assert.equal(actor.dash_charges,2);
  debate.applyCommand({type:'DebugDisableDashRecharge',candidateId:c.id,disabled:false});for(let i=0;i<120;i++)debate.step();assert.equal(actor.dash_charges,3);
});
test('Zone de feu : aucune application pendant les frames, brûlure possible ensuite', async () => {
  const {updateStyleEffects}=await import('../src/simulation/style-ultimates.js');
  const {sim,c,enemy}=setup(); sim.state.powers.push({id:'test:fire',owner_id:enemy.id,expires_tick:1000,fire_zone:{x:c.x,expires_tick:1000},burns:{}});
  requestDash(sim,c,1);
  for(let i=0;i<4;i++){ticks(sim,1);sim.state.powers[0].fire_zone.x=c.x;updateStyleEffects(sim);assert.equal(sim.state.powers[0].burns[c.id],undefined);}
  ticks(sim,1);sim.state.powers[0].fire_zone.x=c.x;updateStyleEffects(sim);assert.ok(sim.state.powers[0].burns[c.id]);assert.ok(c.resistance<sim.config.balance.candidate_combat.resistance_max);assert.equal(enemy.special_charge,0);
});
test('Traverser Super Européiste ne déclenche aucune riposte', () => withEuropeUltimate(() => {
  const {sim,c,enemy}=setup('philippe',2);c.special_charge=10;activateUltimate(sim,c);ticks(sim,30,true);
  enemy.x=c.x-1;requestDash(sim,enemy,1);const hp=enemy.resistance;ticks(sim,9,true);assert.equal(enemy.resistance,hp);
}));
test('Dash Super Européiste : illimité, traverser repousse et inflige 15', () => withEuropeUltimate(() => {
  const {sim,c,enemy}=setup('philippe',2);c.special_charge=10;activateUltimate(sim,c);ticks(sim,30,true);
  enemy.x=c.x+1;const hp=enemy.resistance,charges=c.dash_charges;
  requestDash(sim,c,1);ticks(sim,9,true);
  assert.equal(enemy.resistance,hp-15);assert.ok(enemy.combat.knockback_velocity<0||enemy.x<c.x);assert.equal(c.dash_charges,charges);
  c.dash_charges=0;requestDash(sim,c,1);assert.equal(c.dash_active,true);
}));

test('Bulles des militants : dégâts réels, aucun recul ajouté ni retournement du recul existant', async () => {
  const { updateMilitantCombat } = await import('../src/simulation/combat.js');
  const { sim, c } = setup();
  const militant = sim.spawn(sim.state.world.subzones[0], c.x - 2);
  Object.assign(militant, {role:'MILITANT',faction_id:'le_pen',hidden_durability:100,facing:1});
  const x=c.x, hp=c.resistance;
  updateMilitantCombat(sim,militant); ticks(sim,30,true);
  assert.ok(c.resistance<hp);assert.equal(c.x,x);assert.equal(c.combat.knockback_velocity,0);
  c.combat.knockback_velocity=-3;
  hit(sim,militant,c,{kind:'VERBAL',ranged:true,damage:1,knockback:sim.config.balance.physical_units.militant.verbal_knockback},'test:verbal');
  assert.equal(c.combat.knockback_velocity,-3);
});

test('Bords rouges : dégâts cumulés, impact local, récupération et faible résistance', async () => {
  const { damageFeedbackState } = await import('../src/presentation/effets/damage-feedback.js');
  const {sim,c,enemy}=setup(); const feedback=()=>damageFeedbackState(sim.state,c,sim.config);
  assert.equal(feedback().opacity,0);
  c.resistance=80;const light=feedback().opacity;c.resistance=35;const heavy=feedback().opacity;assert.ok(heavy>light);
  hit(sim,enemy,c,{damage:8,knockback:0},'test:incoming');const impact=feedback();assert.ok(impact.impact>0);
  ticks(sim,30);assert.equal(feedback().impact,0);assert.ok(feedback().opacity<impact.opacity);
  c.resistance=100;assert.equal(feedback().opacity,0);
  hit(sim,c,enemy,{damage:8,knockback:0},'test:outgoing');assert.equal(feedback().opacity,0);
  c.resistance=10;const reducedA=damageFeedbackState(sim.state,c,sim.config,1,true);ticks(sim,9);
  assert.deepEqual(damageFeedbackState(sim.state,c,sim.config,1,true),reducedA);
  assert.ok(damageFeedbackState(sim.state,c,sim.config).opacity>=reducedA.opacity);
});

test('Bords rouges en débat : utilisent les points de débat, pas la résistance de campagne', async () => {
  const {damageFeedbackState}=await import('../src/presentation/effets/damage-feedback.js');const {sim,c}=setup();
  const debate=DebateSimulation.create(sim.config,sim.state);const fighter=debate.candidates.find(a=>a.id===c.id);
  fighter.resistance=0;assert.equal(damageFeedbackState(debate,fighter,sim.config).opacity,0);
  fighter.debate_hp=fighter.debate_initial_hp*.5;assert.ok(damageFeedbackState(debate,fighter,sim.config).opacity>0);
});

test('Hologrammes : copies intouchables qui imitent Mélenchon (position, saut, coups)', () => {
  const { sim, c, enemy } = setup('melenchon', 0); c.special_charge = 10; activateUltimate(sim, c); ticks(sim, 40, true);
  const holograms = sim.state.temporary_units.filter(u => u.role === 'HOLOGRAMME');
  const s = sim.config.balance.specials.melenchon_holograms;
  assert.deepEqual(holograms.map(h => h.follow_offset).sort((a, b) => a - b), [-(s.spawn_distance + s.spawn_spacing), -s.spawn_distance, s.spawn_distance, s.spawn_distance + s.spawn_spacing]);
  // Ils suivent Mélenchon avec un léger retard : d’abord les plus proches, puis les plus éloignés.
  const delay = h => Math.round(s.echo_delay_seconds * sim.hz) * (Math.abs(h.follow_offset) > s.spawn_distance ? 2 : 1);
  const near = holograms.filter(h => delay(h) === 3), far = holograms.filter(h => delay(h) === 6);
  assert.equal(near.length, 2); assert.equal(far.length, 2);
  const followed = h => Math.abs(h.x - c.x - h.follow_offset) < 1e-9 && h.facing === -1;
  c.x += 3; c.facing = -1; ticks(sim, 4, true);
  assert.ok(near.every(followed)); assert.ok(!far.some(followed));
  ticks(sim, 3, true); assert.ok(holograms.every(followed));
  // Un adversaire ne peut ni les viser ni les toucher : ils n’ont pas de points de vie.
  assert.equal(hit(sim, enemy, holograms[0], { damage: 99, knockback: 4 }, 'test:holo'), null);
  assert.equal(holograms[0].expired, false);
  // Ils sautent comme lui, en différé.
  attackInput(sim, c, 'Jump'); ticks(sim, 8, true);
  for (const h of holograms) assert.equal(h.combat.jump_tick, c.combat.jump_tick + delay(h));
  ticks(sim, 80, true);
  // Ils rejouent le même coup, avec les mêmes dégâts, en différé.
  requestAttack(sim, c); ticks(sim, 7, true);
  const source = sim.state.attacks.find(a => a.id === c.combat.attack_id);
  for (const h of holograms) {
    const copy = sim.state.attacks.find(a => a.id === h.combat.attack_id);
    assert.equal(copy.mirror_kind, source.kind); assert.equal(copy.step, source.step); assert.equal(copy.damage, source.damage);
    assert.equal(copy.elapsed_ticks, source.elapsed_ticks - delay(h));
  }
  const restored = setup('melenchon', 0).sim; restored.importSnapshot(sim.exportSnapshot());
  ticks(sim, 20, true); ticks(restored, 20, true); assert.deepEqual(restored.state, sim.state);
});

test('Hologrammes : un dash vers la gauche est dessiné vers la gauche, en différé', async () => {
  const { melenchonExtraPose } = await import('../src/presentation/personnages/melenchon-extra-poses.js');
  const { sim, c } = setup('melenchon', 0); c.special_charge = 10; activateUltimate(sim, c); ticks(sim, 40, true);
  const holograms = sim.state.temporary_units.filter(u => u.role === 'HOLOGRAMME');
  requestDash(sim, c, -1); ticks(sim, 6, true);
  for (const h of holograms.filter(h => h.dash_active)) {
    const pose = melenchonExtraPose(h, sim.state, sim.config, true);
    assert.equal(pose.name, 'dash'); assert.equal(pose.direction, -1);
    assert.equal(h.dash_until_tick, c.dash_until_tick + h.mirror_delay_ticks);
  }
  assert.ok(holograms.some(h => h.dash_active));
});
