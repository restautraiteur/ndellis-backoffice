import type { Order, OrderItem } from "@/features/admin/orders/api";
import { formatDay, weekdayLabel } from "@core/lib/format";
import { addDays, MONTH_NAMES, mondayOf } from "@/features/admin/menu-planning/calendar";

export type Period = "jour" | "semaine" | "mois" | "annee";

export const PERIODS: { value: Period; label: string }[] = [
  { value: "jour", label: "Jour" },
  { value: "semaine", label: "Semaine" },
  { value: "mois", label: "Mois" },
  { value: "annee", label: "Année" },
];

/** Premier et dernier jour (inclus) de la période qui contient la date. */
export function periodRange(period: Period, anchor: string): { from: string; to: string } {
  const y = Number(anchor.slice(0, 4));
  const m = Number(anchor.slice(5, 7));
  switch (period) {
    case "jour":
      return { from: anchor, to: anchor };
    case "semaine": {
      const from = mondayOf(anchor);
      return { from, to: addDays(from, 6) };
    }
    case "mois": {
      const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
      return {
        from: `${anchor.slice(0, 7)}-01`,
        to: `${anchor.slice(0, 7)}-${String(last).padStart(2, "0")}`,
      };
    }
    case "annee":
      return { from: `${y}-01-01`, to: `${y}-12-31` };
  }
}

/** Même jour dans la période précédente (-1) ou suivante (+1). */
export function shiftAnchor(period: Period, anchor: string, step: -1 | 1): string {
  if (period === "jour") return addDays(anchor, step);
  if (period === "semaine") return addDays(anchor, 7 * step);
  const y = Number(anchor.slice(0, 4));
  const m = Number(anchor.slice(5, 7));
  if (period === "annee") return `${y + step}-01-01`;
  const d = new Date(Date.UTC(y, m - 1 + step, 1));
  return d.toISOString().slice(0, 10);
}

export function periodTitle(period: Period, anchor: string) {
  const { from, to } = periodRange(period, anchor);
  const y = anchor.slice(0, 4);
  if (period === "jour") return formatDay(anchor);
  if (period === "annee") return `Année ${y}`;
  if (period === "mois") return `${MONTH_NAMES[Number(anchor.slice(5, 7)) - 1]} ${y}`;
  const short = (iso: string) =>
    `${Number(iso.slice(8, 10))} ${MONTH_NAMES[Number(iso.slice(5, 7)) - 1]}`;
  return `Semaine du ${short(from)} au ${short(to)}`;
}

export type PeriodStats = {
  orders: number;
  revenue: number;
  cashed: number;
  average: number;
  buckets: { key: string; label: string; title: string; orders: number; revenue: number }[];
  top: { name: string; category: string; quantity: number; revenue: number }[];
};

/**
 * Bilan d'une période, par jour de livraison (comme le reste du tableau de bord) :
 * commandes annulées exclues ; frais de livraison exclus (payés au livreur, hors articles).
 * « Encaissé » = articles des commandes entièrement payées.
 */
export function computePeriodStats(
  period: Period,
  anchor: string,
  orders: Order[],
  items: OrderItem[],
): PeriodStats {
  const { from, to } = periodRange(period, anchor);
  const cancelled = new Set(orders.filter((o) => o.status === "annulee").map((o) => o.id));
  const paid = new Set(orders.filter((o) => o.payment_status === "paye").map((o) => o.id));
  const inRange = items.filter(
    (i) => i.day_date >= from && i.day_date <= to && !cancelled.has(i.order_id),
  );

  const orderIds = new Set(inRange.map((i) => i.order_id));
  const revenue = inRange.reduce((s, i) => s + i.amount, 0);
  const cashed = inRange.filter((i) => paid.has(i.order_id)).reduce((s, i) => s + i.amount, 0);

  // Graphique : un bâton par jour (semaine, mois) ou par mois (année). Rien pour un seul jour.
  const keys: { key: string; label: string; title: string }[] = [];
  if (period === "annee") {
    for (let k = 0; k < 12; k++) {
      const key = `${from.slice(0, 4)}-${String(k + 1).padStart(2, "0")}`;
      keys.push({
        key,
        label: MONTH_NAMES[k]!.slice(0, 3),
        title: `${MONTH_NAMES[k]} ${from.slice(0, 4)}`,
      });
    }
  } else if (period !== "jour") {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      keys.push({
        key: d,
        label:
          period === "semaine"
            ? `${weekdayLabel(d).slice(0, 3)} ${Number(d.slice(8, 10))}`
            : String(Number(d.slice(8, 10))),
        title: formatDay(d),
      });
    }
  }
  const bucketOf = (iso: string) => (period === "annee" ? iso.slice(0, 7) : iso);
  const perBucket = new Map<string, { ids: Set<string>; revenue: number }>();
  for (const i of inRange) {
    const k = bucketOf(i.day_date);
    const b = perBucket.get(k) ?? { ids: new Set<string>(), revenue: 0 };
    b.ids.add(i.order_id);
    b.revenue += i.amount;
    perBucket.set(k, b);
  }
  const buckets = keys.map((k) => ({
    ...k,
    orders: perBucket.get(k.key)?.ids.size ?? 0,
    revenue: perBucket.get(k.key)?.revenue ?? 0,
  }));

  const byProduct = new Map<
    string,
    { name: string; category: string; quantity: number; revenue: number }
  >();
  for (const i of inRange) {
    const p = byProduct.get(i.product_name) ?? {
      name: i.product_name,
      category: i.category,
      quantity: 0,
      revenue: 0,
    };
    p.quantity += i.quantity;
    p.revenue += i.amount;
    byProduct.set(i.product_name, p);
  }
  const top = [...byProduct.values()].sort((a, b) => b.quantity - a.quantity).slice(0, 5);

  return {
    orders: orderIds.size,
    revenue,
    cashed,
    average: orderIds.size ? Math.round(revenue / orderIds.size) : 0,
    buckets,
    top,
  };
}
