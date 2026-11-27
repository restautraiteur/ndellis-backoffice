import { createFileRoute } from "@tanstack/react-router";

import { DeliveryZonesPage } from "@/features/admin/delivery-zones/delivery-zones-page";

export const Route = createFileRoute("/admin/livraison")({
  head: () => ({
    meta: [{ title: "Livraison — Espace gérant" }, { name: "robots", content: "noindex" }],
  }),
  component: DeliveryZonesPage,
});
