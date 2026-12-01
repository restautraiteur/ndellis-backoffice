-- Le prix d'un plat a toujours 4 chiffres (1 000 à 9 999 F) : une faute de frappe (20 F, 30 000 F) est refusée,
-- au catalogue comme dans le menu. Les jus ne sont pas concernés. Rejouable.

-- Prix du catalogue déjà faux : repris du dernier prix correct du même plat dans les menus.
-- Les plats jamais mis au menu restent à corriger à la main (signalés en rouge dans le catalogue).
update public.products p set base_price = m.price
from (select distinct on (dp.product_id) dp.product_id, dp.price
      from public.day_products dp join public.days d on d.id = dp.day_id
      where dp.price between 1000 and 9999
      order by dp.product_id, d.date desc) m
where m.product_id = p.id and p.category = 'plat' and p.base_price not between 1000 and 9999;

create or replace function public.check_dish_price() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_table_name = 'products' then
    if new.category = 'plat' and new.active and new.base_price not between 1000 and 9999 then
      raise exception 'Prix incorrect pour % (% F) : le prix d''un plat a 4 chiffres, de 1000 à 9999 F.', new.name, new.base_price;
    end if;
  elsif new.is_active and new.price not between 1000 and 9999
        and exists (select 1 from public.products p where p.id = new.product_id and p.category = 'plat') then
    raise exception 'Prix incorrect (% F) : le prix d''un plat a 4 chiffres, de 1000 à 9999 F.', new.price;
  end if;
  return new;
end $$;

-- Seulement quand le prix ou la mise en vente change : une commande (stock) ou une photo n'est jamais bloquée.
drop trigger if exists check_dish_price on public.products;
create trigger check_dish_price before insert or update of base_price, active, category on public.products
  for each row execute function public.check_dish_price();
drop trigger if exists check_dish_price on public.day_products;
create trigger check_dish_price before insert or update of price, is_active, product_id on public.day_products
  for each row execute function public.check_dish_price();
