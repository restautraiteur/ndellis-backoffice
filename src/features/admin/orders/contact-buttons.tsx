import { MessageCircle, Phone } from "lucide-react";
import { CLIENT } from "@/config/client";
import { formatDay } from "@core/lib/format";
import { intlPhone } from "@core/lib/phone";
import { cn } from "@core/lib/utils";
import type { Order, OrderItem } from "@/features/admin/orders/api";
import { whatsappLink } from "@/features/admin/subscriptions/api";

/** Début du message WhatsApp : numéro de commande et jour de livraison ; le gérant écrit la suite. */
function orderMessage(order: Order, lines: OrderItem[]) {
  const kind = order.order_type === "precommande" ? "précommande" : "commande";
  const days = [...new Set(lines.map((l) => l.day_date))].sort();
  const when = days.length ? ` (${days.map((d) => formatDay(d).toLowerCase()).join(", ")})` : "";
  return `Bonjour ${order.first_name.trim()}, c'est ${CLIENT.name}, au sujet de votre ${kind} n° ${order.reference}${when} : `;
}

const BUTTON =
  "inline-flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary";

/** Joindre le client d'une commande : message WhatsApp déjà écrit, ou appel. */
export function ContactButtons({
  order,
  lines,
  className,
}: {
  order: Order;
  lines: OrderItem[];
  className?: string;
}) {
  const intl = intlPhone(order.phone);
  const name = `${order.first_name} ${order.last_name}`.trim();
  return (
    <span className={cn("flex flex-wrap items-center gap-1.5", className)}>
      {intl ? (
        <a
          href={whatsappLink(order.phone, orderMessage(order, lines))}
          target="_blank"
          rel="noreferrer"
          aria-label={`Écrire à ${name} sur WhatsApp, commande ${order.reference}`}
          title="Message WhatsApp déjà écrit. Pour un appel WhatsApp : touchez le téléphone en haut de la discussion."
          className={cn(BUTTON, "bg-emerald-700 text-white hover:bg-emerald-800")}
        >
          <MessageCircle className="size-4" aria-hidden="true" /> WhatsApp
        </a>
      ) : (
        <span className="text-xs font-semibold text-destructive">Numéro à vérifier</span>
      )}
      <a
        href={`tel:${intl ? `+${intl}` : order.phone.replace(/[^\d+]/g, "")}`}
        aria-label={`Appeler ${name}, commande ${order.reference}`}
        className={cn(BUTTON, "border border-border bg-card text-foreground hover:bg-secondary/60")}
      >
        <Phone className="size-4" aria-hidden="true" /> Appeler
      </a>
    </span>
  );
}
