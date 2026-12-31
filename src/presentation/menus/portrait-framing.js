// Un gros plan commun aux avatars et aux petites cases de sélection.
// Cadres adaptés : un peu plus de recul pour NDA et les tenues de Marine Le Pen.
const headSizes = { dupont_aignan: .39, le_pen: .44 };
const portraits = new Map();

/** Centre horizontal de la tête (cheveux et barbe compris), en part de la largeur : milieu des pixels opaques du haut du cadre. */
export function headCenter(pixels, width, height) {
  let left = width, right = -1;
  // Au-dessus des épaules seulement : elles sont décalées par rapport à la tête.
  for (let y = 0; y < Math.floor(height * .6); y++) for (let x = 0; x < width; x++) {
    if (pixels[(y * width + x) * 4 + 3] < 128) continue;
    if (x < left) left = x;
    if (x > right) right = x;
  }
  return right < 0 ? .5 : (left + right + 1) / 2 / width;
}
/** Mesure sur une petite copie : la même découpe, sur toute la largeur de la pose. */
function measuredCenter(image, size) {
  const canvas = document.createElement('canvas');
  canvas.height = 96; canvas.width = Math.max(1, Math.round(96 * image.naturalWidth / size));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  context.drawImage(image, 0, -image.naturalHeight * .015, image.naturalWidth, size, 0, 0, canvas.width, canvas.height);
  return headCenter(context.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
}

/** `bust` : cadre en hauteur pour les affiches, la tête en haut et le buste dessous ; sinon un carré sur le visage. */
export function framePortrait(src, faction, bust = false) {
  const key = `${faction}:${bust}:${src}`, ratio = bust ? 1.8 : 1, side = bust ? 360 : 512;
  if (!portraits.has(key)) {
    const job = new Promise((resolve, reject) => {
      const image = new Image();
      image.onerror = () => reject(new Error('Portrait indisponible.'));
      image.onload = () => {
        try {
          const size = image.naturalHeight * (headSizes[faction] ?? .4);
          const center = image.naturalWidth * measuredCenter(image, size);
          const canvas = document.createElement('canvas');
          canvas.width = side; canvas.height = side * ratio;
          // Petite marge au-dessus des cheveux ; le cou reste visible sous le visage.
          canvas.getContext('2d').drawImage(image, center - size / 2, -image.naturalHeight * .015, size, size * ratio, 0, 0, side, side * ratio);
          canvas.toBlob(blob => blob ? resolve(URL.createObjectURL(blob)) : reject(new Error('Portrait indisponible.')), 'image/png');
        } catch (error) { reject(error); }
      };
      image.src = src;
    });
    portraits.set(key, job);
    // Une erreur de chargement temporaire ne bloque pas les affichages suivants.
    void job.catch(() => portraits.delete(key));
  }
  return portraits.get(key);
}
