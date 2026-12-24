# Nouveaux candidats (Durif, Riner, Lisnard, Macron)

Images générées par ImageGen via Codex (`codex exec`), à partir des dessins du jeu.

- `base.sh NOM gabarit.png [références…]` : redessine une base existante du jeu (pose, grosse tête, trait) avec une autre personne. Consignes : `commandes/consigne-base.txt` + `commandes/NOM.txt` + `commandes/style-base.txt`.
- `planche.sh NOM base.png gabarit.png` : calque une planche officielle (même grille, mêmes poses) avec le personnage de `base.png`. Consigne : `commandes/consigne-planche.txt` + `commandes/NOM.txt`.
- `lancer.sh` et `fiche.sh` : premiers essais (version 1), abandonnés car le style et les proportions ne suivaient pas assez le jeu.

Les photos de référence (`references/`) et les essais (`nouveau/`) restent en local et ne sont pas envoyés sur GitHub. Les images retenues sont copiées dans `assets/images/` (seuls les pixels d'opacité ≤ 8, invisibles, sont mis à zéro).
