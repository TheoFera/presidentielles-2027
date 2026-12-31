# Nouveaux candidats (Durif, Riner, Lisnard, Macron)

Images générées par ImageGen via Codex (`codex exec`), à partir des dessins du jeu.

- `base.sh NOM gabarit.png [références…]` : redessine une base existante du jeu (pose, grosse tête, trait) avec une autre personne. Consignes : `commandes/consigne-base.txt` + `commandes/NOM.txt` + `commandes/style-base.txt`.
- `planche.sh NOM base.png gabarit.png` : calque une planche officielle (même grille, mêmes poses) avec le personnage de `base.png`. Consigne : `commandes/consigne-planche.txt` + `commandes/NOM.txt`.
- `lancer.sh` et `fiche.sh` : premiers essais (version 1), abandonnés car le style et les proportions ne suivaient pas assez le jeu.

Les photos de référence (`references/`) et les essais (`nouveau/`) restent en local et ne sont pas envoyés sur GitHub. Les images retenues sont copiées dans `assets/images/` (seuls les pixels d'opacité ≤ 8, invisibles, sont mis à zéro).

## Dominique de Villepin

- `villepin-base-v2` (dans `assets/images/candidats/villepin/`) : `base.sh` avec la base de Macron comme gabarit et une photo en deuxième image. La v1 (cheveux trop longs et bouclés) est abandonnée.
- `villepin-de-gaulle-v4` (dans `assets/images/pouvoirs/`, 2172×724) : ultime « La minute de silence », 4 figures. `CONSIGNE=consigne-general ./planche.sh villepin-de-gaulle-v1 macron-poudre-v1.png photo`, puis `CONSIGNE=consigne-retouche ./planche.sh villepin-de-gaulle-v2 villepin-de-gaulle-v1.png macron-poudre-v1.png` (une seule croix de Lorraine, étoiles des manches nettes, micro plus gros). Les v3 et v4, faites de la même façon chacune à partir de la précédente, ne changent que la moustache : la v2 était trop carrée, la v3 trop fine.
- `CONSIGNE=… ./planche.sh` choisit la consigne, comme dans `../boss-macron/`.
- Planches d'animation (`villepin-{combat,movement,actions,garde,chutes,pas-garde}-v1`) : `./relancer.sh commandes/file-villepin-v1.txt`. Sur `villepin-movement-v1`, la dernière rangée a été descendue de 10 pixels (et sa dernière figure décalée de 8 vers la droite) pour ne pas mordre sur la rangée du dessus.
