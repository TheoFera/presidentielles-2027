import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {campaignConfig} from '../scripts/validate-campaign.mjs';
import {GameSimulation} from '../src/simulation/game-simulation.js';
import {activateUltimate,beginCombatTick,updateCombat,cancelCurrentAttack} from '../src/simulation/combat.js';
import {tryBardellisation,surgeMotionPlan} from '../src/simulation/style-ultimates.js';
import {withEuropeUltimate,withWallUltimate} from './reserve-ultimates.js';
import {ultimateAtlases} from '../src/presentation/effets/ultimate-sprite-data.js';
import {waveEffectAtlas} from '../src/presentation/effets/wave-sprites.js';
import {ultimateGuardAtlases} from '../src/presentation/effets/ultimate-guard-sprites.js';
import {ultimateCharacterPose,scarfPose,drawUltimateCharacter,drawUltimateProjectile,drawUltimateEffect,molotovArcHeight,SURGE_HEIGHT_RATIO,crsVariant} from '../src/presentation/effets/ultimate-sprites.js';
import {drawStyleEffects} from '../src/presentation/effets/style-effects.js';
import {visualManifest} from '../src/presentation/rendu/visual-manifest.js';
import {usesCandidateCombat,drawCandidateCombat,MELENCHON_HEIGHT_STRETCH} from '../src/presentation/personnages/melenchon-combat.js';
import {candidateExtraPose} from '../src/presentation/personnages/candidate-extra-poses.js';
import {skinAnimationFor} from '../src/presentation/personnages/skin-animation-atlases.js';
import {scarfBody,scarfHand} from '../src/presentation/effets/scarf-character.js';
import {ScarfTransitionTracker,scarfTransitionTicks,scarfTransitionAtlas} from '../src/presentation/effets/scarf-transition.js';
import {combatDelta} from '../src/simulation/combat-geometry.js';

const config=campaignConfig();
function recordingRenderer(){
  const calls=[];
  const ctx=new Proxy({}, {get:(_,key)=>(...args)=>calls.push([key,...args]),set:()=>true});
  return {ctx,calls,config,metrics:{groundY:300,characterHeight:100,pixelsPerUnit:40},p:{npc_height_multiplier:.8},screenX:x=>x*40,assets:{get:id=>({id}),load:async()=>null}};
}
const make=()=>new GameSimulation(config,42);

test('Écharpe : retrait et remise durent exactement le geste SPECIAL commun, sans modifier le jeu',()=>{
  const sim=make(),state=sim.state,c=state.candidates.find(c=>c.faction_id==='philippe');
  c.current_campaign_style='philippe_notable';c.special_charge=config.balance.special_charge.required_points;
  activateUltimate(sim,c);
  const attack=state.attacks.find(a=>a.id===c.combat.attack_id);
  const duration=attack.windup_ticks+attack.active_ticks+attack.recovery_ticks;
  assert.equal(scarfTransitionTicks(config),duration);assert.equal(duration,14);
  const tracker=new ScarfTransitionTracker(),start=state.tick,end=c.ultimate_effect.expires_tick;
  const frames=[];
  for(let i=0;i<duration;i++){
    state.tick=start+i;attack.elapsed_ticks=i;
    const before=JSON.stringify(state),pose=tracker.pose(c,state,config);
    assert.equal(pose.removing,true);frames.push(pose.frame);assert.equal(JSON.stringify(state),before);
  }
  assert.deepEqual([...new Set(frames)],[0,1,2]);
  state.tick=start+duration;state.attacks=[];c.combat.attack_id=null;
  assert.equal(tracker.pose(c,state,config),null);
  c.ultimate_effect=null;
  const reverse=[];
  for(let i=0;i<duration;i++){state.tick=end+i;const pose=tracker.pose(c,state,config);assert.equal(pose.removing,false);reverse.push(pose.frame);}
  assert.deepEqual([...new Set(reverse)],[2,1,0]);
  state.tick=end+duration;assert.equal(tracker.pose(c,state,config),null);
});

test('Écharpe : remise après le dernier coup et priorité au saut, aux coups reçus et aux esquives',()=>{
  const state=make().state,c=state.candidates.find(c=>c.faction_id==='philippe');
  state.tick=0;c.ultimate_effect={kind:'SCARF',expires_tick:120};
  state.powers=[{owner_id:c.id,kind:'SCARF',started_tick:0,expires_tick:120}];state.attacks=[];
  const tracker=new ScarfTransitionTracker();assert.ok(tracker.pose(c,state,config));
  for(const patch of [{jump_tick:0},{stun_ticks:2},{knockback_velocity:1}]){
    const saved={...c.combat};Object.assign(c.combat,patch);assert.equal(tracker.pose(c,state,config),null);c.combat=saved;
  }
  c.dash_active=true;assert.equal(tracker.pose(c,state,config),null);c.dash_active=false;
  state.tick=120;c.ultimate_effect=null;c.combat.attack_id='last';
  state.attacks=[{id:'last',owner_id:c.id,kind:'SCARF',windup_ticks:3,active_ticks:3,recovery_ticks:6,elapsed_ticks:8}];
  assert.equal(tracker.pose(c,state,config),null);
  state.tick=124;state.attacks=[];c.combat.attack_id=null;
  assert.equal(tracker.pose(c,state,config).frame,2);
  tracker.clear();assert.equal(tracker.pose(c,state,config),null);
});

test('Écharpe : retrait et remise dessinés sans double tissu, au même sol, dans les deux sens et à trois tailles',()=>{
  const png=readFileSync(new URL(visualManifest[scarfTransitionAtlas.sprite].file));
  assert.equal(png[25],6);
  for(const [x,y,w,h]of scarfTransitionAtlas.frames)assert.ok(x>=0&&y>=0&&x+w<=png.readUInt32BE(16)&&y+h<=png.readUInt32BE(20));
  for(const height of [80,150,220])for(const facing of [-1,1]){
    const state=make().state,c=state.candidates.find(c=>c.faction_id==='philippe');
    Object.assign(c,{current_campaign_style:'philippe_notable',facing});
    c.ultimate_effect={kind:'SCARF',expires_tick:120};
    state.candidates=[c];state.powers=[{owner_id:c.id,kind:'SCARF',started_tick:0,expires_tick:120}];state.attacks=[];
    const r=recordingRenderer();Object.assign(r.metrics,{characterHeight:height,groundOffsetRatio:0});
    for(const [tick,gesture]of [[0,0],[5,1],[10,2],[120,2],[125,1],[130,0]]){
      state.tick=tick;if(tick===120){c.ultimate_effect=null;state.powers=[];}
      r.calls.length=0;const before=JSON.stringify(state);
      assert.equal(drawUltimateCharacter(r,c,200,state),true);drawStyleEffects(r,state);
      const draws=r.calls.filter(call=>call[0]==='drawImage');
      assert.equal(draws.length,gesture===2?2:1,'Une seule écharpe, dans la pose ou dans la main');
      const draw=draws[0],generated=draw[1].id===scarfTransitionAtlas.sprite;
      const atlas=generated?scarfTransitionAtlas:scarfBody(c,0,height).atlas;
      const frame=generated?gesture:0;
      const [sx,sy,sw,sh,px,py]=atlas.frames[frame],scale=draw[8]/sw;
      assert.ok(Math.abs(draw[9]/sh-scale)<1e-9);
      assert.ok(Math.abs(draw[7]+(py-sy)*scale)<1e-9,'Appuis fixes');
      assert.ok(r.calls.some(call=>call[0]==='scale'&&call[1]===facing&&call[2]===1));
      assert.equal(JSON.stringify(state),before);
    }
  }
});
test('Europe et Bardella : huit poses de marche transparentes, cadrées et à la même échelle',()=>{
  for(const key of ['europe','bardella']){
    const atlas=ultimateGuardAtlases[key+'_guard'],original=ultimateAtlases[key];
    const png=readFileSync(new URL(visualManifest[atlas.sprite].file));
    assert.equal(png[25],6);assert.equal(atlas.frames.length,8);assert.equal(atlas.isolated,true);
    const width=png.readUInt32BE(16),height=png.readUInt32BE(20);
    for(const [x,y,w,h]of atlas.frames)assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=width&&y+h<=height);
    assert.ok(Math.abs(atlas.frames[0][3]/atlas.referenceHeight-original.frames[0][3]/original.referenceHeight)<.001);
  }
});
test('Déferlement : sept trajectoires distinctes, changements et choix reproductibles',()=>{
  const state={seed:42,tick:0},paths=[];
  for(let i=1;i<=7;i++){
    const unit={id:`temporary:${i}`,ready_tick:8},plans=[];
    for(let tick=8;tick<80;tick++){state.tick=tick;const plan=surgeMotionPlan(state,unit,30);assert.deepEqual(plan,surgeMotionPlan(structuredClone(state),structuredClone(unit),30));plans.push(plan);}
    assert.ok(new Set(plans.map(p=>p.direction)).size>1);paths.push(JSON.stringify(plans));
  }
  assert.equal(new Set(paths).size,7);
  assert.equal(config.balance.specials.zemmour.knockback,0);assert.equal(config.balance.specials.zemmour.damage,6);
});
test('Déferlement : sortie derrière Mélenchon, trois ou quatre virages puis retour vers sa position mobile',()=>{
  const sim=make(),state=sim.state,c=state.candidates.find(c=>c.faction_id==='melenchon');
  state.npcs=[];c.x=100;c.facing=1;c.current_campaign_style='melenchon_communautariste';c.special_charge=config.balance.special_charge.required_points;
  activateUltimate(sim,c);const units=state.temporary_units;
  assert.equal(units.length,7);assert.ok(units.every(unit=>Math.abs(combatDelta(state,c.x,unit.x))<.1));
  assert.deepEqual(units.map(unit=>unit.surge_turn_ticks.length),[4,3,4,3,4,3,4]);
  state.tick=1;assert.equal(candidateExtraPose(c,state,config,false)?.name,'ultimate');
  while(state.tick<units[0].return_tick){state.tick++;beginCombatTick(sim);updateCombat(sim);}
  c.x=104;c.facing=-1;
  while(state.tick<units[0].expires_tick-1){c.x+=.03;state.tick++;beginCombatTick(sim);updateCombat(sim);}
  assert.ok(units.every(unit=>Math.abs(combatDelta(state,c.x,unit.x))<.8));
  assert.equal(candidateExtraPose(c,state,config,false)?.name,'ultimate');
  assert.equal(SURGE_HEIGHT_RATIO,.84);
});
test('Déferlante : les gestes de départ et de retour gardent le gabarit du combat et leurs appuis',()=>{
  for(const height of [80,150,220])for(const facing of [-1,1]){
    const sim=make(),state=sim.state,c=state.candidates.find(c=>c.faction_id==='melenchon');
    Object.assign(c,{current_campaign_style:'melenchon_communautariste',facing});
    c.special_charge=config.balance.special_charge.required_points;
    activateUltimate(sim,c);
    const skin=skinAnimationFor(c),atlas=skin.extras.actions;
    const power=state.powers.find(p=>p.owner_id===c.id&&p.kind==='SURGE');
    const attack=state.attacks.find(a=>a.id===c.combat.attack_id);
    const appearance=Math.ceil(config.balance.specials.surge.appearance_seconds*config.balance.simulation_architecture.fixed_tick_hz);
    for(const [tick,elapsed,frame]of [[power.started_tick,0,15],[power.started_tick+appearance,0,14],[power.started_tick+appearance,attack.windup_ticks,15],[power.return_tick,null,15]]){
      state.tick=tick;
      if(elapsed===null){state.attacks=[];c.combat.attack_id=null;}else attack.elapsed_ticks=elapsed;
      assert.equal(candidateExtraPose(c,state,config,false)?.frame,frame);
      const r=recordingRenderer();Object.assign(r.metrics,{characterHeight:height,groundOffsetRatio:0});
      const before=JSON.stringify(state);
      assert.equal(drawCandidateCombat(r,c,200,state),true);
      const draw=r.calls.find(call=>call[0]==='drawImage');
      assert.equal(draw[1].id,atlas.sprite);
      const [sx,sy,sw,sh,px,py]=atlas.frames[frame],scale=draw[8]/sw;
      assert.ok(Math.abs(draw[9]-height/skin.combat.referenceHeight*MELENCHON_HEIGHT_STRETCH*skin.combat.frames[0][3])<1e-9,'Même hauteur visible que la garde');
      assert.ok(Math.abs(scale/(draw[9]/sh)-.9)<1e-9,'Largeur affinée de 10 %, hauteur conservée');
      assert.ok(Math.abs(draw[6]+(px-sx)*scale)<1e-9);
      assert.ok(Math.abs(draw[7]+(py-sy)*draw[9]/sh)<1e-9,'Appuis fixes');
      assert.ok(r.calls.some(call=>call[0]==='scale'&&call[1]===facing&&call[2]===1));
      assert.equal(JSON.stringify(state),before);
    }
    assert.ok(atlas.frameScales.slice(0,14).every(scale=>scale===1),'Les autres actions gardent leur calage');
    assert.ok(atlas.frameWidthScales.slice(0,14).every(scale=>scale===1),'Les autres actions gardent leur largeur');
  }
});

test('Molotov : priorité aux candidats, repli sur une unité et trajectoire en cloche',()=>{
  const launch=({candidates=true,npc=true}={})=>{
    const sim=make(),state=sim.state,actor=state.candidates.find(c=>c.faction_id==='melenchon');
    actor.x=100;actor.facing=1;actor.current_campaign_style='melenchon_populiste';actor.special_charge=config.balance.special_charge.required_points;
    for(const candidate of state.candidates)if(candidate!==actor){candidate.x=candidate.faction_id==='le_pen'?112:118;candidate.eliminated=!candidates;}
    state.npcs=npc?[{id:'npc:proche',role:'MILITANT',faction_id:'le_pen',x:101,combat:{height:0},hidden_durability:100}]:[];
    activateUltimate(sim,actor);return {actor,projectile:state.projectiles[0]};
  };
  let result=launch();assert.equal(result.projectile.target_x,112);assert.equal(result.projectile.initial_range,12);
  result=launch({candidates:false,npc:true});assert.equal(result.projectile.target_x,101);
  result=launch({candidates:false,npc:false});assert.equal(result.projectile.target_x,106);
  assert.equal(molotovArcHeight({initial_range:10,remaining_range:10}),.72);
  assert.ok(molotovArcHeight({initial_range:10,remaining_range:5})>.9);
  assert.equal(molotovArcHeight({initial_range:10,remaining_range:0}),0);
  assert.equal(config.balance.specials.fire.projectile_speed,16);
});
test('Molotov : départ au lâcher du geste et visée actualisée',()=>{
  const sim=make(),state=sim.state,actor=state.candidates.find(c=>c.faction_id==='melenchon');
  const target=state.candidates.find(c=>c.faction_id==='le_pen');state.npcs=[];
  actor.x=100;actor.facing=1;actor.current_campaign_style='melenchon_populiste';actor.special_charge=config.balance.special_charge.required_points;
  target.x=112;activateUltimate(sim,actor);const projectile=state.projectiles[0];
  assert.equal(projectile.launch_tick,sim.secondsToTicks(config.balance.specials.fire.launch_delay_seconds));
  while(state.tick<projectile.launch_tick-1){state.tick++;beginCombatTick(sim);updateCombat(sim);assert.equal(projectile.x,100);assert.equal(projectile.launched,false);}
  actor.x=102;target.x=110;state.tick++;
  assert.equal(ultimateCharacterPose(actor,state,config)?.frame,2);
  beginCombatTick(sim);updateCombat(sim);
  assert.equal(projectile.launched,true);assert.equal(projectile.initial_range,8);assert.ok(projectile.x>102);
});
test('Vague : proportions conservées, contour complet et animation visuelle ralentie',()=>{
  const projectile={kind:'WAVE',x:2,direction:1},r0=recordingRenderer(),r2=recordingRenderer(),r5=recordingRenderer();
  drawUltimateProjectile(r0,projectile,{tick:0});drawUltimateProjectile(r2,projectile,{tick:2});drawUltimateProjectile(r5,projectile,{tick:5});
  const d0=r0.calls.find(c=>c[0]==='drawImage'),d2=r2.calls.find(c=>c[0]==='drawImage'),d5=r5.calls.find(c=>c[0]==='drawImage');
  assert.equal(d0[8]/d0[9],d0[4]/d0[5]);assert.ok(d0[8]>d0[9]);
  assert.deepEqual(d0.slice(2,6),d2.slice(2,6));assert.notDeepEqual(d0.slice(2,6),d5.slice(2,6));
  assert.equal(d0[1].id,waveEffectAtlas.sprite);
  const png=readFileSync(new URL(visualManifest[waveEffectAtlas.sprite].file));
  assert.equal(png[25],6);
  for(const [sx,sy,sw,sh]of waveEffectAtlas.frames){assert.ok(sx+sw<=png.readUInt32BE(16));assert.ok(sy+sh<=png.readUInt32BE(20));}
  // Les deux directions gardent le même centre, le même sol et les mêmes proportions.
  for(const pixelsPerUnit of [15,120])for(const direction of [1,-1]){
    const r=recordingRenderer();r.metrics.pixelsPerUnit=pixelsPerUnit;
    drawUltimateProjectile(r,{...projectile,direction},{tick:0});
    const draw=r.calls.find(c=>c[0]==='drawImage'),translation=r.calls.find(c=>c[0]==='translate');
    assert.equal(draw[8]/draw[9],1.5);
    assert.equal(translation[1]+direction*draw[8]/2,r.screenX(projectile.x));
    assert.equal(translation[2]+draw[9],331);
    assert.ok(!r.calls.some(c=>c[0]==='clip'));
  }
});
test('Vague : départ retardé jusqu’aux bras tendus et orientation prise au lancement',()=>{
  const sim=make(),state=sim.state,actor=state.candidates.find(c=>c.faction_id==='le_pen');
  state.npcs=[];actor.x=100;actor.facing=1;actor.current_campaign_style='le_pen_souverainiste';actor.special_charge=config.balance.special_charge.required_points;
  activateUltimate(sim,actor);const projectile=state.projectiles[0];
  assert.equal(projectile.launch_tick,sim.secondsToTicks(config.balance.specials.le_pen_navy_wave.launch_delay_seconds));
  while(state.tick<projectile.launch_tick-1){state.tick++;beginCombatTick(sim);updateCombat(sim);assert.equal(projectile.x,100);assert.equal(projectile.launched,false);}
  actor.x=104;actor.facing=-1;state.tick++;
  assert.equal(ultimateCharacterPose(actor,state,config)?.frame,2);
  beginCombatTick(sim);updateCombat(sim);
  assert.equal(projectile.launched,true);assert.equal(projectile.direction,-1);assert.ok(projectile.x<104&&projectile.x>103);
});
test('Vague : un contact esquivé ne consomme pas les dégâts si la protection finit pendant le passage',()=>{
  for(const direction of [1,-1])for(const protection of ['relevé','esquive']){
    const sim=make(),state=sim.state,actor=state.candidates.find(c=>c.faction_id==='le_pen');
    const target=state.candidates.find(c=>c.faction_id==='melenchon');
    state.npcs=[];state.ai_enabled=false;
    for(const candidate of state.candidates)candidate.x=130;
    actor.x=100;actor.facing=direction;actor.current_campaign_style='le_pen_souverainiste';
    actor.special_charge=sim.config.balance.special_charge.required_points;
    activateUltimate(sim,actor);const projectile=state.projectiles[0];
    state.tick=projectile.launch_tick;target.x=actor.x+direction*.25;
    if(protection==='relevé')target.combat.invulnerable_until_tick=state.tick+1;
    else {target.dash_active=true;target.dash_invulnerable_until_tick=state.tick;}
    const before=target.resistance;
    updateCombat(sim);
    assert.equal(target.resistance,before,protection);
    assert.ok(!projectile.hit_ids.includes(target.id),'Un contact protégé ne doit pas compter comme une touche');
    state.tick++;updateCombat(sim);
    assert.equal(target.resistance,before-sim.config.balance.specials.le_pen_navy_wave.candidate_resistance_damage);
    assert.equal(projectile.hit_ids.filter(id=>id===target.id).length,1);
    // Même en restant dans la vague, un adversaire ne reçoit les dégâts qu'une fois.
    const after=target.resistance;target.x=projectile.x;state.tick++;updateCombat(sim);
    assert.equal(target.resistance,after);
  }
});
test('Feu au niveau des pieds, effets découpés et aucun nom Bardella',()=>{
  const r=recordingRenderer();drawStyleEffects(r,{tick:0,powers:[{fire_zone:{x:2,expires_tick:10}}],candidates:[],npcs:[],temporary_units:[],attacks:[]});
  const translation=r.calls.find(c=>c[0]==='translate'),draw=r.calls.find(c=>c[0]==='drawImage');
  assert.equal(translation[2]+draw[9],314);
  const clipped=Object.keys(ultimateAtlases.europe.clips)[0],effect=recordingRenderer();
  drawUltimateEffect(effect,'europe',Number(clipped),0,0,100,100);assert.ok(effect.calls.some(c=>c[0]==='clip'));
  const label=recordingRenderer();drawStyleEffects(label,{tick:0,powers:[],attacks:[],candidates:[{id:'b',x:0,bardella_form:true,combat:{}}]});assert.ok(!label.calls.some(c=>c[0]==='fillText'));
});
test('Huit ultimes : PNG transparents, cadres valides et ressources exportées',()=>{
  assert.equal(Object.keys(ultimateAtlases).length,8);
  for(const [key,atlas]of Object.entries(ultimateAtlases)){
    const file=visualManifest[atlas.sprite];assert.ok(file,key);
    const png=readFileSync(new URL(file.file));assert.equal(png[25],6,key+' : canal alpha');
    const width=png.readUInt32BE(16),height=png.readUInt32BE(20);
    assert.equal(atlas.frames.length,['bardella','europe'].includes(key)?16:8);
    for(const [x,y,w,h,px,py]of atlas.frames){assert.ok(x>=0&&y>=0&&w>0&&h>0&&x+w<=width&&y+h<=height,key);assert.ok(Number.isFinite(px+py));}
  }
});
test('Écharpe : portée exacte, deux directions, hauteur du saut et annulation immédiate',()=>{
  const sim=make(),state=sim.state,c=state.candidates.find(c=>c.faction_id==='philippe');c.x=2;c.combat.height=.8;
  const attack={id:'test',owner_id:c.id,kind:'SCARF',range:5,direction:1,elapsed_ticks:3,windup_ticks:3,active_ticks:3,recovery_ticks:6};
  c.combat.attack_id=attack.id;state.attacks=[attack];state.powers=[];
  for(const direction of [1,-1]){
    attack.direction=direction;const r=recordingRenderer();drawStyleEffects(r,state);
    const translate=r.calls.find(c=>c[0]==='translate'),draw=r.calls.find(c=>c[0]==='drawImage');
    assert.ok(draw);assert.ok(Math.abs(translate[1]+direction*draw[8]-(r.screenX(c.x)+direction*attack.range*r.metrics.pixelsPerUnit))<1e-9);
    const hand=scarfHand(c,100);
    assert.equal(translate[1],r.screenX(c.x)+direction*hand.x);
    assert.equal(translate[2],300+6-80+hand.y-13*.43);
    assert.equal(ultimateCharacterPose(c,state,config).direction,direction);
  }
  attack.elapsed_ticks=2;assert.equal(scarfPose(attack).extension,0);
  attack.elapsed_ticks=3;assert.equal(scarfPose(attack).extension,1);
  attack.elapsed_ticks=8;assert.equal(scarfPose(attack).extension,0);
  cancelCurrentAttack(sim,c);assert.equal(ultimateCharacterPose(c,state,config),null);
  const r=recordingRenderer();drawStyleEffects(r,state);assert.equal(r.calls.some(c=>c[0]==='drawImage'),false);
});
test('Europe : bouclier uniquement après une riposte confirmée, puis disparition',()=>{
  const c={id:'europe',x:0,combat:{},ultimate_effect:{kind:'EUROPE',expires_tick:100}};
  const state={tick:20,powers:[],attacks:[],candidates:[c],hit_results:[]};
  const draws=()=>{const r=recordingRenderer();drawStyleEffects(r,state);return r.calls.filter(c=>c[0]==='drawImage');};
  assert.equal(draws().length,0);
  state.hit_results=[{source_id:'enemy',target_id:c.id,tick:20,attack_id:'projectile:1',damage:4}];assert.equal(draws().length,0);
  state.hit_results.push({source_id:c.id,target_id:'enemy',tick:20,attack_id:'riposte:hit:1',damage:8});
  const [draw]=draws();assert.ok(draw);assert.ok(draw[9]>draw[8]*1.6);
  state.tick=29;assert.equal(draws().length,0);
  assert.ok(ultimateAtlases.bardella.clips[0]);assert.ok(ultimateAtlases.bardella.clips[15]);
});
test('Les vrais pouvoirs et unités sélectionnent leurs animations sans modifier la simulation',()=>{
  const cases=[['le_pen','le_pen_souverainiste','wave'],['melenchon','melenchon_populiste','fire'],['melenchon','melenchon_communautariste','surge'],['philippe','philippe_europeiste','wall'],['philippe','philippe_europeiste','chainsaw'],['le_pen','le_pen_zemmouriste','zemmour'],['le_pen','le_pen_gouvernement','bardella'],['philippe','philippe_europeiste','europe']];
  for(const [faction,style,sheet]of cases)(sheet==='europe'?withEuropeUltimate:sheet==='wall'?withWallUltimate:run=>run())(()=>{
    const sim=make(),state=sim.state,c=state.candidates.find(c=>c.faction_id===faction);
    c.current_campaign_style=style;c.special_charge=config.balance.special_charge.required_points;state.npcs=[];
    activateUltimate(sim,c);assert.equal(c.special_charge,0,style);
    if(sheet==='bardella')assert.equal(tryBardellisation(sim,c),true);
    const actor=state.temporary_units[0]||c;
    assert.equal(ultimateCharacterPose(actor,state,config)?.sheet,sheet);
    for(let i=0;i<100;i++){
      state.tick++;beginCombatTick(sim);updateCombat(sim);
      const before=JSON.stringify(state),r=recordingRenderer();
      for(const entity of [...state.candidates,...state.temporary_units])drawUltimateCharacter(r,entity,100,state);
      for(const p of state.projectiles)drawUltimateProjectile(r,p,state);
      drawStyleEffects(r,state);assert.equal(JSON.stringify(state),before);
    }
  });
});
test('Hologrammes inchangés et garde habituelle conservée pendant le pouvoir écharpe',()=>{
  const sim=make(),state=sim.state;
  const hologram={role:'HOLOGRAMME',id:'h',faction_id:'melenchon',combat:{}};
  assert.equal(ultimateCharacterPose(hologram,state,config),null);assert.equal(usesCandidateCombat(hologram,state),true);
  const c=state.candidates.find(c=>c.faction_id==='philippe');c.current_campaign_style='philippe_notable';c.ultimate_effect={kind:'SCARF',expires_tick:100};
  assert.equal(usesCandidateCombat(c,state),true);
});

test('Écharpe : corps du skin habituel sans agrandissement, appuis stables dans les deux sens',()=>{
  const state=make().state,c=state.candidates.find(c=>c.faction_id==='philippe');
  c.current_campaign_style='philippe_notable';
  const atlas=scarfBody(c,0,100).atlas;
  const attack={id:'scarf-scale',owner_id:c.id,kind:'SCARF',windup_ticks:4,active_ticks:3,recovery_ticks:6};
  c.combat.attack_id=attack.id;state.attacks=[attack];
  for(const height of [80,150,220]) for(const direction of [-1,1]) for(const elapsed of [0,2,4,10]) {
    attack.direction=direction;attack.elapsed_ticks=elapsed;
    const r=recordingRenderer();r.metrics.characterHeight=height;
    assert.equal(drawUltimateCharacter(r,c,200,state),true);
    const body=scarfBody(c,ultimateCharacterPose(c,state,config).frame,height),frame=body.frame;
    const draw=r.calls.find(call=>call[0]==='drawImage');
    assert.equal(draw[1].id,atlas.sprite,'Le coup conserve le dessin et les proportions du skin');
    const scale=draw[9]/atlas.frames[frame][3];
    const normalScale=height/(atlas.referenceHeight||340)*MELENCHON_HEIGHT_STRETCH;
    assert.ok(Math.abs(scale/normalScale-1)<1e-9,'Même échelle que les coups ordinaires');
    assert.ok(Math.abs(draw[8]/atlas.frames[frame][2]-scale)<1e-9,'Échelle uniforme sur les deux axes');
    const [sx,sy,sw,sh,px,py]=atlas.frames[frame];
    assert.ok(Math.abs(draw[6]+(px-sx)*scale)<1e-9);
    assert.ok(Math.abs(draw[7]+(py-sy)*scale)<1e-9,'Les pieds restent sur le pivot');
  }
});

test('Écharpe : retirée du torse et tenue entre les coups, puis remise après expiration sans modifier la sauvegarde',()=>{
  const state=make().state,c=state.candidates.find(c=>c.faction_id==='philippe');
  state.candidates=[c];state.npcs=[];state.temporary_units=[];state.attacks=[];state.powers=[];
  Object.assign(c,{current_campaign_style:'philippe_notable',moving:false,axis:0});
  c.ultimate_effect={kind:'SCARF',expires_tick:state.tick+10};
  const before=JSON.stringify(state),r=recordingRenderer();
  assert.equal(drawCandidateCombat(r,c,100,state),true);
  assert.equal(r.calls.find(call=>call[0]==='drawImage')[1].id,'character-philippe-combat-v1');
  drawStyleEffects(r,state);
  assert.equal(r.calls.filter(call=>call[0]==='drawImage').at(-1)[1].id,'ultimate-scarf-lisnard-v1','Le tissu reste dans la main au repos');
  assert.equal(JSON.stringify(state),before);
  state.tick=c.ultimate_effect.expires_tick;
  const expired=recordingRenderer();expired.combatPoseTracker={active:()=>true};
  drawCandidateCombat(expired,c,100,state);drawStyleEffects(expired,state);
  assert.equal(expired.calls.find(call=>call[0]==='drawImage')[1].id,'character-skin-lisnard-cannes-combat-v1');
  assert.ok(!expired.calls.some(call=>call[0]==='drawImage'&&call[1].id==='ultimate-scarf-lisnard-v1'));
});

test('Écharpe : tissu raccordé au poing entier, portée et sol du débat conservés',()=>{
  const state=make().state,c=state.candidates.find(c=>c.faction_id==='philippe');
  c.current_campaign_style='philippe_notable';c.x=2;
  const attack={id:'scarf-hand',owner_id:c.id,kind:'SCARF',range:5,elapsed_ticks:4,windup_ticks:4,active_ticks:3,recovery_ticks:6};
  c.combat.attack_id=attack.id;state.attacks=[attack];state.powers=[];
  for(const height of [80,150,220])for(const direction of [-1,1])for(const groundOffsetRatio of [0,.06])for(const jump of [0,.8]){
    attack.direction=direction;c.combat.height=jump;
    const r=recordingRenderer();Object.assign(r.metrics,{characterHeight:height,groundOffsetRatio});
    drawStyleEffects(r,state);
    const hand=scarfHand(c,height),translate=r.calls.find(call=>call[0]==='translate'),draw=r.calls.find(call=>call[0]==='drawImage');
    assert.ok(Math.abs(translate[1]-(r.screenX(c.x)+direction*hand.x))<1e-9);
    assert.ok(Math.abs(translate[2]+height*.13*.43-(300+height*groundOffsetRatio-jump*height+hand.y))<1e-9);
    assert.ok(Math.abs(translate[1]+direction*draw[8]-(r.screenX(c.x)+direction*attack.range*r.metrics.pixelsPerUnit))<1e-9);
    assert.equal(draw[2],ultimateAtlases.scarf.frames[6][0]+18,'Le manchon noir ne masque plus le poing');
    const body=scarfBody(c,2,height),frame=body.atlas.frames[body.frame];
    assert.ok(hand.x>=(frame[0]-frame[4])*body.scale && hand.x<(frame[0]+frame[2]-frame[4])*body.scale);
  }
});

test('CRS : ils marchent dans le sens de leur candidat et sur la pose debout animée, sans piétiner',()=>withWallUltimate(()=>{
  const sim=make(),state=sim.state,c=state.candidates.find(c=>c.faction_id==='philippe');
  c.current_campaign_style='philippe_europeiste';c.special_charge=config.balance.special_charge.required_points;
  state.npcs=[];state.candidates=[c];activateUltimate(sim,c);
  const guards=state.temporary_units.filter(u=>u.role==='CRS');
  assert.equal(guards.length,2);
  const step=config.prototype.movement.candidate_speed_units_per_second/config.balance.simulation_architecture.fixed_tick_hz;
  for(const direction of [1,-1]) for(let i=0;i<30;i++){
    c.x+=direction*step;c.facing=direction;state.tick++;beginCombatTick(sim);updateCombat(sim);
    for(const g of guards){
      assert.equal(g.facing,direction,`CRS ${g.id} au tick ${state.tick}`);
      const pose=ultimateCharacterPose(g,state,config);
      assert.deepEqual([pose.sheet,pose.frame,pose.walking],[crsVariant(g.id)?'wall_b':'wall',0,true]);
    }
  }
  // Arrêtés, ils gardent le sens de leur dernière marche.
  state.tick++;beginCombatTick(sim);updateCombat(sim);
  for(const g of guards){assert.equal(g.facing,-1);assert.equal(ultimateCharacterPose(g,state,config).walking,false);}
  const r=recordingRenderer();guards[0].moving=true;
  assert.equal(drawUltimateCharacter(r,guards[0],100,state),true);
  assert.equal(r.calls.filter(c=>c[0]==='drawImage').length,3);
}));

test('CRS : deux têtes sur la même planche, la même que leur portrait', () => {
  const ids = Array.from({ length: 12 }, (_, i) => `boss:crs:${i}`);
  const variants = new Set(ids.map(crsVariant));
  assert.deepEqual([...variants].sort(), [0, 1]);
  for (const id of ids) {
    const pose = ultimateCharacterPose({ id, role: 'CRS', combat: {}, moving: false }, { tick: 0, attacks: [] }, config);
    assert.equal(pose.sheet, crsVariant(id) ? 'wall_b' : 'wall');
  }
});
