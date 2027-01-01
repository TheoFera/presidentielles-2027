#!/bin/bash
# Proposition d'image pour Macron sur son nuage (phase 2) : ./nuage.sh proposition-A
# Consigne : commandes/consigne-nuage.txt + commandes/NOM.txt ; résultat dans nuage/NOM.png
cd "$(dirname "$0")"
nom=$1; img=../../assets/images
codex=$(ls -t "$LOCALAPPDATA"/OpenAI/Codex/bin/*/codex.exe 2>/dev/null | head -1)
{ sed "s/NOM/$nom/g" commandes/consigne-nuage.txt; cat "commandes/$nom.txt"; } | \
  "$codex" exec --skip-git-repo-check -s workspace-write -c approval_policy='"never"' \
  -i $img/boss/boss-palais.png -i $img/candidats/macron/macron-base-v2.png -i $img/pouvoirs/macron-jupiter-v1.png - > "commandes/$nom.log" 2>&1
echo "$nom terminé (code $?)"
