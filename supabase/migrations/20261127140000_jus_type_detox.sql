-- Jus : type « jus » ou « détox », choisi par le gérant et affiché sur la photo du jus (site).
-- Rejouable.

alter table public.products
  add column if not exists juice_type text not null default 'jus';

alter table public.products drop constraint if exists products_juice_type_check;
alter table public.products
  add constraint products_juice_type_check check (juice_type in ('jus', 'detox'));

-- Catalogue public des jus : nouvelle colonne ajoutée à la fin (create or replace le permet).
create or replace view public.juice_catalog_view with (security_invoker = on) as
select
  v.id as variant_id,
  p.id as product_id,
  p.name,
  p.description,
  p.photo_url,
  v.size,
  v.price,
  v.stock,
  case
    when not v.is_active or not p.active then 'desactive'
    when v.stock <= 0 then 'epuise'
    else 'disponible'
  end as state,
  p.juice_type
from public.product_variants v
join public.products p on p.id = v.product_id
where p.category = 'jus';

grant select on public.juice_catalog_view to anon, authenticated;
grant all on public.juice_catalog_view to service_role;
