// Explication avant la demande d'accord de Google (Europe), à la fin de la première partie :
// un post-it de l'équipe, comme ceux des objectifs de campagne, posé sur l'écran de fin.
// Le joueur lit, touche « Continuer », puis Google affiche son formulaire (accepter ou refuser).
// Ce post-it ne décide rien : le choix se fait seulement dans le formulaire de Google.

export const CONSENT_NOTE_HTML = `
  <div class="consent-veil"></div>
  <article class="consent-postit postit" aria-labelledby="consent-note-title">
    <h2 id="consent-note-title">Financement de campagne</h2>
    <p class="consent-lead"><strong>Présidentielle&nbsp;2027 est gratuit.</strong> Pour nous aider à créer d’autres jeux, de courtes annonces passent parfois entre deux parties, jamais pendant le jeu.</p>
    <p>Google va vous demander votre accord. Merci d’avance de l’accepter&nbsp;!</p>
    <p class="consent-small">Vous pourrez changer d’avis à tout moment dans votre profil, bouton «&nbsp;Confidentialité&nbsp;».</p>
    <button type="button" class="consent-continue">Continuer</button>
  </article>`;

/** Affiche le post-it ; résout au clic sur « Continuer » (ou Entrée, Échap). */
export function showConsentNote(doc = globalThis.document) {
  if (!doc?.body) return Promise.resolve();
  return new Promise(resolve => {
    const note = doc.createElement('section');
    note.id = 'consent-note'; note.setAttribute('role', 'dialog'); note.setAttribute('aria-modal', 'true');
    note.setAttribute('aria-labelledby', 'consent-note-title');
    note.innerHTML = CONSENT_NOTE_HTML;
    const button = note.querySelector('.consent-continue');
    const close = () => {
      doc.removeEventListener('keydown', onKey, true);
      note.classList.add('closing');
      // Durée du fondu de fermeture (style.css).
      setTimeout(() => { note.remove(); resolve(); }, 250);
    };
    const onKey = event => {
      if (event.key !== 'Escape' && event.key !== 'Enter') return;
      event.preventDefault(); event.stopPropagation(); close();
    };
    button.addEventListener('click', close, { once: true });
    doc.addEventListener('keydown', onKey, true);
    doc.body.append(note);
    button.focus({ preventScroll: true });
  });
}
