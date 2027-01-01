# Boss final Macron : images générées

Images générées par ImageGen (ChatGPT) via Codex (`codex exec`), même méthode que `../nouveaux-candidats/`.
Les décors, Brigitte et l'hélicoptère sont construits d'après de vraies photos (Wikimedia Commons), gardées en local dans `references/` (non envoyées sur GitHub, comme `nouveau/`).

- `decor.sh NOM style.png [photos…]` : décor 1672×941 (consigne `commandes/consigne-decor.txt`) ou objet détouré si NOM commence par `helico`/`rotor` (`consigne-objet.txt`).
- `base.sh`, `planche.sh`, `relancer.sh` : copies de `../nouveaux-candidats/`. `CONSIGNE=consigne-poses ./planche.sh …` dessine de nouvelles poses au format d'une planche officielle.
- Pouvoirs de Macron jouable (dans `assets/images/pouvoirs/`, 2172×724) : `macron-poudre-v1` (sort la poudre, gonfle les joues, souffle, s'époussette) et `macron-jupiter-v1` (allongé : détendu, brandit l'éclair, le lance, rit), 4 figures chacune, `CONSIGNE=consigne-poses`.
- Leurs effets (même dossier) : `jupiter-effets-v1` (nuage, éclair, impact) et `poudre-effets-v1` (3 bouffées, couronne d'étoiles), `CONSIGNE=consigne-effets ./planche.sh NOM macron-base-v2.png wave-v2.png`.
- Boss sur son nuage, « dieu Jupiter » (proposition B retenue, `assets/images/pouvoirs/`) : `macron-jupiter-dieu-v1` (2172×1448, 8 poses 4×2, regard vers le bas, `CONSIGNE=consigne-poses`), `jupiter-nuage-v2` (calme, chargé) et `jupiter-foudre-v1` (3 éclairs, 2 impacts), `CONSIGNE=consigne-effets`, avec `macron-base-v2.png` et `nuage/proposition-B.png` en images jointes (`jupiter-nuage-v2` : premier essai `nuage/jupiter-nuage-v1-essai.png` joint à la place de la proposition).
- `lot2.sh` : la deuxième série (planches de Brigitte, Macron, hélico).
- `nuage.sh proposition-A` (B, C) : propositions de dessin pour Macron sur son nuage en phase 2 (orage, dieu Jupiter, nonchalant), dans `nuage/`. Simples concepts, non intégrés au jeu.

## Images retenues (`retenues/`)

| Fichier | Contenu |
|---|---|
| `boss-perron.png` | cour d'honneur + perron (phase 1) |
| `boss-palais.png` | salon d'apparat, une porte de chaque côté (phase 2) |
| `boss-perron-haut.png` | palier du perron au-dessus du vide, pot de fleurs pour la cachette (phase 3) |
| `brigitte-base-v1.png` + `brigitte-{combat,movement,actions,garde,chutes}-v1.png` | Brigitte, mêmes grilles et mêmes tailles que les planches d'Attal/Macron (baffes main ouverte) |
| `macron-cache-v1.png` | 8 figures (4×2, cases 362×362) : accroupi, coups d'œil, « chut », repéré, se relève |
| `macron-lanceur-v2.png` | 8 figures (4×2) : vise, tire (balle en mousse jaune), recul, recharge. Le « vrai » LBD a été refusé par l'outil (violence) : c'est un lanceur jouet bleu et or |
| `helico-v1.png` | Super Puma « Armée de l'air » de profil, nez à gauche, sans pales principales (2172×724) |
| `rotor-v1.png` | 3 images des pales (à plat, flou, très flou), côte à côte (2172×724, cases 724×724) |

Pixels d'opacité ≤ 8 mis à zéro. `brigitte-actions-v1.png` a été réduite et centrée verticalement pour retrouver 1448×1086.

## Repères des décors (pixels, image 1672×941)

- **boss-perron** : gravier de la cour de y ≈ 825 (pied des marches) jusqu'en bas ; grille dorée x 0–100. Marche 1 : x 640 → bord droit, dessus y ≈ 782. Marche 2 : x 789 → bord droit, dessus y ≈ 737. Palier (tapis rouge) : x 995 → 1672, dessus y ≈ 698 (≈ 13 % de la hauteur au-dessus du sol, moins que les 30 % demandés). Porte sous la marquise : x 1245–1420.
- **boss-palais** : parquet plat de y ≈ 752 jusqu'en bas. Porte gauche x ≈ 45–245, porte droite x ≈ 1430–1630 (bas des portes y ≈ 742). Lustre en haut au centre.
- **boss-perron-haut** : dalle au tapis rouge de x 235 à 1436 (72 % de la largeur), dessus y ≈ 790 ; à gauche (x < 235) et à droite (x > 1436) le vide. Pot de fleurs (cachette) sur la dalle : x ≈ 1185–1370, haut du bac y ≈ 640, haut de l'arbuste y ≈ 460. Porte du palais au fond : x ≈ 840–1070.
