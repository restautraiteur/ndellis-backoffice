import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useSearch } from "@tanstack/react-router";
import {
  CheckCircle2,
  ChevronDown,
  Download,
  FileSpreadsheet,
  Printer,
  Receipt,
  Scissors,
  Search,
  SlidersHorizontal,
  Tags,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@ui/components/ui/button";
import { Input } from "@ui/components/ui/input";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@ui/components/ui/dropdown-menu";
import { db } from "@core/lib/db";
import {
  orderItemsQuery,
  ordersQuery,
  type Order,
  type OrderItem,
} from "@/features/admin/orders/api";
import { exportOrdersCsv, exportOrdersExcel } from "@/features/admin/orders/export-orders";
import {
  formatDay,
  todayISO,
  formatPrice,
  ORDER_STATUSES,
  ORDER_STATUS_LABELS,
  PAYMENT_STATUSES,
  PAYMENT_STATUS_LABELS,
} from "@core/lib/format";
import { abandoned, paymentMissing, preorderBalance } from "@/features/admin/orders/payment";
import { ContactButtons } from "@/features/admin/orders/contact-buttons";
import {
  collectByDay,
  byCompany,
  companyTotals,
  dayTotals,
  dayTotalsLabel,
  deliveryFeeForDay,
  orderKind,
  printCourierRecap,
  printOrders,
  printTickets,
} from "@/features/admin/orders/print";
import {
  ConfirmDialog,
  EmptyState,
  PageHeader,
  TonePill,
  ToneSelect,
} from "@/features/admin/components/admin-ui";
import { ORDER_STATUS_TONES, PAYMENT_STATUS_TONES } from "@/features/admin/components/status-tones";
import { cn } from "@core/lib/utils";
import { CLIENT } from "@/config/client";
import { partnersQuery } from "@/features/admin/partners/api";
import { labelGroup, printPartnerLabels, type LabelGroup } from "@/features/admin/partners/print";
import { SendMessageButton } from "@/features/admin/subscriptions/send-message-button";
import {
  deliveredMessage,
  remainingMeals,
  subscriptionsQuery,
} from "@/features/admin/subscriptions/api";

type Patch = { id: string; patch: Record<string, unknown> };

/** Statuts de paiement proposés (avec « Facturé à l'entreprise » si le module est actif). */
const PAYMENT_OPTIONS: readonly string[] = CLIENT.partners
  ? [...PAYMENT_STATUSES, "facture_entreprise"]
  : PAYMENT_STATUSES;

export function OrdersPage() {
  const queryClient = useQueryClient();
  const { data: orders = [], isLoading } = useQuery(ordersQuery());
  const { data: items = [] } = useQuery(orderItemsQuery());
  const { q } = useSearch({ strict: false }) as { q?: string };
  const [search, setSearch] = useState(q ?? "");
  useEffect(() => {
    if (q) setSearch(q);
  }, [q]);
  const [status, setStatus] = useState("all");
  // Jour de livraison : toutes dates, aujourd'hui, à venir (précommandes des prochains jours) ou passées.
  const [when, setWhen] = useState<When>("all");
  const [day, setDay] = useState("");
  // Entreprises partenaires : « all », « particuliers » ou l'identifiant d'une entreprise.
  const [partnerFilter, setPartnerFilter] = useState("all");
  // Filtres avancés : type, paiement, plat, période de livraison.
  const [typeFilter, setTypeFilter] = useState("all");
  const [paymentFilter, setPaymentFilter] = useState("all");
  const [dishFilter, setDishFilter] = useState("");
  const [range, setRange] = useState({ from: "", to: "" });
  const { data: partners = [] } = useQuery({ ...partnersQuery(), enabled: CLIENT.partners });
  const [expanded, setExpanded] = useState<string | null>(null);
  const [pendingCancel, setPendingCancel] = useState<Order | null>(null);

  const days = useMemo(() => [...new Set(items.map((i) => i.day_date))].sort(), [items]);
  const dishes = useMemo(
    () =>
      [...new Set(items.filter((i) => i.category !== "jus").map((i) => i.product_name))].sort(
        (a, b) => a.localeCompare(b, "fr"),
      ),
    [items],
  );
  const partnerNames = useMemo(() => new Map(partners.map((p) => [p.id, p.name])), [partners]);

  const today = todayISO();
  const itemsByOrder = useMemo(() => {
    const map = new Map<string, OrderItem[]>();
    for (const item of items) map.set(item.order_id, [...(map.get(item.order_id) ?? []), item]);
    return map;
  }, [items]);

  // Commandes filtrées (jour, période, entreprise, type, paiement, plat, recherche), avant le filtre
  // de statut (pour compter par statut).
  const baseAllDates = useMemo(() => {
    const term = search
      .trim()
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const digits = term.replace(/\D/g, "");
    const norm = (v: string | null | undefined) =>
      (v ?? "")
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "");
    return orders.filter((order) => {
      const lines = itemsByOrder.get(order.id) ?? [];
      if (day && !lines.some((i) => i.day_date === day)) return false;
      if (range.from && !lines.some((i) => i.day_date >= range.from)) return false;
      if (range.to && !lines.some((i) => i.day_date <= range.to)) return false;
      if (partnerFilter === "entreprises" && !order.partner_id) return false;
      if (partnerFilter === "particuliers" && order.partner_id) return false;
      if (
        !["all", "entreprises", "particuliers"].includes(partnerFilter) &&
        order.partner_id !== partnerFilter
      )
        return false;
      if (typeFilter === "immediate" && (order.order_type !== "immediate" || order.partner_id))
        return false;
      if (typeFilter === "precommande" && (order.order_type !== "precommande" || order.partner_id))
        return false;
      if (typeFilter === "abonnement" && !order.subscription_id) return false;
      if (typeFilter === "entreprise" && !order.partner_id) return false;
      if (paymentFilter !== "all" && order.payment_status !== paymentFilter) return false;
      if (dishFilter && !lines.some((i) => i.product_name === dishFilter)) return false;
      if (!term) return true;
      const haystack = [
        order.reference,
        order.first_name,
        order.last_name,
        `${order.first_name} ${order.last_name}`,
        order.address,
        order.address_extra,
        order.landmark,
        order.instructions,
        order.payment_reference,
        order.partner_id ? partnerNames.get(order.partner_id) : "",
        ...lines.map((i) => i.product_name),
      ]
        .map(norm)
        .join(" | ");
      return (
        haystack.includes(term) ||
        (digits.length >= 3 &&
          (order.phone.replace(/\D/g, "").includes(digits) || String(order.total) === digits))
      );
    });
  }, [
    orders,
    itemsByOrder,
    search,
    day,
    range,
    partnerFilter,
    typeFilter,
    paymentFilter,
    dishFilter,
    partnerNames,
  ]);

  // Commandes jamais payées : à part, dans « Non payées » (ou si on les cherche), pour ne pas les croire payées.
  const searching = search.trim() !== "" || paymentFilter !== "all";
  const soldAllDates = useMemo(
    () => (searching ? baseAllDates : baseAllDates.filter((o) => !abandoned(o))),
    [baseAllDates, searching],
  );
  const inWhen = useMemo(
    () => (o: Order) => when === "all" || matchesWhen(itemsByOrder.get(o.id) ?? [], when, today),
    [when, itemsByOrder, today],
  );
  const base = useMemo(() => soldAllDates.filter(inWhen), [soldAllDates, inWhen]);
  const unpaid = useMemo(
    () => baseAllDates.filter((o) => inWhen(o) && awaitsPayment(o)),
    [baseAllDates, inWhen],
  );

  /** Étiquettes à découper : commandes d'entreprises du jour choisi, regroupées par entreprise. */
  function printLabels() {
    const labelDay = day || todayISO();
    const groups: LabelGroup[] = [];
    for (const partner of partners) {
      const lines = filtered
        .filter((o) => o.partner_id === partner.id && o.status !== "annulee")
        .flatMap((o) =>
          (itemsByOrder.get(o.id) ?? [])
            .filter((i) => i.day_date === labelDay)
            .map((i) => ({
              order_id: o.id,
              reference: o.reference,
              partner_id: partner.id,
              employee: o.first_name,
              phone: o.phone,
              day_date: i.day_date,
              product_name: i.product_name,
              quantity: i.quantity,
              unit_price: i.unit_price,
              amount: i.amount,
            })),
        );
      if (lines.length) groups.push(labelGroup(partner, lines));
    }
    if (groups.length === 0) {
      toast.info(`Aucune commande d'entreprise pour le ${formatDay(labelDay).toLowerCase()}.`);
      return;
    }
    printPartnerLabels(groups, labelDay);
  }

  const counts = useMemo(() => {
    const map: Record<string, number> = {};
    for (const order of base) map[order.status] = (map[order.status] ?? 0) + 1;
    return map;
  }, [base]);

  const filtered = useMemo(
    () =>
      status === "all"
        ? base
        : status === "encaisser"
          ? base.filter(toCollect)
          : status === "payees"
            ? base.filter(isPaid)
            : status === "attente"
              ? unpaid
              : status === "precommandes"
                ? base.filter(isPreorderOrder)
                : base.filter((o) => o.status === status),
    [base, status, unpaid],
  );

  const filteredItems = useMemo(() => {
    const ids = new Set(filtered.map((o) => o.id));
    return items.filter((i) => ids.has(i.order_id));
  }, [filtered, items]);

  const update = useMutation({
    mutationFn: async (input: Patch) => {
      const { error } = await db.from("orders").update(input.patch).eq("id", input.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["menu"] });
      toast.success("Commande mise à jour");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function changeStatus(order: Order, next: string) {
    if (next === "annulee") {
      setPendingCancel(order);
      return;
    }
    update.mutate({ id: order.id, patch: { status: next } });
  }

  const label = day ? formatDay(day) : "toutes dates";
  const revenue = filtered
    .filter((o) => o.status !== "annulee" && !abandoned(o))
    .reduce((sum, o) => sum + o.total, 0);
  const advancedCount = [
    typeFilter !== "all",
    paymentFilter !== "all",
    dishFilter !== "",
    range.from !== "" || range.to !== "",
  ].filter(Boolean).length;
  const [showAdvanced, setShowAdvanced] = useState(false);
  const filtersActive =
    search.trim() !== "" ||
    day !== "" ||
    when !== "all" ||
    status !== "all" ||
    partnerFilter !== "all" ||
    advancedCount > 0;
  const resetFilters = () => {
    setSearch("");
    setDay("");
    setWhen("all");
    setStatus("all");
    setPartnerFilter("all");
    setTypeFilter("all");
    setPaymentFilter("all");
    setDishFilter("");
    setRange({ from: "", to: "" });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Commandes"
        description={
          <>
            <span className="tabular-nums">{filtered.length}</span> commande
            {filtered.length > 1 ? "s" : ""} ·{" "}
            <span className="tabular-nums">{formatPrice(revenue)}</span> hors annulations et non
            payées
          </>
        }
        actions={
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" disabled={filtered.length === 0}>
                <Printer /> Imprimer ou exporter <ChevronDown />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem
                onSelect={() => printOrders(filtered, filteredItems, `Commandes — ${label}`)}
              >
                <Printer /> Imprimer la liste
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  printTickets(
                    filtered,
                    filteredItems,
                    `Tickets — ${label}`,
                    "a4",
                    day || undefined,
                  )
                }
              >
                <Scissors /> Tickets à découper (A4)
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  printTickets(
                    filtered,
                    filteredItems,
                    `Tickets — ${label}`,
                    "thermal",
                    day || undefined,
                  )
                }
              >
                <Receipt /> Tickets imprimante 80 mm
              </DropdownMenuItem>
              {CLIENT.partners && (
                <DropdownMenuItem onSelect={printLabels}>
                  <Tags /> Étiquettes entreprises (à découper)
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onSelect={() =>
                  exportOrdersExcel(filtered, filteredItems, `commandes-${day || "toutes"}.xls`)
                }
              >
                <FileSpreadsheet /> Télécharger en Excel
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  exportOrdersCsv(filtered, filteredItems, `commandes-${day || "toutes"}.csv`)
                }
              >
                <Download /> Télécharger en CSV
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        }
      />

      <DayTotal orders={orders} itemsByOrder={itemsByOrder} day={day || today} today={today} />

      <div className="space-y-3">
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              type="search"
              aria-label="Rechercher une commande"
              placeholder="Client, téléphone, référence, plat, adresse, entreprise…"
              value={search}
              maxLength={80}
              onChange={(e) => setSearch(e.target.value)}
              className="h-10 bg-card pl-9"
            />
          </div>
          <select
            aria-label="Jour de consommation"
            value={day}
            onChange={(e) => setDay(e.target.value)}
            className="h-10 rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="">Tous les jours</option>
            {days.map((value) => (
              <option key={value} value={value}>
                {formatDay(value)}
              </option>
            ))}
          </select>
          {CLIENT.partners && (
            <select
              aria-label="Entreprise partenaire"
              value={partnerFilter}
              onChange={(e) => setPartnerFilter(e.target.value)}
              className="h-10 rounded-md border border-input bg-card px-3 text-sm"
            >
              <option value="all">Entreprise : toutes les commandes</option>
              <option value="entreprises">Toutes les entreprises</option>
              <option value="particuliers">Particuliers</option>
              {partners.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          )}
          <Button
            variant="outline"
            className="h-10 bg-card"
            aria-expanded={showAdvanced}
            onClick={() => setShowAdvanced((v) => !v)}
          >
            <SlidersHorizontal className="size-4" /> Filtres
            {advancedCount > 0 && (
              <span className="rounded-full bg-primary px-1.5 text-xs text-primary-foreground">
                {advancedCount}
              </span>
            )}
          </Button>
          {filtersActive && (
            <Button variant="ghost" className="h-10" onClick={resetFilters}>
              <X className="size-4" /> Effacer
            </Button>
          )}
        </div>

        {(showAdvanced || advancedCount > 0) && (
          <div className="grid gap-3 rounded-xl border border-border bg-card p-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Type de commande
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
              >
                <option value="all">Tous les types</option>
                <option value="immediate">Commande du jour</option>
                <option value="precommande">Précommande</option>
                {CLIENT.partners && <option value="entreprise">Entreprise partenaire</option>}
                <option value="abonnement">Abonnement</option>
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Paiement
              <select
                value={paymentFilter}
                onChange={(e) => setPaymentFilter(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
              >
                <option value="all">Tous les paiements</option>
                {PAYMENT_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {PAYMENT_STATUS_LABELS[value] ?? value}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs font-medium text-muted-foreground">
              Plat
              <select
                value={dishFilter}
                onChange={(e) => setDishFilter(e.target.value)}
                className="h-9 w-full rounded-md border border-input bg-background px-2 text-sm text-foreground"
              >
                <option value="">Tous les plats</option>
                {dishes.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </label>
            <div className="space-y-1 text-xs font-medium text-muted-foreground">
              Livraison du … au …
              <div className="flex gap-2">
                <Input
                  type="date"
                  aria-label="Livraison à partir du"
                  value={range.from}
                  onChange={(e) => setRange({ ...range, from: e.target.value })}
                  className="h-9 bg-background"
                />
                <Input
                  type="date"
                  aria-label="Livraison jusqu'au"
                  value={range.to}
                  onChange={(e) => setRange({ ...range, to: e.target.value })}
                  className="h-9 bg-background"
                />
              </div>
            </div>
          </div>
        )}

        <div
          role="group"
          aria-label="Filtrer par jour de livraison"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-hide sm:mx-0 sm:flex-wrap sm:px-0"
        >
          {WHEN_OPTIONS.map((option) => (
            <StatusChip
              key={option.value}
              active={when === option.value}
              onClick={() => setWhen(option.value)}
              count={
                (status === "attente" ? baseAllDates.filter(awaitsPayment) : soldAllDates).filter(
                  (o) => matchesWhen(itemsByOrder.get(o.id) ?? [], option.value, today),
                ).length
              }
            >
              {option.label}
            </StatusChip>
          ))}
        </div>

        <div
          role="group"
          aria-label="Filtrer par statut"
          className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 scrollbar-hide sm:mx-0 sm:flex-wrap sm:px-0"
        >
          <StatusChip
            active={status === "all"}
            onClick={() => setStatus("all")}
            count={base.length}
          >
            Toutes
          </StatusChip>
          <StatusChip
            active={status === "encaisser"}
            onClick={() => setStatus("encaisser")}
            count={base.filter(toCollect).length}
          >
            À encaisser
          </StatusChip>
          <StatusChip
            active={status === "payees"}
            onClick={() => setStatus("payees")}
            count={base.filter(isPaid).length}
          >
            Payées
          </StatusChip>
          <StatusChip
            active={status === "attente"}
            onClick={() => setStatus("attente")}
            count={unpaid.length}
          >
            Non payées
          </StatusChip>
          <StatusChip
            active={status === "precommandes"}
            onClick={() => setStatus("precommandes")}
            count={base.filter(isPreorderOrder).length}
          >
            Précommandes
          </StatusChip>
          <span aria-hidden="true" className="mx-1 hidden w-px self-stretch bg-border sm:block" />
          {ORDER_STATUSES.map((value) => (
            <StatusChip
              key={value}
              active={status === value}
              onClick={() => setStatus(value)}
              count={counts[value] ?? 0}
            >
              {ORDER_STATUS_LABELS[value]}
            </StatusChip>
          ))}
        </div>
      </div>

      {when === "today" && (
        <CourierRecap orders={filtered} items={items} itemsByOrder={itemsByOrder} day={today} />
      )}

      {filtered.length === 0 ? (
        <div className="rounded-xl border border-border bg-card shadow-sm">
          <EmptyState
            title={isLoading ? "Chargement des commandes…" : "Aucune commande"}
            action={
              filtersActive && !isLoading ? (
                <Button variant="outline" onClick={resetFilters}>
                  Effacer les filtres
                </Button>
              ) : undefined
            }
          >
            {filtersActive && !isLoading
              ? "Aucune commande ne correspond à ces filtres."
              : !isLoading && "Les commandes passées sur le site apparaîtront ici."}
          </EmptyState>
        </div>
      ) : (
        <>
          {/* Ordinateur : tableau */}
          <div className="hidden overflow-hidden rounded-xl border border-border bg-card shadow-sm md:block">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground">
                <tr>
                  <th className="w-10 p-3" />
                  <th className="p-3 font-semibold">Commande</th>
                  <th className="p-3 font-semibold">Client</th>
                  <th className="p-3 text-right font-semibold">Total</th>
                  <th className="p-3 font-semibold">Statut</th>
                  <th className="p-3 font-semibold">Paiement</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((order) => {
                  const open = expanded === order.id;
                  return (
                    <Fragment key={order.id}>
                      <tr
                        className={cn(
                          "border-t border-border",
                          open && "bg-secondary/40",
                          order.status === "annulee" && "text-muted-foreground",
                        )}
                      >
                        <td className="p-3">
                          <Button
                            variant="ghost"
                            size="icon"
                            className="size-8"
                            aria-expanded={open}
                            aria-label={`Détails de la commande ${order.reference}`}
                            onClick={() => setExpanded(open ? null : order.id)}
                          >
                            <ChevronDown
                              className={cn("transition-transform", open && "rotate-180")}
                            />
                          </Button>
                        </td>
                        <td className="p-3">
                          <p className="font-semibold">{order.reference}</p>
                          <p className="text-xs text-muted-foreground">
                            {formatCreatedAt(order.created_at)}
                          </p>
                          <OrderBadges
                            order={order}
                            lines={itemsByOrder.get(order.id) ?? []}
                            today={today}
                          />
                          {order.partner_id && (
                            <span className="mr-1 mt-1 inline-block rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold text-primary">
                              {partnerNames.get(order.partner_id) ?? "Entreprise"}
                            </span>
                          )}
                          {order.subscription_id && (
                            <span className="mt-1 inline-block rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-semibold text-sky-800">
                              Abonné
                            </span>
                          )}
                        </td>
                        <td className="p-3">
                          <p className="font-medium">
                            {order.first_name} {order.last_name}
                          </p>
                          <a
                            href={`tel:${order.phone}`}
                            className="font-semibold tabular-nums hover:text-primary hover:underline"
                          >
                            {order.phone}
                          </a>
                          <ContactButtons
                            order={order}
                            lines={itemsByOrder.get(order.id) ?? []}
                            className="mt-1.5"
                          />
                        </td>
                        <td className="p-3 text-right font-semibold tabular-nums">
                          {formatPrice(order.total)}
                          <PreorderBalance order={order} />
                        </td>
                        <td className="p-3">
                          <ToneSelect
                            label={`Statut de la commande ${order.reference}`}
                            value={order.status}
                            options={ORDER_STATUSES}
                            labels={ORDER_STATUS_LABELS}
                            tones={ORDER_STATUS_TONES}
                            onChange={(next) => changeStatus(order, next)}
                          />
                        </td>
                        <td className="p-3">
                          <ToneSelect
                            label={`Paiement de la commande ${order.reference}`}
                            value={order.payment_status}
                            options={PAYMENT_OPTIONS}
                            labels={PAYMENT_STATUS_LABELS}
                            tones={PAYMENT_STATUS_TONES}
                            onChange={(next) =>
                              update.mutate({ id: order.id, patch: { payment_status: next } })
                            }
                          />
                        </td>
                      </tr>
                      {open && (
                        <tr className="bg-secondary/40">
                          <td />
                          <td colSpan={5} className="px-3 pb-5 pt-1">
                            <OrderDetails
                              order={order}
                              items={itemsByOrder.get(order.id) ?? []}
                              onPaid={() =>
                                update.mutate({ id: order.id, patch: { payment_status: "paye" } })
                              }
                            />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile : une fiche par commande */}
          <ul className="space-y-3 md:hidden">
            {filtered.map((order) => {
              const open = expanded === order.id;
              return (
                <li key={order.id} className="rounded-xl border border-border bg-card shadow-sm">
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setExpanded(open ? null : order.id)}
                    className="flex w-full items-start justify-between gap-3 p-4 text-left"
                  >
                    <span className="min-w-0">
                      <span className="block font-semibold">
                        {order.first_name} {order.last_name}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {order.reference} · {formatCreatedAt(order.created_at)}
                      </span>
                      <span className="block text-sm font-semibold tabular-nums">
                        {order.phone}
                      </span>
                    </span>
                    <span className="flex shrink-0 items-center gap-2">
                      <span className="text-right font-semibold tabular-nums">
                        {formatPrice(order.total)}
                        <PreorderBalance order={order} />
                      </span>
                      <ChevronDown
                        className={cn(
                          "size-4 text-muted-foreground transition-transform",
                          open && "rotate-180",
                        )}
                      />
                    </span>
                  </button>
                  <ContactButtons
                    order={order}
                    lines={itemsByOrder.get(order.id) ?? []}
                    className="px-4 pb-3"
                  />
                  <div className="flex flex-wrap gap-2 px-4 pb-4">
                    <ToneSelect
                      label={`Statut de la commande ${order.reference}`}
                      value={order.status}
                      options={ORDER_STATUSES}
                      labels={ORDER_STATUS_LABELS}
                      tones={ORDER_STATUS_TONES}
                      onChange={(next) => changeStatus(order, next)}
                    />
                    <ToneSelect
                      label={`Paiement de la commande ${order.reference}`}
                      value={order.payment_status}
                      options={PAYMENT_OPTIONS}
                      labels={PAYMENT_STATUS_LABELS}
                      tones={PAYMENT_STATUS_TONES}
                      onChange={(next) =>
                        update.mutate({ id: order.id, patch: { payment_status: next } })
                      }
                    />
                    {order.partner_id && (
                      <TonePill>{partnerNames.get(order.partner_id) ?? "Entreprise"}</TonePill>
                    )}
                    <OrderBadges
                      order={order}
                      lines={itemsByOrder.get(order.id) ?? []}
                      today={today}
                    />
                  </div>
                  {open && (
                    <div className="border-t border-border bg-secondary/30 p-4">
                      <OrderDetails
                        order={order}
                        items={itemsByOrder.get(order.id) ?? []}
                        onPaid={() =>
                          update.mutate({ id: order.id, patch: { payment_status: "paye" } })
                        }
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </>
      )}

      <ConfirmDialog
        open={pendingCancel !== null}
        title={`Annuler la commande ${pendingCancel?.reference ?? ""} ?`}
        description="Elle sera retirée de la production et du chiffre d'affaires. Pensez à prévenir le client."
        confirmLabel="Annuler la commande"
        onCancel={() => setPendingCancel(null)}
        onConfirm={() => {
          if (pendingCancel) update.mutate({ id: pendingCancel.id, patch: { status: "annulee" } });
          setPendingCancel(null);
        }}
      />
    </div>
  );
}

function StatusChip({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "inline-flex h-9 shrink-0 items-center gap-2 rounded-full border px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-secondary/60",
      )}
    >
      {children}
      <span className={cn("tabular-nums", active ? "opacity-80" : "text-muted-foreground")}>
        {count}
      </span>
    </button>
  );
}

const SHORT_DAY = new Intl.DateTimeFormat("fr-FR", {
  weekday: "long",
  day: "numeric",
  timeZone: "UTC",
});
const shortDayLabel = (iso: string) => SHORT_DAY.format(new Date(`${iso}T00:00:00Z`));

/**
 * Étiquettes qui évitent les erreurs : commande ou précommande, pour quel jour, et ce que le livreur
 * doit encaisser. Une précommande dont le jour est arrivé devient « Précommande du jour ».
 */
function OrderBadges({ order, lines, today }: { order: Order; lines: OrderItem[]; today: string }) {
  const days = [...new Set(lines.map((l) => l.day_date))].sort();
  const pre = order.order_type === "precommande";
  const next = days.find((d) => d >= today);
  const label = days.includes(today)
    ? pre
      ? "Précommande du jour"
      : "Commande du jour"
    : next
      ? `${pre ? "Précommande" : "Commande"} · ${shortDayLabel(next)}`
      : pre
        ? "Précommande passée"
        : "Commande passée";
  const tone = days.includes(today)
    ? pre
      ? "bg-primary text-primary-foreground ring-primary"
      : "bg-card text-foreground ring-foreground/40"
    : next
      ? "bg-[var(--brand-tint)] text-primary ring-primary/20"
      : "bg-muted text-muted-foreground ring-border";
  const collect =
    order.status === "annulee"
      ? 0
      : [...collectByDay(order, lines).values()].reduce((a, b) => a + b, 0);
  return (
    <span className="mt-1 flex flex-wrap gap-1.5">
      {abandoned(order) && (
        <TonePill tone="bg-destructive text-white ring-destructive">
          NON PAYÉE · ne pas préparer
        </TonePill>
      )}
      {!order.partner_id && <TonePill tone={tone}>{label}</TonePill>}
      {order.delivery_company && (
        <TonePill tone="bg-sky-100 text-sky-900 ring-sky-300">
          Entreprise : {order.delivery_company}
        </TonePill>
      )}
      {collect > 0 && (
        <TonePill tone="bg-amber-100 text-amber-900 ring-amber-300">
          {pre ? "À compléter" : "À encaisser"} : {formatPrice(collect)}
        </TonePill>
      )}
    </span>
  );
}

/** Précommande : acompte reçu et somme que le client doit compléter. */
function PreorderBalance({ order }: { order: Order }) {
  const b = preorderBalance(order);
  if (!b) return null;
  return (
    <span className="mt-1 block text-xs font-normal">
      <span className={cn("block", b.missing ? "text-destructive" : "text-muted-foreground")}>
        {b.missing
          ? "Acompte non reçu"
          : b.toCheck
            ? `Acompte ${formatPrice(b.deposit)} à vérifier`
            : b.due === 0
              ? "Tout est payé"
              : `Acompte payé ${formatPrice(b.received)}`}
      </span>
      {b.due > 0 && (
        <b className={cn("block", b.missing ? "text-destructive" : "text-amber-900")}>
          À compléter {formatPrice(b.due)}
        </b>
      )}
    </span>
  );
}

/** Nombre total de commandes à livrer le jour J, sans tenir compte des filtres (sauf le jour choisi). */
function DayTotal({
  orders,
  itemsByOrder,
  day,
  today,
}: {
  orders: Order[];
  itemsByOrder: Map<string, OrderItem[]>;
  day: string;
  today: string;
}) {
  const totals = dayTotals(
    orders.filter((o) => (itemsByOrder.get(o.id) ?? []).some((l) => l.day_date === day)),
  );
  return (
    <section className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border-2 border-primary bg-card p-4 shadow-sm">
      <p className="text-4xl font-extrabold leading-none tabular-nums text-primary sm:text-5xl">
        {totals.total}
      </p>
      <div>
        <p className="font-bold">
          {totals.total > 1 ? "commandes au total" : "commande au total"}, à livrer{" "}
          {day === today ? "aujourd'hui, " : ""}
          {formatDay(day).toLowerCase()}
        </p>
        <p className="text-sm text-muted-foreground">
          <b className="text-foreground">{dayTotalsLabel(totals)}</b>
          {totals.unpaid > 0 && (
            <span className="font-medium text-destructive">
              {" "}
              · {totals.unpaid} non payée{totals.unpaid > 1 ? "s" : ""}, pas comptée
              {totals.unpaid > 1 ? "s" : ""}
            </span>
          )}
        </p>
      </div>
    </section>
  );
}

/** Récap du livreur du jour : ce qu'il doit encaisser à chaque livraison, et le total à rapporter. */
function CourierRecap({
  orders,
  items,
  itemsByOrder,
  day,
}: {
  orders: Order[];
  items: OrderItem[];
  itemsByOrder: Map<string, OrderItem[]>;
  day: string;
}) {
  const rows = orders
    .filter((o) => o.status !== "annulee" && !abandoned(o))
    .map((o) => {
      const lines = itemsByOrder.get(o.id) ?? [];
      if (!lines.some((l) => l.day_date === day)) return null;
      return { o, collect: collectByDay(o, lines).get(day) ?? 0, fee: deliveryFeeForDay(o, lines) };
    })
    .filter((r): r is NonNullable<typeof r> => r !== null)
    .sort((a, b) => byCompany(a.o, b.o));
  if (rows.length === 0) return null;
  const companies = companyTotals(rows.map((r) => ({ order: r.o, amount: r.collect + r.fee })));
  const totalCollect = rows.reduce((t, r) => t + r.collect, 0);
  const totalFees = rows.reduce((t, r) => t + r.fee, 0);
  return (
    <section className="rounded-xl border border-amber-300 bg-amber-50/70 p-4 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-semibold text-amber-950">Récap livreur · aujourd'hui</h2>
          <p className="text-sm text-amber-900/80">
            {rows.length} livraison{rows.length > 1 ? "s" : ""} · plats à encaisser{" "}
            <b>{formatPrice(totalCollect)}</b> · livraison <b>{formatPrice(totalFees)}</b> · total à
            rapporter <b>{formatPrice(totalCollect + totalFees)}</b>
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          className="bg-card"
          onClick={() => printCourierRecap(orders, items, day)}
        >
          <Printer className="size-4" /> Imprimer le récap
        </Button>
      </div>
      {companies.length > 0 && (
        <p className="mt-2 flex flex-wrap gap-1.5">
          {companies.map((c) => (
            <TonePill key={c.name} tone="bg-sky-100 text-sky-900 ring-sky-300">
              {c.name} : {c.count} commande{c.count > 1 ? "s" : ""}
              {c.amount > 0 ? ` · ${formatPrice(c.amount)} à encaisser` : " · rien à encaisser"}
            </TonePill>
          ))}
        </p>
      )}
      <ul className="mt-3 divide-y divide-amber-200 rounded-lg border border-amber-200 bg-card text-sm">
        {rows.map(({ o, collect, fee }) => (
          <li key={o.id} className="flex items-center justify-between gap-3 px-3 py-2">
            <span className="min-w-0">
              <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                <span className="font-medium">
                  {o.first_name} {o.last_name}
                </span>
                <TonePill
                  tone={
                    o.order_type === "precommande"
                      ? "bg-primary text-primary-foreground ring-primary"
                      : "bg-card text-foreground ring-border"
                  }
                >
                  {orderKind(o)}
                </TonePill>
              </span>
              <a
                href={`tel:${o.phone}`}
                className="block font-semibold tabular-nums hover:text-primary hover:underline"
              >
                {o.phone}
              </a>
              <span className="block text-xs text-muted-foreground">
                {o.reference}
                {o.delivery_zone ? ` · ${o.delivery_zone}` : ""}
              </span>
              <ContactButtons order={o} lines={itemsByOrder.get(o.id) ?? []} className="mt-1.5" />
            </span>
            <span className="shrink-0 text-right">
              <span
                className={cn(
                  "block font-semibold tabular-nums",
                  collect > 0
                    ? "text-amber-900"
                    : paymentMissing(o)
                      ? "text-destructive"
                      : "text-emerald-700",
                )}
              >
                {collect > 0
                  ? `${o.order_type === "precommande" ? "À compléter" : "À encaisser"} ${formatPrice(collect)}`
                  : paymentMissing(o)
                    ? "Paiement non reçu"
                    : "Plats payés"}
              </span>
              {fee > 0 && (
                <span className="block text-xs text-muted-foreground">
                  + livraison {formatPrice(fee)}
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}

type When = "all" | "today" | "upcoming" | "past";

const WHEN_OPTIONS: { value: When; label: string }[] = [
  { value: "all", label: "Toutes dates" },
  { value: "today", label: "Aujourd'hui" },
  { value: "upcoming", label: "À venir (précommandes)" },
  { value: "past", label: "Passées" },
];

/**
 * Jour de livraison d'une commande par rapport à aujourd'hui. Une commande sur plusieurs jours
 * est « à venir » tant qu'il lui reste un jour à livrer, et « passée » quand tous sont passés.
 */
function matchesWhen(lines: OrderItem[], when: When, today: string) {
  if (when === "all") return true;
  if (when === "today") return lines.some((i) => i.day_date === today);
  if (when === "upcoming") return lines.some((i) => i.day_date > today);
  return lines.length > 0 && lines.every((i) => i.day_date < today);
}

/** Précommande (au moins un plat ou un jus pour un jour suivant, acompte payé en ligne), hors annulations. */
function isPreorderOrder(order: Order) {
  return order.status !== "annulee" && order.order_type === "precommande" && !order.partner_id;
}

/** Payée (en ligne, à la livraison ou acompte), hors annulations. */
function isPaid(order: Order) {
  return order.status !== "annulee" && ["paye", "acompte_paye"].includes(order.payment_status);
}

/** Paiement en ligne commencé mais pas abouti (client parti, paiement refusé). */
function awaitsPayment(order: Order) {
  return (
    order.status !== "annulee" &&
    ["en_attente_paiement", "echec_paiement", "non_paye"].includes(order.payment_status)
  );
}

/** Reste de l'argent à recevoir : solde d'une précommande ou paiement à la livraison. */
function toCollect(order: Order) {
  return (
    order.status !== "annulee" &&
    ["acompte_paye", "acompte_a_verifier", "a_la_livraison"].includes(order.payment_status)
  );
}

function OrderDetails({
  order,
  items,
  onPaid,
}: {
  order: Order;
  items: OrderItem[];
  onPaid: () => void;
}) {
  const balance =
    order.total - (order.payment_status === "a_la_livraison" ? 0 : order.deposit_required);
  return (
    <div className="grid gap-5 text-sm sm:grid-cols-2">
      <div className="space-y-3">
        <Detail label="Livraison">
          {order.address}
          {order.address_extra && <>, {order.address_extra}</>}
          {order.landmark && (
            <span className="block text-muted-foreground">Repère : {order.landmark}</span>
          )}
        </Detail>
        {order.delivery_zone && (
          <Detail label={order.delivery_company ? "Entreprise" : "Zone de livraison"}>
            {order.delivery_zone} ·{" "}
            {order.delivery_fee === 0
              ? order.delivery_company
                ? "livraison offerte"
                : "livraison offerte (abonnement)"
              : `${formatPrice(order.delivery_fee)} à payer au livreur`}
            <span className="block text-xs text-muted-foreground">
              En plus des plats, réglé directement au livreur (hors paiement en ligne).
            </span>
          </Detail>
        )}
        {order.instructions && <Detail label="Instructions">{order.instructions}</Detail>}
        {order.subscription_id && <SubscriptionDetail order={order} />}
        {order.order_type === "precommande" && (
          <Detail label="Acompte">
            {formatPrice(order.deposit_required)}
            {order.payment_method === "paydunya"
              ? " payé en ligne (PayDunya)"
              : order.payment_method === "bictorys"
                ? " payé en ligne (Bictorys)"
                : ""}
            {order.payment_reference && (
              <span className="block text-muted-foreground">
                Transaction : {order.payment_reference}
              </span>
            )}
          </Detail>
        )}
        {toCollect(order) && (
          <div className="rounded-lg border border-amber-300 bg-amber-50 p-3">
            <p className="font-medium text-amber-950">
              {order.payment_status === "a_la_livraison"
                ? `À encaisser à la livraison : ${formatPrice(order.total)}`
                : `À compléter par le client : ${formatPrice(balance)}`}
            </p>
            <p className="mt-0.5 text-xs text-amber-900/80">
              {order.payment_status === "a_la_livraison"
                ? "Quand le livreur a bien encaissé, confirmez-le ici."
                : "Acompte déjà payé en ligne. Quand le client a réglé le reste (au livreur ou par Wave), confirmez-le ici."}
            </p>
            <Button size="sm" className="mt-2" onClick={onPaid}>
              <CheckCircle2 />
              {order.payment_status === "a_la_livraison"
                ? "Payé à la livraison"
                : "Solde reçu · précommande complétée"}
            </Button>
          </div>
        )}
      </div>
      <Detail label="Articles">
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">
          {items.map((item) => (
            <li key={item.id} className="flex justify-between gap-3 px-3 py-2">
              <span>
                <span className="font-semibold tabular-nums">{item.quantity} ×</span>{" "}
                {item.product_name}
                <span className="block text-xs text-muted-foreground">
                  {formatDay(item.day_date)}
                </span>
              </span>
              <span className="tabular-nums">{formatPrice(item.amount)}</span>
            </li>
          ))}
        </ul>
      </Detail>
      <div className="flex flex-wrap gap-2 sm:col-span-2">
        <Button
          size="sm"
          variant="outline"
          onClick={() => printTickets([order], items, `Ticket ${order.reference}`, "thermal")}
        >
          <Receipt /> Ticket 80 mm
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => printTickets([order], items, `Ticket ${order.reference}`, "a4")}
        >
          <Scissors /> Ticket A4
        </Button>
      </div>
    </div>
  );
}

/** Commande d'abonné : montant pris en charge, repas restants et message (SMS ou WhatsApp) après livraison. */
function SubscriptionDetail({ order }: { order: Order }) {
  const { data: subs = [] } = useQuery(subscriptionsQuery());
  const sub = subs.find((s) => s.id === order.subscription_id);
  if (!sub) return null;
  const remaining = remainingMeals(sub);
  return (
    <Detail label="Abonnement">
      {sub.plan_name} · {formatPrice(order.subscription_discount)} pris en charge
      <span className="block text-muted-foreground">
        Reste {remaining} repas sur {sub.meals_count}
        {sub.amount_paid < sub.price
          ? ` · solde à régler : ${formatPrice(sub.price - sub.amount_paid)}`
          : ""}
      </span>
      <SendMessageButton
        phone={sub.phone}
        text={deliveredMessage(sub, remaining, CLIENT.name)}
        label="Prévenir : repas livré"
        className="mt-2"
      />
    </Detail>
  );
}

function Detail({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="mb-1 text-xs font-semibold text-muted-foreground">{label}</p>
      <div>{children}</div>
    </div>
  );
}

function formatCreatedAt(iso: string) {
  return new Date(iso).toLocaleString("fr-FR", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Dakar",
  });
}
