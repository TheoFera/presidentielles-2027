import { ultimateAtlases } from './ultimate-sprite-data.js';
import { ultimateGuardAtlases } from './ultimate-guard-sprites.js';
import { MelenchonMotionTracker } from '../personnages/melenchon-extra-poses.js';
import { prepareAtlasFrames } from '../personnages/minor-sprite-images.js';
import { waveEffectAtlas, waveEffectBounds } from './wave-sprites.js';
import { ultimateCharacterScale } from './ultimate-character-scale.js';
import { scarfBody } from './scarf-character.js';
import { drawScarfTransition } from './scarf-transition.js';
import { standingSpriteMotion, applyNpcStandingMotion, drawStandingSprite } from '../personnages/standing-sprite-motion.js';
import { karcherAtlas, karcherPose } from './karcher.js';
import { chainsawAtlas, chainsawPose } from './chainsaw.js';
import { europeSheet, glucksmannEuropeAtlas, glucksmannEuropeGuardAtlas } from './glucksmann-europe.js';
const ownSheets = { karcher: karcherAtlas, chainsaw: chainsawAtlas, europe_glucksmann: glucksmannEuropeAtlas, europe_glucksmann_guard: glucksmannEuropeGuardAtlas };

// Deux têtes de CRS sur la même planche de poses (v2 : barbu, visière relevée, comme crs-1).
const crsSheets = { wall_b: { ...ultimateAtlases.wall, sprite: 'ultimate-wall-v2' } };
/** 0 ou 1 : même tirage que le portrait crs-0 / crs-1, pour qu'un CRS garde sa tête. */
export function crsVariant(id) { let sum = 0; for (const c of String(id)) sum = (sum * 31 + c.charCodeAt(0)) >>> 0; return sum % 2; }
const sheets = { WAVE:'wave', FIRE:'fire', SURGE:'surge', WALL:'wall', ZEMMOUR:'zemmour', SCARF:'scarf', BARDELLA:'bardella', EUROPE:'europe' };
const hzOf = config => config.balance.simulation_architecture.fixed_tick_hz;
const cycle = (tick, hz, count, fps = 10) => Math.floor(tick * fps / hz) % count;
export const SURGE_HEIGHT_RATIO=.84;
export function attackPhase(attack) {
  return attack.elapsed_ticks < attack.windup_ticks ? 'windup'
    : attack.elapsed_ticks < attack.windup_ticks + attack.active_ticks ? 'active' : 'recovery';
}

// The same tick and attack object drive the body and its extended cloth.
export function scarfPose(attack) {
  const phase = attackPhase(attack);
  if (phase === 'active') return { frame:2, cloth:6, extension:1 };
  if (phase === 'windup') {
    const progress = attack.elapsed_ticks / Math.max(1, attack.windup_ticks);
    return { frame:progress < .5 ? 0 : 1, cloth:4, extension:0 };
  }
  const progress = (attack.elapsed_ticks - attack.windup_ticks - attack.active_ticks) / Math.max(1, attack.recovery_ticks);
  return { frame:progress < 1/3 ? 2 : 3, cloth:7, extension:Math.max(0, 1 - progress * 3) };
}

export function ultimateCharacterPose(entity, state, config) {
  if (entity.is_ko || entity.debate_hp <= 0 || entity.eliminated || entity.disappeared || entity.expired) return null;
  const hz = hzOf(config), c = entity.combat || {};
  const attack = state.attacks.find(a => a.owner_id === entity.id && a.id === c.attack_id);
  const phase = attack && attackPhase(attack);
  if (attack?.kind === 'SCARF') return { sheet:'scarf', ...scarfPose(attack), direction:attack.direction, attack };
  if (entity.role === 'ENCAPUCHONNE') {
    const cooldown = Math.ceil(config.balance.specials.surge.contact_cooldown_seconds * hz);
    const recent = Object.values(entity.contact_ticks || {}).some(t => state.tick >= t-cooldown && state.tick-(t-cooldown) < hz * .22);
    const strideTick=state.tick+(Number(entity.id.split(':').at(-1))||0)*2;
    return { sheet:'surge', frame:state.tick < entity.ready_tick ? 4 : recent ? 5 + cycle(strideTick,hz,3,12) : !entity.moving ? 7 : cycle(strideTick,hz,4,12) };
  }
  // Les vignettes 1 et 2 avancent la même jambe : alternées, elles faisaient piétiner le CRS.
  // Il marche donc comme le service d’ordre, sur sa pose debout aux jambes animées.
  if (entity.role === 'CRS') return { sheet:crsVariant(entity.id) ? 'wall_b' : 'wall', frame:attack ? (phase === 'windup' ? 4 : phase === 'active' ? 5 : 7) : c.stun_ticks > 0 ? 3 : 0, walking:!attack && !(c.stun_ticks > 0) && !!entity.moving };
  if (entity.role === 'ZEMMOUR') {
    const interval = Math.ceil(hz / config.balance.specials.zemmour.shots_per_second);
    const since = state.tick - (entity.next_shot_tick - interval);
    return { sheet:'zemmour', frame:entity.shot_count > 0 && since >= 0 && since < hz * .32 ? (since < hz * .16 ? 2 : 3) : entity.next_shot_tick - state.tick < hz * .2 ? 1 : 0 };
  }
  const effect = entity.ultimate_effect?.expires_tick > state.tick ? entity.ultimate_effect.kind : null;
  // Lisnard au Kärcher : planche dédiée pendant tout l'arrosage, comme le gilet jaune de Mélenchon.
  if (effect === 'KARCHER') return { sheet:'karcher', frame:karcherPose(state.powers.findLast(p => p.owner_id === entity.id && p.kind === 'KARCHER'), state, hz) };
  // Tronçonneuse : planche dédiée pendant toute la charge, comme le Kärcher.
  if (effect === 'CHAINSAW') { const power = state.powers.findLast(p => p.owner_id === entity.id && p.kind === 'CHAINSAW'); return { sheet:'chainsaw', frame:chainsawPose(power, state, hz), direction:power?.direction }; }
  const transformed = entity.bardella_form ? 'bardella' : effect === 'EUROPE' ? europeSheet(entity) : null;
  if (transformed) {
    const bardella = transformed === 'bardella';
    let frame = 0;
    if (bardella && state.tick - entity.bardella_transition_tick < hz * .4) frame = 15;
    else if (c.stun_ticks > 0) frame = bardella ? 14 : 0;
    else if (entity.dash_active) frame = 3;
    else if (c.jump_tick != null) frame = bardella ? (attack ? 13 : 12) : (attack ? 11 : 10);
    else if (attack && attack.kind !== 'SPECIAL') {
      if (attack.kind === 'CHARGED') frame = bardella ? (phase === 'windup' ? 10 : 11) : (phase === 'windup' ? 8 : 9);
      else if (attack.step === 3) frame = bardella ? (phase === 'windup' ? 8 : 9) : (phase === 'windup' ? 6 : 7);
      else frame = bardella && attack.step === 2 ? (phase === 'windup' ? 6 : 7) : (phase === 'windup' ? 4 : 5);
      if (phase === 'recovery') frame = 0;
    } else if (c.charge_active) frame = bardella ? 10 : 8;
    else if (entity.moving) frame = 1 + cycle(state.tick,hz,2,8);
    return { sheet:transformed, frame, direction:attack?.direction };
  }
  if (attack?.kind === 'SPECIAL' || effect === 'FIRE') {
    const power = state.powers.findLast(p => p.owner_id === entity.id);
    if (power && ['WAVE','FIRE'].includes(power.kind)) {
      const age = state.tick - power.started_tick;
      const frameSeconds=power.kind==='WAVE' ? .14 : .11;
      return { sheet:sheets[power.kind], frame:Math.min(3,Math.floor(age / Math.max(1,hz*frameSeconds))) };
    }
  }
  return null;
}

function ready(renderer, sheet) {
  const atlas = sheet === 'wave_effect' ? waveEffectAtlas : ownSheets[sheet] || ultimateGuardAtlases[sheet] || ultimateAtlases[sheet] || crsSheets[sheet];
  if (!atlas) return null;
  const image = renderer.assets.get(atlas.sprite);
  if (!image) { void renderer.assets.load(atlas.sprite); return null; }
  return { atlas, image };
}

export function drawUltimateCharacter(renderer, entity, x, state) {
  if (drawScarfTransition(renderer,entity,x,state)) return true;
  let pose = ultimateCharacterPose(entity,state,renderer.config);
  if (!pose) {
    renderer.ultimateMotionTracker?.walk(entity,state,renderer.config,false);
    return false;
  }
  let source = null;
  let scarf = null;
  if (pose.sheet === 'scarf') {
    scarf = scarfBody(entity, pose.frame, renderer.metrics.characterHeight);
    const image = renderer.assets.get(scarf.atlas.sprite);
    if (!image) { void renderer.assets.load(scarf.atlas.sprite); return false; }
    source = { atlas: scarf.atlas, image };
    pose = { ...pose, frame: scarf.frame };
  }
  if (['europe','europe_glucksmann','bardella'].includes(pose.sheet)) {
    renderer.ultimateMotionTracker ??= new MelenchonMotionTracker();
    const walking = entity.moving && [1,2].includes(pose.frame);
    const frame = renderer.ultimateMotionTracker.walk(entity,state,renderer.config,walking);
    if (walking) {
      source = ready(renderer,pose.sheet+'_guard');
      if (source) pose = { ...pose, sheet: pose.sheet+'_guard', frame };
    }
  }
  source ||= ready(renderer,pose.sheet);
  if (!source) return false;
  const { atlas,image } = source, {ctx,metrics:m} = renderer;
  const [sx,sy,sw,sh,px,py] = atlas.frames[pose.frame];
  let surgeScale=1,surgeAlpha=1;
  if(pose.sheet==='surge') {
    if(state.tick<entity.ready_tick) {
      const progress=Math.max(0,Math.min(1,(state.tick-entity.spawn_tick)/Math.max(1,entity.ready_tick-entity.spawn_tick)));
      surgeScale=.35+.65*progress;surgeAlpha=.25+.75*progress;
    } else if(state.tick>=entity.return_tick) {
      const progress=Math.max(0,Math.min(1,(state.tick-entity.return_tick)/Math.max(1,entity.expires_tick-entity.return_tick)));
      surgeScale=1-.65*progress;surgeAlpha=1-.75*progress;
    }
  }
  const baseHeight=pose.sheet==='surge'?m.characterHeight*SURGE_HEIGHT_RATIO:m.characterHeight*(entity.role==='CANDIDAT'?1:renderer.p.npc_height_multiplier);
  const height=baseHeight*surgeScale;
  const scale = scarf?.scale ?? (entity.role === 'CANDIDAT' ? ultimateCharacterScale(atlas, pose.frame, height, pose.sheet) : height / atlas.referenceHeight);
  const scaleX=scale,scaleY=scale;
  const ground = m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06);
  if (scarf) {
    renderer.scarfHands ??= new Map();
    renderer.scarfHands.set(entity.id, { tick: state.tick, atlas, frame: pose.frame, scale, x, y: ground - (entity.combat?.height || 0) * m.characterHeight, direction: pose.direction || entity.facing || 1 });
  }
  ctx.save();
  ctx.globalAlpha*=surgeAlpha;
  ctx.fillStyle='#26313230';ctx.beginPath();ctx.ellipse(x,ground,height*.24,3,0,0,Math.PI*2);ctx.fill();
  ctx.translate(x,ground-(entity.combat?.height||0)*m.characterHeight);
  ctx.scale(pose.direction || entity.facing || 1,1);
  const clip=atlas.clips?.[pose.frame];
  // Le balancement de la marche tourne aussi la découpe : le fond de la planche reste caché.
  const motion=pose.walking ? standingSpriteMotion('walk',state.tick/hzOf(renderer.config)+(Number(entity.id?.split(':').at(-1))||0)*.37) : null;
  if(motion) applyNpcStandingMotion(ctx,motion);
  if(clip){ctx.beginPath();clip.forEach(([cx,cy],i)=>ctx[i?'lineTo':'moveTo']((cx-px)*scaleX,(cy-py)*scaleY));ctx.closePath();ctx.clip();}
  if (motion) {
    ctx.translate((sx-px)*scaleX+sw*scaleX/2,(sy+sh-py)*scaleY);
    drawStandingSprite(ctx,image,{x:sx,y:sy,width:sw,height:sh},sh*scaleY,sw*scaleX,motion);
  } else if (atlas.isolated) ctx.drawImage(prepareAtlasFrames(image,atlas)[pose.frame],(sx-px)*scaleX,(sy-py)*scaleY,sw*scaleX,sh*scaleY);
  else ctx.drawImage(image,sx,sy,sw,sh,(sx-px)*scaleX,(sy-py)*scaleY,sw*scaleX,sh*scaleY);
  ctx.restore();
  return true;
}

// Effect bounds are explicit; the character is never stretched to the weapon range.
export function drawUltimateEffect(renderer,sheet,frame,x,y,width,height,direction=1) {
  const source=ready(renderer,sheet);
  if(!source)return false;
  let [sx,sy,sw,sh]=source.atlas.frames[frame];
  // Retirer le manchon noir de la planche : le vrai poing du personnage reste visible.
  if(sheet==='scarf' && frame===6) { sx+=18; sw-=18; }
  const ctx=renderer.ctx;
  ctx.save();ctx.translate(x,y);ctx.scale(direction,1);
  const clip=source.atlas.clips?.[frame];
  if(clip){ctx.beginPath();clip.forEach(([cx,cy],i)=>ctx[i?'lineTo':'moveTo']((cx-sx)*width/sw,(cy-sy)*height/sh));ctx.closePath();ctx.clip();}
  ctx.drawImage(source.image,sx,sy,sw,sh,0,0,width,height);ctx.restore();return true;
}

export function drawUltimateProjectile(renderer,p,state) {
  const {metrics:m,config}=renderer,x=renderer.screenX(p.x),hz=hzOf(config);
  if(p.kind==='WAVE'&&p.launch_tick!=null&&state.tick<p.launch_tick)return true;
  if(p.kind==='WAVE') {
    const {width,height,bottom}=waveEffectBounds(m),lift=(p.surface_height||0)*m.characterHeight;
    return drawUltimateEffect(renderer,'wave_effect',cycle(state.tick-(p.launch_tick||0),hz,4,7),x-(p.direction||1)*width/2,bottom-lift-height,width,height,p.direction);
  }
  if(p.kind==='MOLOTOV') {
    if(p.launch_tick!=null&&state.tick<p.launch_tick)return true;
    const width=m.characterHeight*.14,height=m.characterHeight*.24,arc=molotovArcHeight(p);
    return drawUltimateEffect(renderer,'fire',4+cycle(state.tick-(p.launch_tick||0),hz,2,8),x-(p.direction||1)*width/2,m.groundY+m.characterHeight*.06-arc*m.characterHeight-height,width,height,p.direction);
  }
  if(p.kind==='BUBBLE') {
    const b=config.balance.specials.zemmour,w=m.pixelsPerUnit*b.bubble_width_units,h=m.characterHeight*b.bubble_height;
    const y=m.groundY-m.characterHeight*((p.surface_height||0)+b.bubble_bottom+b.bubble_height);
    return drawUltimateEffect(renderer,'zemmour',4+cycle(state.tick,hz,4,12),x-(p.direction||1)*w/2,y,w,h,p.direction);
  }
  return false;
}

export function molotovArcHeight(projectile) {
  const total=Math.max(projectile.initial_range||projectile.remaining_range||1,1e-6);
  const progress=Math.max(0,Math.min(1,1-projectile.remaining_range/total));
  const arc=(1-progress)*.72+4*progress*(1-progress)*.65;
  // Arène : départ à la hauteur du lanceur, arrivée sur la surface visée (balcon ou scène).
  return projectile.landing_height==null?arc:arc+(1-progress)*(projectile.launch_height||0)+progress*projectile.landing_height;
}
