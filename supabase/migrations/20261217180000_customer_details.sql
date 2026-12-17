-- Better Than Nothing: the customer's name and address get tables of their own.
-- Run this after 20261217120000_typed_estimates.sql.
--
-- Three places, each with its own rules:
--   - customer_contacts:  the customer's name. Nothing else for now.
--   - customer_addresses: street, city, state and ZIP, kept apart so the street can be removed
--                         later while the city and ZIP stay.
--   - jobs and quotes:    everything else. They point to the rows above instead of copying them.
--                         (The name a customer types to approve stays on the quote: it's their signature.)
--
-- A row a sent quote points to never changes, so the quote still shows what was agreed. Editing
-- it afterwards adds a new row; the newest row is the job's current one. Deleting a job deletes
-- its rows here too. A contractor reaches only their own rows; customers reach them only through
-- the quote functions.

create table public.customer_contacts (
  id            bigint generated always as identity primary key,
  job_id        uuid not null references public.jobs (id) on delete cascade,
  contractor_id uuid not null default auth.uid() references public.contractors (id) on delete cascade,
  name          text not null default '' check (char_length(name) <= 80),
  created_at    timestamptz not null default now()
);
create index customer_contacts_job_idx on public.customer_contacts (job_id, id desc);

create table public.customer_addresses (
  id            bigint generated always as identity primary key,
  job_id        uuid not null references public.jobs (id) on delete cascade,
  contractor_id uuid not null default auth.uid() references public.contractors (id) on delete cascade,
  street        text not null default '' check (char_length(street) <= 160),
  city          text not null default '' check (char_length(city) <= 60),
  state         text not null default '' check (state = '' or state ~ '^[A-Z]{2}$'),
  zip           text not null default '' check (zip ~ '^[0-9 -]{0,10}$'),
  created_at    timestamptz not null default now()
);
create index customer_addresses_job_idx on public.customer_addresses (job_id, id desc);

alter table public.quotes
  add column contact_id bigint references public.customer_contacts (id),
  add column address_id bigint references public.customer_addresses (id);
create index quotes_contact_idx on public.quotes (contact_id);
create index quotes_address_idx on public.quotes (address_id);

-- ---------------------------------------------------------------- Moving what's already saved

-- Each sent quote keeps the name and address it was sent with. Then each job gets its current
-- ones, unless they match what was last sent. Old addresses were one line, so they go in street.
do $$
declare
  q record;
  j record;
  v_contact bigint;
  v_address bigint;
begin
  for q in select id, job_id, contractor_id, customer_name, customer_address from public.quotes order by sent_at, id loop
    select c.id into v_contact from public.customer_contacts c
    where c.job_id = q.job_id and c.name = q.customer_name order by c.id desc limit 1;
    if v_contact is null then
      insert into public.customer_contacts (job_id, contractor_id, name)
      values (q.job_id, q.contractor_id, q.customer_name) returning id into v_contact;
    end if;
    v_address := null;
    if btrim(q.customer_address) <> '' then
      select a.id into v_address from public.customer_addresses a
      where a.job_id = q.job_id and a.street = q.customer_address order by a.id desc limit 1;
      if v_address is null then
        insert into public.customer_addresses (job_id, contractor_id, street)
        values (q.job_id, q.contractor_id, q.customer_address) returning id into v_address;
      end if;
    end if;
    update public.quotes set contact_id = v_contact, address_id = v_address where id = q.id;
  end loop;

  for j in select id, contractor_id, customer_name, customer_address from public.jobs loop
    if j.customer_name is distinct from (select c.name from public.customer_contacts c where c.job_id = j.id order by c.id desc limit 1)
       and (j.customer_name <> '' or exists (select 1 from public.customer_contacts c where c.job_id = j.id)) then
      insert into public.customer_contacts (job_id, contractor_id, name) values (j.id, j.contractor_id, j.customer_name);
    end if;
    if j.customer_address is distinct from (select a.street from public.customer_addresses a where a.job_id = j.id order by a.id desc limit 1)
       and (j.customer_address <> '' or exists (select 1 from public.customer_addresses a where a.job_id = j.id)) then
      insert into public.customer_addresses (job_id, contractor_id, street) values (j.id, j.contractor_id, j.customer_address);
    end if;
  end loop;
end $$;

alter table public.quotes alter column contact_id set not null;
drop view public.job_list; -- it reads the old columns; it's made again below
alter table public.jobs drop column customer_name, drop column customer_address;
alter table public.quotes drop column customer_name, drop column customer_address;

-- ---------------------------------------------------------------- Who can touch what

alter table public.customer_contacts  enable row level security;
alter table public.customer_addresses enable row level security;
revoke all on public.customer_contacts, public.customer_addresses from public, anon, authenticated;
grant select on public.customer_contacts, public.customer_addresses to authenticated;
-- No delete: these rows leave with their job.
grant insert (job_id, name), update (name) on public.customer_contacts to authenticated;
grant insert (job_id, street, city, state, zip), update (street, city, state, zip) on public.customer_addresses to authenticated;
grant select (contact_id, address_id) on public.quotes to authenticated;

create policy "read own" on public.customer_contacts for select to authenticated
  using (contractor_id = (select auth.uid()));
create policy "add to own job" on public.customer_contacts for insert to authenticated
  with check (contractor_id = (select auth.uid())
              and exists (select 1 from public.jobs j where j.id = job_id and j.contractor_id = (select auth.uid())));
create policy "change own unless sent" on public.customer_contacts for update to authenticated
  using (contractor_id = (select auth.uid())
         and not exists (select 1 from public.quotes q where q.contact_id = customer_contacts.id))
  with check (contractor_id = (select auth.uid()));

create policy "read own" on public.customer_addresses for select to authenticated
  using (contractor_id = (select auth.uid()));
create policy "add to own job" on public.customer_addresses for insert to authenticated
  with check (contractor_id = (select auth.uid())
              and exists (select 1 from public.jobs j where j.id = job_id and j.contractor_id = (select auth.uid())));
create policy "change own unless sent" on public.customer_addresses for update to authenticated
  using (contractor_id = (select auth.uid())
         and not exists (select 1 from public.quotes q where q.address_id = customer_addresses.id))
  with check (contractor_id = (select auth.uid()));

-- ---------------------------------------------------------------- Reading them back

-- "12 Main St, Paso Robles, CA 93446", leaving out whatever is blank. A missing row gives ''.
create function public.address_line(a public.customer_addresses) returns text
language sql immutable set search_path = '' as $$
  select concat_ws(', ', nullif(btrim(a.street), ''), nullif(btrim(a.city), ''),
                   nullif(btrim(concat_ws(' ', nullif(a.state, ''), nullif(btrim(a.zip), ''))), ''))
$$;

-- The contractor's job list, as before. The name and address are the job's current ones.
create view public.job_list with (security_invoker = true) as
select j.id, coalesce(c.name, '') as customer_name, public.address_line(a) as customer_address, j.updated_at,
       q.id as quote_id, q.total_cents, q.good_until, q.approved_at, q.approved_name,
       case
         when q.id is null then 'draft'
         when q.approved_at is not null then 'approved'
         when q.wrong_codes >= 5 then 'locked'
         when q.good_until < (now() at time zone 'America/Los_Angeles')::date then 'expired'
         else 'sent'
       end as status,
       q.work_days,
       (select coalesce(array_agg(b.day order by b.day), '{}') from public.booked_days b where b.quote_id = q.id) as booked_days
from public.jobs j
left join lateral (select * from public.customer_contacts x where x.job_id = j.id order by x.id desc limit 1) c on true
left join lateral (select * from public.customer_addresses x where x.job_id = j.id order by x.id desc limit 1) a on true
left join public.quotes q on q.job_id = j.id and q.cancelled_at is null;

-- Everything about each job in one place, for the contractor to open and review. It's a live
-- view, not a copy: it follows the same rules as the tables, and deleted details leave it at once.
-- sent_name and sent_address are what the live quote went out with, which may be older.
create view public.my_records with (security_invoker = true) as
select j.id, j.kind, j.created_at, j.updated_at,
       coalesce(c.name, '') as customer_name,
       coalesce(a.street, '') as street, coalesce(a.city, '') as city, coalesce(a.state, '') as state,
       coalesce(a.zip, '') as zip, public.address_line(a) as customer_address,
       j.home_age, j.notes, j.rooms, j.typed_work, j.typed_price,
       l.status, l.quote_id, q.sent_at, l.good_until, l.total_cents, q.deposit_cents, q.work,
       l.approved_at, l.approved_name, l.work_days, l.booked_days,
       sc.name as sent_name, public.address_line(sa) as sent_address
from public.jobs j
join public.job_list l on l.id = j.id
left join lateral (select * from public.customer_contacts x where x.job_id = j.id order by x.id desc limit 1) c on true
left join lateral (select * from public.customer_addresses x where x.job_id = j.id order by x.id desc limit 1) a on true
left join public.quotes q on q.id = l.quote_id
left join public.customer_contacts sc on sc.id = q.contact_id
left join public.customer_addresses sa on sa.id = q.address_id;

revoke all on public.job_list, public.my_records from public, anon, authenticated;
grant select on public.job_list, public.my_records to authenticated;

-- ---------------------------------------------------------------- Saving a job

-- Saves a job and its customer details together, so a dropped connection can't leave half of it.
-- It runs as the contractor (not security definer), so the row rules above still decide what it
-- may touch. A detail no sent quote uses is changed in place; one a quote uses gets a new row.
-- Returns the job's id. A null p_id adds a new job.
create function public.save_job(p_id uuid, p_job jsonb) returns uuid
language plpgsql set search_path = '' as $$
declare
  v_id      uuid := p_id;
  v_name    text := coalesce(p_job ->> 'customer_name', '');
  v_street  text := coalesce(p_job ->> 'street', '');
  v_city    text := coalesce(p_job ->> 'city', '');
  v_state   text := coalesce(p_job ->> 'state', '');
  v_zip     text := coalesce(p_job ->> 'zip', '');
  v_contact public.customer_contacts;
  v_address public.customer_addresses;
begin
  if jsonb_typeof(p_job) is distinct from 'object' then raise exception 'The job is not valid'; end if;
  if v_id is null then
    insert into public.jobs (home_age, notes, rooms, kind, typed_work, typed_price)
    values (coalesce(p_job ->> 'home_age', ''), coalesce(p_job ->> 'notes', ''), coalesce(p_job -> 'rooms', '[]'),
            coalesce(p_job ->> 'kind', 'rooms'), coalesce(p_job ->> 'typed_work', ''), coalesce(p_job ->> 'typed_price', ''))
    returning id into v_id;
  else
    update public.jobs set home_age = coalesce(p_job ->> 'home_age', ''), notes = coalesce(p_job ->> 'notes', ''),
      rooms = coalesce(p_job -> 'rooms', '[]'), kind = coalesce(p_job ->> 'kind', 'rooms'),
      typed_work = coalesce(p_job ->> 'typed_work', ''), typed_price = coalesce(p_job ->> 'typed_price', '')
    where id = v_id;
    if not found then raise exception 'Job not found'; end if;
  end if;

  select * into v_contact from public.customer_contacts where job_id = v_id order by id desc limit 1;
  if v_contact.id is null then
    if v_name <> '' then insert into public.customer_contacts (job_id, name) values (v_id, v_name); end if;
  elsif v_contact.name <> v_name then
    if exists (select 1 from public.quotes q where q.contact_id = v_contact.id) then
      insert into public.customer_contacts (job_id, name) values (v_id, v_name);
    else
      update public.customer_contacts set name = v_name where id = v_contact.id;
    end if;
  end if;

  select * into v_address from public.customer_addresses where job_id = v_id order by id desc limit 1;
  if v_address.id is null then
    if concat(v_street, v_city, v_state, v_zip) <> '' then
      insert into public.customer_addresses (job_id, street, city, state, zip) values (v_id, v_street, v_city, v_state, v_zip);
    end if;
  elsif (v_address.street, v_address.city, v_address.state, v_address.zip) <> (v_street, v_city, v_state, v_zip) then
    if exists (select 1 from public.quotes q where q.address_id = v_address.id) then
      insert into public.customer_addresses (job_id, street, city, state, zip) values (v_id, v_street, v_city, v_state, v_zip);
    else
      update public.customer_addresses set street = v_street, city = v_city, state = v_state, zip = v_zip
      where id = v_address.id;
    end if;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------- Sending and showing a quote

-- The same as before, except the quote points to the job's current name and address rows
-- instead of copying them. Those rows can't change from now on.
create or replace function public.send_quote(p_job uuid, p_work jsonb, p_total_cents integer, p_deposit_cents integer, p_valid_days integer,
                                  p_work_days integer default 1)
returns table (quote_id uuid, token text, code text)
language plpgsql security definer set search_path = '' as $$
declare
  v_job     public.jobs;
  v_maker   public.contractors;
  v_contact public.customer_contacts;
  v_address public.customer_addresses;
  v_id      uuid := gen_random_uuid();
  -- Two random UUIDs carry 244 random bits. The code comes from a third.
  v_token text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  v_code  text := lpad(((('x' || left(replace(gen_random_uuid()::text, '-', ''), 12))::bit(48)::bigint) % 1000000)::text, 6, '0');
begin
  select * into v_job from public.jobs where id = p_job and contractor_id = auth.uid() for update;
  if not found then raise exception 'Job not found'; end if;
  select * into v_maker from public.contractors where id = auth.uid();
  select * into v_contact from public.customer_contacts where job_id = p_job order by id desc limit 1;
  select * into v_address from public.customer_addresses where job_id = p_job order by id desc limit 1;

  -- A typed estimate has the contractor's own price, so the rates play no part in it.
  if v_job.kind = 'rooms' and not v_maker.rates_are_mine then raise exception 'Enter your own rates before sending a quote'; end if;
  if btrim(v_maker.business_name) = '' then raise exception 'Add your business name before sending a quote'; end if;
  if btrim(coalesce(v_contact.name, '')) = '' then raise exception 'Add the customer''s name before sending a quote'; end if;
  if p_valid_days is null or p_valid_days not between 1 and 365 then
    raise exception 'A quote can be good for 1 to 365 days';
  end if;
  if p_work_days is null or p_work_days not between 1 and 30 then
    raise exception 'The work can take 1 to 30 days';
  end if;
  -- The words come from the saved job, not from the request. A line with no title means "typed".
  if v_job.kind = 'typed' then
    if btrim(v_job.typed_work, E' \t\r\n') = '' then raise exception 'Describe the work before sending a quote'; end if;
    v_job.notes := ''; -- notes belong to the measured form, so they'd go out unseen
    p_work := jsonb_build_array(jsonb_build_object('title', '', 'work', btrim(v_job.typed_work, E' \t\r\n'), 'size', ''));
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
  insert into public.quotes (id, job_id, contractor_id, business_name, contact, license, contact_id, address_id,
                             notes, work, total_cents, deposit_cents, good_until, work_days, token_hash, code_hash)
  values (v_id, v_job.id, v_job.contractor_id, v_maker.business_name, v_maker.contact, v_maker.license,
          v_contact.id, v_address.id, v_job.notes, p_work, p_total_cents, p_deposit_cents,
          (now() at time zone 'America/Los_Angeles')::date + p_valid_days, p_work_days,
          sha256(convert_to(v_token, 'UTF8')), sha256(convert_to(v_id::text || v_code, 'UTF8')));
  return query select v_id, v_token, v_code;
end $$;

-- The same as before. The customer still sees one name and one address line.
create or replace function public.view_quote(p_token text) returns jsonb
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
    'customer_name', (select c.name from public.customer_contacts c where c.id = q.contact_id),
    'customer_address', coalesce((select public.address_line(a) from public.customer_addresses a where a.id = q.address_id), ''),
    'notes', q.notes, 'work', q.work,
    'total_cents', q.total_cents, 'deposit_cents', q.deposit_cents, 'sent_at', q.sent_at, 'good_until', q.good_until,
    'approved_at', q.approved_at, 'approved_name', q.approved_name, 'work_days', q.work_days,
    'can_book', (select c.booking_on from public.contractors c where c.id = q.contractor_id),
    'booked_days', (select coalesce(jsonb_agg(b.day order by b.day), '[]'::jsonb) from public.booked_days b where b.quote_id = q.id));
end $$;

-- Functions are open to everyone by default, so close the new ones and open only what's needed.
revoke all on function public.address_line(public.customer_addresses), public.save_job(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.address_line(public.customer_addresses), public.save_job(uuid, jsonb) to authenticated;
