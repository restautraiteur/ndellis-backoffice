# Zones de livraison (module)

**Code :** site `src/features/delivery-zones/`, `src/features/checkout/` · back-office
`src/features/admin/delivery-zones/`, zone affichée dans `src/features/admin/orders/`
**Pages :** site `/commande` (choix de la zone) · back-office `/admin/livraison`

Module **générique**, désactivé par défaut (`deliveryZones` dans `src/config/client.ts`, site et back-office).
Premier client : Ndelli's (27 novembre 2026).

## Principe
Le client choisit son **quartier** au panier et voit les **frais de livraison**. Ces frais sont payés
**directement au livreur, à la réception** : ils ne passent **jamais** dans le paiement en ligne. Le total, l'acompte
et le montant PayDunya/Bictorys ne concernent que les plats et les jus.

## Règles
- **Une livraison par jour** de livraison du panier (les jus partent avec le premier jour). Panier sur
  2 jours à 1 500 F → « Estimation : 2 livraisons × 1 500 F ».
- **Abonnés** : si la formule a « livraison incluse », les jours couverts par l'abonnement n'ont pas de
  frais ; sinon l'abonné paie les frais de sa zone.
- Zone **obligatoire** au panier dès qu'au moins une zone active existe. Quartier absent : lien WhatsApp.
- La commande garde le **nom de la zone et les frais** (`orders.delivery_zone`, `delivery_fee`) : une zone
  modifiée ou supprimée ensuite ne change pas les commandes passées.

## Côté gérant (page « Livraison »)
Ajouter, modifier (nom, frais), masquer ou supprimer une zone. La zone et les frais apparaissent dans le
détail de la commande, sur le ticket de livraison (« Zone : Ngor · livraison 1 000 F à encaisser ») et
dans l'export CSV.

## Données
- Table `delivery_zones` (nom unique, frais, active, ordre) ; RLS : visiteurs = zones actives en lecture,
  gérant = tout.
- `orders.delivery_zone_id`, `delivery_zone`, `delivery_fee` ; calcul dans `place_order`
  (champ `delivery_zone_id` du client), retour `delivery_fee` et `delivery_days`.
- Migration : `20261127100000_zones_livraison_et_corrections.sql` (dépôt back-office).

## Configuration par client
- `deliveryZones: true` dans `src/config/client.ts` du site **et** du back-office.
- Zones et frais : saisis par le gérant (ou script de données de départ du client).

## Corrections livrées avec la même migration
- Numéro avec indicatif (+221 / 00221) : enregistré et comparé sur 9 chiffres (abonné reconnu au panier).
- Code abonné faux envoyé à `place_order` : refus `{ ok: false, error }` au lieu d'une exception, pour que
  le compteur d'essais soit conservé (blocage après 5).
- Même plat ou jus sur plusieurs lignes : regroupé avant le contrôle du stock.
