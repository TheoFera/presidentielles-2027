#!/bin/bash
# Retouche d'une base existante du jeu : ./base.sh NOM gabarit.png [autres références…]
cd "$(dirname "$0")"
nom=$1; shift
args=(); for r in "$@"; do args+=(-i "$r"); done
codex=$(ls -t "$LOCALAPPDATA"/OpenAI/Codex/bin/*/codex.exe 2>/dev/null | head -1)
{ sed "s/NOM/$nom/g" commandes/consigne-base.txt; cat "commandes/$nom.txt"; cat commandes/style-base.txt; } | \
  "$codex" exec --skip-git-repo-check -s workspace-write -c approval_policy='"never"' -c web_search='"live"' "${args[@]}" - > "commandes/$nom.log" 2>&1
echo "$nom terminé (code $?)"
