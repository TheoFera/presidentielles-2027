#!/bin/bash
# Dessins d'essai des visages redessinés au trait du jeu : ./lancer.sh [nom…] (tous par défaut).
# Les images du jeu ne sont pas modifiées ; les essais vont dans resultats/.
cd "$(dirname "$0")"
c=../../../assets/images/candidats
codex=$(ls -t "$LOCALAPPDATA"/OpenAI/Codex/bin/*/codex.exe 2>/dev/null | head -1)
[ -x "$codex" ] || { echo "Codex introuvable"; exit 1; }
mkdir -p resultats
for nom in ${@:-riner durif dupont-aignan attal glucksmann roussel}; do
  case $nom in
    riner) image=$c/riner/riner-base-v3.png ;;
    durif) image=$c/durif/durif-base-v2.png ;;
    dupont-aignan) image=$c/dupont-aignan/dupont_aignan-base-v6.png ;;
    attal) image=$c/attal/attal-base-v6.png ;;
    *) image=entrees/$nom.png ;;
  esac
  { sed "s/NOM/$nom/g" consigne.txt; cat "$nom.txt"; } | \
    "$codex" exec --skip-git-repo-check -s workspace-write -c approval_policy='"never"' \
    -i "$image" -i "$c/villepin/villepin-base-v2.png" -i "$c/macron/macron-base-v2.png" -i entrees/retailleau.png - > "$nom.log" 2>&1
  echo "$nom terminé (code $?) : $(ls -l "resultats/$nom.png" 2>/dev/null || echo 'PAS D IMAGE')"
done
