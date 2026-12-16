-- Better Than Nothing: contractors, their saved jobs, and quotes customers approve by link.
--
-- Security model (enforced here, not just in the app):
--   - Having an account is not enough. The project owner adds each contractor in the SQL editor.
--   - A contractor reads and changes only their own rows.
--   - Customers have no account. A link holds a random token; only its hash is stored, so a
--     leaked table can't be turned back into working links.
--   - Opening a link shows one quote. Approving it also needs a 6-digit code the contractor
--     gives the customer separately. Five wrong codes lock the quote.
--   - A sent quote is a frozen copy. Later edits to the job or rates never change it, and it
--     never contains costs, rates or profit.
--   - Quotes are only written by the functions below, never directly.

create table public.contractors (
  id             uuid primary key references auth.users (id) on delete cascade,
  business_name  text not null default '' check (char_length(business_name) <= 80),
  contact        text not null default '' check (char_length(contact) <= 80),
  license        text not null default '' check (char_length(license) <= 30),
  rates          jsonb not null default '{}' check (jsonb_typeof(rates) = 'object' and octet_length(rates::text) <= 4000),
  rates_are_mine boolean not null default false,
  created_at     timestamptz not null default now()
);

create table public.jobs (
  id               uuid primary key default gen_random_uuid(),
  contractor_id    uuid not null default auth.uid() references public.contractors (id) on delete cascade,
  customer_name    text not null default '' check (char_length(customer_name) <= 80),
  customer_address text not null default '' check (char_length(customer_address) <= 160),
  home_age         text not null default '' check (home_age in ('', 'after', 'before', 'unsure')),
  notes            text not null default '' check (char_length(notes) <= 600),
  rooms            jsonb not null default '[]'
                   check (case when jsonb_typeof(rooms) = 'array' then jsonb_array_length(rooms) <= 40 else false end
                          and octet_length(rooms::text) <= 20000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index jobs_contractor_idx on public.jobs (contractor_id, updated_at desc);

create table public.quotes (
  id               uuid primary key default gen_random_uuid(),
  job_id           uuid not null references public.jobs (id) on delete cascade,
  contractor_id    uuid not null references public.contractors (id) on delete cascade,
  business_name    text not null,
  contact          text not null,
  license          text not null,
  customer_name    text not null,
  customer_address text not null,
  notes            text not null,
  work             jsonb not null,
  total_cents      integer not null check (total_cents between 1 and 100000000),
  -- California: a home improvement deposit is at most 10% or $1,000, whichever is less.
  deposit_cents    integer not null check (deposit_cents between 0 and least(total_cents / 10, 100000)),
  sent_at          timestamptz not null default now(),
  good_until       date not null,
  token_hash       bytea not null unique,
  code_hash        bytea not null,
  wrong_codes      smallint not null default 0 check (wrong_codes between 0 and 5),
  cancelled_at     timestamptz,
  approved_at      timestamptz,
  approved_name    text check (char_length(approved_name) <= 80),
  check (cancelled_at is null or approved_at is null),
  check ((approved_at is null) = (approved_name is null))
);
-- At most one live quote per job, and an approved quote can't be replaced.
create unique index quotes_one_live_per_job on public.quotes (job_id) where cancelled_at is null;
create index quotes_contractor_idx on public.quotes (contractor_id);

create function public.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;
create trigger jobs_touch before update on public.jobs
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- Who can touch what

alter table public.contractors enable row level security;
alter table public.jobs        enable row level security;
alter table public.quotes      enable row level security;

revoke all on public.contractors, public.jobs, public.quotes from public, anon, authenticated;
grant select on public.contractors, public.jobs to authenticated;
grant update (business_name, contact, license, rates, rates_are_mine) on public.contractors to authenticated;
grant insert (customer_name, customer_address, home_age, notes, rooms),
      update (customer_name, customer_address, home_age, notes, rooms), delete on public.jobs to authenticated;
-- Everything except the two hashes.
grant select (id, job_id, contractor_id, business_name, contact, license, customer_name, customer_address, notes,
              work, total_cents, deposit_cents, sent_at, good_until, wrong_codes, cancelled_at, approved_at, approved_name)
  on public.quotes to authenticated;

create policy "read own" on public.contractors for select to authenticated using (id = (select auth.uid()));
create policy "change own" on public.contractors for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "read own" on public.jobs for select to authenticated using (contractor_id = (select auth.uid()));
create policy "add own" on public.jobs for insert to authenticated with check (contractor_id = (select auth.uid()));
create policy "change own" on public.jobs for update to authenticated
  using (contractor_id = (select auth.uid())) with check (contractor_id = (select auth.uid()));
-- An approved job is a record of what was agreed, so it can't be deleted from the app.
create policy "delete own unless approved" on public.jobs for delete to authenticated
  using (contractor_id = (select auth.uid())
         and not exists (select 1 from public.quotes q where q.job_id = jobs.id and q.approved_at is not null));

create policy "read own" on public.quotes for select to authenticated using (contractor_id = (select auth.uid()));

-- ---------------------------------------------------------------- The contractor's job list

create view public.job_list with (security_invoker = true) as
select j.id, j.customer_name, j.customer_address, j.updated_at, q.id as quote_id, q.total_cents, q.good_until,
       q.approved_at, q.approved_name,
       case
         when q.id is null then 'draft'
         when q.approved_at is not null then 'approved'
         when q.wrong_codes >= 5 then 'locked'
         when q.good_until < (now() at time zone 'America/Los_Angeles')::date then 'expired'
         else 'sent'
       end as status
from public.jobs j
left join public.quotes q on q.job_id = j.id and q.cancelled_at is null;
revoke all on public.job_list from public, anon, authenticated;
grant select on public.job_list to authenticated;

-- ---------------------------------------------------------------- Sending a quote

-- Freezes a copy of the job and returns the link token and code. They are shown once:
-- only hashes are kept. Sending again cancels the earlier link.
create function public.send_quote(p_job uuid, p_work jsonb, p_total_cents integer, p_deposit_cents integer, p_valid_days integer)
returns table (quote_id uuid, token text, code text)
language plpgsql security definer set search_path = '' as $$
declare
  v_job   public.jobs;
  v_maker public.contractors;
  v_id    uuid := gen_random_uuid();
  -- Two random UUIDs carry 244 random bits. The code comes from a third.
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_code  text := lpad(((('x' || left(replace(gen_random_uuid()::text, '-', ''), 12))::bit(48)::bigint) % 1000000)::text, 6, '0');
begin
  select * into v_job from public.jobs where id = p_job and contractor_id = auth.uid() for update;
  if not found then raise exception 'Job not found'; end if;
  select * into v_maker from public.contractors where id = auth.uid();

  if not v_maker.rates_are_mine then raise exception 'Enter your own rates before sending a quote'; end if;
  if btrim(v_maker.business_name) = '' then raise exception 'Add your business name before sending a quote'; end if;
  if btrim(v_job.customer_name) = '' then raise exception 'Add the customer''s name before sending a quote'; end if;
  if p_valid_days is null or p_valid_days not between 1 and 365 then
    raise exception 'A quote can be good for 1 to 365 days';
  end if;
  -- Each line must be exactly {title, work, size} text, so costs can't slip into what customers see.
  if p_work is null or jsonb_typeof(p_work) <> 'array' or octet_length(p_work::text) > 20000 then
    raise exception 'The work list is not valid';
  end if;
  if jsonb_array_length(p_work) not between 1 and 40 or exists (
    select 1 from jsonb_array_elements(p_work) line
    where jsonb_typeof(line) <> 'object'
       or jsonb_typeof(line -> 'title') is distinct from 'string'
       or jsonb_typeof(line -> 'work')  is distinct from 'string'
       or jsonb_typeof(line -> 'size')  is distinct from 'string'
       or line - array['title', 'work', 'size'] <> '{}'::jsonb
  ) then
    raise exception 'The work list is not valid';
  end if;
  if exists (select 1 from public.quotes q where q.job_id = p_job and q.approved_at is not null) then
    raise exception 'The customer already approved this quote';
  end if;

  update public.quotes q set cancelled_at = now() where q.job_id = p_job and q.cancelled_at is null;
  insert into public.quotes (id, job_id, contractor_id, business_name, contact, license, customer_name, customer_address,
                             notes, work, total_cents, deposit_cents, good_until, token_hash, code_hash)
  values (v_id, v_job.id, v_job.contractor_id, v_maker.business_name, v_maker.contact, v_maker.license,
          v_job.customer_name, v_job.customer_address, v_job.notes, p_work, p_total_cents, p_deposit_cents,
          (now() at time zone 'America/Los_Angeles')::date + p_valid_days,
          sha256(convert_to(v_token, 'UTF8')), sha256(convert_to(v_id::text || v_code, 'UTF8')));
  return query select v_id, v_token, v_code;
end $$;

create function public.cancel_quote(p_quote uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  -- The "not approved" test runs after any approval in progress finishes, so approval wins.
  update public.quotes set cancelled_at = now()
  where id = p_quote and contractor_id = auth.uid() and cancelled_at is null and approved_at is null;
  return found;
end $$;

-- ---------------------------------------------------------------- What a customer can do

-- The app calls this with POST and keeps the token after the # in the link, so the token
-- stays out of web addresses that servers log.
create function public.view_quote(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q public.quotes;
  v_status text;
begin
  select * into q from public.quotes where token_hash = sha256(convert_to(coalesce(left(p_token, 100), ''), 'UTF8'));
  if not found then return jsonb_build_object('status', 'not_found'); end if;
  v_status := case
    when q.approved_at is not null then 'approved'
    when q.cancelled_at is not null then 'cancelled'
    when q.good_until < (now() at time zone 'America/Los_Angeles')::date then 'expired'
    when q.wrong_codes >= 5 then 'locked'
    else 'open'
  end;
  -- A dead link says who to call and nothing else.
  if v_status in ('cancelled', 'expired') then
    return jsonb_build_object('status', v_status, 'business_name', q.business_name, 'contact', q.contact);
  end if;
  return jsonb_build_object(
    'status', v_status, 'business_name', q.business_name, 'contact', q.contact, 'license', q.license,
    'customer_name', q.customer_name, 'customer_address', q.customer_address, 'notes', q.notes, 'work', q.work,
    'total_cents', q.total_cents, 'deposit_cents', q.deposit_cents, 'sent_at', q.sent_at, 'good_until', q.good_until,
    'approved_at', q.approved_at, 'approved_name', q.approved_name);
end $$;

-- Returns a word instead of raising an error, because an error would undo the wrong-code count.
create function public.approve_quote(p_token text, p_code text, p_name text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  q public.quotes;
begin
  select * into q from public.quotes
  where token_hash = sha256(convert_to(coalesce(left(p_token, 100), ''), 'UTF8')) for update;
  if not found then return 'not_found'; end if;
  if q.approved_at is not null then return 'approved'; end if;
  if q.cancelled_at is not null then return 'cancelled'; end if;
  if q.good_until < (now() at time zone 'America/Los_Angeles')::date then return 'expired'; end if;
  if q.wrong_codes >= 5 then return 'locked'; end if;
  if p_name is null or char_length(btrim(p_name)) not between 1 and 80 then return 'name_needed'; end if;

  if q.code_hash is distinct from sha256(convert_to(q.id::text || coalesce(left(p_code, 20), ''), 'UTF8')) then
    update public.quotes set wrong_codes = wrong_codes + 1 where id = q.id;
    return case when q.wrong_codes + 1 >= 5 then 'locked' else 'wrong_code' end;
  end if;
  update public.quotes set approved_at = now(), approved_name = btrim(p_name) where id = q.id;
  return 'approved';
end $$;

-- Functions are open to everyone by default, so close them all and open only what's needed.
revoke all on function public.touch_updated_at(), public.send_quote(uuid, jsonb, integer, integer, integer),
  public.cancel_quote(uuid), public.view_quote(text), public.approve_quote(text, text, text)
  from public, anon, authenticated;
grant execute on function public.send_quote(uuid, jsonb, integer, integer, integer), public.cancel_quote(uuid) to authenticated;
grant execute on function public.view_quote(text), public.approve_quote(text, text, text) to anon, authenticated;
