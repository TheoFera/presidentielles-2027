#!/bin/bash
# Relance par lots de 4 (limite d'utilisation de ChatGPT) : lignes "NOM base gabarit" dans le fichier donné.
cd "$(dirname "$0")"
while read -r a b c; do [ -z "$a" ] && continue; [ -f "nouveau/$a.png" ] && continue
  ./planche.sh "$a" "$b" "$c" & n=$((n+1)); if [ $((n%4)) -eq 0 ]; then wait; fi
done < "$1"; wait
