-- Криптовалютный баланс клиентов: остатки, неизменяемая история, переводы между клиентами и оплата по QR.
-- Остаток меняется только функциями ниже: даже сервер не может поправить его напрямую.

create table if not exists public.balances (
  user_id bigint not null references public.users(id),
  currency text not null check (currency in ('USDT','BTC','ETH','TON')),
  amount numeric(28,8) not null default 0 check (amount >= 0),
  updated_at timestamptz not null default now(),
  primary key (user_id, currency)
);

-- Счёт на оплату: сотрудник создаёт его в разделе «Касса», клиент сканирует QR и платит с баланса
create table if not exists public.invoices (
  code text primary key,
  amount_kzt numeric(14,2) not null check (amount_kzt > 0),
  title text not null default '',
  status text not null default 'new' check (status in ('new','paid','cancelled')),
  created_by bigint references public.admin_users(id),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  paid_by bigint references public.users(id),
  paid_currency text,
  paid_amount numeric(28,8),
  paid_at timestamptz
);
create index if not exists invoices_created_idx on public.invoices(created_at desc);

create table if not exists public.balance_ops (
  id bigint generated always as identity primary key,
  user_id bigint not null references public.users(id),
  currency text not null check (currency in ('USDT','BTC','ETH','TON')),
  delta numeric(28,8) not null check (delta <> 0),       -- плюс: начисление, минус: списание
  balance_after numeric(28,8) not null check (balance_after >= 0),
  kind text not null default 'admin' check (kind in ('admin','transfer_out','transfer_in','payment')),
  title text,                                            -- вторая сторона, видит клиент
  note text,                                             -- сообщение к переводу, видит клиент
  reason text,                                           -- причина начисления, видит только команда
  kzt numeric,                                           -- эквивалент в тенге для дневного лимита
  peer_id bigint references public.users(id),
  invoice_code text references public.invoices(code),
  admin_id bigint references public.admin_users(id),
  request_id uuid unique,                                -- защита от повторного начисления
  created_at timestamptz not null default now()
);
create index if not exists balance_ops_user_idx on public.balance_ops(user_id, id desc);

alter table public.balances enable row level security;
alter table public.balance_ops enable row level security;
alter table public.invoices enable row level security;
revoke all on public.balances, public.balance_ops, public.invoices from public, anon, authenticated, service_role;
grant select on public.balances, public.balance_ops to service_role;
grant select, insert, update on public.invoices to service_role;

-- Почта клиента: переводы по адресу работают только после подтверждения кодом
alter table public.users add column if not exists email text;
alter table public.users add column if not exists email_verified boolean not null default false;
create unique index if not exists users_email_verified_idx on public.users (lower(email)) where email_verified;
create table if not exists public.email_codes (
  user_id bigint primary key references public.users(id) on delete cascade,
  email text not null,
  code_hash text not null,
  attempts int not null default 0,
  created_at timestamptz not null default now()
);
alter table public.email_codes enable row level security;
revoke all on public.email_codes from public, anon, authenticated;
grant select, insert, update, delete on public.email_codes to service_role;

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

-- Сколько клиент уже отправил и оплатил за сутки, в тенге
create or replace function public.balance_spent_kzt(p_user bigint) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce(sum(kzt), 0) from balance_ops
   where user_id = p_user and kind in ('transfer_out','payment') and created_at > now() - interval '24 hours'
$$;
revoke all on function public.balance_spent_kzt(bigint) from public, anon, authenticated;
grant execute on function public.balance_spent_kzt(bigint) to service_role;

-- Перевод между клиентами: списание и зачисление проходят вместе или не проходят совсем
create or replace function public.balance_transfer(p_from bigint, p_to bigint, p_currency text, p_amount numeric, p_kzt numeric, p_limit numeric,
                                                   p_from_name text, p_to_name text, p_note text, p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  have numeric;
  spent numeric;
  got numeric;
  op public.balance_ops;
begin
  if p_amount <= 0 then return jsonb_build_object('error', 'amount'); end if;
  if p_from = p_to then return jsonb_build_object('error', 'self'); end if;
  -- операции одного отправителя идут по очереди, иначе параллельные запросы обошли бы лимит
  perform pg_advisory_xact_lock(p_from);

  select * into op from balance_ops where request_id = p_request;
  if found then
    if op.user_id <> p_from or op.kind <> 'transfer_out' or op.peer_id <> p_to or op.currency <> p_currency or op.delta <> -p_amount then
      return jsonb_build_object('error', 'request');
    end if;
    return jsonb_build_object('op', to_jsonb(op), 'replay', true);
  end if;
  if exists (select 1 from users where id = p_from and blocked) then return jsonb_build_object('error', 'user'); end if;
  if not exists (select 1 from users where id = p_to and not blocked) then return jsonb_build_object('error', 'user'); end if;

  spent := balance_spent_kzt(p_from);
  if spent + p_kzt > p_limit then return jsonb_build_object('error', 'limit', 'left', greatest(0, p_limit - spent)); end if;

  -- строки блокируются в порядке id, чтобы встречные переводы не ждали друг друга вечно
  insert into balances (user_id, currency) select u, p_currency from unnest(array[least(p_from, p_to), greatest(p_from, p_to)]) u on conflict do nothing;
  perform 1 from balances where user_id in (p_from, p_to) and currency = p_currency order by user_id for update;
  select amount into have from balances where user_id = p_from and currency = p_currency;
  if have < p_amount then return jsonb_build_object('error', 'insufficient', 'amount', have); end if;

  update balances set amount = amount - p_amount, updated_at = now() where user_id = p_from and currency = p_currency returning amount into have;
  update balances set amount = amount + p_amount, updated_at = now() where user_id = p_to and currency = p_currency returning amount into got;
  insert into balance_ops (user_id, currency, delta, balance_after, kind, title, note, kzt, peer_id, request_id)
  values (p_from, p_currency, -p_amount, have, 'transfer_out', p_to_name, p_note, p_kzt, p_to, p_request) returning * into op;
  insert into balance_ops (user_id, currency, delta, balance_after, kind, title, note, kzt, peer_id)
  values (p_to, p_currency, p_amount, got, 'transfer_in', p_from_name, p_note, p_kzt, p_from);
  return jsonb_build_object('op', to_jsonb(op), 'replay', false, 'peer_after', got);
end $$;
revoke all on function public.balance_transfer(bigint, bigint, text, numeric, numeric, numeric, text, text, text, uuid) from public, anon, authenticated;
grant execute on function public.balance_transfer(bigint, bigint, text, numeric, numeric, numeric, text, text, text, uuid) to service_role;

-- Оплата счёта с баланса: один счёт можно оплатить только один раз
create or replace function public.invoice_pay(p_code text, p_user bigint, p_currency text, p_amount numeric, p_limit numeric, p_request uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  inv public.invoices;
  have numeric;
  spent numeric;
  op public.balance_ops;
begin
  if p_amount <= 0 then return jsonb_build_object('error', 'amount'); end if;
  perform pg_advisory_xact_lock(p_user);
  select * into op from balance_ops where request_id = p_request;
  if found then
    if op.user_id <> p_user or op.kind <> 'payment' or op.invoice_code <> p_code then return jsonb_build_object('error', 'request'); end if;
    return jsonb_build_object('op', to_jsonb(op), 'replay', true);
  end if;
  if not exists (select 1 from users where id = p_user and not blocked) then return jsonb_build_object('error', 'user'); end if;

  select * into inv from invoices where code = p_code for update;
  if not found then return jsonb_build_object('error', 'invoice'); end if;
  if inv.status <> 'new' then return jsonb_build_object('error', inv.status); end if;
  if inv.expires_at < now() then return jsonb_build_object('error', 'expired'); end if;

  spent := balance_spent_kzt(p_user);
  if spent + inv.amount_kzt > p_limit then return jsonb_build_object('error', 'limit', 'left', greatest(0, p_limit - spent)); end if;

  select amount into have from balances where user_id = p_user and currency = p_currency for update;
  if have is null or have < p_amount then return jsonb_build_object('error', 'insufficient', 'amount', coalesce(have, 0)); end if;
  update balances set amount = amount - p_amount, updated_at = now() where user_id = p_user and currency = p_currency returning amount into have;
  insert into balance_ops (user_id, currency, delta, balance_after, kind, title, kzt, invoice_code, request_id)
  values (p_user, p_currency, -p_amount, have, 'payment', coalesce(nullif(inv.title, ''), 'Касса NEX'), inv.amount_kzt, p_code, p_request) returning * into op;
  update invoices set status = 'paid', paid_by = p_user, paid_currency = p_currency, paid_amount = p_amount, paid_at = now() where code = p_code;
  return jsonb_build_object('op', to_jsonb(op), 'replay', false);
end $$;
revoke all on function public.invoice_pay(text, bigint, text, numeric, numeric, uuid) from public, anon, authenticated;
grant execute on function public.invoice_pay(text, bigint, text, numeric, numeric, uuid) to service_role;
