-- Rien n'est gratuit : un format de jus ou un plat du menu en vente doit avoir un prix > 0.
-- Les lignes en vente à 0 F sont d'abord retirées de la vente (à corriger dans le back-office).
-- Rejouable.

update public.product_variants set is_active = false where is_active and price <= 0;
alter table public.product_variants drop constraint if exists product_variants_prix_positif;
alter table public.product_variants
  add constraint product_variants_prix_positif check (price > 0 or not is_active);

update public.day_products set is_active = false where is_active and price <= 0;
alter table public.day_products drop constraint if exists day_products_prix_positif;
alter table public.day_products
  add constraint day_products_prix_positif check (price > 0 or not is_active);
