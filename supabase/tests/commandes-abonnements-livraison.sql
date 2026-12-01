-- Scénarios de test : commandes et abonnements Ndelli's (base locale jetable).
\set ON_ERROR_STOP 1
set client_min_messages = warning;
set search_path = public, extensions;

-- ───────────── Outils de test ─────────────
drop schema if exists qa cascade;
create schema qa;
create table qa.results (n serial, area text, name text, ok boolean, detail text);
create table qa.fx (k text primary key, id uuid, d date);

create function qa.t(p_area text, p_name text, p_ok boolean, p_detail text default null) returns void
language sql as $$ insert into qa.results(area, name, ok, detail) values (p_area, p_name, coalesce(p_ok, false), p_detail) $$;

-- Exécute p_sql, attend une erreur dont le message contient p_like (les effets sont annulés).
create function qa.err(p_area text, p_name text, p_sql text, p_like text) returns void
language plpgsql as $$
declare v_msg text;
begin
  begin
    execute p_sql;
    v_msg := null;
  exception when others then v_msg := sqlerrm;
  end;
  perform qa.t(p_area, p_name, v_msg is not null and v_msg ilike '%' || p_like || '%',
               coalesce('erreur : ' || v_msg, 'aucune erreur alors qu''une erreur était attendue'));
end $$;

create function qa.id(p_k text) returns uuid language sql as $$ select id from qa.fx where k = p_k $$;
create function qa.d(p_k text) returns date language sql as $$ select d from qa.fx where k = p_k $$;
create function qa.cust(p_phone text default '77 111 22 33', p_extra jsonb default '{}') returns jsonb
language sql as $$ select jsonb_build_object('first_name','Awa','last_name','Diop','phone',p_phone,'address','Sacré-Cœur 3') || p_extra $$;
create function qa.dp(p_k text, p_qty int default 1) returns jsonb
language sql as $$ select jsonb_build_object('day_product_id', qa.id(p_k), 'quantity', p_qty) $$;
create function qa.jv(p_k text, p_qty int default 1) returns jsonb
language sql as $$ select jsonb_build_object('variant_id', qa.id(p_k), 'quantity', p_qty) $$;
create function qa.reserved(p_k text) returns int language sql as $$ select stock_reserved from day_products where id = qa.id(p_k) $$;

grant usage on schema qa to anon; grant all on all tables in schema qa to anon; grant all on all sequences in schema qa to anon;
-- ───────────── Données de départ ─────────────
do $$
declare
  v_today date := (now() at time zone 'UTC')::date;
  v_week uuid; v_draft uuid; v_day uuid; v_d date;
  v_thieb uuid; v_yassa uuid; v_cheap uuid; v_off uuid; v_late uuid; v_bissap uuid; v_vp uuid; v_vg uuid;
  w date[] := '{}'; -- jours ouvrés à venir
  v_sat date;
begin
  -- jours ouvrés à venir (à partir de demain) et prochain samedi
  v_d := v_today + 1;
  while coalesce(array_length(w,1),0) < 12 loop
    if extract(isodow from v_d) <= 5 then w := w || v_d; end if;
    v_d := v_d + 1;
  end loop;
  v_sat := v_today + ((6 - extract(isodow from v_today)::int + 7) % 7);
  if v_sat = v_today then v_sat := v_today + 7; end if;

  insert into weeks(start_date, end_date, status, published_at) values (v_today - 2, v_today + 30, 'published', now()) returning id into v_week;
  insert into weeks(start_date, end_date, status) values (v_today + 40, v_today + 46, 'draft') returning id into v_draft;

  insert into products(name, category, base_price) values ('Thiéboudienne','plat',3500) returning id into v_thieb;
  insert into products(name, category, base_price) values ('Yassa poulet','plat',2500) returning id into v_yassa;
  insert into products(name, category, base_price) values ('Salade (petit prix)','plat',1000) returning id into v_cheap;
  insert into products(name, category, base_price, active) values ('Plat retiré','plat',3000,false) returning id into v_off;
  insert into products(name, category, base_price) values ('Plat tardif','plat',3000) returning id into v_late;
  insert into products(name, category, base_price) values ('Bissap test','jus',0) returning id into v_bissap;
  insert into product_variants(product_id, size, price, stock) values (v_bissap,'petit',1000,10) returning id into v_vp;
  insert into product_variants(product_id, size, price, stock, is_active) values (v_bissap,'grand',3000,2,true) returning id into v_vg;
  insert into qa.fx values ('jus250', v_vp, null), ('jus15', v_vg, null), ('p_bissap', v_bissap, null), ('p_thieb', v_thieb, null);

  -- tous les jours de la semaine publiée, ouverts jusqu'à 23:59:59
  for v_d in select generate_series(v_today - 2, v_today + 30, interval '1 day')::date loop
    insert into days(week_id, date, is_open, close_time) values (v_week, v_d, true, '23:59:59') returning id into v_day;
    insert into day_products(day_id, product_id, price, stock_initial) values (v_day, v_thieb, 3500, 50);
    insert into day_products(day_id, product_id, price, stock_initial) values (v_day, v_yassa, 2500, 5);
    insert into day_products(day_id, product_id, price, stock_initial) values (v_day, v_cheap, 1000, 50);
    insert into day_products(day_id, product_id, price, stock_initial) values (v_day, v_off, 3000, 50);
    insert into day_products(day_id, product_id, price, stock_initial, is_active) values (v_day, v_late, 3000, 50, v_d <> v_today);
  end loop;
  -- jour fermé : le 3e jour ouvré à venir
  update days set is_open = false where date = w[3] and week_id = v_week;
  -- produit « tardif » aujourd'hui : actif mais heure limite 00:00 (donc dépassée)
  update day_products dp set is_active = true, close_time = '00:00:00'
  from days d where d.id = dp.day_id and d.date = v_today and dp.product_id = v_late;

  insert into qa.fx select 'thieb_'||k, dp.id, d.date from day_products dp join days d on d.id = dp.day_id,
    (values ('today', v_today), ('hier', v_today - 1), ('w1', w[1]), ('w2', w[2]), ('w3', w[3]), ('w4', w[4]),
            ('w5', w[5]), ('w6', w[6]), ('w7', w[7]), ('w8', w[8]), ('sat', v_sat), ('sat2', v_sat + 7)) x(k, dd)
    where dp.product_id = v_thieb and d.date = x.dd;
  insert into qa.fx select 'yassa_'||k, dp.id, d.date from day_products dp join days d on d.id = dp.day_id,
    (values ('today', v_today), ('w1', w[1]), ('w2', w[2]), ('w4', w[4]), ('w5', w[5]), ('w6', w[6]), ('w7', w[7])) x(k, dd)
    where dp.product_id = v_yassa and d.date = x.dd;
  insert into qa.fx select 'cheap_'||k, dp.id, d.date from day_products dp join days d on d.id = dp.day_id,
    (values ('today', v_today), ('w1', w[1])) x(k, dd) where dp.product_id = v_cheap and d.date = x.dd;
  insert into qa.fx select 'off_today', dp.id, v_today from day_products dp join days d on d.id = dp.day_id where dp.product_id = v_off and d.date = v_today;
  insert into qa.fx select 'late_today', dp.id, v_today from day_products dp join days d on d.id = dp.day_id where dp.product_id = v_late and d.date = v_today;
  insert into qa.fx select 'late_w1', dp.id, w[1] from day_products dp join days d on d.id = dp.day_id where dp.product_id = v_late and d.date = w[1];

  -- menu non publié (brouillon)
  insert into days(week_id, date) values (v_draft, v_today + 41) returning id into v_day;
  insert into day_products(day_id, product_id, price, stock_initial) values (v_day, v_thieb, 3500, 10);
  insert into qa.fx select 'draft', id, v_today + 41 from day_products where day_id = v_day;

  -- formules d'abonnement
  insert into subscription_plans(name, meals_count, price) values ('5 repas', 5, 15000) returning id into v_day;
  insert into qa.fx values ('plan5', v_day, null);
  insert into subscription_plans(name, meals_count, price) values ('2 repas', 2, 6000) returning id into v_day;
  insert into qa.fx values ('plan2', v_day, null);
  insert into subscription_plans(name, meals_count, price, active) values ('Ancienne', 5, 10000, false) returning id into v_day;
  insert into qa.fx values ('plan_off', v_day, null);
end $$;

\o /dev/null
-- ═════════════ COMMANDES ═════════════
do $$
declare r jsonb; o record; v_res0 int; v_today date := (now() at time zone 'UTC')::date; v_ref text;
begin
  -- C1 commande immédiate (plat du jour)
  v_res0 := qa.reserved('thieb_today');
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_today', 2)));
  select * into o from orders where id = (r->>'order_id')::uuid;
  perform qa.t('Commande', 'C1 Commande du jour : type « immédiate », total 7 000 F, rien en acompte',
    o.order_type = 'immediate' and o.total = 7000 and o.deposit_required = 0, format('type=%s total=%s acompte=%s', o.order_type, o.total, o.deposit_required));
  perform qa.t('Commande', 'C1 Statut de paiement « en attente de paiement », moyen PayDunya',
    o.payment_status = 'en_attente_paiement' and o.payment_method = 'paydunya', o.payment_status || ' / ' || o.payment_method);
  perform qa.t('Commande', 'C1 Référence au format CMD-AAAAMMJJ-001',
    o.reference = 'CMD-' || to_char(now() at time zone 'UTC', 'YYYYMMDD') || '-001', o.reference);
  perform qa.t('Commande', 'C1 Stock réservé (+2 portions)', qa.reserved('thieb_today') = v_res0 + 2, qa.reserved('thieb_today')::text);
  perform qa.t('Commande', 'C1 Lignes de commande enregistrées avec prix et montant',
    (select count(*) = 1 and sum(amount) = 7000 and min(unit_price) = 3500 from order_items where order_id = o.id), null);

  -- C2 référence suivante
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('cheap_today', 1)));
  perform qa.t('Commande', 'C2 Deuxième commande du jour : référence -002', r->>'reference' like '%-002', r->>'reference');

  -- C3 précommande 1 plat à 3 500 F → acompte 1 500 F
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1', 1)));
  perform qa.t('Commande', 'C3 Précommande 1 plat (3 500 F) : acompte 1 500 F',
    r->>'order_type' = 'precommande' and (r->>'deposit_required')::int = 1500 and (r->>'total')::int = 3500, r::text);

  -- C4 précommande 2 plats → acompte 3 000 F
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1', 1), qa.dp('yassa_w2', 1)));
  perform qa.t('Commande', 'C4 Précommande 2 plats (2 jours) : acompte 2 × 1 500 = 3 000 F',
    (r->>'deposit_required')::int = 3000 and (r->>'total')::int = 6000, r::text);

  -- C5 panier mixte : plat du jour 2 500 + plat futur 3 500 + jus 1 000 → 2 500 + 1 500 + 1 000 = 5 000
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('yassa_today', 1), qa.dp('thieb_w2', 1), qa.jv('jus250', 1)));
  perform qa.t('Commande', 'C5 Panier mixte (jour + futur + jus) : à payer maintenant 5 000 F sur 7 000 F',
    r->>'order_type' = 'precommande' and (r->>'deposit_required')::int = 5000 and (r->>'total')::int = 7000, r::text);

  -- C6 plat futur moins cher que 1 500 F → acompte = prix du plat
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('cheap_w1', 1)));
  perform qa.t('Commande', 'C6 Précommande d''un plat à 1 000 F : acompte 1 000 F (pas plus que le prix)',
    (r->>'deposit_required')::int = 1000, r::text);

  -- C7 précommande + jus : le jus suit le 1er jour (futur) → pas payé maintenant
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1', 1), qa.jv('jus250', 2)));
  perform qa.t('Commande', 'C7 Précommande + 2 jus : jus livrés avec le plat, acompte 1 500 F seulement',
    (r->>'deposit_required')::int = 1500 and (r->>'total')::int = 5500, r::text);

  -- C8 jus seuls → commande du jour, total payé
  r := place_order(qa.cust(), jsonb_build_array(qa.jv('jus250', 1)));
  perform qa.t('Commande', 'C8 Jus seuls : commande immédiate, 1 000 F à payer',
    r->>'order_type' = 'immediate' and (r->>'total')::int = 1000, r::text);

  -- C9 paiement à la livraison : plus proposé (tout se paie en ligne)
  begin
    r := place_order(qa.cust(p_extra => '{"payment_method":"livraison"}'), jsonb_build_array(qa.dp('thieb_today', 1)));
    v_ref := null;
  exception when others then v_ref := sqlerrm; end;
  perform qa.t('Commande', 'C9 Paiement à la livraison refusé : la commande se paie en ligne',
    v_ref ilike '%paie en ligne%', coalesce(v_ref, 'ACCEPTÉ'));

  -- C10 champs facultatifs enregistrés, espaces retirés
  r := place_order(qa.cust('  77 000 00 00 ', '{"address_extra":"  Villa 12 ","landmark":"","instructions":"Sonner"}'), jsonb_build_array(qa.dp('thieb_w1')));
  select * into o from orders where id = (r->>'order_id')::uuid;
  perform qa.t('Commande', 'C10 Complément d''adresse et instructions enregistrés, champ vide ignoré',
    o.address_extra = 'Villa 12' and o.landmark is null and o.instructions = 'Sonner', format('%s | %s | %s', o.address_extra, o.landmark, o.instructions));
end $$;

-- Refus attendus
select qa.err('Commande', 'C11 Panier vide refusé', $$select place_order(qa.cust(), '[]')$$, 'panier est vide');
select qa.err('Commande', 'C12 Prénom manquant refusé', $$select place_order(qa.cust() - 'first_name', jsonb_build_array(qa.dp('thieb_w1')))$$, 'incomplètes');
select qa.err('Commande', 'C12 Nom manquant refusé', $$select place_order(qa.cust() || '{"last_name":" "}', jsonb_build_array(qa.dp('thieb_w1')))$$, 'incomplètes');
select qa.err('Commande', 'C12 Téléphone manquant refusé', $$select place_order(qa.cust() - 'phone', jsonb_build_array(qa.dp('thieb_w1')))$$, 'incomplètes');
select qa.err('Commande', 'C12 Adresse manquante refusée', $$select place_order(qa.cust() - 'address', jsonb_build_array(qa.dp('thieb_w1')))$$, 'incomplètes');
select qa.err('Commande', 'C13 Quantité 0 refusée', $$select place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1', 0)))$$, 'Quantité invalide');
select qa.err('Commande', 'C13 Quantité 201 refusée (max 200)', $$select place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1', 201)))$$, 'Quantité invalide');
select qa.err('Commande', 'C13 Quantité négative refusée', $$select place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1', -3)))$$, 'Quantité invalide');
select qa.err('Commande', 'C14 Produit inconnu refusé', $$select place_order(qa.cust(), jsonb_build_array(jsonb_build_object('day_product_id', gen_random_uuid(), 'quantity', 1)))$$, 'introuvable');
select qa.err('Commande', 'C14 Ligne sans produit refusée', $$select place_order(qa.cust(), '[{"quantity":1}]')$$, 'introuvable');
select qa.err('Commande', 'C15 Plat retiré du catalogue refusé', $$select place_order(qa.cust(), jsonb_build_array(qa.dp('off_today')))$$, 'plus disponible');
select qa.err('Commande', 'C16 Jour fermé refusé', $$select place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w3')))$$, 'fermées');
select qa.err('Commande', 'C17 Heure limite du jour dépassée refusée', $$select place_order(qa.cust(), jsonb_build_array(qa.dp('late_today')))$$, 'heure limite');
select qa.err('Commande', 'C17 Jour passé (hier) refusé', $$select place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_hier')))$$, 'heure limite');
select qa.err('Commande', 'C18 Menu non publié (brouillon) refusé', $$select place_order(qa.cust(), jsonb_build_array(qa.dp('draft')))$$, 'pas disponible');
select qa.err('Commande', 'C19 Stock insuffisant refusé (5 portions de Yassa)', $$select place_order(qa.cust(), jsonb_build_array(qa.dp('yassa_w4', 6)))$$, 'il ne reste que 5');
select qa.err('Commande', 'C19 Stock de jus insuffisant refusé', $$select place_order(qa.cust(), jsonb_build_array(qa.jv('jus15', 3)))$$, 'il ne reste que 2');
select qa.err('Commande', 'C20 Paiement à la livraison refusé pour une précommande', $$select place_order(qa.cust(p_extra => '{"payment_method":"livraison"}'), jsonb_build_array(qa.dp('thieb_w1')))$$, 'paie en ligne');

do $$ begin
  update product_variants set is_active = false where id = qa.id('jus15');
  perform qa.err('Commande', 'C21 Format de jus désactivé refusé', $q$select place_order(qa.cust(), jsonb_build_array(qa.jv('jus15', 1)))$q$, 'plus disponible');
  update product_variants set is_active = true where id = qa.id('jus15');
end $$;

-- C22 même plat en 2 lignes : le stock doit être contrôlé sur le total
do $$ declare v_before int; v_msg text; begin
  v_before := qa.reserved('yassa_w5');
  begin
    perform place_order(qa.cust(), jsonb_build_array(qa.dp('yassa_w5', 3), qa.dp('yassa_w5', 3)));
  exception when others then v_msg := sqlerrm; end;
  perform qa.t('Commande', 'C22 Même plat envoyé sur 2 lignes (3 + 3 alors qu''il en reste 5) : refusé',
    v_msg is not null, coalesce('erreur : ' || v_msg, format('ACCEPTÉ : %s portions réservées pour un stock de 5', qa.reserved('yassa_w5'))));
end $$;
do $$ declare v_msg text; begin
  begin
    perform place_order(qa.cust(), jsonb_build_array(qa.jv('jus15', 2), qa.jv('jus15', 1)));
  exception when others then v_msg := sqlerrm; end;
  perform qa.t('Commande', 'C22 Même jus sur 2 lignes (2 + 1, stock 2) : refusé avec un message clair',
    v_msg ilike '%il ne reste que%', coalesce('message : ' || v_msg, 'ACCEPTÉ'));
end $$;

-- C23 annulation : stock rendu ; « désannulation » : stock repris
do $$ declare r jsonb; v0 int; j0 int; begin
  v0 := qa.reserved('thieb_w6'); select stock into j0 from product_variants where id = qa.id('jus250');
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w6', 4), qa.jv('jus250', 2)));
  update orders set status = 'annulee' where id = (r->>'order_id')::uuid;
  perform qa.t('Commande', 'C23 Commande annulée : portions et jus remis en stock',
    qa.reserved('thieb_w6') = v0 and (select stock from product_variants where id = qa.id('jus250')) = j0, null);
  update orders set status = 'nouvelle' where id = (r->>'order_id')::uuid;
  perform qa.t('Commande', 'C23 Annulation annulée : stock repris',
    qa.reserved('thieb_w6') = v0 + 4 and (select stock from product_variants where id = qa.id('jus250')) = j0 - 2, null);
  update orders set status = 'livree' where id = (r->>'order_id')::uuid;
  perform qa.t('Commande', 'C23 Passage à « livrée » : stock inchangé', qa.reserved('thieb_w6') = v0 + 4, null);
end $$;

-- C24 droits : un visiteur (anon) passe commande mais ne peut ni lire ni modifier les commandes
do $$ declare r jsonb; n int; v_msg text; begin
  set local role anon;
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1')));
  perform qa.t('Sécurité', 'S1 Un visiteur peut passer commande', r ? 'reference', r->>'reference');
  select count(*) into n from orders;
  perform qa.t('Sécurité', 'S2 Un visiteur ne voit aucune commande', n = 0, n || ' commande(s) visibles');
  update orders set payment_status = 'paye' where id = (r->>'order_id')::uuid;
  get diagnostics n = row_count;
  perform qa.t('Sécurité', 'S3 Un visiteur ne peut pas marquer sa commande « payée »', n = 0, n || ' ligne(s) modifiée(s)');
  select count(*) into n from subscriptions;
  perform qa.t('Sécurité', 'S4 Un visiteur ne voit aucun abonnement (ni codes)', n = 0, n || ' visible(s)');
  begin perform subscription_by_pin('771112233', '0000'); v_msg := null; exception when others then v_msg := sqlerrm; end;
  perform qa.t('Sécurité', 'S5 Un visiteur ne peut pas appeler directement la vérification de code', v_msg ilike '%permission%', v_msg);
  begin perform lookup_subscriptions('771112233'); v_msg := null; exception when others then v_msg := sqlerrm; end;
  perform qa.t('Sécurité', 'S6 Suivi d''abonnement sans code interdit aux visiteurs', v_msg ilike '%permission%', v_msg);
  reset role;
end $$;

-- ═════════════ ABONNEMENTS ═════════════
do $$
declare r jsonb; s record; v_today date := (now() at time zone 'UTC')::date; v_dates date[];
begin
  -- A1 souscription, paiement au téléphone, en une fois
  r := create_subscription(qa.id('plan5'), qa.d('thieb_w1'), '{"name":"Moussa Ndiaye","phone":"77 555 44 33","address":"Point E","payment_choice":"total","payment_mode":"telephone"}');
  select * into s from subscriptions where id = (r->>'id')::uuid;
  insert into qa.fx values ('subA', s.id, null);
  perform qa.t('Abonnement', 'A1 Souscription : statut « en attente », non payé, code à 4 chiffres',
    s.status = 'en_attente' and s.payment_status = 'non_paye' and s.pin ~ '^\d{4}$' and r->>'pin' = s.pin, format('%s / %s / pin=%s', s.status, s.payment_status, s.pin));
  perform qa.t('Abonnement', 'A1 Téléphone enregistré en chiffres seulement', s.phone = '775554433', s.phone);
  select array_agg(x::date order by x) into v_dates from jsonb_array_elements_text(r->'dates') x;
  perform qa.t('Abonnement', 'A1 5 repas planifiés en jours ouvrés, en sautant le jour fermé',
    array_length(v_dates,1) = 5 and not (qa.d('thieb_w3') = any(v_dates)) and (select bool_and(extract(isodow from x) <= 5) from unnest(v_dates) x),
    array_to_string(v_dates, ', '));
  perform qa.t('Abonnement', 'A1 Montant dû = prix total (15 000 F)', (r->>'amount_due')::int = 15000, r->>'amount_due');
end $$;

select qa.err('Abonnement', 'A2 Nom trop court refusé', $$select create_subscription(qa.id('plan5'), qa.d('thieb_w1'), '{"name":"M","phone":"771234567"}')$$, 'nom');
select qa.err('Abonnement', 'A2 Téléphone invalide refusé', $$select create_subscription(qa.id('plan5'), qa.d('thieb_w1'), '{"name":"Moussa","phone":"12345"}')$$, 'téléphone invalide');
select qa.err('Abonnement', 'A2 Début aujourd''hui refusé (à partir de demain)', $$select create_subscription(qa.id('plan5'), (now() at time zone 'UTC')::date, '{"name":"Moussa","phone":"771234567"}')$$, 'partir de demain');
select qa.err('Abonnement', 'A2 Début dans plus de 60 jours refusé', $$select create_subscription(qa.id('plan5'), (now() at time zone 'UTC')::date + 61, '{"name":"Moussa","phone":"771234567"}')$$, 'trop lointaine');
select qa.err('Abonnement', 'A2 Formule désactivée refusée', $$select create_subscription(qa.id('plan_off'), qa.d('thieb_w1'), '{"name":"Moussa","phone":"771234567"}')$$, 'plus disponible');
select qa.err('Abonnement', 'A2 Mode de paiement inconnu refusé', $$select create_subscription(qa.id('plan5'), qa.d('thieb_w1'), '{"name":"Moussa","phone":"771234567","payment_mode":"cash"}')$$, 'invalide');

do $$
declare r jsonb; s record; v_pin text; o record; v_rem int;
begin
  select * into s from subscriptions where id = qa.id('subA'); v_pin := s.pin;

  -- A3 pas encore confirmé
  r := check_subscription('77 555 44 33', v_pin, array[qa.d('thieb_w1')]);
  perform qa.t('Abonnement', 'A3 Abonnement non confirmé : le repas n''est pas pris en charge (message clair)',
    (r->>'ok')::boolean and not (r->'days'->0->>'covered')::boolean and r->'days'->0->>'reason' ilike '%pas encore confirmé%', r::text);
  r := place_order(qa.cust('775554433', jsonb_build_object('subscription_pin', v_pin)), jsonb_build_array(qa.dp('thieb_w1')));
  perform qa.t('Abonnement', 'A3 Commande pendant l''attente : payée normalement (acompte 1 500 F)',
    r->'subscription' = 'null'::jsonb and (r->>'deposit_required')::int = 1500, r::text);
  update orders set status = 'annulee' where id = (r->>'order_id')::uuid;

  -- A4 le gérant confirme et encaisse le total
  update subscriptions set status = 'active' where id = s.id;
  insert into subscription_payments(subscription_id, amount, method, status) values (s.id, 15000, 'manuel', 'paye');
  select * into s from subscriptions where id = s.id;
  perform qa.t('Abonnement', 'A4 Encaissement manuel de 15 000 F : abonnement « payé »', s.amount_paid = 15000 and s.payment_status = 'paye', s.payment_status || ' ' || s.amount_paid);

  -- A5 vérification au panier
  r := check_subscription('775554433', v_pin, array[qa.d('thieb_w1'), qa.d('thieb_sat2'), qa.d('thieb_today')]);
  perform qa.t('Abonnement', 'A5 Panier : jour ouvré couvert, samedi (après le début) refusé, aujourd''hui (avant le début) refusé',
    (r->'days' @> jsonb_build_array(jsonb_build_object('date', qa.d('thieb_w1'), 'covered', true)))
    and (select bool_or(x->>'reason' ilike '%lundi au vendredi%') from jsonb_array_elements(r->'days') x)
    and (select bool_or(x->>'reason' ilike '%commence le%') from jsonb_array_elements(r->'days') x),
    r::text);
  perform qa.t('Abonnement', 'A5 Repas restants annoncés : 5 puis 4 après ce panier', (r->>'remaining')::int = 5 and (r->>'remaining_after')::int = 4, r->>'remaining' || ' → ' || (r->>'remaining_after'));

  -- A6 commande couverte entièrement : rien à payer
  r := place_order(qa.cust('775554433', jsonb_build_object('subscription_pin', v_pin)), jsonb_build_array(qa.dp('thieb_w1')));
  select * into o from orders where id = (r->>'order_id')::uuid;
  insert into qa.fx values ('ordA6', o.id, null);
  perform qa.t('Abonnement', 'A6 Plat couvert : total 0 F, acompte 0, statut « abonnement »',
    o.total = 0 and o.deposit_required = 0 and o.payment_status = 'abonnement' and o.subscription_discount = 3500, format('total=%s acompte=%s statut=%s remise=%s', o.total, o.deposit_required, o.payment_status, o.subscription_discount));
  perform qa.t('Abonnement', 'A6 Il reste 4 repas', (r->'subscription'->>'remaining')::int = 4, r->'subscription'->>'remaining');

  -- A7 même jour : déjà utilisé
  r := place_order(qa.cust('775554433', jsonb_build_object('subscription_pin', v_pin)), jsonb_build_array(qa.dp('yassa_w1')));
  perform qa.t('Abonnement', 'A7 2ᵉ commande le même jour : payée normalement (repas du jour déjà utilisé)',
    r->'subscription' = 'null'::jsonb and (r->>'total')::int = 2500, r::text);
  update orders set status = 'annulee' where id = (r->>'order_id')::uuid;

  -- A8 deux plats le même jour : le moins cher est couvert
  r := place_order(qa.cust('775554433', jsonb_build_object('subscription_pin', v_pin)), jsonb_build_array(qa.dp('thieb_w2'), qa.dp('yassa_w2')));
  select * into o from orders where id = (r->>'order_id')::uuid;
  perform qa.t('Abonnement', 'A8 Deux plats le même jour : le moins cher (2 500) offert, l''autre (3 500) à payer, acompte 1 500',
    o.subscription_discount = 2500 and o.total = 3500 and o.deposit_required = 1500, format('remise=%s total=%s acompte=%s', o.subscription_discount, o.total, o.deposit_required));

  -- A9 plusieurs jours + jus
  r := place_order(qa.cust('775554433', jsonb_build_object('subscription_pin', v_pin)), jsonb_build_array(qa.dp('thieb_w4'), qa.dp('thieb_w5'), qa.jv('jus250', 1)));
  select * into o from orders where id = (r->>'order_id')::uuid;
  perform qa.t('Abonnement', 'A9 2 jours couverts + 1 jus : seul le jus reste dû (1 000 F, payé à la livraison du 1er jour)',
    o.subscription_discount = 7000 and o.total = 1000 and jsonb_array_length(r->'subscription'->'covered_days') = 2, format('remise=%s total=%s acompte=%s', o.subscription_discount, o.total, o.deposit_required));
  perform qa.t('Abonnement', 'A9 Il reste 1 repas', subscription_remaining(qa.id('subA')) = 1, subscription_remaining(qa.id('subA'))::text);
  insert into qa.fx values ('ordA9', o.id, null);

  -- A10 annulation : repas rendus
  update orders set status = 'annulee' where id = o.id;
  perform qa.t('Abonnement', 'A10 Commande annulée : les 2 repas reviennent au crédit (3 restants)', subscription_remaining(qa.id('subA')) = 3, subscription_remaining(qa.id('subA'))::text);

  -- A11 livraison : repas « pris »
  update orders set status = 'livree' where id = qa.id('ordA6');
  perform qa.t('Abonnement', 'A11 Commande livrée : le repas passe à « pris »',
    (select status from subscription_meals where order_id = qa.id('ordA6')) = 'pris', (select status from subscription_meals where order_id = qa.id('ordA6')));

  -- A12 suivi avec code
  r := lookup_subscriptions('77 555 44 33', v_pin);
  perform qa.t('Abonnement', 'A12 Suivi (téléphone + code) : repas listés avec le nom du plat',
    (r->>'ok')::boolean and (r->'subscriptions'->0->>'remaining')::int = 3
    and (r->'subscriptions'->0->'meals') @> jsonb_build_array(jsonb_build_object('status','pris','dish','Thiéboudienne')), left(r::text, 300));
  perform qa.t('Sécurité', 'S7 Le suivi ne renvoie ni l''adresse ni le code', not (r::text ilike '%Point E%') and not (r->'subscriptions'->0 ? 'pin'), null);
end $$;

-- A13 code faux : 5 essais puis blocage ; nouveau code du gérant
do $$
declare r jsonb; s record; v_bad text; i int;
begin
  select * into s from subscriptions where id = qa.id('subA');
  v_bad := lpad(((s.pin::int + 1) % 10000)::text, 4, '0');
  r := check_subscription('775554433', v_bad, array[qa.d('thieb_w6')]);
  perform qa.t('Abonnement', 'A13 Code faux : « Code abonné incorrect »', not (r->>'ok')::boolean and r->>'error' ilike '%incorrect%', r->>'error');
  for i in 2..5 loop perform check_subscription('775554433', v_bad, array[qa.d('thieb_w6')]); end loop;
  r := check_subscription('775554433', s.pin, array[qa.d('thieb_w6')]);
  perform qa.t('Abonnement', 'A13 Après 5 codes faux : bloqué, même avec le bon code', r->>'error' ilike '%bloqué%', r->>'error');
  update subscriptions set pin = '4321', pin_failures = 0 where id = s.id;  -- bouton ↻ du gérant
  r := check_subscription('775554433', '4321', array[qa.d('thieb_w6')]);
  perform qa.t('Abonnement', 'A13 Nouveau code du gérant : l''abonné peut de nouveau l''utiliser', (r->>'ok')::boolean, r::text);
end $$;

-- A14 code faux envoyé directement à la commande : les essais sont-ils comptés ?
do $$
declare i int; v_fail int;
begin
  for i in 1..6 loop
    begin perform place_order(qa.cust('775554433', jsonb_build_object('subscription_pin', lpad(i::text, 4, '0'))), jsonb_build_array(qa.dp('thieb_w7')));
    exception when others then null; end;
  end loop;
  select pin_failures into v_fail from subscriptions where id = qa.id('subA');
  perform qa.t('Sécurité', 'S8 Codes faux envoyés directement à « passer commande » : comptés et bloqués après 5',
    v_fail >= 5, format('compteur d''essais faux après 6 tentatives : %s', v_fail));
  update subscriptions set pin_failures = 0 where id = qa.id('subA');
end $$;

-- A15 paiement en deux fois : dernier repas bloqué tant que le solde n'est pas réglé
do $$
declare r jsonb; v_id uuid; v_pin text; o record;
begin
  r := create_subscription(qa.id('plan2'), qa.d('thieb_w4'), '{"name":"Fatou Sall","phone":"781234567","payment_choice":"moitie","payment_mode":"telephone"}');
  v_id := (r->>'id')::uuid; v_pin := r->>'pin';
  perform qa.t('Abonnement', 'A15 Formule en deux fois : 1er versement = moitié (3 000 F)', (r->>'amount_due')::int = 3000, r->>'amount_due');
  update subscriptions set status = 'active' where id = v_id;
  insert into subscription_payments(subscription_id, amount, method, status) values (v_id, 3000, 'manuel', 'paye');
  perform qa.t('Abonnement', 'A15 Après le 1er versement : statut « acompte »', (select payment_status from subscriptions where id = v_id) = 'acompte', null);
  r := check_subscription('781234567', v_pin, array[qa.d('thieb_w4'), qa.d('thieb_w5')]);
  perform qa.t('Abonnement', 'A15 Panier de 2 jours : 1er repas couvert, dernier bloqué « après le règlement du solde (3000 FCFA) »',
    (r->'days'->0->>'covered')::boolean and not (r->'days'->1->>'covered')::boolean and r->'days'->1->>'reason' ilike '%solde%3000%', r::text);
  insert into subscription_payments(subscription_id, amount, method, status) values (v_id, 3000, 'manuel', 'paye');
  r := check_subscription('781234567', v_pin, array[qa.d('thieb_w4'), qa.d('thieb_w5')]);
  perform qa.t('Abonnement', 'A15 Solde réglé : les 2 repas sont couverts',
    (r->'days'->0->>'covered')::boolean and (r->'days'->1->>'covered')::boolean, r::text);
  perform place_order(qa.cust('781234567', jsonb_build_object('subscription_pin', v_pin)), jsonb_build_array(qa.dp('thieb_w4'), qa.dp('thieb_w5')));
  r := check_subscription('781234567', v_pin, array[qa.d('thieb_w6')]);
  perform qa.t('Abonnement', 'A15 Crédit épuisé : « Tous les repas de votre abonnement sont utilisés »', r->'days'->0->>'reason' ilike '%Tous les repas%', r::text);
end $$;

-- A16 paiement en ligne : l'abonnement se confirme tout seul
do $$
declare r jsonb; v_id uuid; s record;
begin
  r := create_subscription(qa.id('plan5'), qa.d('thieb_w2'), '{"name":"Ibrahima Fall","phone":"701112233","payment_choice":"total","payment_mode":"en_ligne"}');
  v_id := (r->>'id')::uuid;
  insert into subscription_payments(subscription_id, amount, method, status, paydunya_token) values (v_id, 15000, 'paydunya', 'en_attente', 'tok-test-1');
  perform qa.t('Abonnement', 'A16 Paiement en ligne en attente : abonnement toujours « en attente »', (select status from subscriptions where id = v_id) = 'en_attente', null);
  update subscription_payments set status = 'paye' where paydunya_token = 'tok-test-1';
  select * into s from subscriptions where id = v_id;
  perform qa.t('Abonnement', 'A16 Paiement en ligne confirmé : abonnement « actif » et « payé » automatiquement', s.status = 'active' and s.payment_status = 'paye' and s.amount_paid = 15000, s.status || ' / ' || s.payment_status);
  insert into subscription_payments(subscription_id, amount, method, status, paydunya_token) values (v_id, 15000, 'paydunya', 'echec', 'tok-test-2');
  perform qa.t('Abonnement', 'A16 Paiement en échec : ne compte pas dans le montant encaissé', (select amount_paid from subscriptions where id = v_id) = 15000, null);
end $$;

-- A17 abonnement annulé + deux abonnements sur le même numéro
do $$
declare r jsonb; v_old uuid; v_new uuid; v_pin text;
begin
  r := create_subscription(qa.id('plan2'), qa.d('thieb_w1'), '{"name":"Aminata Ba","phone":"763334455"}');
  v_old := (r->>'id')::uuid; v_pin := r->>'pin';
  update subscriptions set status = 'annulee' where id = v_old;
  r := check_subscription('763334455', v_pin, array[qa.d('thieb_w6')]);
  perform qa.t('Abonnement', 'A17 Abonnement annulé : « Aucun abonnement pour ce numéro »', r->>'error' ilike '%Aucun abonnement%', r::text);

  -- ancien abonnement épuisé + nouveau, même code
  r := create_subscription(qa.id('plan2'), qa.d('thieb_w1'), '{"name":"Aminata Ba","phone":"763334455"}');
  v_old := (r->>'id')::uuid;
  update subscriptions set status = 'active', pin = '1111', amount_paid = 6000, price = 6000 where id = v_old;
  insert into subscription_meals(subscription_id, meal_date) values (v_old, qa.d('thieb_w1')), (v_old, qa.d('thieb_w2'));
  r := create_subscription(qa.id('plan5'), qa.d('thieb_w4'), '{"name":"Aminata Ba","phone":"763334455"}');
  v_new := (r->>'id')::uuid;
  update subscriptions set status = 'active', pin = '1111' where id = v_new;
  insert into subscription_payments(subscription_id, amount, method, status) values (v_new, 15000, 'manuel', 'paye');
  r := place_order(qa.cust('763334455', '{"subscription_pin":"1111"}'), jsonb_build_array(qa.dp('thieb_w6')));
  perform qa.t('Abonnement', 'A17 Ancien abonnement épuisé + nouveau : le nouveau est utilisé',
    (select subscription_id from orders where id = (r->>'order_id')::uuid) = v_new, r::text);
end $$;

-- A18 abonné + commande du jour avec un jus : plat couvert, jus payé en ligne
do $$
declare r jsonb; o record;
begin
  update subscriptions set start_date = (now() at time zone 'UTC')::date where id = qa.id('subA');
  r := place_order(qa.cust('775554433', '{"subscription_pin":"4321"}'), jsonb_build_array(qa.dp('cheap_today'), qa.jv('jus250')));
  select * into o from orders where id = (r->>'order_id')::uuid;
  perform qa.t('Abonnement', 'A18 Commande du jour : plat couvert, jus 1 000 F payé en ligne',
    -- Le week-end, l'abonnement (lundi-vendredi) ne couvre pas le plat du jour : tout est à encaisser.
    o.total = case when extract(isodow from (now() at time zone 'UTC')) > 5 then 2000 else 1000 end
      and o.payment_status = 'en_attente_paiement', format('total=%s statut=%s', o.total, o.payment_status));
end $$;

-- A19 paiement en ligne d'un acompte d'abonnement « moitié » : confirmé tout seul ?
do $$
declare r jsonb; v_id uuid; s record;
begin
  r := create_subscription(qa.id('plan5'), qa.d('thieb_w2'), '{"name":"Cheikh Diallo","phone":"779998877","payment_choice":"moitie","payment_mode":"en_ligne"}');
  v_id := (r->>'id')::uuid;
  insert into subscription_payments(subscription_id, amount, method, status) values (v_id, 7500, 'paydunya', 'paye');
  select * into s from subscriptions where id = v_id;
  perform qa.t('Abonnement', 'A19 Moitié payée en ligne : abonnement actif, statut « acompte »', s.status = 'active' and s.payment_status = 'acompte', s.status || ' / ' || s.payment_status);
end $$;

-- A20 indicatif +221 à l'abonnement, numéro local au panier
do $$
declare r jsonb;
begin
  r := create_subscription(qa.id('plan5'), qa.d('thieb_w2'), '{"name":"Ndeye Fall","phone":"+221 77 888 99 00"}');
  update subscriptions set status = 'active', pin = '2468' where id = (r->>'id')::uuid;
  r := check_subscription('77 888 99 00', '2468', array[qa.d('thieb_w6')]);
  perform qa.t('Abonnement', 'A20 Abonné avec « +221 77 888 99 00 », panier avec « 77 888 99 00 » : reconnu',
    (r->>'ok')::boolean, r::text);
  r := check_subscription('00221 77 888 99 00', '2468', array[qa.d('thieb_w6')]);
  perform qa.t('Abonnement', 'A20 Même abonné avec « 00221 77 888 99 00 » : reconnu', (r->>'ok')::boolean, r::text);
end $$;

-- ═════════════ ZONES DE LIVRAISON ═════════════
do $$
declare r jsonb; o record; z1 uuid; z2 uuid; zoff uuid; v_dep int; v_pin text; v_sub uuid; n int; v_msg text;
begin
  insert into delivery_zones(name, fee) values ('Ngor', 1000) returning id into z1;
  insert into delivery_zones(name, fee) values ('Sacré-Cœur', 1500) returning id into z2;
  insert into delivery_zones(name, fee, active) values ('Ancienne zone', 500, false) returning id into zoff;

  -- Z1 commande du jour : frais affichés, total et paiement inchangés
  r := place_order(qa.cust(p_extra => jsonb_build_object('delivery_zone_id', z2)), jsonb_build_array(qa.dp('thieb_today')));
  select * into o from orders where id = (r->>'order_id')::uuid;
  perform qa.t('Livraison', 'Z1 Commande du jour à Sacré-Cœur : frais 1 500 F enregistrés, total plats inchangé (3 500 F)',
    o.delivery_fee = 1500 and o.delivery_zone = 'Sacré-Cœur' and o.total = 3500 and (r->>'delivery_fee')::int = 1500, format('frais=%s zone=%s total=%s', o.delivery_fee, o.delivery_zone, o.total));
  -- Z2 précommande sur 2 jours : 2 livraisons, acompte inchangé
  r := place_order(qa.cust(p_extra => jsonb_build_object('delivery_zone_id', z1)), jsonb_build_array(qa.dp('thieb_w1'), qa.dp('yassa_w2')));
  perform qa.t('Livraison', 'Z2 Précommande sur 2 jours à Ngor : 2 livraisons estimées = 2 000 F, acompte toujours 3 000 F',
    (r->>'delivery_fee')::int = 2000 and (r->>'delivery_days')::int = 2 and (r->>'deposit_required')::int = 3000, r::text);
  -- Z3 deux plats le même jour + jus : une seule livraison
  r := place_order(qa.cust(p_extra => jsonb_build_object('delivery_zone_id', z1)), jsonb_build_array(qa.dp('thieb_w1'), qa.dp('yassa_w1'), qa.jv('jus250')));
  perform qa.t('Livraison', 'Z3 Deux plats le même jour + un jus : une seule livraison (1 000 F)', (r->>'delivery_fee')::int = 1000, r::text);
  -- Z4 jus seuls : une livraison aujourd'hui
  r := place_order(qa.cust(p_extra => jsonb_build_object('delivery_zone_id', z1)), jsonb_build_array(qa.jv('jus250')));
  perform qa.t('Livraison', 'Z4 Jus seuls : une livraison (1 000 F)', (r->>'delivery_fee')::int = 1000, r::text);
  -- Z5 sans zone (ancien site) : aucune erreur, frais 0
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1')));
  perform qa.t('Livraison', 'Z5 Commande sans zone (compatibilité) : acceptée, frais 0', (r->>'delivery_fee')::int = 0 and r ? 'reference', r::text);
  -- Z6 refus
  perform qa.err('Livraison', 'Z6 Zone désactivée refusée', format($q$select place_order(qa.cust(p_extra => jsonb_build_object('delivery_zone_id', %L::uuid)), jsonb_build_array(qa.dp('thieb_w1')))$q$, zoff), 'plus desservie');
  perform qa.err('Livraison', 'Z6 Zone inconnue refusée', $q$select place_order(qa.cust(p_extra => '{"delivery_zone_id":"pas-un-id"}'), jsonb_build_array(qa.dp('thieb_w1')))$q$, 'inconnue');

  -- Z7 abonnés : livraison incluse ou non selon la formule
  update subscription_plans set delivery_included = true where id = qa.id('plan2');
  update subscription_plans set delivery_included = false where id = qa.id('plan5');
  r := create_subscription(qa.id('plan2'), qa.d('thieb_w1'), '{"name":"Livraison Incluse","phone":"770001122"}');
  v_sub := (r->>'id')::uuid; update subscriptions set status = 'active', pin = '5555' where id = v_sub;
  insert into subscription_payments(subscription_id, amount, method, status) values (v_sub, 6000, 'manuel', 'paye');
  r := place_order(qa.cust('770001122', jsonb_build_object('subscription_pin','5555','delivery_zone_id', z2)), jsonb_build_array(qa.dp('thieb_w1'), qa.dp('thieb_w8')));
  perform qa.t('Livraison', 'Z7 Formule « livraison incluse » : jours couverts sans frais (2 jours couverts → 0 F)', (r->>'delivery_fee')::int = 0, r::text);
  r := create_subscription(qa.id('plan5'), qa.d('thieb_w1'), '{"name":"Livraison Payante","phone":"770003344"}');
  v_sub := (r->>'id')::uuid; update subscriptions set status = 'active', pin = '6666' where id = v_sub;
  insert into subscription_payments(subscription_id, amount, method, status) values (v_sub, 15000, 'manuel', 'paye');
  r := place_order(qa.cust('770003344', jsonb_build_object('subscription_pin','6666','delivery_zone_id', z2)), jsonb_build_array(qa.dp('thieb_w2')));
  perform qa.t('Livraison', 'Z7 Formule sans livraison incluse : l''abonné paie les frais de sa zone (1 500 F), plat offert',
    (r->>'delivery_fee')::int = 1500 and (r->>'total')::int = 0, r::text);

  -- Z8 droits
  set local role anon;
  select count(*) into n from delivery_zones;
  perform qa.t('Sécurité', 'S9 Un visiteur voit les zones actives seulement (2 sur 3)', n = 2, n::text);
  begin insert into delivery_zones(name, fee) values ('Pirate', 0); v_msg := null; exception when others then v_msg := sqlerrm; end;
  perform qa.t('Sécurité', 'S10 Un visiteur ne peut pas créer de zone', v_msg is not null, coalesce(v_msg, 'ACCEPTÉ'));
  update delivery_zones set fee = 0; get diagnostics n = row_count;
  perform qa.t('Sécurité', 'S11 Un visiteur ne peut pas changer les frais', n = 0, n::text);
  reset role;
end $$;

-- Code faux à la commande : refus clair, aucune commande créée
do $$ declare r jsonb; n0 int; begin
  select count(*) into n0 from orders;
  r := place_order(qa.cust('775554433', '{"subscription_pin":"0000"}'), jsonb_build_array(qa.dp('thieb_w7')));
  perform qa.t('Abonnement', 'A21 Code faux au moment de commander : « Code abonné incorrect », aucune commande créée',
    r->>'ok' = 'false' and r->>'error' ilike '%incorrect%' and (select count(*) from orders) = n0, r::text);
  update subscriptions set pin_failures = 0 where phone = '775554433';
end $$;

-- Jus : type « jus » ou « détox »
do $$ declare v_id uuid; t text; v_msg text; begin
  select id into v_id from products where name = 'Bissap test';
  select juice_type into t from juice_catalog_view where product_id = v_id limit 1;
  perform qa.t('Jus', 'J1 Jus créé sans préciser : type « jus » par défaut, visible dans le catalogue', t = 'jus', coalesce(t, 'NULL'));
  update products set juice_type = 'detox' where id = v_id;
  set local role anon;
  select juice_type into t from juice_catalog_view where product_id = v_id limit 1;
  reset role;
  perform qa.t('Jus', 'J2 Jus passé en « détox » : un visiteur voit « detox » sur le site', t = 'detox', coalesce(t, 'NULL'));
  begin update products set juice_type = 'autre' where id = v_id; v_msg := null; exception when others then v_msg := sqlerrm; end;
  perform qa.t('Jus', 'J3 Type inconnu refusé (seulement jus ou détox)', v_msg is not null, coalesce(v_msg, 'ACCEPTÉ'));
  update products set juice_type = 'jus' where id = v_id;
end $$;

-- Jus commandés seuls : jour de livraison choisi par le client
do $$ declare r jsonb; v_price int; v_msg text; v_day date := (now() at time zone 'UTC')::date; begin
  update product_variants set stock = 50 where id = qa.id('jus250');
  select price into v_price from product_variants where id = qa.id('jus250');
  r := place_order(qa.cust(), jsonb_build_array(qa.jv('jus250', 2)));
  perform qa.t('Jus', 'J4 Jus seuls sans date : commande du jour, livrés aujourd''hui',
    r->>'order_type' = 'immediate' and (select day_date from order_items where order_id = (r->>'order_id')::uuid limit 1) = v_day, r::text);
  r := place_order(qa.cust('77 111 22 33', jsonb_build_object('juice_date', v_day + 3)), jsonb_build_array(qa.jv('jus250', 2)));
  perform qa.t('Jus', 'J5 Jus seuls pour dans 3 jours : précommande livrée ce jour-là, payée en entier (pas d''acompte partiel)',
    r->>'order_type' = 'precommande' and (r->>'deposit_required')::int = 2 * v_price
    and (select day_date from order_items where order_id = (r->>'order_id')::uuid limit 1) = v_day + 3, r::text);
  begin r := place_order(qa.cust('77 111 22 33', jsonb_build_object('juice_date', v_day + 8)), jsonb_build_array(qa.jv('jus250', 1))); v_msg := null;
  exception when others then v_msg := sqlerrm; end;
  perform qa.t('Jus', 'J6 Date au-delà de 7 jours ou passée refusée', v_msg ilike '%7 jours%', coalesce(v_msg, 'ACCEPTÉ'));
  begin r := place_order(qa.cust('77 111 22 33', jsonb_build_object('juice_date', v_day + 2, 'payment_method', 'livraison')), jsonb_build_array(qa.jv('jus250', 1))); v_msg := null;
  exception when others then v_msg := sqlerrm; end;
  perform qa.t('Jus', 'J7 Jus précommandés : pas de paiement à la livraison', v_msg ilike '%livraison%', coalesce(v_msg, 'ACCEPTÉ'));
  r := place_order(qa.cust('77 111 22 33', jsonb_build_object('juice_date', v_day + 5)), jsonb_build_array(qa.dp('thieb_w1', 1), qa.jv('jus250', 1)));
  perform qa.t('Jus', 'J8 Avec un plat : la date des jus est ignorée, ils suivent le jour du plat',
    (select day_date from order_items where order_id = (r->>'order_id')::uuid and category = 'jus') =
    (select day_date from order_items where order_id = (r->>'order_id')::uuid and category <> 'jus' limit 1), r::text);
end $$;

-- Abonnement « avec jus » (jus 250 ml offert avec chaque repas) et conditions figées à l'inscription
do $$ declare r jsonb; v_sub uuid; v_zone uuid; begin
  update product_variants set stock = 50 where id = qa.id('jus250');
  update subscription_plans set juice_price = 500, delivery_included = false where id = qa.id('plan5');
  r := create_subscription(qa.id('plan5'), qa.d('thieb_w1'), '{"name":"Abonné Jus","phone":"770009988","with_juice":true}');
  perform qa.t('Abonnement', 'O1 Option jus : 15 000 + 5 × 500 = 17 500 F, formule « 5 repas + jus »',
    (r->>'price')::int = 17500 and (r->>'amount_due')::int = 17500 and r->>'plan_name' = '5 repas + jus' and (r->>'juice_included')::boolean, r::text);
  v_sub := (r->>'id')::uuid; update subscriptions set status = 'active', pin = '7777' where id = v_sub;
  insert into subscription_payments(subscription_id, amount, method, status) values (v_sub, 17500, 'manuel', 'paye');
  r := place_order(qa.cust('770009988', '{"subscription_pin":"7777"}'), jsonb_build_array(qa.dp('thieb_w2'), qa.jv('jus250')));
  perform qa.t('Abonnement', 'O2 Abonné avec jus : repas + jus 250 ml offerts (total 0 F)',
    (r->>'total')::int = 0 and (r->'subscription'->>'discount')::int = 3500 + 1000, r::text);
  r := place_order(qa.cust('770009988', '{"subscription_pin":"7777"}'), jsonb_build_array(qa.dp('thieb_w4'), qa.jv('jus250', 2)));
  perform qa.t('Abonnement', 'O3 Deux jus avec un repas : un seul offert (1 000 F à payer)', (r->>'total')::int = 1000, r::text);

  r := create_subscription(qa.id('plan5'), qa.d('thieb_w1'), '{"name":"Sans Jus","phone":"770007766"}');
  perform qa.t('Abonnement', 'O4 Même formule sans l''option : 15 000 F', (r->>'price')::int = 15000 and not (r->>'juice_included')::boolean, r::text);
  v_sub := (r->>'id')::uuid; update subscriptions set status = 'active', pin = '8888' where id = v_sub;
  insert into subscription_payments(subscription_id, amount, method, status) values (v_sub, 15000, 'manuel', 'paye');
  r := place_order(qa.cust('770007766', '{"subscription_pin":"8888"}'), jsonb_build_array(qa.dp('thieb_w5'), qa.jv('jus250')));
  perform qa.t('Abonnement', 'O5 Abonné sans jus : repas offert, jus payé (1 000 F)', (r->>'total')::int = 1000, r::text);

  update subscription_plans set juice_price = 0 where id = qa.id('plan2');
  perform qa.err('Abonnement', 'O6 Option jus refusée sur une formule qui ne la propose pas',
    $q$select create_subscription(qa.id('plan2'), qa.d('thieb_w1'), '{"name":"Test","phone":"770001199","with_juice":true}')$q$, 'option jus');

  -- Livraison incluse au moment de l'inscription : conservée si la formule change ensuite
  select id into v_zone from delivery_zones where active and fee > 0 order by fee desc limit 1;
  update subscription_plans set delivery_included = true where id = qa.id('plan5');
  r := create_subscription(qa.id('plan5'), qa.d('thieb_w1'), '{"name":"Livraison Figée","phone":"770005544"}');
  v_sub := (r->>'id')::uuid; update subscriptions set status = 'active', pin = '9999' where id = v_sub;
  insert into subscription_payments(subscription_id, amount, method, status) values (v_sub, 15000, 'manuel', 'paye');
  update subscription_plans set delivery_included = false where id = qa.id('plan5');
  r := place_order(qa.cust('770005544', jsonb_build_object('subscription_pin', '9999', 'delivery_zone_id', v_zone)), jsonb_build_array(qa.dp('thieb_w6')));
  perform qa.t('Abonnement', 'O7 Formule passée en « livraison payante » : l''abonné déjà inscrit garde sa livraison offerte',
    (r->>'delivery_fee')::int = 0 and (r->>'total')::int = 0, r::text);
end $$;

-- Jour de service : dimanche (pas de service) → la commande pour lundi est une commande du jour
do $$ declare r jsonb; v_today date := (now() at time zone 'UTC')::date; v_w1 date := qa.d('thieb_w1'); begin
  update days set is_open = false where date >= v_today and date < v_w1;
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1')));
  perform qa.t('Commande', 'D1 Aucun service avant le prochain jour ouvert : commande du jour, payée en entier',
    r->>'order_type' = 'immediate' and (r->>'deposit_required')::int = 0, r::text);
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w2')));
  perform qa.t('Commande', 'D2 Le jour d''après reste une précommande (acompte 1 500 F)',
    r->>'order_type' = 'precommande' and (r->>'deposit_required')::int = 1500, r::text);
  update product_variants set stock = 50 where id = qa.id('jus250');
  r := place_order(qa.cust(), jsonb_build_array(qa.jv('jus250')));
  perform qa.t('Jus', 'D3 Jus seuls sans date un jour sans service : livrés au prochain jour ouvert',
    (select day_date from order_items where order_id = (r->>'order_id')::uuid limit 1) = v_w1 and r->>'order_type' = 'immediate', r::text);
  update days set is_open = true where date >= v_today and date < v_w1;
end $$;

-- Prix à 0 refusés (rien n'est gratuit)
do $$ declare v_msg text; begin
  begin update product_variants set price = 0 where id = qa.id('jus250'); v_msg := null; exception when others then v_msg := sqlerrm; end;
  perform qa.t('Jus', 'P1 Format de jus en vente à 0 F refusé', v_msg is not null, coalesce(v_msg, 'ACCEPTÉ'));
  begin update day_products set price = 0 where id = qa.id('thieb_w5'); v_msg := null; exception when others then v_msg := sqlerrm; end;
  perform qa.t('Commande', 'P2 Plat du menu en vente à 0 F refusé', v_msg is not null, coalesce(v_msg, 'ACCEPTÉ'));
end $$;

-- Prix d'un plat : 4 chiffres obligatoires
do $$ declare n int; begin
  perform qa.err('Commande', 'P3 Plat du menu à 20 F refusé',
    $q$update day_products set price = 20 where id = qa.id('thieb_w5')$q$, '4 chiffres');
  perform qa.err('Commande', 'P4 Plat du menu à 30 000 F refusé',
    $q$update day_products set price = 30000 where id = qa.id('thieb_w5')$q$, '4 chiffres');
  perform qa.err('Commande', 'P5 Plat du catalogue à 20 F refusé',
    $q$insert into products(name, category, base_price) values ('Faute de frappe', 'plat', 20)$q$, '4 chiffres');
  update day_products set price = 3500 where id = qa.id('thieb_w5');
  update product_variants set price = 500 where id = qa.id('jus250'); get diagnostics n = row_count;
  update product_variants set price = 1000 where id = qa.id('jus250');
  perform qa.t('Commande', 'P6 Prix correct accepté ; un jus à 500 F n''est pas concerné', n = 1, n::text);
end $$;

-- Heure limite (16 h par défaut) : plats et jus du jour fermés, précommandes ouvertes
do $$ declare r jsonb; v_today date := (now() at time zone 'UTC')::date; v_next date; t text; begin
  select column_default into t from information_schema.columns
  where table_schema = 'public' and table_name = 'days' and column_name = 'close_time';
  perform qa.t('Heure limite', 'H1 Nouvelle journée : fermeture à 16 h par défaut', t like '%16:00%', t);
  update product_variants set stock = 50 where id = qa.id('jus250');
  update days set is_open = true where date = v_today;
  update days set close_time = '00:00:00' where date = v_today;
  perform qa.err('Heure limite', 'H2 Heure passée : plat du jour refusé',
    $q$select place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_today')))$q$, 'heure limite');
  perform qa.err('Heure limite', 'H3 Heure passée : jus pour aujourd''hui refusé',
    format($q$select place_order(qa.cust('77 111 22 33', jsonb_build_object('juice_date', %L)), jsonb_build_array(qa.jv('jus250')))$q$, v_today), 'fermées depuis 00h00');
  select min(d.date) into v_next from days d join weeks w on w.id = d.week_id
  where w.status = 'published' and d.is_open and d.date > v_today;
  r := place_order(qa.cust(), jsonb_build_array(qa.jv('jus250', 2)));
  perform qa.t('Heure limite', 'H4 Heure passée, jus sans date : prochain jour ouvert, payés en entier',
    (select day_date from order_items where order_id = (r->>'order_id')::uuid limit 1) = v_next
    and r->>'order_type' = 'precommande' and (r->>'deposit_required')::int = (r->>'total')::int, r::text);
  r := place_order(qa.cust(), jsonb_build_array(qa.dp('thieb_w1')));
  perform qa.t('Heure limite', 'H5 Heure passée : précommande toujours possible, acompte 1 500 F',
    r->>'order_type' = 'precommande' and (r->>'deposit_required')::int = 1500, r::text);
  update days set close_time = '23:59:59' where date = v_today;
  r := place_order(qa.cust('77 111 22 33', jsonb_build_object('juice_date', v_today)), jsonb_build_array(qa.jv('jus250')));
  perform qa.t('Heure limite', 'H6 Avant l''heure : jus du jour acceptés', r->>'order_type' = 'immediate', r::text);
end $$;

-- Livraison en entreprise : logo choisi au lieu de l'adresse
do $$ declare r jsonb; o record; c1 uuid; coff uuid; v_zone uuid; n int; begin
  insert into delivery_companies(name, address, fee) values ('Société Test', 'Route de Test, Almadies', 500) returning id into c1;
  insert into delivery_companies(name, address, fee, active) values ('Société Masquée', 'Rue Masquée', 0, false) returning id into coff;
  select id into v_zone from delivery_zones where active and fee > 0 and fee <> 500 order by fee desc limit 1;
  r := place_order(qa.cust(p_extra => jsonb_build_object('delivery_company_id', c1, 'address', '')), jsonb_build_array(qa.dp('thieb_w1')));
  select * into o from orders where id = (r->>'order_id')::uuid;
  perform qa.t('Entreprise', 'E1 Aucune adresse à taper : celle de l''entreprise est enregistrée',
    o.address = 'Société Test — Route de Test, Almadies' and o.delivery_company = 'Société Test' and o.delivery_company_id = c1, o.address);
  perform qa.t('Entreprise', 'E2 Frais de l''entreprise (500 F) enregistrés, acompte inchangé (1 500 F)',
    o.delivery_fee = 500 and o.delivery_zone = 'Société Test' and (r->>'deposit_required')::int = 1500, r::text);
  r := place_order(qa.cust(p_extra => jsonb_build_object('delivery_company_id', c1, 'delivery_zone_id', v_zone, 'address', 'Ailleurs')),
    jsonb_build_array(qa.dp('thieb_w1'), qa.dp('yassa_w2')));
  select * into o from orders where id = (r->>'order_id')::uuid;
  perform qa.t('Entreprise', 'E3 Adresse et zone envoyées par le client ignorées ; 2 jours = 2 livraisons (1 000 F)',
    o.delivery_fee = 1000 and o.delivery_zone_id is null and o.address like 'Société Test — %', format('%s %s', o.delivery_fee, o.address));
  perform qa.err('Entreprise', 'E4 Entreprise masquée refusée',
    format($q$select place_order(qa.cust(p_extra => jsonb_build_object('delivery_company_id', %L)), jsonb_build_array(qa.dp('thieb_w1')))$q$, coff), 'ne livrons plus');
  perform qa.err('Entreprise', 'E5 Identifiant d''entreprise invalide refusé',
    $q$select place_order(qa.cust(p_extra => '{"delivery_company_id":"xyz"}'), jsonb_build_array(qa.dp('thieb_w1')))$q$, 'Entreprise inconnue');
  perform qa.err('Entreprise', 'E6 Sans entreprise, l''adresse reste obligatoire',
    $q$select place_order(qa.cust(p_extra => '{"address":""}'), jsonb_build_array(qa.dp('thieb_w1')))$q$, 'incompl');
  set local role anon;
  select count(*) into n from delivery_companies;
  reset role;
  perform qa.t('Entreprise', 'E7 Visiteur : ne voit que les entreprises actives', n = 1, n::text);
  perform qa.t('Entreprise', 'E8 Visiteur : ne peut rien modifier', not has_table_privilege('anon', 'public.delivery_companies', 'insert,update,delete'), '');
  delete from delivery_companies where id = c1;
  select * into o from orders where id = (r->>'order_id')::uuid;
  perform qa.t('Entreprise', 'E9 Entreprise supprimée : la commande garde son nom et son adresse',
    o.delivery_company = 'Société Test' and o.delivery_company_id is null and o.address like 'Société Test — %', o.address);
end $$;

-- Bictorys : versement d'abonnement payé en ligne
do $$ declare r jsonb; v_sub uuid; v_pay uuid; st text; ps text; v_msg text; begin
  r := create_subscription(qa.id('plan5'), qa.d('thieb_w4'), '{"name":"Awa Bictorys","phone":"771112299","payment":"en_ligne"}');
  v_sub := (r->>'id')::uuid;
  insert into subscription_payments(subscription_id, amount, method, status)
    values (v_sub, (select price from subscriptions where id = v_sub), 'bictorys', 'en_attente') returning id into v_pay;
  select status into st from subscriptions where id = v_sub;
  perform qa.t('Paiement', 'B1 Paiement Bictorys en attente : abonnement toujours « en attente »', st = 'en_attente', st);
  update subscription_payments set status = 'paye' where id = v_pay;
  select status, payment_status into st, ps from subscriptions where id = v_sub;
  perform qa.t('Paiement', 'B2 Paiement Bictorys confirmé : abonnement « actif » et « payé » automatiquement',
    st = 'active' and ps = 'paye', st || ' / ' || ps);
  begin insert into subscription_payments(subscription_id, amount, method, status) values (v_sub, 1, 'autre', 'paye'); v_msg := null;
  exception when others then v_msg := sqlerrm; end;
  perform qa.t('Paiement', 'B3 Moyen de paiement inconnu refusé (PayDunya, Bictorys ou manuel)', v_msg is not null, coalesce(v_msg, 'ACCEPTÉ'));
end $$;

\o
-- ───────────── Résultat ─────────────
\pset footer off
select area as "Domaine", case when ok then '✅' else '❌' end as " ", name as "Cas testé",
       case when ok then '' else detail end as "Détail si échec"
from qa.results order by n;
select count(*) filter (where ok) as "réussis", count(*) filter (where not ok) as "échoués", count(*) as total from qa.results;
