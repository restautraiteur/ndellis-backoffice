# Jus ou détox

## Objectif
Distinguer les jus classiques (bissap, bouye, gingembre…) des jus détox. Le type est affiché sur la
photo de chaque jus, en haut à gauche : « Jus » (pastille claire) ou « Détox » (pastille verte avec une feuille).

## Utilisation (gérant)
Back-office › **Produits** › modifier un jus › **Type de jus** : « Jus » ou « Détox » › Enregistrer.
Dans la liste des produits, les jus détox portent l'étiquette verte « Détox ».

## Fonctionnement
- Colonne `products.juice_type` (`'jus'` par défaut, ou `'detox'`), contrainte `check`.
- La vue publique `juice_catalog_view` expose `juice_type` (ajoutée en dernière colonne).
- Site : `src/features/juices/components/juice-section.tsx` affiche l'étiquette ; sans la colonne
  (base pas encore à jour), tous les jus s'affichent « Jus ».

## Fichiers
- Migration : `supabase/migrations/20261127140000_jus_type_detox.sql`
- Back-office : `src/features/admin/products/products-page.tsx`, `api.ts`
- Site : `src/core/domain/juices/api.ts` (`JuiceType`, `JUICE_TYPE_LABELS`), `juice-section.tsx`
- Tests : `supabase/tests/commandes-abonnements-livraison.sql` (J1–J3)

## Configuration par client
Aucune : tous les jus sont « Jus » par défaut ; le gérant marque ses jus détox.

## Pour plus tard
Filtre « Jus / Détox » au-dessus des cartes si la carte des jus s'allonge.
