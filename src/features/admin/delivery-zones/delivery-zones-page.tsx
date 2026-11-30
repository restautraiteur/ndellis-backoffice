import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@ui/components/ui/button";
import { Input } from "@ui/components/ui/input";
import { Label } from "@ui/components/ui/label";
import { Switch } from "@ui/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@ui/components/ui/dialog";
import { ConfirmDialog, EmptyState, PageHeader } from "@/features/admin/components/admin-ui";
import { deliveryZonesAdminQuery, type DeliveryZone } from "@/features/admin/delivery-zones/api";
import { DeliveryCompanies } from "@/features/admin/delivery-zones/delivery-companies";
import { CLIENT } from "@/config/client";
import { db } from "@core/lib/db";
import { formatPrice } from "@core/lib/format";
import { cn } from "@core/lib/utils";

type Draft = { id?: string; name: string; fee: string; active: boolean };

/** Zones de livraison : le client choisit la sienne au panier ; il paie les frais au livreur. */
export function DeliveryZonesPage() {
  const queryClient = useQueryClient();
  const { data: zones = [], isLoading } = useQuery(deliveryZonesAdminQuery());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toDelete, setToDelete] = useState<DeliveryZone | null>(null);
  const fee = Number(draft?.fee);
  const valid =
    !!draft && draft.name.trim().length >= 2 && Number.isInteger(fee) && fee >= 0 && fee <= 100000;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["delivery_zones"] });

  const save = useMutation({
    mutationFn: async (value: Draft) => {
      const payload = { name: value.name.trim(), fee: Number(value.fee), active: value.active };
      const { error } = value.id
        ? await db.from("delivery_zones").update(payload).eq("id", value.id)
        : await db.from("delivery_zones").insert(payload);
      if (error) {
        if (error.code === "23505") throw new Error("Cette zone existe déjà.");
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      void refresh();
      setDraft(null);
      toast.success("Zone enregistrée");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const remove = useMutation({
    mutationFn: async (zone: DeliveryZone) => {
      const { error } = await db.from("delivery_zones").delete().eq("id", zone.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      void refresh();
      toast.success("Zone supprimée");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Livraison"
        description="Zones proposées au client dans son panier. Les frais sont payés directement au livreur, à la réception : ils ne passent pas dans le paiement en ligne."
        actions={
          <Button onClick={() => setDraft({ name: "", fee: "", active: true })}>
            <Plus className="size-4" /> Nouvelle zone
          </Button>
        }
      />
      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        {isLoading ? null : zones.length === 0 ? (
          <EmptyState title="Aucune zone de livraison">
            Ajoutez vos quartiers et leurs frais (ex. « Ngor » : 1 000 F). Tant qu'il n'y a aucune
            zone, le panier ne demande pas de zone.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {zones.map((z) => (
              <li
                key={z.id}
                className={cn("flex items-center gap-4 px-5 py-3", !z.active && "opacity-60")}
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{z.name}</span>
                  {!z.active && (
                    <span className="block text-xs text-muted-foreground">Masquée sur le site</span>
                  )}
                </span>
                <span className="font-semibold">{formatPrice(z.fee)}</span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Modifier ${z.name}`}
                  onClick={() =>
                    setDraft({ id: z.id, name: z.name, fee: String(z.fee), active: z.active })
                  }
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Supprimer ${z.name}`}
                  onClick={() => setToDelete(z)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      {CLIENT.deliveryCompanies && <DeliveryCompanies />}

      <Dialog open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Modifier la zone" : "Nouvelle zone"}</DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="dz-name">Quartier ou zone</Label>
                <Input
                  id="dz-name"
                  placeholder="Sacré-Cœur"
                  maxLength={80}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dz-fee">Frais de livraison (FCFA)</Label>
                <Input
                  id="dz-fee"
                  type="number"
                  min={0}
                  step={100}
                  value={draft.fee}
                  onChange={(e) => setDraft({ ...draft, fee: e.target.value })}
                />
              </div>
              <label className="flex items-center gap-3 text-sm">
                <Switch
                  checked={draft.active}
                  onCheckedChange={(checked) => setDraft({ ...draft, active: checked })}
                />
                Proposée sur le site
              </label>
              {!valid && (draft.name || draft.fee) && (
                <p className="text-xs text-destructive">
                  Indiquez un nom et des frais (0 ou plus).
                </p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Annuler
            </Button>
            <Button disabled={!valid || save.isPending} onClick={() => draft && save.mutate(draft)}>
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        title={`Supprimer « ${toDelete?.name ?? ""} » ?`}
        description="Elle ne sera plus proposée aux clients. Les commandes déjà passées gardent leur zone et leurs frais. Pour la retirer temporairement, désactivez-la plutôt."
        confirmLabel="Supprimer"
        onConfirm={() => {
          if (toDelete) remove.mutate(toDelete);
          setToDelete(null);
        }}
        onCancel={() => setToDelete(null)}
      />
    </div>
  );
}
