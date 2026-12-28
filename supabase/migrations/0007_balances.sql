-- Криптовалютный баланс клиентов: остатки по каждой монете и неизменяемая история операций.
-- Остаток меняется только функцией balance_change: даже сервер не может поправить его напрямую.

create table if not exists public.balances (
  user_id bigint not null references public.users(id),
  currency text not null check (currency in ('USDT','BTC','ETH','TON')),
  amount numeric(28,8) not null default 0 check (amount >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, currency)
);

create table if not exists public.balance_ops (
  id bigint generated always as identity primary key,
  user_id bigint not null references public.users(id),
  currency text not null check (currency in ('USDT','BTC','ETH','TON')),
  delta numeric(28,8) not null check (delta <> 0),       -- плюс: начисление, минус: списание
  balance_after numeric(28,8) not null check (balance_after >= 0),
  reason text not null,                                  -- видит только команда
  admin_id bigint references public.admin_users(id),
  request_id uuid not null unique,                       -- защита от повторного начисления
  created_at timestamptz not null default now()
);
create index if not exists balance_ops_user_idx on public.balance_ops(user_id, id desc);

alter table public.balances enable row level security;
alter table public.balance_ops enable row level security;
revoke all on public.balances, public.balance_ops from public, anon, authenticated, service_role;
grant select on public.balances, public.balance_ops to service_role;

-- Историю нельзя менять задним числом
create or replace function public.balance_ops_readonly() returns trigger language plpgsql set search_path = public as $$
begin
  raise exception 'balance_ops is append-only';
end $$;
drop trigger if exists balance_ops_no_change on public.balance_ops;
create trigger balance_ops_no_change before update or delete on public.balance_ops
  for each row execute function public.balance_ops_readonly();

-- Начисление или списание одной транзакцией. Повтор с тем же request_id ничего не меняет.
create or replace function public.balance_change(p_user bigint, p_currency text, p_delta numeric, p_reason text, p_admin bigint, p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  cur_amount numeric;
  op public.balance_ops;
begin
  if not exists (select 1 from users where id = p_user) then
    return jsonb_build_object('error', 'user');
  end if;
  insert into balances (user_id, currency) values (p_user, p_currency) on conflict do nothing;
  -- блокировка строки: одновременные операции с одним балансом идут по очереди
  select amount into cur_amount from balances where user_id = p_user and currency = p_currency for update;

  select * into op from balance_ops where request_id = p_request;
  if found then
    if op.user_id <> p_user or op.currency <> p_currency or op.delta <> p_delta then
      return jsonb_build_object('error', 'request');
    end if;
    return jsonb_build_object('op', to_jsonb(op), 'replay', true);
  end if;

  if cur_amount + p_delta < 0 then
    return jsonb_build_object('error', 'insufficient', 'amount', cur_amount);
  end if;
  update balances set amount = amount + p_delta, updated_at = now()
   where user_id = p_user and currency = p_currency
   returning amount into cur_amount;
  insert into balance_ops (user_id, currency, delta, balance_after, reason, admin_id, request_id)
  values (p_user, p_currency, p_delta, cur_amount, p_reason, p_admin, p_request)
  returning * into op;
  return jsonb_build_object('op', to_jsonb(op), 'replay', false);
end $$;
revoke all on function public.balance_change(bigint, text, numeric, text, bigint, uuid) from public, anon, authenticated;
grant execute on function public.balance_change(bigint, text, numeric, text, bigint, uuid) to service_role;
