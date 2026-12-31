#!/bin/bash
# Planche calquée sur une planche officielle : ./planche.sh NOM base.png gabarit.png  (commandes/NOM.txt = identité + précisions ; CONSIGNE=consigne-poses pour de nouvelles poses)
cd "$(dirname "$0")"
nom=$1; base=$2; gabarit=$3
codex=$(ls -t "$LOCALAPPDATA"/OpenAI/Codex/bin/*/codex.exe 2>/dev/null | head -1)
{ sed "s/NOM/$nom/g" "commandes/${CONSIGNE:-consigne-planche}.txt"; cat "commandes/$nom.txt"; } | \
  "$codex" exec --skip-git-repo-check -s workspace-write -c approval_policy='"never"' -i "$base" -i "$gabarit" - > "commandes/$nom.log" 2>&1
echo "$nom terminé (code $?)"
