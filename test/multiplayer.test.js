import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createMultiplayerHandler, sanitizeCommands } from '../scripts/multiplayer-server.mjs';
import { campaignConfig } from '../scripts/validate-campaign.mjs';
import { GameSimulation } from '../src/simulation/game-simulation.js';
import { CampaignStyleSystem, CAMPAIGN_STYLES } from '../src/simulation/campaign-styles.js';
import { lanAddresses, connectionInfo } from '../scripts/lan-addresses.mjs';
import { PeerSession, encodeInvitation, decodeInvitation, describeAddresses, addressSummary, sameNetwork } from '../src/network/peer-session.js';
import { stateDelta, applyStateDelta, presentationState, encodePresentationState, encodeStateDelta } from '../src/network/state-stream.js';
import { outgoingCommands } from '../src/network/shared-commands.js';
import { LocalHumanController, AIController } from '../src/simulation/controllers.js';
import { startDebate, finishDebate, finishSprint } from '../src/simulation/match-lifecycle.js';
import { qrFrames, QrCollector } from '../src/network/qr-transfer.js';
import { chooseCandidate, candidatesReady, closeRoom, startRoom, joinable, setDebateOptions, setRoomPause } from '../src/network/lobby.js';

test('Les vues partagent uniquement une géométrie immuable et restent isolées de la simulation', () => {
  const sim = new GameSimulation(campaignConfig(), 2027);
  const first = sim.getState({ presentation: true });
  const second = sim.getState({ presentation: true });
  assert.deepEqual(first, { ...sim.getState(), campaign_snapshot: null });
  assert.equal(first.world, second.world);
  assert.notEqual(first.world, sim.state.world);
  assert.throws(() => { first.world.subzones[0].start = -1; }, TypeError);
  // Deux vues successives partagent leurs parties inchangées (lecture seule) ;
  // aucune n'est reliée à la simulation.
  assert.equal(first.candidates, second.candidates);
  assert.notEqual(first.candidates, sim.state.candidates);
  first.candidates[0].money = -1;
  assert.notEqual(first.candidates[0].money, sim.state.candidates[0].money);
  const saved = sim.exportSnapshot();
  sim.importSnapshot(saved);
  const restored = sim.getState({ presentation: true });
  assert.notEqual(restored.world, first.world);
  assert.deepEqual(restored.world, first.world);
  // Full saves retain the existing independent, editable snapshot contract.
  const full = sim.getState();
  full.world.subzones[0].start = -1;
  assert.notEqual(sim.state.world.subzones[0].start, -1);
});

test('Les QR animés se reconstruisent dans le désordre, sans mélanger deux invitations', async () => {
  const offer = encodeInvitation({ type: 'offer', id: 'test-qr', description: { type: 'offer', sdp: Array.from({ length: 900 }, (_, i) => `candidate:${i}`).join('\n') } });
  const frames = await qrFrames(offer);
  assert.ok(frames.length > 1);
  const collector = new QrCollector();
  const other = await qrFrames(encodeInvitation({ type: 'answer', id: 'other', description: { type: 'answer', sdp: 'v=0' } }));
  await collector.add(frames.at(-1)); await collector.add(frames.at(-1));
  await collector.add(other[0]);
  let result;
  for (const frame of frames.slice(0, -1).reverse()) result = await collector.add(frame);
  assert.equal(result.value, offer);
  await assert.rejects(() => collector.add('https://example.com'));
  await assert.rejects(() => collector.add('P27Q:1:t:1:0:126:a'));
  await assert.rejects(() => collector.add('P27Q:1:t:1:0:1:corrompu'));
});

test('Le scan sait aussi relire des QR non compressés', async () => {
  const compressor = globalThis.CompressionStream;
  try {
    globalThis.CompressionStream = undefined;
    const value = 'P27:' + 'a'.repeat(700), frames = await qrFrames(value), collector = new QrCollector();
    let result; for (const frame of frames) result = await collector.add(frame);
    assert.equal(result.value, value);
  } finally { globalThis.CompressionStream = compressor; }
});

test('L’invitation directe conserve la description et refuse une réponse utilisée comme invitation', () => {
  const data = { type: 'offer', id: 'joueur-2', fingerprint: 'abc', description: { type: 'offer', sdp: 'v=0\r\na=candidate:1 local\r\n' } };
  const encoded = encodeInvitation(data);
  assert.deepEqual(decodeInvitation(encoded, 'offer'), { version: 3, ...data });
  assert.throws(() => decodeInvitation(encoded, 'answer'));
  assert.throws(() => decodeInvitation('un code invalide', 'offer'));
  assert.throws(() => decodeInvitation(encodeInvitation({ ...data, version: 1 }), 'offer'));
});

test('Le flux différentiel restitue la campagne, le duel et le résultat sans transmettre la sauvegarde interne', () => {
  const sim = new GameSimulation(campaignConfig(), 2027);
  let baseline, received;
  const transfer = () => {
    const delta = stateDelta(sim.state, baseline);
    baseline = delta.next;
    received = applyStateDelta(received, JSON.parse(JSON.stringify(delta.packet)));
    assert.deepEqual(received, encodePresentationState(sim.state));
    return JSON.stringify(delta.packet).length;
  };
  transfer(); startDebate(sim); transfer();
  const saved = JSON.stringify(sim.state.campaign_snapshot);
  assert.equal(sim.getState({ presentation: true }).campaign_snapshot, null);
  assert.equal(JSON.stringify(sim.state.campaign_snapshot), saved);
  sim.step([]);
  assert.ok(transfer() < JSON.stringify(sim.state).length / 5, 'Le duel ne retransmet pas le monde figé');
  finishDebate(sim, 'philippe'); transfer();
  sim.state.npcs.slice(0,60).forEach(n => { n.role = 'SYMPATHISANT'; n.faction_id = 'melenchon'; });
  sim.state.npcs.slice(60,90).forEach(n => { n.role = 'SYMPATHISANT'; n.faction_id = 'le_pen'; });
  finishSprint(sim); transfer();
  assert.equal(received.phase, 'RESULTS');
});

test('Un canal saturé attend, reprend ses fragments et conserve la base après une image ignorée', t => {
  const errors = [], snapshots = [];
  const host = new PeerSession({ ended: error => errors.push(error) }, 'test');
  const guest = new PeerSession({ ended: error => errors.push(error), snapshot: state => snapshots.push(state) }, 'test');
  guest.room = { phase: 'playing' };
  let saturated = true, maxBuffered = 0;
  const incoming = { readyState: 'open', bufferedAmount: 0 };
  const receiver = { connection: { close() {} } }; guest.bindChannel(receiver, incoming);
  const channel = { readyState: 'open', bufferedAmount: 0, send(text) {
    if (saturated) { const error = new Error('full'); error.name = 'OperationError'; throw error; }
    this.bufferedAmount += Buffer.byteLength(text); maxBuffered = Math.max(maxBuffered, this.bufferedAmount);
    incoming.onmessage({ data: text });
  } };
  const peer = { connection: { close() {} } }; host.bindChannel(peer, channel); host.peers.set('guest', peer);
  t.after(() => { host.close(); guest.close(); });
  const first = { tick: 1, text: 'é'.repeat(300000), campaign_snapshot: { huge: 'ignored' } };
  assert.equal(host.send(peer, 'snapshot', first), true);
  assert.equal(host.send(peer, 'snapshot', { ...first, tick: 2 }), false);
  assert.equal(host.send(peer, 'ping', {}), true);
  saturated = false;
  while (peer.outbox.length) { channel.bufferedAmount = 0; channel.onbufferedamountlow(); }
  assert.equal(snapshots.length, 1);
  assert.equal(snapshots[0].tick, 1);
  channel.bufferedAmount = 0;
  host.send(peer, 'snapshot', { ...first, tick: 3 });
  while (peer.outbox.length) { channel.bufferedAmount = 0; channel.onbufferedamountlow(); }
  assert.equal(snapshots[1].tick, 3);
  assert.equal(snapshots[1].text, first.text);
  assert.ok(maxBuffered < 65000);
  assert.deepEqual(errors, []);
});

test('Le flux allégé n’envoie que les changements, reste exact et ne modifie jamais l’état précédent de l’invité', () => {
  const sim = new GameSimulation(campaignConfig(), 2027);
  const ai = new AIController(sim.config);
  let baseline = null, received = null;
  const sizes = [];
  for (let i = 0; i < 1800; i++) {
    sim.step(sim.state.candidates.flatMap(c => ai.commands(sim.state, c.id)));
    if (i % 3) continue;
    const encoded = encodePresentationState(sim.getState({ presentation: true }), baseline);
    const packet = encodeStateDelta(encoded, baseline);
    const before = received && JSON.stringify(received);
    const next = applyStateDelta(received, JSON.parse(packet));
    if (before) assert.equal(JSON.stringify(received), before, 'l’état précédent sert à l’interpolation : intact');
    if (i % 150 === 0) assert.deepEqual(next, encoded);
    if (baseline) sizes.push(packet.length);
    received = next; baseline = encoded;
  }
  const average = sizes.reduce((a, b) => a + b) / sizes.length;
  assert.ok(average < 4000, `Envoi moyen trop lourd : ${average.toFixed(0)} octets`);
  assert.equal(received.spawn_timers, undefined);
  assert.equal(received.rng_state, undefined);
  assert.ok(received.npcs.every(n => !('roam_wait_ticks' in n)));
});

test('Le flux allégé gère arrivées, départs, réordonnancement, suppressions et nombres arrondis', () => {
  let baseline = null, received = null;
  const send = state => {
    const encoded = encodePresentationState(state, baseline);
    received = applyStateDelta(received, JSON.parse(encodeStateDelta(encoded, baseline)));
    assert.deepEqual(received, encoded);
    baseline = encoded;
    return encoded;
  };
  const state = { tick: 1, npcs: [{ id: 'a', x: 1.23456 }, { id: 'b', x: 2 }, { id: 'c', x: 3 }], list: [1, 2, 3], gone: true, nan: NaN };
  assert.equal(send(state).npcs[0].x, 1.235);
  assert.equal(received.nan, null);
  state.npcs.splice(1, 1); state.npcs.push({ id: 'd', x: 4, extra: { deep: [1, { v: 2 }] } });
  send(state);
  state.npcs.reverse(); state.npcs[0].extra.deep[1].v = 3; delete state.gone; state.list.push(4);
  send(state);
  state.npcs = []; state.list = [];
  send(state);
  state.npcs.push({ id: 7, x: 1 }, { id: '8', x: 2 });
  assert.equal(JSON.parse(encodeStateDelta(encodePresentationState(state, baseline), baseline)).npcs.length, 1, 'une liste vidée est renvoyée entière');
  send(state);
  assert.throws(() => applyStateDelta(received, { npcs: { k: {}, o: ['inconnu'] } }), /invalide/);
  assert.throws(() => applyStateDelta(null, {}), /invalide/);
});

test('L’encodage mutualisé produit exactement le format réseau existant, y compris les suppressions', () => {
  let baseline;
  const state = { tick: 0, nested: { value: 1 }, text: 'Élysée « test »\n"\\😀', values: [null, false, 0, -2.5], optional: undefined, campaign_snapshot: { secret: true } };
  for (let step = 0; step < 5; step++) {
    state.tick++;
    state.nested.value++;
    if (step === 1) state['clé"\\'] = { amount: 0.1 + 0.2 };
    if (step === 2) delete state.text;
    if (step === 3) { state.values = []; state.optional = null; }
    const reference = stateDelta(state, baseline);
    const encoded = encodePresentationState(state);
    assert.equal(encodeStateDelta(encoded, baseline), JSON.stringify(reference.packet));
    assert.deepEqual(encoded, reference.next);
    baseline = encoded;
  }
});

test('Deux invités partagent un encodage ; un invité en retard retrouve exactement le dernier état', t => {
  const errors = [], deliveries = [[], []], guests = [];
  const host = new PeerSession({ ended: error => errors.push(error) }, 'test');
  host.isHost = true;
  const peers = deliveries.map((snapshots, index) => {
    const guest = new PeerSession({ ended: error => errors.push(error), snapshot: state => snapshots.push(state) }, 'test');
    guests.push(guest); guest.room = { phase: 'playing' };
    const incoming = { readyState: 'open', bufferedAmount: 0 };
    guest.bindChannel({ connection: { close() {} } }, incoming);
    const peer = { connection: { close() {} } };
    host.bindChannel(peer, { readyState: 'open', bufferedAmount: 0, send: data => incoming.onmessage({ data }) });
    peer.connected = true; host.peers.set(`guest-${index}`, peer);
    return peer;
  });
  t.after(() => { host.close(); guests.forEach(guest => guest.close()); });
  let encodings = 0;
  const state = { tick: 1, value: { toJSON() { encodings++; return { count: state.tick, label: 'Même état' }; } } };
  host.broadcast('snapshot', state);
  assert.equal(encodings, 1);
  assert.equal(peers[0].baseline, peers[1].baseline);
  peers[1].channel.bufferedAmount = 40000;
  const slowBaseline = peers[1].baseline;
  state.tick = 2; state.newField = 'Nouveau';
  host.broadcast('snapshot', state);
  assert.equal(encodings, 2);
  assert.equal(peers[1].baseline, slowBaseline);
  assert.equal(deliveries[1].length, 1);
  peers[1].channel.bufferedAmount = 0;
  state.tick = 3; delete state.newField;
  host.broadcast('snapshot', state);
  assert.equal(encodings, 3);
  assert.deepEqual(deliveries[0].at(-1), deliveries[1].at(-1));
  assert.deepEqual(deliveries[0][0], { tick: 1, value: { count: 1, label: 'Même état' }, campaign_snapshot: null });
  assert.equal(deliveries[0].at(-1).tick, 3);
  assert.equal(peers[0].baseline, peers[1].baseline);
  for (const peer of peers) peer.channel.bufferedAmount = 40000;
  state.tick = 4; host.broadcast('snapshot', state);
  assert.equal(encodings, 3, 'Aucun encodage si tous les invités sont saturés');
  assert.deepEqual(errors, []);
});

test('Les commandes allégées conservent toutes les actions, leur ordre et l’identité imposée par l’hôte', () => {
  const human = new LocalHumanController();
  human.setAxis(1); human.pressAttack(); human.releaseAttack(); human.jump(); human.dash(-1);
  const commands = human.commands({}, 'candidate:philippe');
  commands.push({ type: 'HoldCampaignStyle', candidateId: 'candidate:philippe', active: false });
  const before = JSON.stringify(commands);
  const compact = outgoingCommands(commands);
  const relevant = sanitizeCommands(commands, 'le_pen').filter(c => !['SetCampaignActive', 'InteractionPresence'].includes(c.type));
  assert.deepEqual(sanitizeCommands(compact, 'le_pen'), relevant);
  assert.equal(JSON.stringify(commands), before, 'Le contrôleur reste inchangé');
  assert.ok(compact.every(c => !Object.hasOwn(c, 'candidateId')));
  assert.ok(JSON.stringify(compact).length < before.length / 2);
  assert.deepEqual(outgoingCommands([]), []);
});

test('L’adresse Wi-Fi proposée exclut les boucles locales et respecte le port et l’interface utilisée', () => {
  const interfaces = { loopback: [{ family: 'IPv4', address: '127.0.0.1', internal: true }], wifi: [{ family: 'IPv4', address: '192.168.1.25', internal: false }], ethernet: [{ family: 'IPv4', address: '10.0.0.2', internal: false }], ipv6: [{ family: 'IPv6', address: '::1', internal: true }] };
  assert.deepEqual(lanAddresses(2028, '0.0.0.0', interfaces), ['http://192.168.1.25:2028', 'http://10.0.0.2:2028']);
  assert.deepEqual(lanAddresses(2028, '127.0.0.1', interfaces), []);
  assert.equal(connectionInfo({ socket: { localAddress: '::ffff:10.0.0.2' } }, 2028, '0.0.0.0', interfaces).join_urls[0], 'http://10.0.0.2:2028');
});

test('Les commandes réseau sont limitées au candidat attribué et excluent le débogage', () => {
  assert.deepEqual(sanitizeCommands([{ type: 'Move', candidateId: 'candidate:philippe', axis: 1, money: 999 }], 'le_pen'), [{ type: 'Move', candidateId: 'candidate:le_pen', axis: 1 }]);
  assert.throws(() => sanitizeCommands([{ type: 'DebugGrantMoney' }], 'le_pen'));
  assert.throws(() => sanitizeCommands(Array(21).fill({ type: 'Attack' }), 'le_pen'));
});

test('Salons : candidats uniques, autorisations, préparation de tous les joueurs et fermeture', async t => {
  const handler = createMultiplayerHandler();
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { handler.close(); server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/multiplayer/`;
  async function request(action, data = {}) {
    const response = await fetch(base + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return { status: response.status, ...await response.json() };
  }
  const host = await request('create', { faction: 'melenchon' });
  assert.equal(host.status, 200);
  const auth = { code: host.code, token: host.token };
  assert.equal((await request('start', auth)).status, 400);
  assert.equal(host.room.players[0].faction, null);
  assert.equal((await request('choose', { ...auth, faction: 'melenchon' })).status, 400);
  const guest = await request('join', { code: host.code, faction: 'le_pen' });
  const guestAuth = { code: guest.code, token: guest.token };
  assert.equal(guest.room.players[1].faction, null);
  assert.equal((await request('start', auth)).status, 400);
  assert.equal((await request('choose', { ...auth, faction: 'melenchon' })).status, 400);
  const third = await request('join', { code: host.code });
  const thirdAuth = { code: third.code, token: third.token };
  assert.ok(third.room.players.every(player => player.faction === null));
  assert.equal((await request('choose', { ...auth, faction: 'melenchon' })).status, 200);
  assert.equal((await request('choose', { ...guestAuth, faction: 'melenchon' })).status, 400);
  assert.equal((await request('choose', { ...guestAuth, faction: 'le_pen' })).status, 200);
  assert.equal((await request('start', auth)).status, 400);
  assert.equal((await request('choose', { ...thirdAuth, faction: 'philippe' })).status, 200);
  assert.equal(guest.room.players.length, 2);
  assert.ok(!JSON.stringify(guest.room).includes(host.token));
  assert.equal((await request('start', guestAuth)).status, 400);
  assert.equal((await request('pause', { ...auth, token: 'intrus' })).status, 400);
  assert.equal((await request('start', auth)).status, 200);
  assert.equal((await request('choose', { ...guestAuth, faction: 'philippe' })).status, 400);
  assert.equal((await request('join', { code: host.code, faction: 'philippe' })).status, 400);
  assert.equal((await request('ready', auth)).status, 200);
  assert.equal((await request('commands', { ...guestAuth, commands: [] })).status, 400);
  assert.equal((await request('ready', guestAuth)).status, 200);
  assert.equal((await request('commands', { ...guestAuth, commands: [] })).status, 400);
  assert.equal((await request('ready', thirdAuth)).status, 200);
  assert.equal((await request('commands', { ...guestAuth, commands: [{ type: 'Move', axis: 1 }] })).status, 200);
  assert.equal((await request('snapshot', { ...guestAuth, state: { tick: 1, candidates: [] } })).status, 400);
  assert.equal((await request('pause', { ...guestAuth, paused: true })).status, 200);
  // La pause vaut pour tous ; seul le joueur qui l'a lancée peut la lever.
  assert.equal((await request('pause', { ...auth, paused: false })).status, 400);
  assert.equal((await request('pause', { ...guestAuth, paused: false })).status, 200);
  assert.equal((await request('pause', { ...thirdAuth, paused: true })).status, 200);
  await request('leave', guestAuth);
  assert.equal((await request('heartbeat', auth)).status, 400);
});

test('Campagne à deux : l’hôte ferme le salon et l’IA joue le 3e candidat', () => {
  const room = { mode: 'campaign', phase: 'lobby', players: [{ id: 'a', slot: 1 }] };
  assert.throws(() => closeRoom(room), /autre joueur/);
  room.players.push({ id: 'b', slot: 2 });
  assert.throws(() => chooseCandidate(room, 'a', 'melenchon'), /troisième joueur/);
  closeRoom(room);
  assert.equal(joinable(room), false, 'salon fermé : plus personne n’entre');
  chooseCandidate(room, 'a', 'melenchon');
  chooseCandidate(room, 'b', 'philippe');
  assert.equal(candidatesReady(room), true);
  startRoom(room);
  assert.equal(room.phase, 'loading');
  // Le jeu laisse à l’IA le candidat qu’aucun joueur n’a pris.
  const sim = new GameSimulation(campaignConfig(), 7, 'candidate:melenchon');
  sim.state.human_candidate_ids = room.players.map(p => `candidate:${p.faction}`);
  const bots = sim.state.candidates.filter(c => !c.minor && !sim.state.human_candidate_ids.includes(c.id)).map(c => c.id);
  assert.deepEqual(bots, ['candidate:le_pen']);
  assert.ok(Array.isArray(new AIController(sim.config).commands(sim.state, 'candidate:le_pen')));
});

test('Le serveur local transmet les mêmes états aux deux invités et restitue les commandes allégées', { timeout: 10000 }, async t => {
  const handler = createMultiplayerHandler(), server = http.createServer(handler), streams = [];
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { streams.forEach(controller => controller.abort()); handler.close(); server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/multiplayer/`;
  async function request(action, data = {}) {
    const response = await fetch(base + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    const result = await response.json(); assert.equal(response.status, 200, JSON.stringify(result)); return result;
  }
  async function listen(auth) {
    const controller = new AbortController(); streams.push(controller);
    const response = await fetch(base + 'events?' + new URLSearchParams(auth), { signal: controller.signal });
    assert.equal(response.status, 200);
    const reader = response.body.getReader(), decoder = new TextDecoder(); let buffer = '';
    return async type => {
      while (true) {
        let end;
        while ((end = buffer.indexOf('\n\n')) >= 0) {
          const message = buffer.slice(0, end); buffer = buffer.slice(end + 2);
          if (message.startsWith(`event: ${type}\n`)) return JSON.parse(message.slice(message.indexOf('data: ') + 6));
        }
        const next = await reader.read(); assert.equal(next.done, false);
        buffer += decoder.decode(next.value, { stream: true });
      }
    };
  }
  const host = await request('create'), guest = await request('join', { code: host.code }), third = await request('join', { code: host.code });
  const auth = [host, guest, third].map(player => ({ code: host.code, token: player.token }));
  const receive = await Promise.all(auth.map(listen));
  for (const [i, faction] of ['melenchon', 'le_pen', 'philippe'].entries()) await request('choose', { ...auth[i], faction });
  await request('start', auth[0]);
  for (const player of auth) await request('ready', player);
  for (const tick of [1, 2]) {
    const state = { tick, candidates: [{ id: 'candidate:melenchon', x: tick * .1 }], message: 'État « partagé »\n😀' };
    await request('snapshot', { ...auth[0], state });
    for (const read of receive.slice(1)) assert.deepEqual(await read('snapshot'), state);
  }
  const commands = outgoingCommands([{ type: 'Move', candidateId: 'candidate:philippe', axis: 1 }, { type: 'PressAttack' }, { type: 'ReleaseAttack' }]);
  await request('commands', { ...auth[1], commands });
  assert.deepEqual(await receive[0]('commands'), { playerId: guest.id, commands: sanitizeCommands(commands, 'le_pen') });
});

test('Chaque humain choisit son style au QG ; un choix en cours n’est jamais écrasé', () => {
  const sim = new GameSimulation(campaignConfig(), 42);
  const [first, second, third] = sim.state.candidates;
  sim.state.human_candidate_ids = [first.id, second.id];
  CampaignStyleSystem.headquartersEstablished(sim, first);
  CampaignStyleSystem.headquartersEstablished(sim, second);
  assert.equal(sim.state.campaign_style_selection.candidate_id, first.id);
  assert.equal(second.current_campaign_style, null);
  CampaignStyleSystem.select(sim, first, CAMPAIGN_STYLES[first.faction_id][0].id);
  CampaignStyleSystem.headquartersEstablished(sim, second);
  assert.equal(sim.state.campaign_style_selection.candidate_id, second.id);
  const tick = sim.state.tick; sim.step(); assert.equal(sim.state.tick, tick);
  CampaignStyleSystem.select(sim, second, CAMPAIGN_STYLES[second.faction_id][0].id);
  assert.equal(sim.state.campaign_style_selection, null);
  CampaignStyleSystem.headquartersEstablished(sim, third);
  assert.ok(third.current_campaign_style);
});

function lobbyHost() {
  const rooms = [], ended = [];
  const host = new PeerSession({ room: room => rooms.push(structuredClone(room)), ended: message => ended.push(message) }, 'test');
  host.isHost = true;
  host.room = { code: 'ABC123', phase: 'lobby', paused: false, players: [{ id: 'h', slot: 1, faction: 'melenchon', host: true, ready: false }, { id: 'g2', slot: 2, faction: 'le_pen', host: false, ready: false }, { id: 'g3', slot: 3, faction: null, host: false, ready: false }] };
  const peer = id => {
    const sent = [], value = { id, slot: Number(id.slice(1)), connected: true, seen: Date.now(), closed: false, connection: { close() { value.closed = true; } } };
    host.bindChannel(value, { readyState: 'open', bufferedAmount: 0, send: text => sent.push(text) });
    value.sent = sent; host.peers.set(id, value); return value;
  };
  return { host, rooms, ended, g2: peer('g2'), g3: peer('g3') };
}

test('Salon direct : un invité perdu libère sa place sans fermer le salon des autres', () => {
  const { host, rooms, ended, g2, g3 } = lobbyHost();
  g3.channel.onerror();
  assert.equal(host.closed, false, 'onerror seul ne coupe plus la connexion');
  g3.channel.onclose();
  assert.deepEqual(ended, []);
  assert.equal(host.closed, false);
  assert.equal(g3.closed, true);
  assert.equal(host.peers.has('g3'), false);
  assert.deepEqual(host.room.players.map(p => p.id), ['h', 'g2']);
  assert.equal(rooms.at(-1).players.length, 2);
  // Message court : envoyé tel quel ; long : découpé dans une enveloppe.
  const packet = text => { const part = JSON.parse(text); return part.n === undefined ? part : JSON.parse(part.data); };
  assert.ok(g2.sent.some(text => packet(text).type === 'room'), 'le joueur restant reçoit le salon à jour');
  assert.ok(host.notice);
  host.receive(g2, { type: 'leave', data: {} });
  assert.equal(host.closed, false);
  assert.deepEqual(host.room.players.map(p => p.id), ['h']);
  host.close();
});

test('Salon direct : une invitation qui échoue ne ferme pas le salon', () => {
  const { host, ended } = lobbyHost();
  host.room.players.pop(); host.peers.delete('g3');
  const pending = { id: 'p3', slot: 3, connected: false, seen: Date.now(), connection: { connectionState: 'failed', close() {} } };
  host.peers.set('p3', pending);
  host.peerLost(pending, 'Un joueur n’a pas pu se connecter.');
  assert.deepEqual(ended, []);
  assert.equal(host.inviteId(3), null);
  assert.equal(host.hasInvite('p3'), false);
  assert.equal(host.room.players.length, 2);
  host.close();
});

test('En partie, la perte d’un joueur termine toujours la session', () => {
  const { host, ended, g3 } = lobbyHost();
  host.room.phase = 'playing';
  g3.channel.onclose();
  assert.equal(host.closed, true);
  assert.equal(ended.length, 1);
});

test('Serveur local : un invité qui quitte le salon libère sa place, l’hôte garde le salon', async t => {
  const handler = createMultiplayerHandler();
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { handler.close(); server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/multiplayer/`;
  const request = async (action, data = {}) => {
    const response = await fetch(base + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return { status: response.status, ...await response.json() };
  };
  const host = await request('create');
  const auth = { code: host.code, token: host.token };
  const guest = await request('join', { code: host.code });
  assert.equal((await request('leave', { code: guest.code, token: guest.token })).status, 200);
  assert.equal((await request('heartbeat', auth)).status, 200);
  const again = await request('join', { code: host.code });
  assert.equal(again.status, 200);
  assert.equal(again.room.players.length, 2);
  assert.equal((await request('leave', auth)).status, 200);
  assert.equal((await request('heartbeat', { code: again.code, token: again.token })).status, 400);
});

test('Salon de débat : à deux sur décision de l’hôte, pseudos, même candidat avec un autre style, réglages vérifiés', async t => {
  const handler = createMultiplayerHandler();
  const server = http.createServer(handler);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { handler.close(); server.closeAllConnections(); server.close(); });
  const base = `http://127.0.0.1:${server.address().port}/api/multiplayer/`;
  const request = async (action, data = {}) => {
    const response = await fetch(base + action, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data) });
    return { status: response.status, ...await response.json() };
  };
  const host = await request('create', { mode: 'debate' });
  assert.equal(host.room.mode, 'debate');
  const auth = { code: host.code, token: host.token };
  assert.equal((await request('choose', { ...auth, faction: 'melenchon', style: 'melenchon_populiste' })).status, 400, 'seul, on attend un adversaire');
  const guest = await request('join', { code: host.code, name: 'Marianne<b>' });
  assert.equal(guest.room.players[1].name, 'Marianneb', 'pseudo affiché, nettoyé');
  const guestAuth = { code: guest.code, token: guest.token };
  assert.equal((await request('choose', { ...auth, faction: 'melenchon', style: 'melenchon_populiste' })).status, 400, 'à deux, on attend le 3e ou l’hôte');
  assert.equal((await request('close', guestAuth)).status, 400, 'seul l’hôte joue à deux');
  assert.equal((await request('close', auth)).status, 200);
  assert.equal((await request('join', { code: host.code })).status, 400, 'salon fermé : plus personne n’entre');
  assert.equal((await request('choose', { ...auth, faction: 'melenchon', style: 'melenchon_populiste' })).status, 200);
  assert.equal((await request('choose', { ...guestAuth, faction: 'melenchon', style: 'melenchon_populiste' })).status, 400);
  assert.equal((await request('choose', { ...guestAuth, faction: 'melenchon' })).status, 400, 'le style est obligatoire en débat');
  assert.equal((await request('choose', { ...guestAuth, faction: 'melenchon', style: 'melenchon_universaliste' })).status, 200);
  const fighters = [{ faction: 'melenchon', style: 'melenchon_populiste', player: host.id }, { faction: 'melenchon', style: 'melenchon_universaliste', player: guest.id }];
  assert.equal((await request('start', { ...guestAuth, setup: { format: '1v1', map: 'remue_menage', fighters } })).status, 400);
  assert.equal((await request('start', { ...auth, setup: { format: '1v1', map: 'remue_menage', fighters: [fighters[0], { ...fighters[1], style: 'melenchon_communautariste' }] } })).status, 400, 'le combattant doit être celui choisi');
  assert.equal((await request('options', { ...guestAuth, options: { format: '1v1v1', map: 'elysee' } })).status, 400, 'seul l’hôte règle le format');
  assert.equal((await request('options', { ...auth, options: { format: '2v2', map: 'elysee' } })).status, 400);
  assert.equal((await request('options', { ...auth, options: { format: '1v1v1', map: 'elysee' } })).status, 200);
  const ai = { faction: 'le_pen', style: 'le_pen_souverainiste', player: null };
  assert.equal((await request('start', { ...auth, setup: { format: '1v1v1', map: 'elysee', fighters: [...fighters, ai] } })).status, 200);
  assert.equal((await request('commands', { ...guestAuth, commands: [] })).status, 400);
  assert.equal((await request('ready', auth)).status, 200);
  assert.equal((await request('ready', guestAuth)).status, 200);
  assert.equal((await request('commands', { ...guestAuth, commands: [{ type: 'Jump' }] })).status, 200);
});

test('Débat : le format et le plateau de l’hôte sont gardés dans le salon partagé avec les invités', () => {
  const room = { mode: 'debate', phase: 'lobby', players: [] };
  setDebateOptions(room, { format: '1v1v1', map: 'elysee', extra: true });
  assert.deepEqual(room.debateOptions, { format: '1v1v1', map: 'elysee' });
  assert.throws(() => setDebateOptions(room, { format: '1v1', map: '<b>' }), /invalides/);
  assert.throws(() => setDebateOptions({ ...room, phase: 'playing' }, { format: '1v1', map: 'elysee' }));
  assert.throws(() => setDebateOptions({ ...room, mode: 'campaign' }, { format: '1v1', map: 'elysee' }));
});

test('Diagnostic réseau : adresses visibles, masquées et réseau commun', () => {
  const hotspot = describeAddresses('v=0\r\na=candidate:1 1 udp 2122260223 192.168.43.1 50000 typ host generation 0\r\na=candidate:2 1 udp 2122194687 100.72.3.4 50001 typ host\r\na=candidate:3 1 udp 1686052607 82.10.2.3 50000 typ srflx raddr 100.72.3.4 rport 50001\r\n');
  assert.deepEqual(hotspot, { local: ['192.168.43.1'], hidden: 0, ipv6: 0, mobile: 1, internet: 1 });
  assert.equal(addressSummary(hotspot), 'Wi-Fi local 192.168.43.1 · 1 réseau mobile · 1 vue depuis internet');
  const masked = describeAddresses('a=candidate:1 1 udp 2122260223 4f3c2a1b-aaaa.local 50000 typ host\na=candidate:1 1 udp 2122260223 4f3c2a1b-aaaa.local 50000 typ host');
  assert.equal(addressSummary(masked), '1 masquée par le navigateur');
  assert.equal(addressSummary(describeAddresses('')), 'aucune');
  assert.equal(sameNetwork(hotspot, describeAddresses('a=candidate:1 1 udp 1 192.168.43.27 5 typ host')), true);
  assert.equal(sameNetwork(hotspot, describeAddresses('a=candidate:1 1 udp 1 10.0.0.2 5 typ host')), false);
  assert.equal(sameNetwork(hotspot, masked), null);
});

test('Salon direct : l’invité laisse à l’hôte le temps de scanner sa réponse avant d’abandonner', t => {
  const ended = [];
  const guest = new PeerSession({ ended: message => ended.push(message) }, 'test');
  guest.room = { phase: 'pairing', players: [] };
  const connection = { connectionState: 'new', close() {} };
  const originalPeer = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = function () { return connection; };
  t.after(() => { globalThis.RTCPeerConnection = originalPeer; guest.close(); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const peer = guest.makePeer('host');
  peer.remoteAddresses = describeAddresses('a=candidate:1 1 udp 1 100.72.3.4 5 typ host');
  guest.addresses = describeAddresses('a=candidate:1 1 udp 1 192.168.43.27 5 typ host');
  connection.connectionState = 'failed'; connection.onconnectionstatechange();
  assert.deepEqual(ended, [], 'un échec avant le scan de la réponse n’est pas définitif');
  t.mock.timers.tick(44000);
  assert.deepEqual(ended, []);
  t.mock.timers.tick(2000);
  assert.equal(ended.length, 1);
  assert.match(ended[0], /partage de connexion/);
  assert.match(ended[0], /ce téléphone : Wi-Fi local 192\.168\.43\.27 ; l’hôte : 1 réseau mobile/);
});

test('Salon direct : une connexion rétablie pendant le délai de grâce continue normalement', t => {
  const ended = [];
  const guest = new PeerSession({ ended: message => ended.push(message) }, 'test');
  guest.room = { phase: 'pairing', players: [] };
  const connection = { connectionState: 'new', close() {} };
  const originalPeer = globalThis.RTCPeerConnection;
  globalThis.RTCPeerConnection = function () { return connection; };
  t.after(() => { globalThis.RTCPeerConnection = originalPeer; guest.close(); });
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const peer = guest.makePeer('host');
  const channel = { readyState: 'open', bufferedAmount: 0, send() {} };
  guest.bindChannel(peer, channel);
  connection.connectionState = 'failed'; connection.onconnectionstatechange();
  connection.connectionState = 'connected'; channel.onopen();
  t.mock.timers.tick(60000);
  assert.deepEqual(ended, []);
  assert.equal(peer.connected, true);
});

test('Débat multijoueur : la revanche repart quand tous les joueurs ont voté', async () => {
  const { voteRematch } = await import('../src/network/lobby.js');
  const debate = { format: '1v1', map: 'plateau', fighters: [] };
  const room = { mode: 'debate', phase: 'playing', paused: false, debate, players: [{ id: 'a', ready: true }, { id: 'b', ready: true }] };
  voteRematch(room, 'a');
  assert.equal(room.phase, 'playing');
  assert.deepEqual(room.rematch, ['a']);
  voteRematch(room, 'a'); // Un double appui ne compte qu’une fois.
  assert.equal(room.phase, 'playing');
  voteRematch(room, 'b');
  assert.equal(room.phase, 'loading');
  assert.equal(room.debate, debate);
  assert.deepEqual(room.rematch, []);
  assert.ok(room.players.every(p => !p.ready));
  assert.throws(() => voteRematch({ ...room, mode: 'campaign', phase: 'playing' }, 'a'));
  assert.throws(() => voteRematch({ ...room, phase: 'playing' }, 'intrus'));
});

test('Débat multijoueur : changer de combattants ramène le salon à la sélection', async () => {
  const { returnToLobby, chooseCandidate } = await import('../src/network/lobby.js');
  const room = { mode: 'debate', phase: 'playing', paused: false, closed: true, rematch: ['a'], debate: { format: '1v1' },
    players: [{ id: 'a', faction: 'melenchon', style: 'classique', ready: true }, { id: 'b', faction: 'le_pen', style: 'classique', ready: true }] };
  returnToLobby(room);
  assert.equal(room.phase, 'lobby');
  assert.deepEqual(room.rematch, []);
  assert.ok(room.players.every(p => !p.ready));
  assert.equal(room.players[0].faction, 'melenchon'); // Les choix restent proposés.
  chooseCandidate(room, 'a', 'philippe', 'classique'); // Et peuvent être changés.
  assert.equal(room.players[0].faction, 'philippe');
  assert.throws(() => returnToLobby({ ...room, mode: 'campaign', phase: 'playing' }));
  assert.throws(() => returnToLobby(room)); // Déjà en sélection.
});

test('Flux d’états : une liste glissante n’envoie que les sorties et les entrées', async () => {
  const { encodePresentationState, encodeStateDelta, applyStateDelta } = await import('../src/network/state-stream.js');
  const events = n => Array.from({ length: 5 }, (_, i) => ({ id: `event:${n + i}`, tick: n + i }));
  const before = encodePresentationState({ tick: 1, events: events(1) });
  const after = encodePresentationState({ tick: 2, events: events(3) }, before);
  const packet = JSON.parse(encodeStateDelta(after, before));
  assert.deepEqual(packet.events.s, 2);
  assert.deepEqual(packet.events.a, ['event:6', 'event:7']);
  assert.equal(packet.events.o, undefined);
  assert.deepEqual(applyStateDelta(JSON.parse(JSON.stringify(before)), packet), JSON.parse(JSON.stringify(after)));
  // Réordonnancement quelconque : l’ordre complet reste envoyé.
  const shuffled = encodePresentationState({ tick: 3, events: [...events(3)].reverse() }, after);
  const other = JSON.parse(encodeStateDelta(shuffled, after));
  assert.ok(Array.isArray(other.events.o));
  assert.deepEqual(applyStateDelta(JSON.parse(JSON.stringify(after)), other), JSON.parse(JSON.stringify(shuffled)));
});

test('Salon direct : un message court part sans enveloppe et reste compris', () => {
  const { host, g2 } = lobbyHost();
  const before = g2.sent.length;
  host.send(host.peers.get('g2'), 'ping', {});
  const raw = g2.sent.slice(before).at(-1);
  assert.equal(JSON.parse(raw).type, 'ping');
  assert.equal(JSON.parse(raw).n, undefined);
});

test('Connexion directe : les gros messages partent compressés quand l’autre appareil sait les lire', async t => {
  const errors = [], snapshots = [], sent = [];
  const host = new PeerSession({ ended: error => errors.push(error) }, 'test');
  const guest = new PeerSession({ ended: error => errors.push(error), snapshot: state => snapshots.push(state) }, 'test');
  guest.room = { phase: 'playing' };
  const incoming = { readyState: 'open', bufferedAmount: 0 };
  guest.bindChannel({ connection: { close() {} } }, incoming);
  const channel = { readyState: 'open', bufferedAmount: 0, send(data) { sent.push(data); incoming.onmessage({ data: typeof data === 'string' ? data : data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) }); } };
  const peer = { connection: { close() {} } }; host.bindChannel(peer, channel); host.peers.set('guest', peer);
  t.after(() => { host.close(); guest.close(); });
  // Sans annonce de l’invité : texte, compris par tous les navigateurs.
  host.send(peer, 'snapshot', { tick: 1, text: 'campagne '.repeat(500) });
  assert.equal(typeof sent.at(-1), 'string');
  host.receive(peer, { type: 'caps', data: { deflate: true } });
  host.send(peer, 'snapshot', { tick: 2, text: 'débat télé '.repeat(500) });
  for (let i = 0; i < 100 && snapshots.length < 2; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.ok(sent.at(-1) instanceof Uint8Array, 'message compressé');
  assert.ok(sent.at(-1).byteLength < 300, `${sent.at(-1).byteLength} octets`);
  assert.equal(snapshots.length, 2);
  assert.equal(snapshots[1].text, 'débat télé '.repeat(500));
  // Un message court qui suit garde son ordre.
  host.send(peer, 'snapshot', { tick: 3, text: 'débat télé '.repeat(500) });
  for (let i = 0; i < 100 && snapshots.length < 3; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.deepEqual(snapshots.map(s => s.tick), [1, 2, 3]);
  // Premier état d’une partie : plus de 8 Ko même compressé, il part quand même d’un seul bloc.
  let seed = 1;
  const positions = Array.from({ length: 3500 }, () => (seed = seed * 48271 % 2147483647) % 100000);
  const count = sent.length;
  host.send(peer, 'snapshot', { tick: 4, positions });
  for (let i = 0; i < 200 && snapshots.length < 4; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(sent.length, count + 1, 'un seul envoi, sans découpage');
  assert.ok(sent.at(-1) instanceof Uint8Array && sent.at(-1).byteLength > 8000, `${sent.at(-1).byteLength} octets`);
  assert.deepEqual(snapshots[3].positions, positions);
  assert.deepEqual(errors, []);
});

test('Flux d’états : les passants loin de l’écran d’un invité ne sont rafraîchis qu’à tour de rôle', async () => {
  const { cullDistantNpcs } = await import('../src/network/state-stream.js');
  const state = (shift, extra = []) => ({ world: { length: 1000 }, npcs: [{ id: 'npc:1', x: 10 + shift }, { id: 'npc:2', x: 500 + shift }, ...extra] });
  const before = state(0), after = state(1, [{ id: 'npc:3', x: 600 }]);
  const view = cullDistantNpcs(after, before, 0, 1, { refreshEvery: 1000 });
  assert.equal(view.npcs[0].x, 11, 'passant proche : toujours à jour');
  assert.equal(view.npcs[1].x, 500, 'passant lointain : dernier état connu');
  assert.equal(view.npcs[2].x, 600, 'nouveau passant : toujours envoyé');
  // Le monde est circulaire : 995 est tout près de 0.
  assert.equal(cullDistantNpcs(state(985), state(984), 0, 1, { refreshEvery: 1000 }).npcs[0].x, 995);
  // À son tour, le passant lointain est rafraîchi.
  const refreshed = Array.from({ length: 15 }, (_, round) => cullDistantNpcs(after, before, 0, round).npcs[1].x);
  assert.equal(refreshed.filter(x => x === 501).length, 1);
});

test('Pause de la carte : pour tout le salon, levée seulement par celui qui l’a lancée', () => {
  const room = { mode: 'campaign', phase: 'lobby', paused: false, players: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] };
  assert.throws(() => setRoomPause(room, 'a', true), /pas commencé/);
  room.phase = 'playing';
  setRoomPause(room, 'b', true);
  assert.deepEqual([room.paused, room.paused_by], [true, 'b']);
  // Une seconde demande ne change pas qui a la main.
  setRoomPause(room, 'a', true);
  assert.equal(room.paused_by, 'b');
  assert.throws(() => setRoomPause(room, 'a', false), /Seul le joueur/);
  setRoomPause(room, 'b', false);
  assert.deepEqual([room.paused, room.paused_by], [false, null]);
  // Le joueur qui avait mis la pause est parti : n'importe qui peut la lever.
  setRoomPause(room, 'c', true); room.players.pop();
  setRoomPause(room, 'a', false);
  assert.equal(room.paused, false);
});

test('Salon : l’équipe tirée par l’hôte arrive telle quelle chez l’invité, même si la sienne était autre', () => {
  const config = campaignConfig();
  const minors = state => state.candidates.filter(c => c.minor).map(c => c.faction_id).join();
  const guestLocal = new GameSimulation(config, 2027);
  let host = null;
  for (let s = 1; s <= 40 && !host; s++) {
    const sim = new GameSimulation(config, 2027, 'candidate:melenchon', {}, { lineupSeed: s });
    if (minors(sim.state) !== minors(guestLocal.state)) host = sim;
  }
  const shown = applyStateDelta(null, JSON.parse(encodeStateDelta(encodePresentationState(host.state))));
  assert.equal(minors(shown), minors(host.state));
  assert.notEqual(minors(shown), minors(guestLocal.state));
});
