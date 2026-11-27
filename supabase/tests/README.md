# Tests de la base (commandes, abonnements, zones de livraison)

`sh supabase/tests/run.sh` crée une base PostgreSQL locale jetable, y applique **toutes les migrations**,
puis joue une centaine de scénarios (montants, acompte, stock, refus, abonnements, codes, zones de
livraison, droits des visiteurs). Chaque ligne affiche ✅ ou ❌ ; rien n'est envoyé à Supabase.

À lancer avant d'appliquer une migration qui touche `place_order`, les abonnements ou les commandes.
