"""Copie les dessins de Lisnard générés (propositions/nouveaux-candidats/nouveau) dans assets.
Le fond presque transparent est vidé ; les portraits sont réduits à 512 px de haut comme ceux des styles.
Usage : python scripts/outils-images/installer-lisnard.py"""
from pathlib import Path
import numpy as np
from PIL import Image

src = Path('propositions/nouveaux-candidats/nouveau')
dst = Path('assets/images/candidats/philippe')

def clean(path):
    a = np.array(Image.open(path).convert('RGBA'))
    a[a[:, :, 3] <= 8] = 0
    return Image.fromarray(a)

for style in ['cannes', 'maires']:
    for sheet in ['combat', 'movement', 'actions']:
        f = src / f'lisnard-{style}-{sheet}-v1.png'
        if f.exists(): clean(f).save(dst / 'styles' / f.name, optimize=True); print('planche', f.name)
    f = src / f'lisnard-{style}-portrait-v1.png'
    if f.exists():
        im = clean(f); im = im.crop(im.getbbox())
        im.resize((round(im.width * 512 / im.height), 512), Image.LANCZOS).save(dst / 'styles' / f'character-style-lisnard-{style}.png', optimize=True)
        print('portrait', style)
