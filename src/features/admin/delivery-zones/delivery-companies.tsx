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
import { ConfirmDialog, EmptyState } from "@/features/admin/components/admin-ui";
import { LogoField, PartnerLogo } from "@/features/admin/partners/partners-page";
import {
  deliveryCompaniesAdminQuery,
  type DeliveryCompany,
} from "@/features/admin/delivery-zones/api";
import { db } from "@core/lib/db";
import { formatPrice } from "@core/lib/format";
import { cn } from "@core/lib/utils";

type Draft = {
  id?: string;
  name: string;
  logo_url: string;
  address: string;
  fee: string;
  active: boolean;
};

/** Entreprise ajoutée d'avance, adresse pas encore renseignée : elle ne peut pas être enregistrée telle quelle. */
const isPlaceholder = (address: string) => /^à compléter/i.test(address.trim());

const EMPTY: Draft = { name: "", logo_url: "", address: "", fee: "", active: true };

/** Entreprises livrées : au panier, le client choisit le logo de sa société au lieu de taper son adresse. */
export function DeliveryCompanies() {
  const queryClient = useQueryClient();
  const { data: companies = [], isLoading, error } = useQuery(deliveryCompaniesAdminQuery());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [toDelete, setToDelete] = useState<DeliveryCompany | null>(null);
  const fee = Number(draft?.fee);
  const problem = !draft
    ? null
    : draft.name.trim().length < 2
      ? "Indiquez le nom de l'entreprise."
      : draft.address.trim().length < 4 || isPlaceholder(draft.address)
        ? "Indiquez l'adresse complète : c'est là que le livreur ira."
        : draft.fee.trim() === "" || !Number.isInteger(fee) || fee < 0 || fee > 100000
          ? "Indiquez les frais de livraison (0 si la livraison est offerte)."
          : null;

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["delivery_companies"] });

  const save = useMutation({
    mutationFn: async (value: Draft) => {
      const payload = {
        name: value.name.trim(),
        logo_url: value.logo_url || null,
        address: value.address.trim(),
        fee: Number(value.fee),
        active: value.active,
      };
      const { error } = value.id
        ? await db.from("delivery_companies").update(payload).eq("id", value.id)
        : await db.from("delivery_companies").insert(payload);
      if (error) {
        if (error.code === "23505") throw new Error("Cette entreprise existe déjà.");
        throw new Error(error.message);
      }
    },
    onSuccess: () => {
      void refresh();
      setDraft(null);
      toast.success("Entreprise enregistrée");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const remove = useMutation({
    mutationFn: async (company: DeliveryCompany) => {
      const { error } = await db.from("delivery_companies").delete().eq("id", company.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      void refresh();
      toast.success("Entreprise supprimée");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="max-w-2xl">
          <h2 className="text-lg font-semibold">Entreprises livrées</h2>
          <p className="text-sm text-muted-foreground">
            Vos clients réguliers d'une même société choisissent son logo au panier : pas d'adresse
            à taper. Chacun paie sa commande comme d'habitude.
          </p>
        </div>
        <Button disabled={error !== null} onClick={() => setDraft(EMPTY)}>
          <Plus className="size-4" /> Nouvelle entreprise
        </Button>
      </div>
      <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        {isLoading ? null : error ? (
          <EmptyState title="Entreprises indisponibles">
            La liste n'a pas pu se charger. Rechargez la page dans un instant.
          </EmptyState>
        ) : companies.length === 0 ? (
          <EmptyState title="Aucune entreprise">
            Ajoutez une société où vous livrez souvent (nom, logo, adresse, frais). Tant qu'il n'y
            en a aucune, le panier demande l'adresse à tous les clients.
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {companies.map((c) => (
              <li
                key={c.id}
                className={cn(
                  "flex items-center gap-3 px-4 py-3 sm:gap-4 sm:px-5",
                  !c.active && "opacity-60",
                )}
              >
                <PartnerLogo partner={c} size="size-12" />
                <span className="min-w-0 flex-1">
                  <span className="block font-medium break-words">{c.name}</span>
                  <span className="block text-xs text-muted-foreground break-words">
                    {c.address}
                  </span>
                  {!c.active && (
                    <span className="block text-xs text-muted-foreground">Masquée sur le site</span>
                  )}
                </span>
                <span className="shrink-0 text-sm font-semibold">
                  {isPlaceholder(c.address)
                    ? "À compléter"
                    : c.fee === 0
                      ? "Offerte"
                      : formatPrice(c.fee)}
                </span>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Modifier ${c.name}`}
                  onClick={() =>
                    setDraft({
                      id: c.id,
                      name: c.name,
                      logo_url: c.logo_url ?? "",
                      address: c.address,
                      fee: isPlaceholder(c.address) ? "" : String(c.fee),
                      active: c.active,
                    })
                  }
                >
                  <Pencil className="size-4" />
                </Button>
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`Supprimer ${c.name}`}
                  onClick={() => setToDelete(c)}
                >
                  <Trash2 className="size-4" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <Dialog open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent className="max-h-[90vh] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{draft?.id ? "Modifier l'entreprise" : "Nouvelle entreprise"}</DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <LogoField
                value={draft.logo_url}
                onChange={(logo_url) => setDraft((d) => (d ? { ...d, logo_url } : d))}
              />
              <div className="space-y-2">
                <Label htmlFor="dc-name">Nom de l'entreprise</Label>
                <Input
                  id="dc-name"
                  placeholder="Free Sénégal"
                  maxLength={80}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="dc-address">Adresse de livraison</Label>
                <Input
                  id="dc-address"
                  placeholder="Quartier, rue, immeuble, accueil…"
                  maxLength={200}
                  value={draft.address}
                  onChange={(e) => setDraft({ ...draft, address: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">Elle est visible sur le site.</p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="dc-fee">Frais de livraison par commande (FCFA)</Label>
                <Input
                  id="dc-fee"
                  type="number"
                  min={0}
                  step={100}
                  value={draft.fee}
                  onChange={(e) => setDraft({ ...draft, fee: e.target.value })}
                />
                <p className="text-xs text-muted-foreground">
                  Payés au livreur par chaque client. 0 = livraison offerte.
                </p>
              </div>
              <label className="flex items-center gap-3 text-sm">
                <Switch
                  checked={draft.active}
                  onCheckedChange={(checked) => setDraft({ ...draft, active: checked })}
                />
                Proposée sur le site
              </label>
              {problem && (draft.name || draft.address || draft.fee) && (
                <p className="text-xs text-destructive">{problem}</p>
              )}
            </div>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Annuler
            </Button>
            <Button
              disabled={problem !== null || save.isPending}
              onClick={() => draft && save.mutate(draft)}
            >
              Enregistrer
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={toDelete !== null}
        title={`Supprimer « ${toDelete?.name ?? ""} » ?`}
        description="Elle ne sera plus proposée au panier. Les commandes déjà passées gardent leur adresse et leurs frais. Pour la retirer temporairement, masquez-la plutôt."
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
