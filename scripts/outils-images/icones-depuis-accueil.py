# Refait les icônes du site et de l'appli Android à partir de l'écran d'accueil.
# Usage : python scripts/outils-images/icones-depuis-accueil.py
# Le carré repris (x, y, côté) entoure le titre « PRÉSIDENTIELLE 2027 ».
from pathlib import Path
from PIL import Image

racine = Path(__file__).resolve().parents[2]
CARRE = (455, 0, 760)
x, y, cote = CARRE
source = Image.open(racine / 'assets/images/menus/accueil.png').convert('RGB').crop((x, y, x + cote, y + cote))

for nom, taille in [('icone-512.png', 512), ('icone-192.png', 192), ('icone-apple-180.png', 180)]:
    source.resize((taille, taille), Image.LANCZOS).save(racine / 'icones' / nom)

res = racine / 'android/app/src/main/res'
for dossier in sorted(res.glob('mipmap-*dpi')):
    for nom in ['ic_launcher_v2.png', 'ic_launcher_round_v2.png']:
        ancien = Image.open(dossier / nom).convert('RGBA')
        neuf = source.resize(ancien.size, Image.LANCZOS).convert('RGBA')
        neuf.putalpha(ancien.getchannel('A'))  # garde la forme (carré arrondi ou rond)
        neuf.save(dossier / nom)
    # Icône adaptative : le dessin occupe les deux tiers du centre, bords prolongés jusqu'au cadre.
    ancien = Image.open(dossier / 'ic_launcher_foreground_v2.png')
    taille = ancien.size[0]
    interieur = round(taille * 2 / 3)
    marge = (taille - interieur) // 2
    dessin = source.resize((interieur, interieur), Image.LANCZOS)
    plein = Image.new('RGB', (taille, taille))
    plein.paste(dessin, (marge, marge))
    for i in range(marge):
        plein.paste(dessin.crop((0, 0, 1, interieur)), (i, marge))
        plein.paste(dessin.crop((interieur - 1, 0, interieur, interieur)), (marge + interieur + i, marge))
    ligne_haut = plein.crop((0, marge, taille, marge + 1))
    ligne_bas = plein.crop((0, marge + interieur - 1, taille, marge + interieur))
    for i in range(marge):
        plein.paste(ligne_haut, (0, i))
        plein.paste(ligne_bas, (0, marge + interieur + i))
    plein.convert('RGBA').save(dossier / 'ic_launcher_foreground_v2.png')
print('Icônes refaites depuis', CARRE)
