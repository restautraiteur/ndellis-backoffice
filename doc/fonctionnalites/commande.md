# Commande et confirmation

**Code :** `src/features/checkout/`

Le client vérifie son panier, donne ses coordonnées de livraison et paie.

**Routes :** `/commande`, `/confirmation`

## Étapes
1. **Récapitulatif** : produits regroupés par jour, avec quantités modifiables. Les produits devenus indisponibles sont signalés.
2. **Coordonnées** : prénom, nom, téléphone et adresse (obligatoires). Complément d'adresse, point de repère et instructions (facultatifs).
3. **Conditions** : le client doit accepter que la précommande soit **non remboursable**.
4. **Validation** : la fonction SQL `place_order` revérifie tout côté serveur (semaine publiée, produit actif, jour ouvert, heure limite, stock), réserve le stock et crée la commande avec une référence `CMD-AAAAMMJJ-NNN`.
5. **Paiement** : le client est redirigé vers PayDunya (voir [`payment/`](paiement.md)).
6. **Confirmation** : la page affiche la référence, le détail et le statut du paiement.

## Règles métier
- **Commande immédiate** (tous les produits sont pour aujourd'hui) : le client paie le **total**.
- **Précommande** (au moins un produit pour un jour futur) : le client paie un **acompte de 1 500 FCFA**.
- Maximum 200 portions par produit et par commande.
- Si le paiement échoue, un nouvel essai réutilise la commande déjà créée, sans en créer une deuxième.

## Fichiers
| Fichier | Rôle |
| --- | --- |
| `api.ts` | `placeOrder()`, `DEPOSIT_AMOUNT` (1 500), `PAYMENT_NUMBER` |
| `checkout-page.tsx` | Page panier et formulaire de livraison |
| `confirmation-page.tsx` | Page de confirmation |

## Points relevés par l'audit
- Deux commandes passées au même moment peuvent recevoir la même référence, et l'une des deux est alors refusée.

## Jus commandés seuls : jour de livraison au choix (29 nov. 2026)

- Panier sans plat : le client choisit le jour de livraison des jus, d'aujourd'hui à J+7 (« Aujourd'hui », « Demain », « Mar 1 »…).
- Un jour suivant = **précommande**, payée **en entier** en ligne à la commande (pas d'acompte partiel, pas de paiement à la livraison).
- Avec des plats dans le panier, rien ne change : les jus sont livrés avec le premier jour du menu.
- Base : `place_order` lit `p_customer.juice_date` (migration `20261129100000_paiement_en_ligne_et_jus_date.sql`) ; tests J4 à J8.
- Une précommande réglée en entier passe en « Payé » (et non « Acompte payé ») au retour du paiement.
- Back-office › Commandes : filtre « À venir (précommandes) », combinable avec les statuts.

## Paiement : plus de « payer à la livraison » (décision du 29 nov. 2026)

- **Commande du jour** : payée **en entier** en ligne (Bictorys).
- **Précommande** (plat d'un jour suivant) : **acompte de 1 500 F par plat** en ligne, le reste à la livraison. Les précommandes servent à prévoir la production.
- **Jus seuls précommandés** : payés en entier en ligne.
- Les frais de livraison restent payés au livreur.
- Base : `place_order` refuse `payment_method = 'livraison'` (migration `20261129100000_paiement_en_ligne_et_jus_date.sql`).
- Back-office › Commandes : filtre « Précommandes » et filtre « À venir (précommandes) ».

## Heure limite (16 h)

- Tous les jours, les commandes **du jour** (plats et jus) ferment à **16 h**, heure de Dakar. Réglable jour par
  jour dans « Semaines et menus » (heure limite).
- Les **précommandes** des jours suivants restent ouvertes. Pour un plat, l'heure limite s'applique le jour du
  plat ; des jus seuls commandés après 16 h partent au plus tôt le lendemain.
- Contrôle dans `place_order` (migration `20261130160000_fermeture_16h.sql`) ; affichage : `closedTodayAt`.
- À 16 h, la journée disparaît du menu et la suivante s'affiche (précommande, acompte 1 500 F par plat, jusqu'à
  minuit). Sans menu suivant, la journée reste visible avec « Commandes fermées ».
