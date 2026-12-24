"""Remplace les quatre corps de Philippe de la planche de l'écharpe (pouvoirs/scarf-v1.png) par ceux de Lisnard.
Chaque corps est mis à la hauteur de l'ancien et posé sur les mêmes pieds ; les écharpes seules (rangée du bas) restent.
Écrit pouvoirs/lisnard-echarpe-v1.png et affiche les rectangles à reporter dans ultimate-sprite-data.js.
Usage : python scripts/outils-images/installer-lisnard-echarpe.py"""
import json
import numpy as np
from PIL import Image
from pathlib import Path

old = np.array(Image.open('../Presidentielles 2027 - fichiers retirés/2026-12-24 Philippe remplacé par Lisnard/pouvoirs/scarf-v1.png').convert('RGBA'))
new = np.array(Image.open('propositions/nouveaux-candidats/nouveau/lisnard-echarpe-coups-v1.png').convert('RGBA'))
new[new[:, :, 3] <= 8] = 0
TOP = 640

def figures(a):
    # Quatre cases : coupure à la colonne la moins encrée autour de chaque quart (un poing peut frôler le voisin).
    m = a[:TOP, :, 3] > 100; ink = m.sum(0); w = m.shape[1]
    cuts = [0] + [q - 90 + int(np.argmin(ink[q - 90:q + 90])) for q in (w // 4, w // 2, 3 * w // 4)] + [w]
    out = []
    for c0, c1 in zip(cuts, cuts[1:]):
        xs = np.where(m[:, c0:c1].any(0))[0]; x0, x1 = c0 + xs[0], c0 + xs[-1] + 1
        ys = np.where(m[:, x0:x1].any(1))[0]; y0, y1 = ys[0], ys[-1] + 1
        feet = m[y1 - (y1 - y0) // 10:y1, x0:x1]; fx = x0 + np.where(feet)[1].mean()
        out.append((x0, y0, x1, y1, fx))
    return out

a, b = figures(old), figures(new)
assert len(a) == 4 and len(b) == 4, (len(a), len(b))
out = old.copy(); out[:TOP] = 0
frames, clips = [], {}
for (ax0, ay0, ax1, ay1, afx), (bx0, by0, bx1, by1, bfx) in zip(a, b):
    s = (ay1 - ay0) / (by1 - by0)
    piece = Image.fromarray(new[by0:by1, bx0:bx1]).resize((round((bx1 - bx0) * s), ay1 - ay0), Image.LANCZOS)
    x = round(afx - (bfx - bx0) * s); layer = Image.new('RGBA', (old.shape[1], old.shape[0]))
    layer.paste(piece, (x, ay0)); l = np.array(layer)
    keep = l[:TOP, :, 3] > 0; out[:TOP][keep] = l[:TOP][keep]
    # Rectangle et découpe (bandes de 8 px) de ce seul corps : le voisin n'est jamais dessiné avec lui.
    mask = l[:TOP, :, 3] > 100; ys = np.where(mask.any(1))[0]; xs = np.where(mask.any(0))[0]
    frames.append([int(xs[0]), int(ys[0]), int(xs[-1] - xs[0] + 1), int(ys[-1] - ys[0] + 1)])
    left, right = [], []
    for y in range(ys[0], ys[-1] + 1, 8):
        band = np.where(mask[y:y + 8].any(0))[0]
        if not len(band): continue
        bottom = min(int(ys[-1]) + 3, y + 10)
        left += [[int(band[0]) - 2, y - 2], [int(band[0]) - 2, bottom]]; right += [[int(band[-1]) + 3, y - 2], [int(band[-1]) + 3, bottom]]
    clips[len(frames) - 1] = left + right[::-1]
path = Path('assets/images/pouvoirs/lisnard-echarpe-v1.png'); Image.fromarray(out).save(path, optimize=True)
print(json.dumps({'frames': frames, 'clips': clips}))
