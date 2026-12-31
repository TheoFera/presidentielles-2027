// Même calendrier que les projectiles : le changement de pose coïncide avec le lâcher.
export function minorUltimateGesture(power, tick, hz, balance, distanceToOwner = Infinity) {
  const age = (tick - power.started_tick) / hz;
  // Levée des deux bras, emblème croisé maintenu au-dessus de la tête, puis retour à la garde.
  if (power.kind === 'TOOLS' && age >= 0 && age < .82) {
    return { atlas: 'toolsRaise', index: age < .16 ? 0 : age < .64 ? 1 : 2 };
  }
  if (power.kind === 'DELIVERY' && age < balance.delivery.call_seconds) {
    const phase = age / balance.delivery.call_seconds;
    return { atlas: 'phone', index: phase < .2 ? 1 : phase < .82 ? 2 : 3 };
  }
  // Durif porte la flûte à ses lèvres, joue en se balançant, puis l'abaisse quand la mélodie est partie.
  if (power.kind === 'FLUTE') {
    const play = balance.flute.play_seconds;
    if (age < play * .25) return { atlas: 'flute', index: 0 };
    if (age < play) return { atlas: 'flute', index: Math.floor(age / .15) % 2 ? 2 : 1 };
    if (age < play + balance.flute.lower_seconds) return { atlas: 'flute', index: 3 };
    return null;
  }
  // Macron sort la poudre de sa veste, la pose sur sa paume, souffle, puis s'époussette les mains.
  if (power.kind === 'POWDER') {
    const blow = balance.powder.blow_seconds;
    if (age < blow * .4) return { atlas: 'powder', index: 0 };
    if (age < blow) return { atlas: 'powder', index: 1 };
    if (age < blow + balance.powder.lower_seconds) return { atlas: 'powder', index: 2 };
    if (age < blow + balance.powder.lower_seconds + .35) return { atlas: 'powder', index: 3 };
    return null;
  }
  const sausage = power.kind === 'SAUSAGE';
  if (!sausage && power.kind !== 'SATCHEL') return null;
  const atlas = sausage ? 'sausageThrow' : 'satchelThrow';
  if (sausage && power.caught_tick != null) {
    const phase = (tick - power.caught_tick) / (hz * balance.sausage.catch_seconds);
    return { atlas, index: phase < .4 ? 6 : 7, held: true };
  }
  if (sausage && power.returning && distanceToOwner < balance.sausage.speed * .2) return { atlas, index: 5 };
  const release = power.launch_tick ?? power.started_tick;
  if (tick < release) return { atlas, index: tick < (release + power.started_tick) / 2 ? 1 : 2, held: true };
  const sinceRelease = (tick - release) / hz;
  if (sinceRelease < .12) return { atlas, index: 3 };
  if (sinceRelease < .24) return { atlas, index: 4 };
  if (!sausage && sinceRelease < .36) return { atlas, index: 5 };
  return null;
}

// Le mur garde sa longueur, y compris à mi-bascule. L'apparition le révèle par découpe.
export function minorBarrierPose(power, tick, hz, balance, characterHeight) {
  return {
    height: balance.height * characterHeight,
    reveal: Math.min(1, Math.max(0, (tick - power.started_tick) / (hz * .2))),
    progress: Math.min(1, Math.max(0, (tick - power.fall_tick) / (hz * balance.fall_seconds))),
  };
}
