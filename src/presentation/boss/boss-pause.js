/**
 * Pause du boss final : un post-it « Le combat » (phase en cours et trois astuces), Reprendre et Abandonner.
 * Mêmes codes que la pause de la campagne (voile, symbole Pause, post-it), sans carte, sans mémo ni sauvegarde :
 * le boss se joue en un seul essai. Abandonner demande une confirmation (Macron n'est pas débloqué,
 * l'élection reste gagnée).
 */
const PHASES = {
  perron: { number: 1, name: 'Le perron', tips: [
    '<b>Dash</b> pour traverser la ligne de CRS, ou <b>saute</b> par-dessus.',
    'Bouge quand le viseur du flashball se resserre sur toi.',
    'Touche Macron une fois : il remonte le perron et rappelle des CRS.',
  ] },
  palais: { number: 2, name: 'Le palais', tips: [
    '« En même temps » : Attal et Retailleau t’attaquent ensemble, un de chaque côté.',
    'Sur son nuage, Macron est intouchable : sors du cercle quand il clignote, la foudre arrive (sur tes adversaires aussi).',
    'Les deux ministres battus, il redescend et te lance sa poudre : gauche et droite, frapper et sauter sont inversés 10 secondes. Profite du répit avant la suivante !',
  ] },
  brigitte: { number: 3, name: 'Brigitte', tips: [
    'Quand Brigitte arme sa baffe, <b>saute</b> ou recule.',
    'Près du bord, une baffe peut te faire <b>tomber du perron</b>.',
    'Affaiblie, elle enchaîne deux baffes.',
  ] },
};
export const BOSS_PAUSE_PHASES = PHASES;

export class BossPause {
  /** `actions` : `resume()` lève la pause, `abandon()` met fin au combat (défaite). */
  constructor(layer, actions) {
    this.actions = actions; this.open = false; this.confirming = false;
    this.root = document.createElement('div'); this.root.className = 'boss-pause'; this.root.hidden = true;
    this.root.innerHTML = '<div class="pause-veil"></div><p class="pause-title boss-pause-title" role="status"><span class="pause-icon" aria-hidden="true"></span>Pause</p>'
      + '<aside class="postit boss-pause-note" aria-label="Le combat"><span class="boss-pause-tab">Le combat</span><h2></h2><div class="boss-pause-steps" aria-hidden="true"><i></i><i></i><i></i></div><ul></ul></aside>'
      + '<div class="boss-pause-actions"><button type="button" class="boss-pause-resume" data-pause="resume">Reprendre</button><button type="button" class="boss-pause-quit" data-pause="ask">Abandonner</button></div>'
      + '<aside class="postit boss-pause-confirm" role="alertdialog" aria-label="Abandonner le combat ?" hidden><h2>Abandonner le combat ?</h2>'
      + '<p>Il n’y a qu’un seul essai : Macron ne sera pas débloqué.</p><p class="boss-pause-keep">Ton élection, elle, reste gagnée.</p>'
      + '<div class="boss-pause-confirm-actions"><button type="button" class="boss-pause-quit" data-pause="back">Continuer</button><button type="button" class="boss-pause-abandon" data-pause="abandon">Abandonner</button></div></aside>'
      + '<p class="pause-prompt boss-pause-prompt">Échap pour reprendre</p>';
    layer.append(this.root);
    this.title = this.root.querySelector('.boss-pause-note h2'); this.list = this.root.querySelector('.boss-pause-note ul');
    this.steps = [...this.root.querySelectorAll('.boss-pause-steps i')];
    this.note = this.root.querySelector('.boss-pause-note'); this.buttons = this.root.querySelector('.boss-pause-actions');
    this.confirm = this.root.querySelector('.boss-pause-confirm');
    this.root.addEventListener('click', event => {
      const action = event.target.closest('[data-pause]')?.dataset.pause;
      if (action === 'resume') this.actions.resume();
      else if (action === 'ask') this.ask(true);
      else if (action === 'back') this.ask(false);
      else if (action === 'abandon') { this.hide(); this.actions.abandon(); }
    });
  }

  /** Ouvre la pause sur la phase en cours (`perron`, `palais` ou `brigitte`). */
  show(stage) {
    const phase = PHASES[stage] || PHASES.perron;
    this.title.innerHTML = `Phase ${phase.number} sur 3<small>${phase.name}</small>`;
    this.list.innerHTML = phase.tips.map(tip => `<li>${tip}</li>`).join('');
    this.steps.forEach((step, i) => { step.className = i + 1 < phase.number ? 'done' : i + 1 === phase.number ? 'now' : ''; });
    this.open = true; this.root.hidden = false; this.ask(false);
    this.root.querySelector('.boss-pause-resume').focus({ preventScroll: true });
  }

  hide() { this.open = false; this.confirming = false; this.root.hidden = true; }

  /** Confirmation de l'abandon, à la place du post-it et des boutons. */
  ask(on) {
    this.confirming = on; this.confirm.hidden = !on; this.note.hidden = on; this.buttons.hidden = on;
    this.root.querySelector(on ? '.boss-pause-confirm [data-pause="back"]' : '.boss-pause-resume')?.focus({ preventScroll: true });
  }

  /** Clavier pendant la pause : Échap ou P reprennent (ou referment la confirmation). Toujours consommé. */
  key(key) {
    if (!this.open) return false;
    if (['escape', 'p'].includes(key)) { if (this.confirming) this.ask(false); else this.actions.resume(); }
    return true;
  }
}
