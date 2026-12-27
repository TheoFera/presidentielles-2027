// Une seule piste mono précalculée, lue par petits extraits. Durées en secondes,
// extinction des filtres comprise. Aucun fichier à charger ni boucle d'ambiance.
export const lengths = {
  ui: .08, coin: .25, cash: .3, recruit: .28, build: .53, purchase: .21, poll: .71,
  cheer: .97, hit: .12, second: .14, heavy: .3, hurt: .24, 'dash-empty': .12,
  ko: .74, ultimate: .54, 'ultimate-ready': 1.09, news: .62, reveal: .82,
  shutter: .1, rotor: 2.64, tick: .08, 'tick-final': .11,
  swing: .13, dash: .21, dodge: .2, jump: .17, land: .15, fall: .46,
  charge: .84, ready: .22, dive: .28, bell: .44, engine: .48, rustle: .24,
  door: .48, clank: .31, warning: .32, slap: .2, blast: .44, split: .36,
  'effort-h': .16, 'effort-f': .16, 'pain-h': .20, 'pain-f': .20,
};

export async function renderBank(voice, Offline) {
  const rate = 22050, offsets = new Map();
  let end = 0;
  for (const [name, duration] of Object.entries(lengths)) {
    offsets.set(name, end);
    end += duration + .01;
  }
  const ctx = new Offline(1, Math.ceil(end * rate), rate);
  const synth = Object.create(voice);
  synth.ctx = ctx;
  // Préparer quelques effets à la fois pour ne pas créer tous les filtres au premier toucher.
  const entries = [...offsets];
  for (let i = 0; i < entries.length; i += 5) {
    const schedule = () => {
      for (const [name, time] of entries.slice(i, i + 5)) synth.effect(name, time, ctx.destination);
    };
    if (!i || !ctx.suspend) schedule();
    else ctx.suspend(entries[i][1] - .04).then(() => { schedule(); return ctx.resume(); });
  }
  return { buffer: await ctx.startRendering(), offsets };
}

const foreground = new Set(['hurt', 'ko', 'heavy', 'hit', 'second', 'warning', 'slap', 'dodge',
  'ultimate-ready', 'tick-final', 'ready', 'blast']);
const background = new Set(['land', 'rustle', 'swing', 'recruit', 'coin']);
const voices = new Set(['effort-h', 'effort-f', 'pain-h', 'pain-f']);
const varied = new Set(['hit', 'second', 'heavy', 'hurt', 'swing', 'dash', 'land', 'rustle', 'clank', 'slap']);
const intervals = { recruit: .32, rustle: .35, cheer: .8, clank: .18, land: .15, swing: .12 };

// Six lecteurs au maximum, dont deux réservés aux signaux importants.
// Les sons lointains se partagent les deux premières places.
export class SoundPool {
  constructor(ctx, bus) {
    this.ctx = ctx;
    this.bus = bus;
    this.slots = [];
    this.last = new Map();
  }
  stop(name) {
    for (const slot of this.slots) if (slot?.name === name && slot.end > this.ctx.currentTime) {
      const now = this.ctx.currentTime;
      slot.gain.gain.setTargetAtTime(0, now, .004);
      slot.source?.stop(now + .02);
      slot.end = now + .02;
    }
  }
  play(audio, name, pan, volume) {
    const ctx = this.ctx, now = ctx.currentTime;
    const vocal = voices.has(name);
    if (vocal && now - (this.last.get('voice') ?? -1) < (volume < .7 ? .65 : .24)) return;
    const key = volume < .7 ? 'near-' + name : name;
    if (!Object.hasOwn(lengths, name) || now - (this.last.get(key) ?? -1) < (intervals[name] ?? .07)) return;
    const limit = volume < .7 || background.has(name) ? 2 : foreground.has(name) ? 6 : 4;
    let index = limit - 1;
    while (index >= 0 && this.slots[index]?.end > now) index--;
    if (index < 0) return;
    let slot = this.slots[index];
    if (!slot) {
      const gain = ctx.createGain(), stereo = ctx.createStereoPanner?.();
      if (stereo) { gain.connect(stereo); stereo.connect(this.bus); }
      else gain.connect(this.bus);
      slot = this.slots[index] = { gain, stereo };
    }
    this.last.set(key, now);
    if (vocal) this.last.set('voice', now);
    if (volume >= .7 && (name === 'heavy' || name === 'ko' || name === 'blast')) audio.accent?.(name);
    const t = now + .005;
    slot.name = name;
    slot.gain.gain.setValueAtTime(volume, t);
    slot.stereo?.pan.setValueAtTime(pan, t);
    slot.source = null;
    if (!audio.bank) {
      // Démarrage ou navigateur dépourvu de rendu hors ligne.
      audio.effect(name, t, slot.gain);
      slot.end = t + lengths[name];
      return;
    }
    const rate = vocal ? .92 + Math.random() * .16 : varied.has(name) ? .95 + Math.random() * .1 : 1;
    const source = slot.source = ctx.createBufferSource();
    source.buffer = audio.bank.buffer;
    source.playbackRate.value = rate;
    source.connect(slot.gain);
    source.start(t, audio.bank.offsets.get(name), lengths[name]);
    slot.end = t + lengths[name] / rate;
  }
}
