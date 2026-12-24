#!/bin/bash
# Deuxième série : planches de Brigitte, planches de Macron, hélico, décor corrigé (4 à la fois)
cd "$(dirname "$0")"
R=references; A=../../assets/images; M=$A/candidats/macron
./relancer.sh commandes/file-brigitte.txt
[ -f nouveau/macron-flashball-v1.png ] || CONSIGNE=consigne-poses ./planche.sh macron-flashball-v1 $M/macron-base-v2.png $M/macron-actions-v2.png &
[ -f nouveau/macron-cache-v1.png ] || CONSIGNE=consigne-poses ./planche.sh macron-cache-v1 $M/macron-base-v2.png $M/macron-actions-v2.png &
[ -f nouveau/helico-v1.png ] || ./decor.sh helico-v1 $M/macron-base-v2.png $R/helico-1.jpg $R/helico-3.jpg $R/helico-2.jpg &
[ -f nouveau/rotor-v1.png ] || ./decor.sh rotor-v1 $M/macron-base-v2.png $R/helico-1.jpg $R/helico-2.jpg &
wait
[ -f nouveau/boss-perron-haut-v2.png ] || ./decor.sh boss-perron-haut-v2 $A/debat/elysee-illustre-v3.png nouveau/boss-perron-haut-v1.png $R/elysee-cour-02.jpg $R/elysee-cour-1.jpg
