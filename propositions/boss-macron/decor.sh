#!/bin/bash
# Décor (ou objet) d'après photos : ./decor.sh NOM image-de-style.png [photos…]
# Consigne : commandes/consigne-decor.txt (ou consigne-objet.txt si NOM commence par helico) + commandes/NOM.txt
cd "$(dirname "$0")"
nom=$1; shift
args=(); for r in "$@"; do args+=(-i "$r"); done
consigne=commandes/consigne-decor.txt; case $nom in helico*|rotor*) consigne=commandes/consigne-objet.txt;; esac
codex=$(ls -t "$LOCALAPPDATA"/OpenAI/Codex/bin/*/codex.exe 2>/dev/null | head -1)
{ sed "s/NOM/$nom/g" "$consigne"; cat "commandes/$nom.txt"; } | \
  "$codex" exec --skip-git-repo-check -s workspace-write -c approval_policy='"never"' "${args[@]}" - > "commandes/$nom.log" 2>&1
echo "$nom terminé (code $?)"
