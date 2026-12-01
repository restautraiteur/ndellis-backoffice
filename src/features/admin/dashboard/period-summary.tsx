import { useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@ui/components/ui/button";
import type { Order, OrderItem } from "@/features/admin/orders/api";
import { formatPrice } from "@core/lib/format";
import { cn } from "@core/lib/utils";
import {
  computePeriodStats,
  periodRange,
  PERIODS,
  periodTitle,
  shiftAnchor,
  type Period,
  type PeriodStats,
} from "@/features/admin/dashboard/period-stats";

// Les attributs SVG de recharts ne résolvent pas les variables CSS : valeurs du thème gérant (styles.css).
const BRAND_CHART = "#9a5b2e";
const GRID = "#e3e6eb";
const MUTED = "#5f6b7a";

/** Bilan du tableau de bord : jour, semaine, mois ou année, avec navigation d'une période à l'autre. */
export function PeriodSummary({
  orders,
  items,
  day,
  today,
}: {
  orders: Order[];
  items: OrderItem[];
  day: string;
  today: string;
}) {
  const [period, setPeriod] = useState<Period>("mois");
  const [anchor, setAnchor] = useState(day);
  const stats = useMemo(
    () => computePeriodStats(period, anchor, orders, items),
    [period, anchor, orders, items],
  );
  const current = periodRange(period, today);
  const isCurrent = periodRange(period, anchor).from === current.from;

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Bilan</h2>
          <p className="mt-0.5 text-xs text-muted-foreground first-letter:uppercase">
            {periodTitle(period, anchor)} · par jour de livraison, hors commandes annulées ou non
            payées
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="tablist" aria-label="Période" className="flex rounded-lg bg-muted p-0.5">
            {PERIODS.map((p) => (
              <button
                key={p.value}
                type="button"
                role="tab"
                aria-selected={period === p.value}
                onClick={() => setPeriod(p.value)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  period === p.value
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            ))}
          </div>
          <div className="flex h-9 items-center rounded-lg border border-border bg-card">
            <Button
              variant="ghost"
              size="icon"
              className="h-full rounded-r-none"
              aria-label="Période précédente"
              onClick={() => setAnchor(shiftAnchor(period, anchor, -1))}
            >
              <ChevronLeft />
            </Button>
            <Button
              variant="ghost"
              className="h-full rounded-none border-x border-border px-3 text-sm font-medium"
              disabled={isCurrent}
              onClick={() => setAnchor(today)}
            >
              {period === "jour"
                ? "Aujourd'hui"
                : period === "semaine"
                  ? "Cette semaine"
                  : period === "mois"
                    ? "Ce mois"
                    : "Cette année"}
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-full rounded-l-none"
              aria-label="Période suivante"
              onClick={() => setAnchor(shiftAnchor(period, anchor, 1))}
            >
              <ChevronRight />
            </Button>
          </div>
        </div>
      </div>

      <dl className="grid grid-cols-2 divide-border border-b border-border sm:grid-cols-4 sm:divide-x">
        <Stat label="Commandes" value={String(stats.orders)} />
        <Stat label="Chiffre d'affaires" value={formatPrice(stats.revenue)} />
        <Stat
          label="Encaissé"
          value={formatPrice(stats.cashed)}
          hint={
            stats.revenue > stats.cashed ? (
              <span className="text-amber-700">
                {formatPrice(stats.revenue - stats.cashed)} à encaisser
              </span>
            ) : stats.revenue > 0 ? (
              <span className="text-emerald-700">Tout est encaissé</span>
            ) : undefined
          }
        />
        <Stat label="Panier moyen" value={formatPrice(stats.average)} />
      </dl>

      <div className="grid gap-0 lg:grid-cols-3">
        {stats.buckets.length > 0 && (
          <div className="border-b border-border px-1 pb-4 pt-3 sm:px-2 lg:col-span-2 lg:border-b-0 lg:border-r">
            <p className="px-4 text-xs font-medium text-muted-foreground">
              Chiffre d'affaires par {period === "annee" ? "mois" : "jour"}
            </p>
            <div className="h-56 sm:h-64" aria-hidden>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={stats.buckets} margin={{ top: 12, right: 12, bottom: 0, left: 4 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis
                    dataKey="label"
                    tickLine={false}
                    axisLine={false}
                    interval={period === "mois" ? 1 : 0}
                    tick={{ fill: MUTED, fontSize: 12 }}
                  />
                  <YAxis
                    allowDecimals={false}
                    tickLine={false}
                    axisLine={false}
                    width={56}
                    tickFormatter={(v: number) =>
                      v >= 1000 ? `${Math.round(v / 1000)}k` : String(v)
                    }
                    tick={{ fill: MUTED, fontSize: 12 }}
                  />
                  <Tooltip
                    cursor={{ fill: "#f1f3f5" }}
                    content={({ active, payload }) => {
                      const point = payload?.[0]?.payload as
                        PeriodStats["buckets"][number] | undefined;
                      if (!active || !point) return null;
                      return (
                        <div className="rounded-lg border border-border bg-popover px-3 py-2 text-xs shadow-md">
                          <p className="font-medium first-letter:uppercase">{point.title}</p>
                          <p className="mt-0.5 text-muted-foreground">
                            <span className="font-semibold tabular-nums text-foreground">
                              {formatPrice(point.revenue)}
                            </span>{" "}
                            · {point.orders} commande{point.orders > 1 ? "s" : ""}
                          </p>
                        </div>
                      );
                    }}
                  />
                  <Bar dataKey="revenue" fill={BRAND_CHART} radius={[4, 4, 0, 0]} maxBarSize={36} />
                </BarChart>
              </ResponsiveContainer>
            </div>
            <table className="sr-only">
              <caption>Chiffre d'affaires par période</caption>
              <tbody>
                {stats.buckets.map((b) => (
                  <tr key={b.key}>
                    <th scope="row">{b.title}</th>
                    <td>{formatPrice(b.revenue)}</td>
                    <td>{b.orders} commandes</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className={cn("px-5 py-4", stats.buckets.length === 0 && "lg:col-span-3")}>
          <p className="text-xs font-medium text-muted-foreground">Les plus vendus</p>
          {stats.top.length === 0 ? (
            <p className="py-6 text-center text-sm text-muted-foreground">
              Aucune vente sur cette période.
            </p>
          ) : (
            <ol className="mt-2 divide-y divide-border">
              {stats.top.map((p, index) => (
                <li key={p.name} className="flex items-center gap-3 py-2 text-sm">
                  <span className="w-4 shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">
                    {index + 1}
                  </span>
                  <span className="min-w-0 flex-1 truncate">
                    {p.name}
                    {p.category === "jus" && <span className="text-muted-foreground"> · jus</span>}
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    <span className="font-medium">{p.quantity}</span>
                    <span className="block text-xs text-muted-foreground">
                      {formatPrice(p.revenue)}
                    </span>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </div>
      </div>
    </section>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: ReactNode }) {
  return (
    <div className="min-w-0 px-5 py-4 [&:nth-child(-n+2)]:border-b [&:nth-child(-n+2)]:border-border sm:[&:nth-child(-n+2)]:border-b-0">
      <dt className="truncate text-xs font-medium text-muted-foreground">{label}</dt>
      <dd className="mt-1 text-lg font-semibold tabular-nums sm:text-xl">{value}</dd>
      {hint && <dd className="mt-0.5 text-xs">{hint}</dd>}
    </div>
  );
}
