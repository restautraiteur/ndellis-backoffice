import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { ImagePlus, Pencil, Plus, Search, Tags, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@ui/components/ui/button";
import { Input } from "@ui/components/ui/input";
import { Label } from "@ui/components/ui/label";
import { Textarea } from "@ui/components/ui/textarea";
import { Switch } from "@ui/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@ui/components/ui/dialog";
import { db } from "@core/lib/db";
import {
  dishCategoriesQuery,
  productsQuery,
  productVariantsQuery,
  type Product,
  type ProductVariant,
} from "@/features/admin/products/api";
import { JUICE_SIZES, type JuiceSize } from "@core/domain/juices/api";
import { CATEGORY_LABELS, formatPrice } from "@core/lib/format";
import {
  ConfirmDialog,
  EmptyState,
  PageHeader,
  ProductThumb,
  TonePill,
} from "@/features/admin/components/admin-ui";
import {
  DISH_PRICE_MAX,
  DISH_PRICE_MESSAGE,
  DISH_PRICE_MIN,
  dishPriceOk,
} from "@core/lib/dish-price";
import { cn } from "@core/lib/utils";
import { uploadPhoto } from "@/features/admin/products/upload-photo";

type VariantDraft = { price: number; stock: number; is_active: boolean };

type Draft = {
  id?: string;
  name: string;
  description: string;
  photo_url: string;
  category: string;
  base_price: number;
  active: boolean;
  dish_category_id: string;
  /** Jus classique ou détox (seulement si `category === "jus"`). */
  juice_type: "jus" | "detox";
  /** Formats du jus (utilisés seulement si `category === "jus"`). */
  variants: Record<JuiceSize, VariantDraft>;
};

const EMPTY_VARIANTS: Record<JuiceSize, VariantDraft> = {
  petit: { price: 0, stock: 0, is_active: true },
  grand: { price: 0, stock: 0, is_active: true },
};

const JUICE_TYPES: { value: "jus" | "detox"; label: string; hint: string }[] = [
  { value: "jus", label: "Jus", hint: "Bissap, bouye, gingembre…" },
  { value: "detox", label: "Détox", hint: "Affiché « Détox » sur le site" },
];

const CATEGORY_FILTERS = [
  { value: "all", label: "Tout" },
  { value: "plat", label: "Plats" },
  { value: "jus", label: "Jus" },
];

const EMPTY: Draft = {
  name: "",
  description: "",
  photo_url: "",
  category: "plat",
  base_price: 0,
  active: true,
  dish_category_id: "",
  juice_type: "jus",
  variants: EMPTY_VARIANTS,
};

export function ProductsPage() {
  const queryClient = useQueryClient();
  const { data: products = [] } = useQuery(productsQuery());
  const { data: variants = [] } = useQuery(productVariantsQuery());
  const [draft, setDraft] = useState<Draft | null>(null);
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [cuisine, setCuisine] = useState("all");
  const [managing, setManaging] = useState(false);
  const { data: cuisines = [] } = useQuery(dishCategoriesQuery());
  const cuisineName = (id: string | null) => cuisines.find((c) => c.id === id)?.name;
  const [toDelete, setToDelete] = useState<Product | null>(null);

  async function pickPhoto(file: File) {
    if (!draft) return;
    setUploading(true);
    try {
      const url = await uploadPhoto(file);
      setDraft((current) => (current ? { ...current, photo_url: url } : current));
      toast.success("Photo importée");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Import impossible");
    } finally {
      setUploading(false);
    }
  }

  // Rien n'est gratuit : un plat a un prix, chaque format de jus en vente aussi.
  const priceProblem = (value: Draft | null) => {
    if (!value) return null;
    if (value.category === "jus") {
      const bad = (Object.keys(value.variants) as (keyof typeof value.variants)[]).filter(
        (size) => value.variants[size].is_active && !(value.variants[size].price > 0),
      );
      return bad.length ? "Indiquez le prix de chaque format en vente (pas 0 F)." : null;
    }
    return dishPriceOk(value.base_price) ? null : DISH_PRICE_MESSAGE;
  };

  const save = useMutation({
    mutationFn: async (value: Draft) => {
      const problem = priceProblem(value);
      if (problem) throw new Error(problem);
      const payload = {
        name: value.name.trim(),
        description: value.description.trim() || null,
        photo_url: value.photo_url.trim() || null,
        category: value.category,
        base_price: value.base_price,
        active: value.active,
        dish_category_id:
          value.category === "plat" && value.dish_category_id ? value.dish_category_id : null,
        juice_type: value.category === "jus" ? value.juice_type : "jus",
      };
      const query = value.id
        ? db.from("products").update(payload).eq("id", value.id).select("id").single()
        : db.from("products").insert(payload).select("id").single();
      const { data, error } = await query;
      if (error) throw new Error(error.message);
      if (value.category === "jus") {
        const rows = JUICE_SIZES.map(({ size }) => ({
          product_id: data.id,
          size,
          price: value.variants[size].price,
          stock: value.variants[size].stock,
          is_active: value.variants[size].is_active,
        }));
        const { error: variantError } = await db
          .from("product_variants")
          .upsert(rows, { onConflict: "product_id,size" });
        if (variantError) throw new Error(variantError.message);
      }
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["product_variants"] });
      queryClient.invalidateQueries({ queryKey: ["juices"] });
      setDraft(null);
      toast.success("Produit enregistré");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("products").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success("Produit supprimé");
    },
    onError: () =>
      toast.error("Impossible de supprimer ce produit (il est peut-être utilisé dans un menu)."),
  });

  const toggleActive = useMutation({
    mutationFn: async (input: { id: string; active: boolean }) => {
      const { error } = await db
        .from("products")
        .update({ active: input.active })
        .eq("id", input.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: (_, input) => {
      queryClient.invalidateQueries({ queryKey: ["products"] });
      toast.success(input.active ? "Produit remis en vente" : "Produit masqué");
    },
    onError: (error: Error) => toast.error(error.message),
  });

  function variantsOf(productId: string) {
    return variants.filter((v) => v.product_id === productId);
  }

  function edit(product: Product) {
    const existing = variantsOf(product.id);
    const draftVariants = { ...EMPTY_VARIANTS };
    for (const v of existing) {
      draftVariants[v.size] = { price: v.price, stock: v.stock, is_active: v.is_active };
    }
    setDraft({
      variants: draftVariants,
      id: product.id,
      name: product.name,
      description: product.description ?? "",
      photo_url: product.photo_url ?? "",
      category: product.category,
      base_price: product.base_price,
      active: product.active,
      dish_category_id: product.dish_category_id ?? "",
      juice_type: product.juice_type === "detox" ? "detox" : "jus",
    });
  }

  const filtered = products.filter((product) => {
    if (category !== "all" && product.category !== category) return false;
    if (
      cuisine !== "all" &&
      (cuisine === "none" ? product.dish_category_id : product.dish_category_id !== cuisine)
    )
      return false;
    const term = search.trim().toLowerCase();
    return !term || product.name.toLowerCase().includes(term);
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Catalogue"
        description="Les plats et jus que vous pouvez mettre au menu."
        actions={
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setManaging(true)}>
              <Tags /> Types de cuisine
            </Button>
            <Button onClick={() => setDraft({ ...EMPTY })}>
              <Plus /> Ajouter un produit
            </Button>
          </div>
        }
      />

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            type="search"
            aria-label="Rechercher un produit"
            placeholder="Rechercher un produit"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 bg-card pl-9"
          />
        </div>
        <div
          role="group"
          aria-label="Filtrer par catégorie"
          className="flex rounded-lg border border-border bg-card p-1"
        >
          {CATEGORY_FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              aria-pressed={category === option.value}
              onClick={() => setCategory(option.value)}
              className={cn(
                "h-8 rounded-md px-3 text-sm font-medium transition-colors",
                category === option.value
                  ? "bg-primary text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {option.label}
            </button>
          ))}
        </div>
        {category !== "jus" && cuisines.length > 0 && (
          <select
            aria-label="Type de cuisine"
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="h-10 rounded-md border border-input bg-card px-3 text-sm"
          >
            <option value="all">Toutes les cuisines</option>
            {cuisines.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
            <option value="none">Sans type</option>
          </select>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
        {filtered.length === 0 ? (
          <EmptyState
            title={products.length === 0 ? "Votre catalogue est vide" : "Aucun produit trouvé"}
            action={
              products.length === 0 ? (
                <Button onClick={() => setDraft({ ...EMPTY })}>
                  <Plus /> Ajouter un produit
                </Button>
              ) : undefined
            }
          >
            {products.length === 0
              ? "Ajoutez vos plats et vos jus pour pouvoir composer les menus de la semaine."
              : "Essayez un autre nom ou une autre catégorie."}
          </EmptyState>
        ) : (
          <ul className="divide-y divide-border">
            {filtered.map((product) => (
              <li
                key={product.id}
                className={cn(
                  "flex flex-wrap items-center gap-4 px-4 py-3 sm:flex-nowrap",
                  !product.active && "bg-muted/40",
                )}
              >
                <ProductThumb
                  name={product.name}
                  photoUrl={product.photo_url}
                  className={cn("size-14", !product.active && "opacity-50 grayscale")}
                />
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-semibold">
                    <span className="truncate">{product.name}</span>
                    <TonePill>{CATEGORY_LABELS[product.category] ?? product.category}</TonePill>
                    {product.category === "jus" && product.juice_type === "detox" && (
                      <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
                        Détox
                      </span>
                    )}
                    {cuisineName(product.dish_category_id) && (
                      <span className="rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
                        {cuisineName(product.dish_category_id)}
                      </span>
                    )}
                  </p>
                  {product.description && (
                    <p className="line-clamp-1 text-sm text-muted-foreground">
                      {product.description}
                    </p>
                  )}
                </div>
                <div className="text-sm tabular-nums sm:w-44 sm:text-right">
                  {product.category === "jus" ? (
                    <JuiceVariantsSummary variants={variantsOf(product.id)} />
                  ) : (
                    <span
                      className={cn(
                        "font-semibold",
                        !dishPriceOk(product.base_price) && "text-destructive",
                      )}
                    >
                      {formatPrice(product.base_price)}
                      {!dishPriceOk(product.base_price) && (
                        <span className="block text-xs">Prix à corriger</span>
                      )}
                    </span>
                  )}
                </div>
                <label className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Switch
                    checked={product.active}
                    aria-label={`${product.name} en vente`}
                    onCheckedChange={(checked) =>
                      toggleActive.mutate({ id: product.id, active: checked })
                    }
                  />
                  <span className="w-16">{product.active ? "En vente" : "Masqué"}</span>
                </label>
                <div className="flex">
                  <Button
                    size="icon"
                    variant="ghost"
                    aria-label={`Modifier ${product.name}`}
                    onClick={() => edit(product)}
                  >
                    <Pencil />
                  </Button>
                  <Button
                    size="icon"
                    variant="ghost"
                    className="text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                    aria-label={`Supprimer ${product.name}`}
                    onClick={() => setToDelete(product)}
                  >
                    <Trash2 />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={toDelete !== null}
        title={`Supprimer « ${toDelete?.name ?? ""} » ?`}
        description="Le produit disparaît du catalogue. S'il figure déjà dans un menu, masquez-le plutôt avec l'interrupteur « En vente »."
        confirmLabel="Supprimer"
        onCancel={() => setToDelete(null)}
        onConfirm={() => {
          if (toDelete) remove.mutate(toDelete.id);
          setToDelete(null);
        }}
      />

      <Dialog open={draft !== null} onOpenChange={(open) => !open && setDraft(null)}>
        <DialogContent className="max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="text-lg font-semibold">
              {draft?.id ? "Modifier le produit" : "Nouveau produit"}
            </DialogTitle>
          </DialogHeader>
          {draft && (
            <div className="space-y-4">
              <div className="space-y-2">
                <Label htmlFor="name">Nom</Label>
                <Input
                  id="name"
                  maxLength={120}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="description">Description</Label>
                <Textarea
                  id="description"
                  maxLength={500}
                  value={draft.description}
                  onChange={(e) => setDraft({ ...draft, description: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="photo-file">Photo</Label>
                <label
                  htmlFor="photo-file"
                  className={cn(
                    "relative flex h-36 cursor-pointer items-center justify-center overflow-hidden rounded-lg border-2 border-dashed border-border bg-muted/40 text-sm text-muted-foreground transition-colors focus-within:outline-2 focus-within:outline-primary hover:border-primary hover:text-foreground",
                    uploading && "pointer-events-none opacity-60",
                  )}
                >
                  {draft.photo_url.trim() ? (
                    <>
                      <img
                        src={draft.photo_url.trim()}
                        alt="Aperçu du produit"
                        className="absolute inset-0 size-full object-cover"
                      />
                      <span className="absolute bottom-2 right-2 rounded-full bg-black/60 px-3 py-1 text-xs font-medium text-white">
                        {uploading ? "Import en cours…" : "Changer la photo"}
                      </span>
                    </>
                  ) : (
                    <span className="flex flex-col items-center gap-1">
                      <ImagePlus className="size-6" />
                      {uploading ? "Import en cours…" : "Choisir une photo"}
                    </span>
                  )}
                  <input
                    id="photo-file"
                    type="file"
                    accept="image/*"
                    className="sr-only"
                    disabled={uploading}
                    onChange={(e) => {
                      const picked = e.target.files?.[0];
                      if (picked) void pickPhoto(picked);
                    }}
                  />
                </label>
                <Input
                  id="photo"
                  aria-label="Ou lien vers une image"
                  maxLength={500}
                  placeholder="Ou collez le lien d'une image : https://…"
                  value={draft.photo_url}
                  onChange={(e) => setDraft({ ...draft, photo_url: e.target.value })}
                />
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="category">Catégorie</Label>
                  <select
                    id="category"
                    value={draft.category}
                    onChange={(e) => setDraft({ ...draft, category: e.target.value })}
                    className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                  >
                    <option value="plat">Plat</option>
                    <option value="jus">Jus</option>
                  </select>
                </div>
                {draft.category !== "jus" && (
                  <div className="space-y-2">
                    <Label htmlFor="cuisine">Type de cuisine</Label>
                    <select
                      id="cuisine"
                      value={draft.dish_category_id}
                      onChange={(e) => setDraft({ ...draft, dish_category_id: e.target.value })}
                      className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"
                    >
                      <option value="">— Aucun —</option>
                      {cuisines.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
                {draft.category !== "jus" && (
                  <div className="space-y-2">
                    <Label htmlFor="price">Prix de base (FCFA)</Label>
                    <Input
                      id="price"
                      type="number"
                      min={DISH_PRICE_MIN}
                      max={DISH_PRICE_MAX}
                      value={draft.base_price}
                      onChange={(e) => setDraft({ ...draft, base_price: Number(e.target.value) })}
                    />
                  </div>
                )}
              </div>
              {draft.category === "jus" && (
                <div className="space-y-2">
                  <Label>Type de jus</Label>
                  <div
                    role="radiogroup"
                    aria-label="Type de jus"
                    className="grid grid-cols-2 gap-2"
                  >
                    {JUICE_TYPES.map((t) => (
                      <button
                        key={t.value}
                        type="button"
                        role="radio"
                        aria-checked={draft.juice_type === t.value}
                        onClick={() => setDraft({ ...draft, juice_type: t.value })}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-left text-sm transition-colors",
                          draft.juice_type === t.value
                            ? "border-primary bg-primary/10 font-semibold"
                            : "border-border hover:border-primary/60",
                        )}
                      >
                        {t.label}
                        <span className="block text-xs font-normal text-muted-foreground">
                          {t.hint}
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              {draft.category === "jus" && (
                <fieldset className="space-y-3 rounded-lg border border-border p-3">
                  <legend className="px-1 text-sm font-semibold">Formats, prix et stock</legend>
                  {JUICE_SIZES.map(({ size, label, volume }) => {
                    const variant = draft.variants[size];
                    const setVariant = (patch: Partial<VariantDraft>) =>
                      setDraft({
                        ...draft,
                        variants: { ...draft.variants, [size]: { ...variant, ...patch } },
                      });
                    return (
                      <div key={size} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr]">
                        <p className="text-sm font-medium sm:pb-2">
                          {label} · {volume}
                        </p>
                        <div className="space-y-1">
                          <Label htmlFor={`price-${size}`} className="text-xs">
                            Prix (FCFA)
                          </Label>
                          <Input
                            id={`price-${size}`}
                            type="number"
                            min={0}
                            value={variant.price}
                            onChange={(e) => setVariant({ price: Number(e.target.value) })}
                          />
                        </div>
                        <div className="space-y-1">
                          <Label htmlFor={`stock-${size}`} className="text-xs">
                            Bouteilles en stock
                          </Label>
                          <Input
                            id={`stock-${size}`}
                            type="number"
                            min={0}
                            value={variant.stock}
                            onChange={(e) => setVariant({ stock: Number(e.target.value) })}
                          />
                        </div>
                        <label className="flex items-center gap-2 text-xs sm:col-span-3">
                          <Switch
                            checked={variant.is_active}
                            onCheckedChange={(checked) => setVariant({ is_active: checked })}
                          />
                          Format proposé à la vente
                        </label>
                      </div>
                    );
                  })}
                  <p className="text-xs text-muted-foreground">
                    Le stock diminue à chaque commande ; à 0, le format s'affiche « Épuisé ».
                  </p>
                </fieldset>
              )}
              <label className="flex items-center gap-3 text-sm">
                <Switch
                  checked={draft.active}
                  onCheckedChange={(checked) => setDraft({ ...draft, active: checked })}
                />
                <span>
                  En vente
                  <span className="block text-xs text-muted-foreground">
                    Décochez pour masquer le produit sans le supprimer.
                  </span>
                </span>
              </label>
            </div>
          )}
          {draft && priceProblem(draft) && (
            <p className="text-sm font-medium text-destructive">{priceProblem(draft)}</p>
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setDraft(null)}>
              Annuler
            </Button>
            <Button
              disabled={!draft?.name.trim() || !!priceProblem(draft) || save.isPending}
              onClick={() => draft && save.mutate(draft)}
            >
              {save.isPending ? "Enregistrement…" : "Enregistrer"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <CuisinesDialog open={managing} onClose={() => setManaging(false)} />
    </div>
  );
}

function JuiceVariantsSummary({ variants }: { variants: ProductVariant[] }) {
  if (variants.length === 0) {
    return <span className="text-muted-foreground">Formats à définir</span>;
  }
  return (
    <ul className="space-y-0.5 text-xs sm:text-right">
      {JUICE_SIZES.map(({ size, volume }) => {
        const v = variants.find((x) => x.size === size);
        if (!v) return null;
        return (
          <li key={size} className={v.is_active ? undefined : "text-muted-foreground line-through"}>
            {volume} : {formatPrice(v.price)} ·{" "}
            <span className={v.stock === 0 ? "font-semibold text-destructive" : undefined}>
              {v.stock === 0 ? "épuisé" : `${v.stock} en stock`}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Ajouter, renommer, supprimer les types de cuisine (sénégalaise, marocaine…). */
function CuisinesDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const { data: cuisines = [] } = useQuery(dishCategoriesQuery());
  const [name, setName] = useState("");
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ["dish_categories"] });
    queryClient.invalidateQueries({ queryKey: ["menu"] });
  };
  const add = useMutation({
    mutationFn: async () => {
      const { error } = await db
        .from("dish_categories")
        .insert({ name: name.trim(), sort_order: cuisines.length + 1 });
      if (error)
        throw new Error(
          error.message.includes("duplicate") ? "Ce type existe déjà." : error.message,
        );
    },
    onSuccess: () => {
      invalidate();
      setName("");
    },
    onError: (error: Error) => toast.error(error.message),
  });
  const update = useMutation({
    mutationFn: async (input: { id: string; name: string }) => {
      const { error } = await db
        .from("dish_categories")
        .update({ name: input.name })
        .eq("id", input.id);
      if (error) throw new Error(error.message);
    },
    onSuccess: invalidate,
    onError: (error: Error) => toast.error(error.message),
  });
  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await db.from("dish_categories").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      invalidate();
      queryClient.invalidateQueries({ queryKey: ["products"] });
    },
    onError: (error: Error) => toast.error(error.message),
  });
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Types de cuisine</DialogTitle>
        </DialogHeader>
        <ul className="max-h-72 space-y-2 overflow-y-auto">
          {cuisines.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <Input
                defaultValue={c.name}
                aria-label={`Nom du type ${c.name}`}
                onBlur={(e) => {
                  const value = e.target.value.trim();
                  if (value && value !== c.name) update.mutate({ id: c.id, name: value });
                }}
              />
              <Button
                size="icon"
                variant="ghost"
                aria-label={`Supprimer ${c.name}`}
                className="text-muted-foreground hover:text-destructive"
                onClick={() => remove.mutate(c.id)}
              >
                <Trash2 className="size-4" />
              </Button>
            </li>
          ))}
        </ul>
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (name.trim()) add.mutate();
          }}
        >
          <Input
            placeholder="Ex. Libanaise"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
          <Button type="submit" disabled={!name.trim() || add.isPending}>
            <Plus /> Ajouter
          </Button>
        </form>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Fermer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
