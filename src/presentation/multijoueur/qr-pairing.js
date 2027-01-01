import { animateQr, scanQr } from './qr-camera.js';
import { playerName } from '../../network/lobby.js';

// The QR fills the screen: small phones cannot always show it large enough in the page.
function zoomQr(title, code) {
  const dialog = document.createElement('dialog'); dialog.className = 'qr-zoom';
  dialog.innerHTML = '<h2></h2><div class="qr-display"></div><button>Fermer</button>';
  dialog.querySelector('h2').textContent = title;
  document.body.append(dialog); dialog.showModal();
  const stop = animateQr(dialog.querySelector('.qr-display'), code);
  let closed = false;
  const close = () => { if (closed) return; closed = true; stop(); dialog.close(); dialog.remove(); };
  dialog.querySelector('button').onclick = close;
  dialog.oncancel = event => { event.preventDefault(); close(); };
  return close;
}

export function showQrInvitations(menu, session, back, textMode, onContinue = null) {
  const slots = [2, 3];
  menu.page('qr-invite', 'Invitez vos amis', `<p class="menu-intro"><b>1.</b> Chaque ami scanne un QR. &nbsp; <b>2.</b> Vous scannez sa réponse.</p><div class="qr-invitations">${slots.map(slot => `<article class="qr-card" data-qr-slot="${slot}"><h2>Joueur ${slot}</h2><div class="qr-display"><p>Préparation…</p></div><p class="qr-player-status" role="status"></p><div class="qr-card-actions"><button type="button" class="qr-enlarge" disabled>Agrandir</button></div></article>`).join('')}</div><p id="qr-host-status" class="menu-status" role="status"></p><footer class="qr-actions"><button id="scan-answers" class="menu-primary">Scanner une réponse</button><button id="text-invite">Pas de caméra ?</button><button id="qr-continue" hidden>Jouer à deux ➜</button></footer>`, back);
  const generation = menu.generation, stops = new Map();
  let stopScanner, closeZoom;
  menu.cleanup = () => { stops.forEach(stop => stop()); stopScanner?.(); closeZoom?.(); menu.roomUpdate = null; };
  const status = menu.element.querySelector('#qr-host-status');
  menu.roomUpdate = () => {
    for (const slot of slots) {
      const player = session.room.players.find(p => p.slot === slot), connected = !!player;
      const card = menu.element.querySelector(`[data-qr-slot="${slot}"]`);
      if (connected) {
        stops.get(slot)?.(); stops.delete(slot);
        card.dataset.state = 'connected'; delete card.dataset.peer;
        card.querySelector('.qr-display').innerHTML = '<strong class="qr-connected">✓ Connecté</strong>';
        card.querySelector('.qr-enlarge').disabled = true;
        card.querySelector('.qr-player-status').textContent = playerName(player);
      } else if (card.dataset.state === 'connected' || card.dataset.peer && !session.hasInvite(card.dataset.peer)) {
        // The player left or the pairing failed: this place gets a fresh invitation.
        prepare(slot, 'Place libérée');
      }
    }
    const full = session.room.players.length === 3;
    // On peut commencer dès que le deuxième joueur est connecté (en campagne, l’IA joue le 3e).
    const continueButton = menu.element.querySelector('#qr-continue');
    continueButton.hidden = session.room.players.length !== 2;
    continueButton.onclick = onContinue;
    menu.element.querySelector('#scan-answers').disabled = full;
    const notice = session.notice ? `${session.notice} ` : '';
    status.textContent = full ? '3/3 joueurs connectés !' : `${notice}${session.room.players.length}/3 joueurs connectés`;
  };
  menu.element.querySelector('#scan-answers').onclick = () => {
    stopScanner = scanQr({ title: 'Scannez la réponse d’un ami', accept: async value => {
      const same = await session.accept(value);
      if (menu.generation === generation) status.textContent = same === false ? 'Connexion… Vérifiez que vous êtes sur le même Wi-Fi.' : 'Connexion…';
    } });
  };
  menu.element.querySelector('#text-invite').onclick = textMode;
  function prepare(slot, ready = '') {
    const card = menu.element.querySelector(`[data-qr-slot="${slot}"]`);
    stops.get(slot)?.(); stops.delete(slot);
    card.dataset.state = 'preparing'; delete card.dataset.peer;
    card.querySelector('.qr-display').innerHTML = '<p>Préparation…</p>';
    card.querySelector('.qr-enlarge').disabled = true;
    card.querySelector('.qr-player-status').textContent = ready;
    const request = session.invite(slot);
    card.dataset.peer = session.inviteId(slot) ?? '';
    void request.then(code => {
      if (menu.generation !== generation || session.room.players.some(p => p.slot === slot) || card.dataset.peer !== (session.inviteId(slot) ?? '')) return;
      card.dataset.state = 'invite';
      stops.set(slot, animateQr(card.querySelector('.qr-display'), code));
      const enlarge = card.querySelector('.qr-enlarge'); enlarge.disabled = false;
      enlarge.onclick = () => { closeZoom = zoomQr(`Invitation du joueur ${slot}`, code); };
    }).catch(error => { if (menu.generation === generation) { card.dataset.state = 'error'; delete card.dataset.peer; card.querySelector('.qr-player-status').textContent = error.message; } });
  }
  for (const slot of slots) if (!session.room.players.some(p => p.slot === slot)) prepare(slot);
  menu.roomUpdate();
}

export function showQrAnswer(menu, session, leave, textMode) {
  menu.page('qr-answer', 'Montrez ce QR à votre ami', '<article class="qr-answer-card"><div class="qr-display"></div></article><p class="menu-status" role="status">La partie s’ouvre dès qu’il l’a scanné.</p><footer class="qr-actions"><button id="enlarge-answer" class="menu-primary">Agrandir</button><button id="text-answer">Pas de caméra ?</button></footer>', leave);
  const stop = animateQr(menu.element.querySelector('.qr-display'), session.answer);
  let closeZoom;
  menu.cleanup = () => { stop(); closeZoom?.(); };
  menu.element.querySelector('#enlarge-answer').onclick = () => { closeZoom = zoomQr('Montrez ce QR à votre ami', session.answer); };
  menu.element.querySelector('#text-answer').onclick = textMode;
}
