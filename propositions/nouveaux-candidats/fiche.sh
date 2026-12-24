#!/bin/bash
# Prépare la commande d'une planche : ./fiche.sh NOM-PLANCHE combat|movement|actions "description du personnage"
# Les poses reprennent exactement l'ordre des planches existantes (consignes d'Attal v6).
cd "$(dirname "$0")"
nom=$1; planche=$2; identite=$3
{ echo "Use case: identity-preserve. Production sprite sheet for an existing satirical side-scrolling game. The FIRST reference image is the EXACT USER-APPROVED CHARACTER MODEL: $identite Treat it as a locked character model, NOT inspiration: keep IDENTICAL face, hair, head-to-body ratio, body build, clothes, ink and shading. Do NOT redesign the face or substitute a generic person. The other reference images only show the expected sheet layout and drawing style of the game."; cat "commandes/_poses-$planche.txt"; } > "commandes/$nom.txt"
