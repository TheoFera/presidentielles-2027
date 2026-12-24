import { drawFixedWorld } from '../carte/fixed-world.js';
import { prepareVehicleAtlas, drawVehiclePrompts } from '../carte/vehicles.js';
import { drawCampaignScenery, drawCampaignMarkers } from '../interface/campaign.js';
import { ringDelta, wrap, zoneAt } from '../../simulation/world.js';
import { interpolatedPlayerX } from './player-position.js';
import { drawInfrastructure, drawBanknote, drawSiteRequirements } from '../carte/infrastructure.js';
import { drawBuildingShutters } from '../carte/building-shutters.js';
import { drawClosureSquads } from '../personnages/closure-squads.js';
import { drawTractPiles } from '../carte/tract-pile.js';
import { drawCombatEffects } from '../effets/combat-effects.js';
import { drawMeetingForeground, drawMeetingWaves, drawTerritoryFlags, isOnMeetingStage } from '../carte/electoral.js';
import { drawDebate } from '../debat/match.js';
import { VisualAssets } from './visual-assets.js';
import { installSpriteDrawing, spriteBitmapLoader, spriteBitmapsSupported, spriteBitmapsWanted, spriteReductionWanted, spriteScaleFor } from './sprite-bitmaps.js';
import { APP_BUILD } from '../../app-build.js';
import { visualManifest } from './visual-manifest.js';
import { drawIllustratedCharacter, meetingCrowdRow } from '../personnages/illustrated-characters.js';
import { preloadWorld } from '../carte/illustrated-world.js';
import { prepareBuildingImage } from '../carte/illustrated-buildings.js';
import { drawMoneyPickups, drawMoneyFeedback } from '../carte/money.js';
import { CrowdSpacing } from './crowd-spacing.js';
import { npcEntryProgress, entryPath } from '../personnages/npc-entry.js';
import { drawPersuasionFeedback } from '../effets/persuasion-feedback.js';
import { prepareMinorFrames, prepareAtlasFrames, prepareAtlasBitmaps, prepareAtlasFramesInBackground, releasePreparedAtlasSource } from '../personnages/minor-sprite-images.js';
import { minorCombatAtlases, minorExtraAtlases, minorStandingAtlases } from '../personnages/minor-animation-sprites.js';
import { ultimateGuardAtlases } from '../effets/ultimate-guard-sprites.js';
import { minorUltimateAtlases } from '../effets/minor-ultimate-art.js';
import { candidateOpacity, flattenScale } from '../personnages/candidate-visibility.js';
import { PRESS_ATLASES } from '../personnages/press-atlases.js';
import { SERVICE_ORDER_ATLASES } from '../personnages/service-order-atlases.js';
import { drawPressCone, drawPressWarning } from '../personnages/press-sprites.js';

async function prepareImage(id, image, bitmaps = true) {
  // Let the browser paint and handle input between preparation jobs.
  await new Promise(resolve => setTimeout(resolve, 0));
  // Sans bitmaps (?bitmaps=0) : découpes en canevas et planche gardée, comme avant le 15/10.
  const prepareAtlas = bitmaps ? prepareAtlasBitmaps : prepareAtlasFrames;
  let preparedOnly = false;
  const pressAtlas = PRESS_ATLASES.find(atlas => atlas.sprite === id);
  if (pressAtlas) { await prepareAtlas(image, pressAtlas); preparedOnly = true; }
  if (id.startsWith('minor-')) { prepareMinorFrames(image, id.slice(6)); preparedOnly = true; }
  const ultimateGuard = Object.values(ultimateGuardAtlases).find(atlas => atlas.sprite === id);
  if (ultimateGuard) { await prepareAtlas(image, ultimateGuard); preparedOnly = true; }
  for (const atlas of Object.values(minorUltimateAtlases)) if (atlas.sprite === id) {
    await prepareAtlas(image, atlas); preparedOnly = true;
  }
  if (id.startsWith('character-minor-')) {
    const [faction, sheet] = id.slice('character-minor-'.length).split('-');
    if (sheet === 'locomotion') {
      await prepareAtlas(image, minorExtraAtlases[faction].guardIdle);
      await prepareAtlas(image, minorExtraAtlases[faction].guardWalk);
    } else await prepareAtlas(image, sheet === 'combat' ? minorCombatAtlases[faction] : minorExtraAtlases[faction]?.[sheet]);
    if (minorStandingAtlases[faction]?.sprite === id) await prepareAtlas(image, minorStandingAtlases[faction]);
    preparedOnly = true;
  }
  // Service d'ordre : découpes préparées en arrière-plan dès le chargement, et non à la première apparition
  // d'une tenue en pleine partie (0,2 à 0,5 s de gel sur un téléphone lent). Sans arrière-plan possible : comme avant.
  // Une fois toutes les découpes prêtes, la planche entière est libérée (28 tenues : 168 Mio en résolution
  // d'origine) ; la marche dessine alors la première découpe (service-order-sprites.js).
  if (bitmaps && id.startsWith('security-so-')) {
    const jobs = [];
    for (const atlas of Object.values(SERVICE_ORDER_ATLASES)) {
      for (const sheet of [atlas, atlas.building]) if (sheet?.isolated && sheet.sprite === id) jobs.push(prepareAtlasFramesInBackground(image, sheet));
    }
    if (jobs.length && (await Promise.all(jobs)).every(Boolean)) preparedOnly = true;
  }
  if (id.startsWith('riders-') || id === 'vehicles') prepareVehicleAtlas(id, image);
  if (id.startsWith('building-')) prepareBuildingImage(image);
  return preparedOnly && bitmaps ? releasePreparedAtlasSource(image) : image;
}

export function compositionMetrics(config, width, height) {
  const ratios = config.layout.visual_layout;
  return {
    width, height, groundY: height * ratios.player_ground_y_ratio,
    groundThickness: height * ratios.visible_ground_thickness_ratio,
    characterHeight: height * ratios.character_height_ratio,
    anchorX: width * ratios.camera_anchor_x_ratio,
    pixelsPerUnit: width / config.prototype.world.units_per_screen * config.balance.camera.default_zoom,
  };
}

export class WorldRenderer {
  constructor(canvas, config) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.config = config;
    this.p = config.prototype.presentation;
    // Même protection mémoire sur téléphone web, depuis l'écran d'accueil et dans l'application.
    this.mobileRendering = APP_BUILD || !!window.matchMedia?.('(any-pointer: coarse)').matches;
    // ?bitmaps=0 : images ordinaires, pour comparer (sprite-bitmaps.js).
    this.spriteBitmaps = spriteBitmapsWanted();
    let loadImage = null;
    if (this.mobileRendering && this.spriteBitmaps && spriteBitmapsSupported()) {
      installSpriteDrawing();
      // Application Android et iPhone/iPad : planches réduites selon l'écran (mémoire). Ailleurs : résolution d'origine.
      const reduce = spriteReductionWanted(APP_BUILD);
      const screenHeight = Math.min(screen.width, screen.height) * Math.min(window.devicePixelRatio || 1, this.p.max_pixel_ratio);
      loadImage = spriteBitmapLoader(reduce ? spriteScaleFor(screenHeight) : 1);
    }
    this.assets = new VisualAssets(visualManifest, {limit: 80, concurrency: this.mobileRendering ? 4 : 8,
      prepareImage: (id, image) => prepareImage(id, image, this.spriteBitmaps), loadImage});
    this.width = this.p.reference_width;
    this.height = this.p.reference_height;
    this.metrics = compositionMetrics(config, this.width, this.height);
    this.cameraX = null;
    this.followedId = null;
    this.crowd = new CrowdSpacing();
    this.resize();
    this.resizeObserver = new ResizeObserver(() => this.resize());
    this.resizeObserver.observe(canvas);
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const pixelRatio = Math.min(window.devicePixelRatio || 1, this.p.max_pixel_ratio);
    const width = Math.max(1, Math.round(rect.width * pixelRatio));
    const height = Math.max(1, Math.round(rect.height * pixelRatio));
    if (this.canvas.width !== width) this.canvas.width = width;
    if (this.canvas.height !== height) this.canvas.height = height;
    // Même échelle sur les deux axes, quelle que soit la forme de l'écran.
    this.height = this.width * height / width;
    this.metrics = compositionMetrics(this.config, this.width, this.height);
  }

  resetCamera() { this.cameraX = null; this.combatPoseTracker?.clear(); this.melenchonMotionTracker?.clear(); this.scarfTransitionTracker?.clear(); this.scarfTransitionBodies?.clear(); this.scarfTransitionHeld?.clear(); }

  draw(state, previous, alpha, elapsed, debug = false) {
    if (state.phase === 'FIRST_ROUND_DEBATE') { drawDebate(this, state.debate, previous.debate, alpha); return; }
    const campaignDebate = state.campaign_events?.find(e => e.status === 'ACTIVE' && e.debate && e.participants.includes(state.local_candidate_id));
    if (campaignDebate) { drawDebate(this, campaignDebate.debate, previous.campaign_events?.find(e => e.id === campaignDebate.id)?.debate || campaignDebate.debate, alpha); return; }
    const ctx = this.ctx;
    const m = this.metrics;
    const screenUnits = this.width / m.pixelsPerUnit;
    const candidate = state.candidates.find(c => c.id === state.local_candidate_id);
    const playerX = interpolatedPlayerX(state, previous, candidate, alpha);
    const lookAhead = candidate.axis * this.config.balance.camera.look_ahead_ratio * this.config.prototype.world.units_per_screen;
    if (this.cameraX === null || this.followedId !== candidate.id) this.cameraX = playerX;
    this.followedId = candidate.id;
    const smoothing = 1 - Math.pow(1 - this.config.balance.camera.follow_smoothing, elapsed * this.p.smoothing_reference_hz);
    this.cameraX = wrap(this.cameraX + ringDelta(this.cameraX, playerX + lookAhead, state.world.length) * smoothing, state.world.length);
    this.screenX = x => m.anchorX + ringDelta(this.cameraX, x, state.world.length) * m.pixelsPerUnit;
    // Crop the whole scene around the player and ground, preserving their screen anchors.
    // `zoomBoost` : plan rapproché de la scène d'ouverture (presentation/interface/campaign-intro.js).
    const zoom = (this.config.balance.camera.framing_zoom ?? 1) * (this.zoomBoost || 1);
    const scaleX = this.canvas.width / this.width;
    const scaleY = this.canvas.height / this.height;
    ctx.setTransform(scaleX * zoom, 0, 0, scaleY * zoom,
      scaleX * m.anchorX * (1 - zoom), scaleY * m.groundY * (1 - zoom));
    // Visible logical coordinates after framing, with two physical pixels of
    // safety for image filtering at the canvas edge. No resolution reduction.
    const padding = 2 / (scaleX * zoom);
    this.visibleWorld = { left: m.anchorX * (1 - 1 / zoom) - padding,
      right: m.anchorX + (this.width - m.anchorX) / zoom + padding };
    ctx.imageSmoothingEnabled = false;
    const zone = zoneAt(state.world, playerX);
    preloadWorld(this, state, zone);
    const palette = this.p.biome_palettes[zone.biome_id];
    // Les tuiles couvrent tout l'écran, bord à bord et prolongées en haut et en bas : le ciel n'est peint
    // que pour le décor de secours (une surface plein écran en moins par image pour la carte graphique).
    // drawFixedWorld ne dessine rien quand il renvoie false.
    this.fixedWorldActive = drawFixedWorld(this, state);
    // Tant qu'une tuile de la carte n'est pas chargée : décor de secours dessiné par le code.
    if (!this.fixedWorldActive) {
      ctx.fillStyle = palette.sky;
      ctx.fillRect(0, 0, this.width, this.height);
      this.drawFarScenery(state, palette);
      for (const subzone of state.world.subzones) {
        const left = this.screenX(subzone.start);
        const span = subzone.width * m.pixelsPerUnit;
        if (left - span * 0.2 > this.width || left + span * 1.2 < 0) continue;
        this.drawZone(subzone, left, this.p.biome_palettes[subzone.biome_id], state);
      }
      drawCampaignScenery(this, state);
    }
    if (!this.fixedWorldActive) drawInfrastructure(this, state);
    this.buildingShutterTick = previous.tick + (state.tick - previous.tick) * alpha;
    drawBuildingShutters(this, state);
    drawTractPiles(this, state);
    // Sur la fresque, les panneaux d'information passent devant le coffre du rideau.
    if (this.fixedWorldActive) drawInfrastructure(this, state);
    // La carte fixe dessine elle-même trottoir et chaussée.
    if (!this.fixedWorldActive) {
      ctx.fillStyle = this.p.ground_edge;
      ctx.fillRect(0, m.groundY, this.width, 2);
      ctx.fillStyle = this.p.ground_tone;
      ctx.fillRect(0, m.groundY + 2, this.width, m.groundThickness - 2);
      // The final margin shares the sky colour: no road, water or decorative foreground.
      ctx.fillStyle = palette.sky;
      ctx.fillRect(0, m.groundY + m.groundThickness, this.width, this.height);
    }
    // Anciennes positions par identifiant : refaites seulement quand l'état précédent change (à chaque pas).
    if (this.oldPositionsOf !== previous) {
      this.oldPositionsOf = previous;
      this.oldPositions = new Map();
      for (const n of previous.npcs) this.oldPositions.set(n.id, n);
      for (const unit of previous.temporary_units || []) this.oldPositions.set(unit.id, unit);
      for (const c of previous.candidates) if (!this.oldPositions.has(c.id)) this.oldPositions.set(c.id, c);
    }
    const oldPositions = this.oldPositions;
    this.pressAlpha = alpha;
    drawPressCone(this, state);
    // La foule d'un meeting est dessinée du fond vers l'avant pour que les rangs se chevauchent proprement.
    const visible = entity => Math.abs(ringDelta(this.cameraX, entity.x, state.world.length)) <= screenUnits * 0.6;
    const rows = new Map();
    // Une recrue de raid entrée dans le local n'est plus visible jusqu'à sa sortie en service d'ordre.
    const npcs = state.npcs.filter(npc => {
      if (!visible(npc) || (['JOIN_RAID', 'JOIN_GUARD'].includes(npc.task?.kind) && npc.task.phase === 'INSIDE')) return false;
      rows.set(npc, meetingCrowdRow(npc, state));
      return true;
    }).sort((a, b) => rows.get(a) - rows.get(b));
    const entities = [...npcs, ...state.temporary_units, ...state.candidates.filter(c => !c.eliminated && !c.disappeared && c.id !== candidate.id), ...(!candidate.eliminated && !candidate.disappeared ? [candidate] : [])];
    // Deux PNJ immobiles ne restent pas l'un sur l'autre : écart d'environ une demi-silhouette.
    this.crowd.update(state, m.characterHeight * this.p.npc_height_multiplier * 0.3 / m.pixelsPerUnit);
    this.personMarks = new Map();
    const drawEntities = group => {
      for (const entity of group) {
        const old = oldPositions.get(entity.id) || entity;
        const x = entity.id === candidate.id ? playerX : wrap(old.x + ringDelta(old.x, entity.x, state.world.length) * alpha + this.crowd.offset(entity.id), state.world.length);
        // Un PNJ qui s'écarte d'un voisin fait un vrai pas : animation de marche dans le sens du décalage.
        const step = this.crowd.stepping(entity.id);
        this.personMarks.set(entity.id, { x: this.screenX(x), facing: entity.facing < 0 ? -1 : 1 });
        const entry = entering.get(entity.id);
        if (entry === undefined) { this.drawPerson(step ? { ...entity, moving: true, facing: step } : entity, this.screenX(x), state); continue; }
        // Nouveau PNJ : il monte du bas de l'écran en marchant, puis tourne pour rejoindre sa place.
        // Il arrive du côté opposé à son regard, pour finir tourné comme dans la simulation.
        const facing = entity.facing < 0 ? -1 : 1;
        const path = entryPath(entry, state.tick / tickHz);
        this.metrics = { ...m, groundY: m.groundY + entryRise * path.lift - entryBob * path.bob };
        this.drawPerson({ ...entity, moving: true, facing }, this.screenX(x) - facing * entrySide * path.side, state);
        this.metrics = m;
      }
    };
    const tickHz = this.config.balance.simulation_architecture.fixed_tick_hz;
    const entering = npcEntryProgress(state, tickHz, alpha);
    const npcHeight = m.characterHeight * this.p.npc_height_multiplier;
    const entryRise = (this.height - m.groundY) / zoom + npcHeight * 1.2;
    const entrySide = npcHeight * 1.6, entryBob = npcHeight * 0.035;
    const stage = [], street = [], arrivals = [];
    for (const entity of entities) {
      if (!visible(entity)) continue;
      if (isOnMeetingStage(entity, this.config, state)) stage.push(entity);
      else if (entering.has(entity.id)) arrivals.push(entity);
      else street.push(entity);
    }
    // Les rangs 2 et 3 d'une foule (meeting, rassemblement) sont plus bas, donc plus proches :
    // ils passent devant les candidats, qui marchent sur la ligne du rang 1 (tri stable).
    street.sort((a, b) => (rows.get(a) || 1) - (rows.get(b) || 1));
    drawEntities(stage);
    drawMeetingForeground(this, state);
    // Ceux qui arrivent passent devant : ils viennent du premier plan.
    drawEntities(street);
    drawClosureSquads(this, state, screenUnits);
    drawEntities(arrivals);
    drawPressWarning(this, state);
    drawPersuasionFeedback(this, state);
    drawMeetingWaves(this, state, alpha);
    drawMoneyPickups(this, state);
    drawBanknote(this, state, drawSiteRequirements(this, state));
    drawVehiclePrompts(this, state);
    drawMoneyFeedback(this, state);
    drawCombatEffects(this, state, debug);
    drawCampaignMarkers(this, state);
    if (debug) this.drawDebug(state, candidate);
  }

  drawFarScenery(state, palette) {
    const ctx = this.ctx;
    const ground = this.metrics.groundY;
    ctx.fillStyle = palette.far;
    // Repeating distant blocks use a world-periodic coordinate, so the seam never pops.
    const spacing = this.width / 8;
    const phase = this.cameraX / state.world.length * Math.PI * 2;
    const offset = Math.sin(phase) * this.width * this.p.background_parallax_ratio;
    for (let i = -3; i < 12; i++) {
      const h = 70 + ((i + 24) % 4) * 23;
      ctx.fillRect(i * spacing - offset, ground - h - 50, spacing - 15, h + 50);
    }
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = palette.accent;
    ctx.fillRect(0, ground - 77, this.width, 77);
    ctx.globalAlpha = 1;
  }

  drawZone(zone, left, palette, state) {
    const ctx = this.ctx;
    const m = this.metrics;
    const width = zone.width * m.pixelsPerUnit;
    // Ordinary architecture, never the seven future gameplay buildings.
    for (const block of state.world.scenery.filter(s => s.subzone_id === zone.id)) {
      const x = left + (block.x - zone.start) * m.pixelsPerUnit;
      const h = this.p.building_height_ratios[block.variant] * this.height;
      const w = this.p.building_width_ratios[block.variant] * width;
      const top = m.groundY - h;
      const rural = ['campagne', 'retraites'].includes(zone.biome_id);
      ctx.fillStyle = this.p.building_edge;
      ctx.fillRect(x - 3, top - 4, w + 6, h + 4);
      ctx.fillStyle = this.p.building_tone;
      ctx.fillRect(x, top, w, h);
      if (rural) {
        ctx.fillStyle = palette.accent;
        ctx.beginPath(); ctx.moveTo(x - 10, top + 8); ctx.lineTo(x + w / 2, top - 24); ctx.lineTo(x + w + 10, top + 8); ctx.fill();
      } else {
        ctx.fillStyle = palette.accent; ctx.fillRect(x - 4, top - 4, w + 8, 10);
      }
      ctx.fillStyle = this.p.window_tone;
      for (let row = 0; row < 3; row++) {
        for (let col = 0; col < 3; col++) {
          ctx.fillRect(x + 18 + col * (w - 36) / 3, top + 29 + row * (h - 96) / 3, (w - 60) / 3, 26);
        }
      }
      ctx.fillStyle = this.p.building_edge;
      ctx.fillRect(x + w * 0.36, m.groundY - 58, w * 0.28, 58);
      ctx.fillStyle = palette.sky;
      ctx.fillRect(x + w * 0.48, m.groundY - 35, 3, 5);
      if (zone.biome_id === 'periurbain_usine') {
        ctx.fillStyle = this.p.building_edge; ctx.fillRect(x + w * 0.72, top - 51, 21, 47);
      }
    }
    // One low-detail meeting place around each social point.
    const center = left + width * 0.5;
    if (zone.biome_id === 'banlieue' && zone.local_index === 1) {
      ctx.fillStyle = this.p.building_edge;
      ctx.fillRect(center - 90, m.groundY - 132, 5, 130); ctx.fillRect(center + 85, m.groundY - 132, 5, 130);
      ctx.fillStyle = palette.accent; ctx.fillRect(center - 101, m.groundY - 139, 202, 15);
      ctx.fillStyle = this.p.building_tone; ctx.fillRect(center - 91, m.groundY - 52, 182, 35);
    } else {
      this.drawTree(left + width * 0.37, m.groundY, palette);
      ctx.fillStyle = this.p.building_edge;
      ctx.fillRect(center + 30, m.groundY - 26, 55, 7); ctx.fillRect(center + 34, m.groundY - 19, 5, 19); ctx.fillRect(center + 75, m.groundY - 19, 5, 19);
    }
    // Discreet diegetic zone sign, well above the people. No HUD banner.
    // The new neutral service occupies this space; lift only the obscured street sign.
    const hasPrinter = state.buildings.some(b => b.type === 'imprimerie' && b.subzone_id === zone.id);
    const labelGroundOffset = hasPrinter ? this.p.infrastructure.height_ratio * this.height + 56 : 210;
    ctx.textAlign = 'center';
    ctx.font = '600 13px system-ui'; ctx.fillStyle = '#56665e';
    ctx.fillText(zone.biome_name.toLocaleUpperCase('fr-FR'), center, m.groundY - labelGroundOffset);
    ctx.font = '11px system-ui';
    ctx.fillText(zone.concept, center, m.groundY - labelGroundOffset + 19);
    if (zone.local_index === 1) {
      ctx.font = '10px system-ui'; ctx.fillStyle = palette.accent;
      ctx.fillText(palette.landmark, center, m.groundY - labelGroundOffset + 40);
    }
  }

  drawTree(x, ground, palette) {
    const ctx = this.ctx;
    ctx.fillStyle = this.p.building_edge;
    ctx.fillRect(x - 5, ground - 113, 10, 113);
    ctx.fillStyle = palette.accent;
    ctx.fillRect(x - 34, ground - 148, 68, 42);
    ctx.fillRect(x - 22, ground - 170, 46, 28);
    ctx.fillRect(x - 43, ground - 134, 86, 21);
  }

  drawPerson(entity, x, state) {
    // Ippon (seoi-nage) : l'adversaire, chargé sur le dos de Riner, bascule par-dessus son épaule,
    // jambes en l'air, et retombe à plat dos de l'autre côté. Ensuite, la pose au sol du K.-O. prend le relais.
    const thrown = entity.ippon_throw;
    if (thrown && state.tick < thrown.end_tick && !entity._thrown) {
      const p = Math.max(0, (state.tick - thrown.start_tick) / Math.max(1, thrown.end_tick - thrown.start_tick)), { ctx, metrics: m } = this;
      const side = Math.sign(thrown.from_offset || 1), ease = p * p * (3 - 2 * p);
      const sx = x + thrown.from_offset * (1 - ease) * m.pixelsPerUnit, lift = Math.sin(Math.PI * p) * .6;
      const ground = m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06), centre = ground - m.characterHeight * (lift + .45);
      // Quart de tour puis un peu plus : il arrive allongé, le dos sur le tapis.
      ctx.save(); ctx.translate(sx, centre); ctx.rotate(-side * Math.PI * .5 * Math.min(1, p * 1.25)); ctx.translate(-sx, -centre);
      // L'ombre au sol tournerait avec le corps : on la masque pendant le vol.
      ctx.beginPath(); ctx.rect(sx - m.characterHeight * 3, ground - m.characterHeight * 4, m.characterHeight * 6, m.characterHeight * 4 - Math.min(4, lift * m.characterHeight)); ctx.clip();
      // Pendant le vol, il est dessiné saisi (pose touchée), pas déjà couché.
      try { this.drawPerson({ ...entity, _thrown: true, is_ko: false, debate_hp: Math.max(1, entity.debate_hp || 0), combat: { ...entity.combat, height: lift, stun_ticks: Math.max(1, entity.combat?.stun_ticks || 0), knockback_velocity: 0, knockdown_tick: null } }, sx, state); } finally { ctx.restore(); }
      return;
    }
    const opacity = candidateOpacity(entity, state, this.config);
    if (opacity <= 0) return;
    const scale = flattenScale(entity, state.tick), { ctx, metrics: m } = this;
    if (opacity === 1 && scale.x === 1 && scale.y === 1) { this.drawVisiblePerson(entity, x, state); return; }
    const feet = m.groundY + m.characterHeight * (m.groundOffsetRatio ?? .06) - (entity.combat?.height || 0) * m.characterHeight;
    ctx.save();
    ctx.globalAlpha *= opacity;
    ctx.translate(x, feet); ctx.scale(scale.x, scale.y); ctx.translate(-x, -feet);
    try { this.drawVisiblePerson(entity, x, state); } finally { ctx.restore(); }
  }

  drawVisiblePerson(entity, x, state) {
    if (drawIllustratedCharacter(this, entity, x, state)) return;
    const ctx = this.ctx;
    const candidate = entity.role === 'CANDIDAT';
    const height = this.metrics.characterHeight * (candidate ? 1 : this.p.npc_height_multiplier);
    const pixel = height / 27;
    const ground = this.metrics.groundY - (entity.combat?.height || 0) * this.metrics.characterHeight;
    const faction = entity.presentation_name === 'Journaliste' ? { color: '#566477', symbol: 'TV' } : this.p.factions[entity.faction_id];
    const recentlyHit = state.tick - (entity.combat?.last_hit?.tick ?? -100) < 3 && entity.combat?.last_hit?.target_id === entity.id;
    const tone = recentlyHit ? '#eee5c8' : entity.role === 'CRS' ? '#394b61' : faction?.color || this.p.neutral_tone;
    const time = state.tick / this.config.balance.simulation_architecture.fixed_tick_hz;
    const walk = entity.moving ? Math.sin(time * this.p.animation_walk_hz * Math.PI * 2) : 0;
    const swing = Math.round(walk * 2);
    const persuading = entity.persuasion_target_ids?.length > 0;
    const celebrating = ['SYMPATHISANT', 'MILITANT'].includes(entity.role) && !entity.combat?.engaged && state.buildings.some(b => b.type === 'meeting'
      && b.state === 'ACTIVE' && b.owner_id === entity.faction_id && b.subzone_id === zoneAt(state.world, entity.x).id && b.meeting_until_tick > state.tick);
    ctx.save();
    ctx.translate(Math.round(x), Math.round(ground));
    ctx.globalAlpha = entity.role === 'DEMOBILISE' ? 0.55 : entity.role === 'HOLOGRAMME' ? 0.48 : 1;
    ctx.fillStyle = '#32403a25';
    ctx.fillRect(-8 * pixel, (entity.combat?.height || 0) * this.metrics.characterHeight - pixel, 16 * pixel, pixel);
    ctx.scale(pixel, pixel);
    const rect = (x, y, w, h, color) => { ctx.fillStyle = color; ctx.fillRect(x, y, w, h); };
    const outline = this.p.outline_tone;
    const attack = state.attacks.find(a => a.owner_id === entity.id);
    const windup = attack && attack.elapsed_ticks < attack.windup_ticks;
    if (entity.combat?.stun_ticks > 0) ctx.transform(1, 0, -(entity.combat.knockback_velocity > 0 ? 0.12 : -0.12), 1, 0, 0);
    // Two legs, shoes, two arms, torso and a stepped pixel head.
    rect(-4 - Math.max(0, swing), -10, 4, 10 - Math.max(0, -swing), outline);
    rect(1 + Math.max(0, swing), -10, 4, 10 - Math.max(0, swing), outline);
    rect(-5 - Math.max(0, swing), -2 - Math.max(0, -swing), 5, 2, outline);
    rect(1 + Math.max(0, swing), -2 - Math.max(0, swing), 5, 2, outline);
    rect(-5, -20, 11, 12, outline);
    rect(-4, -19, 9, 10, tone);
    rect(-8, -19 + swing, 3, 10, outline);
    rect(-7, -18 + swing, 2, 6, tone);
    rect(-7, -12 + swing, 2, 3, this.p.skin_tone);
    const raised = celebrating ? -5 + Math.round(Math.sin(time * 7)) : persuading || entity.task?.phase === 'PICKUP'
      || entity.handoff_until_tick > state.tick ? -3 : -swing;
    rect(6, -19 + raised, 3, 10, outline);
    rect(6, -18 + raised, 2, 6, tone);
    rect(6, -12 + raised, 2, 3, this.p.skin_tone);
    rect(-4, -26, 9, 7, outline);
    rect(-3, -27, 7, 1, outline);
    rect(-3, -25, 7, 5, this.p.skin_tone);
    rect(-3, -26, 7, 2, candidate ? '#bbbdb6' : outline);
    rect(entity.facing > 0 ? 2 : -3, -23, 1, 1, outline);
    rect(entity.facing > 0 ? 4 : -4, -23, 1, 2, this.p.skin_tone);
    if (candidate || ['SYMPATHISANT', 'MILITANT', 'SERVICE_D_ORDRE', 'HOLOGRAMME', 'CRS'].includes(entity.role)) {
      ctx.fillStyle = '#fff9e9'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = `bold ${candidate ? 6 : 5}px monospace`;
      const symbol = { MILITANT: 'M', SYMPATHISANT: 'S', SERVICE_D_ORDRE: 'SO', HOLOGRAMME: 'M', CRS: 'CRS' };
      ctx.font = `bold ${entity.role === 'CRS' ? 3.7 : entity.role === 'SERVICE_D_ORDRE' ? 4.3 : candidate ? 6 : 5}px monospace`;
      ctx.fillText(candidate ? faction.symbol : symbol[entity.role], 0.5, -14);
    }
    if (entity.role === 'MILITANT' || entity.task?.phase === 'PICKUP') {
      rect(7, -16, 4, 6, this.p.infrastructure.paper_tone);
      rect(8, -15, 2, 1, tone); rect(8, -13, 2, 1, tone);
    }
    if (entity.role === 'SERVICE_D_ORDRE') {
      rect(entity.facing > 0 ? 10 : -11, -24, 2, 16, '#595143');
      rect(-4, -27, 9, 3, tone);
    }
    if (entity.role === 'CRS') { rect(entity.facing > 0 ? 8 : -12, -23, 5, 18, '#718295'); rect(-4, -27, 9, 3, '#344456'); }
    if (attack) {
      const direction = attack.direction;
      const reach = windup ? 5 : attack.strong ? 17 : attack.step === 2 ? 13 : 11;
      const y = windup ? -21 : attack.strong ? -16 : -19;
      rect(direction > 0 ? 5 : -reach, y, reach - 3, attack.strong ? 5 : 3, outline);
      rect(direction > 0 ? reach - 1 : -reach, y, 4, attack.strong ? 5 : 3, this.p.skin_tone);
      if (!windup && attack.strong) rect(direction > 0 ? reach + 4 : -reach - 4, y - 2, 2, 9, '#fff2c5');
    }
    ctx.restore();
    // Persuasion et conversion : voir persuasion-feedback.js.
    this.personMarks?.set(entity.id, { x, feetY: ground, height, facing: entity.facing < 0 ? -1 : 1 });
  }

  drawDebug(state, candidate) {
    const ctx = this.ctx;
    const m = this.metrics;
    const x = this.screenX(candidate.x);
    const radius = this.config.prototype.persuasion.radius_units * m.pixelsPerUnit;
    ctx.save();
    const assets = this.assets.status();
    ctx.font = '11px system-ui'; ctx.fillStyle = '#273b40'; ctx.textAlign = 'left';
    ctx.fillText(`Visuels : ${assets.loaded} chargés · ${assets.pending} en attente · ${assets.failed.length} absents · Zone ${this.artZone + 1}`, 14, 125);
    ctx.strokeStyle = '#b34c55'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(m.anchorX, 0); ctx.lineTo(m.anchorX, m.groundY); ctx.stroke();
    ctx.strokeRect(x - radius, m.groundY - m.characterHeight - 22, radius * 2, m.characterHeight + 22);
    for (const zone of state.world.subzones) {
      const zx = this.screenX(zone.start);
      if (zx < 0 || zx > this.width) continue;
      ctx.strokeStyle = '#7b8d79'; ctx.beginPath(); ctx.moveTo(zx, 160); ctx.lineTo(zx, m.groundY); ctx.stroke();
    }
    ctx.setLineDash([]); ctx.font = '10px monospace'; ctx.textAlign = 'center'; ctx.fillStyle = '#35483e';
    for (const npc of state.npcs) {
      const nx = this.screenX(npc.x);
      if (nx < 0 || nx > this.width) continue;
      ctx.fillText(npc.id, nx, m.groundY - m.characterHeight * this.p.npc_height_multiplier - 25);
    }
    ctx.restore();
  }
}
