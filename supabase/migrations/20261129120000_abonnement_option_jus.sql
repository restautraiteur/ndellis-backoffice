-- Abonnements : option « avec jus » et conditions figées à l'inscription.
--   * subscription_plans.juice_price : supplément par repas pour l'option jus (0 = option non proposée).
--   * subscriptions.juice_included / delivery_included : copiés de la formule à l'inscription, pour que
--     changer une formule (prix, livraison) ne touche pas les abonnés en cours.
--   * Avec l'option jus, un jus 250 ml est offert avec chaque repas couvert (le moins cher du panier).
-- Rejouable.

alter table public.subscription_plans add column if not exists juice_price integer not null default 0;
alter table public.subscription_plans drop constraint if exists subscription_plans_juice_price_check;
alter table public.subscription_plans add constraint subscription_plans_juice_price_check check (juice_price >= 0);

do $$ begin
  if not exists (select 1 from information_schema.columns
                 where table_schema = 'public' and table_name = 'subscriptions' and column_name = 'delivery_included') then
    alter table public.subscriptions add column delivery_included boolean not null default false;
    -- Abonnés existants : la livraison incluse de leur formule au moment de la migration.
    update public.subscriptions s set delivery_included = sp.delivery_included
    from public.subscription_plans sp where sp.id = s.plan_id;
  end if;
end $$;
alter table public.subscriptions add column if not exists juice_included boolean not null default false;

CREATE OR REPLACE FUNCTION public.check_subscription(p_phone text, p_pin text, p_days date[])
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_phone text := public._phone_key(p_phone);
  v_id uuid;
  s record;
  v_day date;
  v_used integer := 0;
  v_reason text;
  v_days jsonb := '[]'::jsonb;
begin
  if not exists (select 1 from public.subscriptions where phone = v_phone and status <> 'annulee') then
    return jsonb_build_object('ok', false, 'error', 'Aucun abonnement pour ce numéro.');
  end if;
  if exists (select 1 from public.subscriptions where phone = v_phone and status <> 'annulee')
     and not exists (select 1 from public.subscriptions
                     where phone = v_phone and status <> 'annulee' and pin_failures < 5) then
    return jsonb_build_object('ok', false,
      'error', 'Code bloqué après trop d''essais. Contactez le restaurant pour en recevoir un nouveau.');
  end if;
  v_id := public.subscription_by_pin(v_phone, p_pin);
  if v_id is null then return jsonb_build_object('ok', false, 'error', 'Code abonné incorrect.'); end if;

  select * into s from public.subscriptions where id = v_id;
  for v_day in select distinct d from unnest(coalesce(p_days, '{}')) as d order by d loop
    v_reason := public.subscription_refusal(v_id, v_day, v_used);
    if v_reason is null then v_used := v_used + 1; end if;
    v_days := v_days || jsonb_build_object('date', v_day, 'covered', v_reason is null, 'reason', v_reason);
  end loop;

  return jsonb_build_object('ok', true, 'plan_name', s.plan_name, 'customer_name', s.customer_name,
    'remaining', public.subscription_remaining(v_id), 'remaining_after', public.subscription_remaining(v_id) - v_used,
    'balance', greatest(s.price - s.amount_paid, 0), 'days', v_days,
    'delivery_included', s.delivery_included, 'juice_included', s.juice_included);
end;
$function$;

CREATE OR REPLACE FUNCTION public.create_subscription(p_plan uuid, p_start date, p_customer jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  v_plan record;
  v_today date := (now() at time zone 'Africa/Dakar')::date;
  v_name text := trim(coalesce(p_customer->>'name', ''));
  v_phone text := public._phone_key(p_customer->>'phone');
  v_address text := nullif(trim(coalesce(p_customer->>'address', '')), '');
  v_choice text := coalesce(nullif(p_customer->>'payment_choice', ''), 'total');
  v_mode text := coalesce(nullif(p_customer->>'payment_mode', ''), 'telephone');
  v_pin text := lpad((floor(random() * 10000))::int::text, 4, '0');
  v_dates date[];
  v_id uuid;
  -- Option jus : un jus 250 ml offert avec chaque repas, prix de la formule + juice_price × repas.
  v_juice boolean := coalesce(p_customer->>'with_juice', '') in ('true', '1');
  v_price int;
  v_name_plan text;
begin
  select * into v_plan from public.subscription_plans where id = p_plan and active;
  if not found then raise exception 'Cette formule n''est plus disponible.'; end if;
  if length(v_name) < 2 then raise exception 'Indiquez votre nom.'; end if;
  if length(v_phone) < 7 or length(v_phone) > 15 then raise exception 'Numéro de téléphone invalide.'; end if;
  if v_choice not in ('total', 'moitie') or v_mode not in ('telephone', 'en_ligne') then
    raise exception 'Mode de paiement invalide.';
  end if;
  if p_start is null or p_start <= v_today then
    raise exception 'Choisissez une date de début à partir de demain.';
  end if;
  if p_start > v_today + 60 then raise exception 'Date de début trop lointaine.'; end if;

  if v_juice and v_plan.juice_price <= 0 then raise exception 'Cette formule ne propose pas l''option jus.'; end if;
  v_price := v_plan.price + case when v_juice then v_plan.juice_price * v_plan.meals_count else 0 end;
  v_name_plan := v_plan.name || case when v_juice then ' + jus' else '' end;

  v_dates := public.subscription_dates(p_start, v_plan.meals_count);
  if coalesce(array_length(v_dates, 1), 0) < v_plan.meals_count then
    raise exception 'Impossible de planifier les repas de cette formule.';
  end if;

  insert into public.subscriptions
    (plan_id, plan_name, meals_count, price, customer_name, phone, address, start_date, end_date,
     pin, payment_choice, payment_mode, delivery_included, juice_included)
  values
    (v_plan.id, v_name_plan, v_plan.meals_count, v_price, v_name, v_phone, v_address,
     v_dates[1], v_dates[array_length(v_dates, 1)], v_pin, v_choice, v_mode,
     v_plan.delivery_included, v_juice)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'plan_name', v_name_plan, 'price', v_price, 'juice_included', v_juice,
    'meals_count', v_plan.meals_count, 'pin', v_pin, 'payment_choice', v_choice, 'payment_mode', v_mode,
    'amount_due', case when v_choice = 'moitie' then ceil(v_price / 2.0)::int else v_price end,
    'start_date', v_dates[1], 'end_date', v_dates[array_length(v_dates, 1)], 'dates', to_jsonb(v_dates));
end;
$function$;

create or replace function public.lookup_subscriptions(p_phone text, p_pin text)
returns jsonb
language plpgsql security definer set search_path = public as $fn$
declare
  v_phone text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
  v_ids uuid[];
  v_result jsonb;
begin
  if length(v_phone) < 7 or coalesce(trim(p_pin), '') !~ '^\d{4}$' then
    return jsonb_build_object('ok', false, 'error', 'Indiquez votre numéro et votre code à 4 chiffres.');
  end if;
  if exists (select 1 from public.subscriptions where phone = v_phone and status <> 'annulee')
     and not exists (select 1 from public.subscriptions
                     where phone = v_phone and status <> 'annulee' and pin_failures < 5) then
    return jsonb_build_object('ok', false,
      'error', 'Code bloqué après trop d''essais. Contactez le restaurant pour en recevoir un nouveau.');
  end if;
  select array_agg(id) into v_ids from public.subscriptions
  where phone = v_phone and pin = trim(p_pin) and status <> 'annulee' and pin_failures < 5;
  if v_ids is null then
    update public.subscriptions set pin_failures = pin_failures + 1
    where phone = v_phone and status <> 'annulee';
    return jsonb_build_object('ok', false, 'error', 'Numéro ou code abonné incorrect.');
  end if;
  update public.subscriptions set pin_failures = 0 where id = any(v_ids) and pin_failures > 0;
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', s.id, 'plan_name', s.plan_name, 'meals_count', s.meals_count, 'price', s.price,
    'customer_name', s.customer_name, 'start_date', s.start_date,
    'end_date', public.subscription_estimated_end(s.id),
    'status', s.status, 'payment_status', s.payment_status, 'payment_mode', s.payment_mode,
    'amount_paid', s.amount_paid, 'remaining', public.subscription_remaining(s.id),
    'juice_included', s.juice_included, 'delivery_included', s.delivery_included,
    'meals', (select coalesce(jsonb_agg(jsonb_build_object(
                'date', m.meal_date, 'status', m.status,
                'dish', (select string_agg(distinct oi.product_name, ', ') from public.order_items oi
                         where oi.order_id = m.order_id and oi.category = 'plat' and oi.day_date = m.meal_date))
                order by m.meal_date), '[]'::jsonb)
              from public.subscription_meals m where m.subscription_id = s.id and m.status <> 'annule')
  ) order by s.start_date desc), '[]'::jsonb)
  from public.subscriptions s
  where s.id = any(v_ids)
  into v_result;
  return jsonb_build_object('ok', true, 'subscriptions', v_result);
end;
$fn$;

create or replace function public.place_order(p_customer jsonb, p_items jsonb)
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'public'
as $function$
declare
  v_item jsonb; v_dp record; v_jv record; v_qty int; v_total int := 0; v_order_id uuid; v_ref text; v_seq int;
  v_now timestamp := (now() at time zone 'UTC');
  v_today date := (now() at time zone 'UTC')::date;
  v_is_preorder boolean := false; v_deposit int := 0;
  v_delivery_date date;
  v_size_label text;
  v_sub uuid; v_day record; v_used int := 0; v_discount int := 0; v_covered date[] := '{}';
  v_plat_days jsonb := '{}'::jsonb;
  v_due int := 0; v_juice_total int := 0; v_preorder_plates int := 0;
  v_on_delivery boolean := coalesce(p_customer->>'payment_method', '') = 'livraison';
  v_phone text := public._phone_key(p_customer->>'phone');
  v_zone_id uuid; v_zone_name text; v_zone_fee int; v_days date[] := '{}'; v_free_days int := 0; v_delivery_fee int := 0;
  v_juice_date date; v_juice_preorder boolean := false;
  v_small_juice int; v_juice_discount int := 0;
begin
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'Votre panier est vide.';
  end if;
  if coalesce(trim(p_customer->>'first_name'),'') = '' or coalesce(trim(p_customer->>'last_name'),'') = ''
     or coalesce(trim(p_customer->>'phone'),'') = '' or coalesce(trim(p_customer->>'address'),'') = '' then
    raise exception 'Informations client incomplètes.';
  end if;
  -- Quantité contrôlée ligne par ligne, puis lignes identiques regroupées (stock contrôlé sur le total).
  if exists (select 1 from jsonb_array_elements(p_items) e
             where coalesce((e->>'quantity')::int, 0) not between 1 and 200) then
    raise exception 'Quantité invalide.';
  end if;
  select jsonb_agg(case
           when g.kind = 'v' then jsonb_build_object('variant_id', g.ref, 'quantity', g.qty)
           when g.kind = 'd' then jsonb_build_object('day_product_id', g.ref, 'quantity', g.qty)
           else jsonb_build_object('quantity', g.qty) end)
  into p_items
  from (select case when e ? 'variant_id' then 'v' when e ? 'day_product_id' then 'd' end as kind,
               coalesce(e->>'variant_id', e->>'day_product_id') as ref,
               sum((e->>'quantity')::int) as qty
        from jsonb_array_elements(p_items) e group by 1, 2) g;

  -- Zone de livraison (facultative pour la base ; le site l'exige quand le module est activé).
  if coalesce(p_customer->>'delivery_zone_id', '') <> '' then
    begin
      v_zone_id := (p_customer->>'delivery_zone_id')::uuid;
    exception when others then
      raise exception 'Zone de livraison inconnue.';
    end;
    select name, fee into v_zone_name, v_zone_fee from public.delivery_zones where id = v_zone_id and active;
    if not found then raise exception 'Cette zone de livraison n''est plus desservie. Choisissez-en une autre.'; end if;
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := coalesce((v_item->>'quantity')::int, 0);
    if v_qty <= 0 or v_qty > 200 then raise exception 'Quantité invalide.'; end if;

    if v_item ? 'variant_id' then
      select v.id, v.price, v.stock, v.is_active, v.size, p.name, p.category, p.active as product_active
      into v_jv
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.id = (v_item->>'variant_id')::uuid for update of v;
      if not found or v_jv.category <> 'jus' then raise exception 'Produit introuvable.'; end if;
      if not v_jv.is_active or not v_jv.product_active then raise exception '% n''est plus disponible.', v_jv.name; end if;
      if v_jv.stock < v_qty then
        raise exception 'Désolé, % (%) : il ne reste que % bouteille(s).', v_jv.name,
          case v_jv.size when 'grand' then '1,5 L' else '250 ml' end, greatest(v_jv.stock, 0);
      end if;
      v_total := v_total + v_qty * v_jv.price;
      v_juice_total := v_juice_total + v_qty * v_jv.price;
      if v_jv.size = 'petit' and (v_small_juice is null or v_jv.price < v_small_juice) then v_small_juice := v_jv.price; end if;
    elsif v_item ? 'day_product_id' then
      select dp.id, dp.price, dp.stock_initial, dp.stock_reserved, dp.is_active,
             d.date as day_date, d.is_open, w.status as week_status,
             coalesce(dp.close_time, d.close_time) as close_time,
             p.name, p.category, p.active as product_active
      into v_dp
      from public.day_products dp join public.days d on d.id = dp.day_id
      join public.weeks w on w.id = d.week_id join public.products p on p.id = dp.product_id
      where dp.id = (v_item->>'day_product_id')::uuid for update of dp;
      if not found then raise exception 'Produit introuvable.'; end if;
      if v_dp.week_status <> 'published' then raise exception 'Ce menu n''est pas disponible.'; end if;
      if not v_dp.is_active or not v_dp.product_active then raise exception '% n''est plus disponible.', v_dp.name; end if;
      if not v_dp.is_open then raise exception 'Les commandes du % sont fermées.', v_dp.day_date; end if;
      if v_now::date > v_dp.day_date or (v_now::date = v_dp.day_date and v_now::time >= v_dp.close_time) then
        raise exception 'L''heure limite de commande pour % est dépassée.', v_dp.name;
      end if;
      if v_dp.stock_initial - v_dp.stock_reserved < v_qty then
        raise exception 'Désolé, % : il ne reste que % portion(s).', v_dp.name, greatest(v_dp.stock_initial - v_dp.stock_reserved, 0);
      end if;
      if v_dp.day_date > v_today then v_is_preorder := true; end if;
      if v_delivery_date is null or v_dp.day_date < v_delivery_date then v_delivery_date := v_dp.day_date; end if;
      if not v_dp.day_date = any(v_days) then v_days := v_days || v_dp.day_date; end if;
      v_total := v_total + v_qty * v_dp.price;
      -- À payer maintenant : plats du jour en entier, plats des jours suivants 1 500 F chacun (acompte).
      if v_dp.day_date > v_today then
        v_due := v_due + v_qty * least(1500, v_dp.price);
        v_preorder_plates := v_preorder_plates + v_qty;
      else
        v_due := v_due + v_qty * v_dp.price;
      end if;
      if v_dp.category = 'plat' and (not v_plat_days ? v_dp.day_date::text
          or (v_plat_days->>v_dp.day_date::text)::int > v_dp.price) then
        v_plat_days := v_plat_days || jsonb_build_object(v_dp.day_date::text, v_dp.price);
      end if;
    else
      raise exception 'Produit introuvable.';
    end if;
  end loop;

  -- Abonnement : téléphone + code. Un code faux est compté (blocage après 5 essais) : on répond par un
  -- refus au lieu d'une exception, sinon le compteur d'essais serait annulé avec la transaction.
  if coalesce(trim(p_customer->>'subscription_pin'), '') <> '' then
    v_sub := public.subscription_by_pin(v_phone, p_customer->>'subscription_pin');
    if v_sub is null then
      if exists (select 1 from public.subscriptions where phone = v_phone and status <> 'annulee')
         and not exists (select 1 from public.subscriptions
                         where phone = v_phone and status <> 'annulee' and pin_failures < 5) then
        return jsonb_build_object('ok', false,
          'error', 'Code bloqué après trop d''essais. Contactez le restaurant pour en recevoir un nouveau.');
      end if;
      return jsonb_build_object('ok', false, 'error', 'Code abonné incorrect.');
    end if;
    -- Deux commandes simultanées du même abonné passent l'une après l'autre (pas de repas utilisé deux fois).
    perform 1 from public.subscriptions where id = v_sub for update;
    for v_day in select key::date as day, value::int as price from jsonb_each_text(v_plat_days) order by key loop
      if public.subscription_refusal(v_sub, v_day.day, v_used) is null then
        v_used := v_used + 1;
        v_discount := v_discount + v_day.price;
        v_covered := v_covered || v_day.day;
        -- Le plat pris en charge par l'abonnement ne se paie pas (ni en entier, ni en acompte).
        v_due := v_due - case when v_day.day > v_today then least(1500, v_day.price) else v_day.price end;
      end if;
    end loop;
    if v_used = 0 then v_sub := null; end if;
    -- Abonnement « avec jus » : un jus 250 ml (le moins cher du panier) offert le jour du repas couvert.
    -- Les jus sont livrés avec le premier jour : il faut que ce jour soit couvert par l'abonnement.
    if v_sub is not null and v_small_juice is not null
       and exists (select 1 from public.subscriptions where id = v_sub and juice_included)
       and v_delivery_date = any(v_covered) then
      v_juice_discount := v_small_juice;
      v_discount := v_discount + v_juice_discount;
    end if;
  end if;

  -- Jus commandés seuls : le client choisit le jour de livraison (aujourd'hui à J+7).
  -- Avec des plats, les jus restent livrés avec le premier jour du menu (juice_date ignoré).
  if v_delivery_date is null and coalesce(p_customer->>'juice_date', '') <> '' then
    begin
      v_juice_date := (p_customer->>'juice_date')::date;
    exception when others then
      raise exception 'Date de livraison invalide.';
    end;
    if v_juice_date < v_today or v_juice_date > v_today + 7 then
      raise exception 'Choisissez une livraison entre aujourd''hui et dans 7 jours.';
    end if;
    v_delivery_date := v_juice_date;
    if v_juice_date > v_today then
      v_is_preorder := true;
      v_juice_preorder := true;
    end if;
  end if;

  v_delivery_date := coalesce(v_delivery_date, v_today);
  -- Plus de « payer à la livraison » (décision du 29 nov. 2026) : une commande du jour se paie en entier en
  -- ligne ; une précommande garde son acompte en ligne. Les frais de livraison restent payés au livreur.
  if v_on_delivery then
    raise exception 'Le paiement à la livraison n''est plus proposé : votre commande se paie en ligne.';
  end if;
  -- Les jus sont livrés avec le premier jour : payés maintenant s'il s'agit d'aujourd'hui.
  -- Jus seuls précommandés : payés en entier à la commande (pas d'acompte sur un jus).
  if v_delivery_date <= v_today or v_juice_preorder then v_due := v_due + v_juice_total - v_juice_discount; end if;
  -- Précommande : acompte de 1 500 F par plat des jours suivants (plats du jour et jus du jour en entier) ;
  -- le reste est réglé à la livraison. Jus seuls précommandés : payés en entier.
  if v_is_preorder and v_total - v_discount > 0 then
    v_deposit := greatest(v_due, least(1500, v_total - v_discount));
  end if;

  -- Frais de livraison (payés au livreur, hors paiement en ligne) : une livraison par jour ; les jours
  -- couverts par un abonnement « livraison incluse » sont offerts.
  if v_zone_id is not null then
    if coalesce(array_length(v_days, 1), 0) = 0 then v_days := array[v_delivery_date]; end if;
    -- Livraison incluse : réglage copié dans l'abonnement à l'inscription (les abonnés gardent leurs conditions).
    if v_sub is not null and exists (select 1 from public.subscriptions s where s.id = v_sub and s.delivery_included) then
      select count(*) into v_free_days from unnest(v_days) d where d = any(v_covered);
    end if;
    v_delivery_fee := v_zone_fee * (array_length(v_days, 1) - v_free_days);
  end if;

  -- Numéro de commande : un seul calcul à la fois, sinon deux commandes simultanées auraient le même.
  perform pg_advisory_xact_lock(hashtext('orders.reference'));
  select count(*)::int + 1 into v_seq from public.orders where created_at::date = v_now::date;
  v_ref := 'CMD-' || to_char(v_now, 'YYYYMMDD') || '-' || lpad(v_seq::text, 3, '0');

  insert into public.orders (reference, first_name, last_name, phone, address, address_extra, landmark, instructions, total,
                             order_type, deposit_required, payment_method, payment_status,
                             subscription_id, subscription_discount, delivery_zone_id, delivery_zone, delivery_fee)
  values (v_ref, trim(p_customer->>'first_name'), trim(p_customer->>'last_name'), trim(p_customer->>'phone'),
    trim(p_customer->>'address'),
    nullif(trim(coalesce(p_customer->>'address_extra','')), ''),
    nullif(trim(coalesce(p_customer->>'landmark','')), ''),
    nullif(trim(coalesce(p_customer->>'instructions','')), ''),
    v_total - v_discount, case when v_is_preorder then 'precommande' else 'immediate' end, v_deposit,
    case when v_total - v_discount = 0 then 'abonnement' when v_on_delivery then 'livraison' else 'paydunya' end,
    case when v_total - v_discount = 0 then 'abonnement' when v_on_delivery then 'a_la_livraison' else 'en_attente_paiement' end,
    v_sub, v_discount, v_zone_id, v_zone_name, v_delivery_fee)
  returning id into v_order_id;

  if v_sub is not null then
    insert into public.subscription_meals (subscription_id, meal_date, order_id)
    select v_sub, d, v_order_id from unnest(v_covered) as d;
  end if;

  for v_item in select * from jsonb_array_elements(p_items) loop
    v_qty := (v_item->>'quantity')::int;
    if v_item ? 'variant_id' then
      select v.id, v.price, v.size, p.name, p.category into v_jv
      from public.product_variants v join public.products p on p.id = v.product_id
      where v.id = (v_item->>'variant_id')::uuid;
      v_size_label := case v_jv.size when 'grand' then '1,5 L' else '250 ml' end;
      update public.product_variants set stock = stock - v_qty where id = v_jv.id;
      insert into public.order_items (order_id, variant_id, size, day_date, product_name, category, quantity, unit_price, amount)
      values (v_order_id, v_jv.id, v_jv.size, v_delivery_date, v_jv.name || ' (' || v_size_label || ')', v_jv.category,
              v_qty, v_jv.price, v_qty * v_jv.price);
    else
      select dp.id, dp.price, d.date as day_date, p.name, p.category into v_dp
      from public.day_products dp join public.days d on d.id = dp.day_id join public.products p on p.id = dp.product_id
      where dp.id = (v_item->>'day_product_id')::uuid;
      update public.day_products set stock_reserved = stock_reserved + v_qty where id = v_dp.id;
      insert into public.order_items (order_id, day_product_id, day_date, product_name, category, quantity, unit_price, amount)
      values (v_order_id, v_dp.id, v_dp.day_date, v_dp.name, v_dp.category, v_qty, v_dp.price, v_qty * v_dp.price);
    end if;
  end loop;

  return jsonb_build_object('ok', true, 'reference', v_ref, 'total', v_total - v_discount, 'order_id', v_order_id,
    'order_type', case when v_is_preorder then 'precommande' else 'immediate' end, 'deposit_required', v_deposit,
    'preorder_plates', v_preorder_plates,
    'delivery_zone', v_zone_name, 'delivery_fee', v_delivery_fee,
    'delivery_days', coalesce(array_length(v_days, 1), 0) - v_free_days,
    'subscription', case when v_sub is null then null else jsonb_build_object(
      'covered_days', to_jsonb(v_covered), 'discount', v_discount,
      'remaining', public.subscription_remaining(v_sub)) end);
end;
$function$;
