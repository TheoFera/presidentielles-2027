#!/bin/bash
# Commande une image à Codex (ImageGen intégré) : ./lancer.sh NOM ref1.png ref2.png…
# commandes/NOM.txt contient la description ; les références sont relatives à ce dossier.
# Le résultat est copié par Codex dans nouveau/NOM.png ; le journal dans commandes/NOM.log.
cd "$(dirname "$0")"
nom=$1; shift
args=()
for r in "$@"; do args+=(-i "$r"); done
# Le dossier de l'exécutable change à chaque mise à jour de l'application Codex.
codex=$(ls -t "$LOCALAPPDATA"/OpenAI/Codex/bin/*/codex.exe 2>/dev/null | head -1)
[ -x "$codex" ] || { echo "Codex introuvable"; exit 1; }
{ sed "s/NOM/$nom/g" commandes/consigne.txt; cat "commandes/$nom.txt"; cat commandes/style.txt; } | \
  "$codex" exec --skip-git-repo-check -s workspace-write -c approval_policy='"never"' -c web_search='"live"' "${args[@]}" - > "commandes/$nom.log" 2>&1
code=$?
echo "$nom terminé (code $code)"
