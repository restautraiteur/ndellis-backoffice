import type { Order, OrderItem } from "@/features/admin/orders/api";

/** Paiement en ligne pas reçu (client parti avant de payer, paiement refusé) : à ne pas confondre avec « payé ». */
export function paymentMissing(order: Order) {
  return ["en_attente_paiement", "echec_paiement", "non_paye"].includes(order.payment_status);
}

/**
 * Panier jamais payé et pas confirmé par le gérant : ce n'est pas une vente. Ni compté dans les totaux et le
 * chiffre d'affaires, ni préparé, ni confié au livreur.
 */
export function abandoned(order: Order) {
  return paymentMissing(order) && order.status === "nouvelle";
}

/** Commandes qui ne comptent pas dans les chiffres : annulées ou jamais payées. */
export function notSoldIds(orders: Order[]) {
  return new Set(orders.filter((o) => o.status === "annulee" || abandoned(o)).map((o) => o.id));
}

/** Part de la commande déjà encaissée : tout si payée, l'acompte pour une précommande. */
function cashedRatio(order: Order) {
  if (order.payment_status === "paye") return 1;
  if (order.payment_status !== "acompte_paye" || order.total <= 0) return 0;
  return Math.min(1, order.deposit_required / order.total);
}

/** Argent encaissé sur ces articles (acomptes compris, au prorata des articles). */
export function cashedAmount(orders: Order[], items: OrderItem[]) {
  const ratios = new Map(orders.map((o) => [o.id, cashedRatio(o)]));
  return Math.round(items.reduce((s, i) => s + i.amount * (ratios.get(i.order_id) ?? 0), 0));
}

/** Portions de plats gardées par des commandes jamais payées, par plat du menu. */
export function unpaidPortions(orders: Order[], items: OrderItem[]) {
  const ids = new Set(orders.filter(abandoned).map((o) => o.id));
  const map = new Map<string, number>();
  for (const i of items) {
    if (!i.day_product_id || !ids.has(i.order_id)) continue;
    map.set(i.day_product_id, (map.get(i.day_product_id) ?? 0) + i.quantity);
  }
  return map;
}

/**
 * Précommande : ce que le client a déjà payé (acompte) et ce qu'il doit encore compléter, hors livraison
 * (payée au livreur en plus). Rien pour une commande du jour, une annulation ou un abonnement.
 */
export function preorderBalance(order: Order) {
  if (order.order_type !== "precommande" || order.partner_id || order.status === "annulee")
    return null;
  const received =
    order.payment_status === "paye"
      ? order.total
      : order.payment_status === "acompte_paye"
        ? Math.min(order.deposit_required, order.total)
        : order.payment_status === "acompte_a_verifier" || paymentMissing(order)
          ? 0
          : null;
  if (received === null) return null;
  return {
    received,
    /** Acompte déclaré par le client, pas encore contrôlé par le gérant. */
    toCheck: order.payment_status === "acompte_a_verifier",
    missing: paymentMissing(order),
    deposit: order.deposit_required,
    /** Solde après l'acompte (encore dû au livreur), ou le total si rien n'est reçu. */
    due:
      order.payment_status === "acompte_a_verifier"
        ? Math.max(order.total - order.deposit_required, 0)
        : order.total - received,
  };
}
