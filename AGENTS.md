# Consignes du projet

Ce fichier sert à tous les assistants de code (Codex, Claude Code…). `CLAUDE.md` le reprend tel quel : modifier seulement celui-ci.

- Écrire les interfaces et les explications en français avec accents. Expliquer simplement, pour un débutant.
- Préserver les modifications existantes : commencer par `git status --short`, ne pas rétablir des fichiers sans raison.
- Économiser le contexte : chercher avec `rg -n` dans le dossier concerné, puis lire seulement les passages utiles. Élargir si nécessaire. Ne pas charger tout le dépôt ou tout le README par défaut.
- Ne pas lire par défaut `artifacts/`, `dist/`, `assets/`, `.cache/`, `android/app/build/`. Les ouvrir uniquement si la tâche le nécessite. `.rgignore` filtre les recherches courantes ; `rg --no-ignore chemin` permet une recherche explicite.
- Ne pas lire les bibliothèques `src/vendor/*.js` ni tout `visual-manifest.js` pour une modification sans rapport. Chercher un symbole précis au besoin.
- Pas de reformatage global, de dépendance ou de refonte hors sujet. Garder le code lisible.

## Où chercher

| Besoin | Point d'entrée |
|---|---|
| Démarrage, boucle du jeu | `src/main.js` |
| Affichage | `src/presentation/` par rôle : `rendu/` (renderer, visual-manifest), `carte/`, `personnages/`, `effets/`, `interface/` (HUD, `input.js`), `menus/`, `debat/`, `boss/` (boss final Macron), `multijoueur/`, `comptes/`, `debogage/` ; `src/style.css`, `index.html` |
| Règles, IA, combat, économie, élections | `src/simulation/` |
| Serveur en ligne (salons, comptes, Cloudflare) | `serveur-en-ligne/` ; guide : `docs/comptes-partagetonjeu.md` |
| Multijoueur, QR | `src/network/`, `src/presentation/multijoueur/multiplayer.js`, `src/presentation/multijoueur/qr-pairing.js`, `scripts/multiplayer-server.mjs` |
| Équilibrage, carte, bâtiments, événements | les cinq JSON chargés par `src/config.js` dans `donnees-jeu/` (données de jeu) |
| Images | `assets/images/` rangées par usage (carte, candidats, habitants…), déclarées dans `src/presentation/rendu/visual-manifest.js` ; guide : `docs/images-et-animations.md`. Originaux et anciens décors : `../Presidentielles 2027 - fichiers retirés/` |
| Règles du jeu, documentation | `docs/regles-du-jeu.md` et la liste du `README.md` |
| Génération d'images par Codex (consignes, scripts) | `propositions/nouveaux-candidats/`, `propositions/boss-macron/` (photos et essais restent en local) |
| Contrôles navigateur, outils d'images | `scripts/verifications/`, `scripts/outils-images/` |
| Export web, application Android | `scripts/build-pages.mjs` (WebP sans perte), `scripts/android.mjs`, `android/LISEZMOI.md`, `test/pages.test.js` |

## Pièges connus

- David Lisnard a remplacé Édouard Philippe comme candidat principal, mais son camp s'appelle toujours `philippe` dans le code et les sauvegardes (styles `philippe_gestionnaire`, `philippe_notable`, `philippe_europeiste`). Le remplaçant d'Attal Édouard Philippe est le camp `edouard_philippe`. Ne pas renommer ces identifiants.
- Un nouveau personnage doit avoir exactement le style graphique du jeu et les mêmes animations que celui dont il reprend les planches ; la taille de la tête et du corps doit rester constante d'une image à l'autre (voir `docs/images-et-animations.md`).
- Une optimisation de performance doit être invisible : mêmes empreintes de simulation et rendu identique au pixel près, sans changement du comportement de l'IA.
- Numéro de version : seulement `src/version.js` (lu par `android/app/build.gradle`), notes de version dans `android/LISEZMOI.md`.

## Vérifier et livrer

- Node >= 24, modules JavaScript natifs, sans installation nécessaire actuellement. `npm start` lance le jeu.
- Lancer d'abord le test concerné : `node --test test/<nom>.test.js`. Pour une modification transversale : `npm test`. Les validations de parcours sont dans `package.json`.
- Tout envoi sur `main` publie le site sur GitHub Pages (`.github/workflows/pages.yml`, après `npm test`). Un changement de `serveur-en-ligne/` n'est en ligne qu'après un `npx wrangler deploy` lancé par l'auteur.
- Pour l'export : `npm run build` (web) ou `npm run android` (application). Seul `dist/` est embarqué ; ne jamais y corriger les sources. Conserver les licences tierces. Une nouvelle image doit être référencée par un chemin littéral `assets/images/…png`.
- Résumer le résultat, les vérifications et les limites en quelques phrases. Ne pas recopier les logs réussis ni les fichiers entiers.
- Détails sur l'export et le paquet mobile : `docs/export-et-performances.md`, seulement pour ce sujet.
- Après une évolution du jeu, mettre à jour le document de `docs/` concerné plutôt que d'en créer un nouveau (pas de compte rendu daté).
