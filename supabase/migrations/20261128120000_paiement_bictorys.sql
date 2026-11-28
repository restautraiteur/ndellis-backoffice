-- Paiement en ligne des abonnements par Bictorys (Wave, Orange Money, carte), choisi par
-- client avec PAYMENT_PROVIDER. Les paiements PayDunya et manuels restent acceptés.
alter table public.subscription_payments
  drop constraint if exists subscription_payments_method_check;
alter table public.subscription_payments
  add constraint subscription_payments_method_check
  check (method in ('paydunya', 'bictorys', 'manuel'));

-- Un paiement en ligne réussi (PayDunya ou Bictorys) confirme l'abonnement, comme avant.
create or replace function public.sync_subscription_payment()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := coalesce(new.subscription_id, old.subscription_id);
  v_paid integer;
begin
  select coalesce(sum(amount), 0) into v_paid
  from public.subscription_payments where subscription_id = v_id and status = 'paye';
  update public.subscriptions s
  set amount_paid = v_paid,
      payment_status = case when v_paid >= s.price then 'paye' when v_paid > 0 then 'acompte' else 'non_paye' end,
      status = case
        when s.status = 'en_attente' and tg_op <> 'DELETE' and new.method in ('paydunya', 'bictorys')
          and new.status = 'paye'
          then 'active' else s.status end
  where s.id = v_id;
  return null;
end;
$$;

-- Fonction de déclencheur : pas d'appel direct depuis le site.
revoke execute on function public.sync_subscription_payment() from anon, authenticated;
