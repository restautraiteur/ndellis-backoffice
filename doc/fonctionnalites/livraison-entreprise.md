# Livraison en entreprise (module)

**Code :** site `src/features/checkout/company-picker.tsx`, `src/features/delivery-zones/api.ts` · back-office
`src/features/admin/delivery-zones/delivery-companies.tsx`, commandes et impressions dans `src/features/admin/orders/`
**Pages :** site `/commande` · back-office `/admin/livraison` (section « Entreprises livrées »)

## Principe
Les clients réguliers d'une même société choisissent **son logo** au panier au lieu de taper leur adresse. Ils
donnent seulement nom, prénom, téléphone et, s'ils veulent, l'étage ou le service. Chacun **paie sa commande comme
d'habitude**. À ne pas confondre avec « Entreprises partenaires », où la société paie la facture du mois.

## Règles
- L'adresse et les frais viennent de la base (`place_order`, champ `delivery_company_id`), jamais du client.
- Les frais de l'entreprise remplacent ceux de la zone : payés au livreur, une livraison par jour, 0 = offerte.
- Aucune entreprise active : le panier ne change pas.
- La commande garde nom et adresse (`orders.delivery_company`) même si l'entreprise est modifiée ou supprimée.

## Côté gérant
Étiquette « Entreprise : … » sur la commande ; récap livreur regroupé par entreprise avec le total à encaisser.

## Configuration par client
`deliveryCompanies: true` dans `src/config/client.ts` du site **et** du back-office.
Migration : `20261130100000_livraison_entreprise.sql`.
