// Un gros plan commun aux avatars et aux petites cases de sélection.
// Côté du cadre, en part de la hauteur de la pose : proportionnel à la taille dessinée de la tête
// (moyenne de sa largeur et de sa hauteur, du haut des cheveux au menton), pour que tous les visages paraissent de la même taille.
export const headSizes = {
  melenchon: .4, philippe: .38, le_pen: .445,
  glucksmann: .415, roussel: .4, arthaud: .39, dupont_aignan: .4, retailleau: .415, attal: .405,
  durif: .405, riner: .42, edouard_philippe: .42, villepin: .435, macron: .425,
};
/** Agrandissement à donner à une pose entière pour que sa tête ait la taille commune. */
export const headScale = faction => .4 / (headSizes[faction] ?? .4);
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
