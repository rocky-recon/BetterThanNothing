-- Better Than Nothing: customers pick their start day from the contractor's open days.
-- Run this after 20261216120000_quotes.sql.
--
--   - The contractor turns this on and sets their state, working days and days off. Holidays for
--     that state are closed unless the contractor says they're working.
--   - Only an approved quote can be booked, and the customer needs the same 6-digit code.
--   - booked_days allows one job per contractor per day, so two customers can never get the same
--     day, even if they tap at the same moment.
--   - A customer sees open days only. They never see who has the others, or why a day is closed.

create table public.regions (
  code      text primary key check (code ~ '^[A-Z]{2}$'),
  name      text not null,
  time_zone text not null -- the one most of the state uses
);
insert into public.regions (code, name, time_zone) values
  ('AL', 'Alabama', 'America/Chicago'), ('AK', 'Alaska', 'America/Anchorage'), ('AZ', 'Arizona', 'America/Phoenix'),
  ('AR', 'Arkansas', 'America/Chicago'), ('CA', 'California', 'America/Los_Angeles'), ('CO', 'Colorado', 'America/Denver'),
  ('CT', 'Connecticut', 'America/New_York'), ('DE', 'Delaware', 'America/New_York'), ('DC', 'District of Columbia', 'America/New_York'),
  ('FL', 'Florida', 'America/New_York'), ('GA', 'Georgia', 'America/New_York'), ('HI', 'Hawaii', 'Pacific/Honolulu'),
  ('ID', 'Idaho', 'America/Boise'), ('IL', 'Illinois', 'America/Chicago'), ('IN', 'Indiana', 'America/New_York'),
  ('IA', 'Iowa', 'America/Chicago'), ('KS', 'Kansas', 'America/Chicago'), ('KY', 'Kentucky', 'America/New_York'),
  ('LA', 'Louisiana', 'America/Chicago'), ('ME', 'Maine', 'America/New_York'), ('MD', 'Maryland', 'America/New_York'),
  ('MA', 'Massachusetts', 'America/New_York'), ('MI', 'Michigan', 'America/New_York'), ('MN', 'Minnesota', 'America/Chicago'),
  ('MS', 'Mississippi', 'America/Chicago'), ('MO', 'Missouri', 'America/Chicago'), ('MT', 'Montana', 'America/Denver'),
  ('NE', 'Nebraska', 'America/Chicago'), ('NV', 'Nevada', 'America/Los_Angeles'), ('NH', 'New Hampshire', 'America/New_York'),
  ('NJ', 'New Jersey', 'America/New_York'), ('NM', 'New Mexico', 'America/Denver'), ('NY', 'New York', 'America/New_York'),
  ('NC', 'North Carolina', 'America/New_York'), ('ND', 'North Dakota', 'America/Chicago'), ('OH', 'Ohio', 'America/New_York'),
  ('OK', 'Oklahoma', 'America/Chicago'), ('OR', 'Oregon', 'America/Los_Angeles'), ('PA', 'Pennsylvania', 'America/New_York'),
  ('RI', 'Rhode Island', 'America/New_York'), ('SC', 'South Carolina', 'America/New_York'), ('SD', 'South Dakota', 'America/Chicago'),
  ('TN', 'Tennessee', 'America/Chicago'), ('TX', 'Texas', 'America/Chicago'), ('UT', 'Utah', 'America/Denver'),
  ('VT', 'Vermont', 'America/New_York'), ('VA', 'Virginia', 'America/New_York'), ('WA', 'Washington', 'America/Los_Angeles'),
  ('WV', 'West Virginia', 'America/New_York'), ('WI', 'Wisconsin', 'America/Chicago'), ('WY', 'Wyoming', 'America/Denver');

-- region 'US' means every state. Rows come from scripts/holidays.mjs.
create table public.holidays (
  day    date not null,
  region text not null,
  name   text not null,
  primary key (region, day)
);

alter table public.contractors
  add column booking_on boolean not null default false,
  add column region     text references public.regions (code),
  -- 0 is Sunday, 6 is Saturday
  add column workdays   smallint[] not null default '{1,2,3,4,5}'
    check (workdays <@ '{0,1,2,3,4,5,6}'::smallint[] and cardinality(workdays) <= 7),
  add column days_off   date[] not null default '{}' check (cardinality(days_off) <= 400 and array_position(days_off, null) is null),
  -- holidays this contractor works
  add column days_open  date[] not null default '{}' check (cardinality(days_open) <= 400 and array_position(days_open, null) is null),
  add check (not booking_on or region is not null);

alter table public.quotes add column work_days smallint not null default 1 check (work_days between 1 and 30);

create table public.booked_days (
  contractor_id uuid not null references public.contractors (id) on delete cascade,
  day           date not null,
  quote_id      uuid not null references public.quotes (id) on delete cascade,
  primary key (contractor_id, day) -- one job a day: this is what stops double booking
);
create index booked_days_quote_idx on public.booked_days (quote_id);

-- ---------------------------------------------------------------- Who can touch what

alter table public.regions     enable row level security;
alter table public.holidays    enable row level security;
alter table public.booked_days enable row level security;
revoke all on public.regions, public.holidays, public.booked_days from public, anon, authenticated;
grant select on public.regions, public.holidays, public.booked_days to authenticated;
grant update (booking_on, region, workdays, days_off, days_open) on public.contractors to authenticated;
grant select (work_days) on public.quotes to authenticated;
create policy "anyone signed in" on public.regions for select to authenticated using (true);
create policy "anyone signed in" on public.holidays for select to authenticated using (true);
create policy "read own" on public.booked_days for select to authenticated using (contractor_id = (select auth.uid()));

-- ---------------------------------------------------------------- The contractor's job list, now with booked days

create or replace view public.job_list with (security_invoker = true) as
select j.id, j.customer_name, j.customer_address, j.updated_at, q.id as quote_id, q.total_cents, q.good_until,
       q.approved_at, q.approved_name,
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
left join public.quotes q on q.job_id = j.id and q.cancelled_at is null;

-- ---------------------------------------------------------------- Open days

-- Every day this quote's work could start, from tomorrow to 90 days out, with all the days it
-- would take. The days are the contractor's working days in a row, and none may be booked.
create function public.open_starts(p_quote public.quotes) returns table (start_day date, days date[])
language plpgsql stable security definer set search_path = '' as $$
declare
  c       public.contractors;
  v_today date;
begin
  select * into c from public.contractors where id = p_quote.contractor_id;
  v_today := (now() at time zone coalesce((select r.time_zone from public.regions r where r.code = c.region), 'America/Los_Angeles'))::date;
  return query
    with working as (
      select d.day, not exists (
        select 1 from public.booked_days b
        where b.contractor_id = c.id and b.day = d.day and b.quote_id <> p_quote.id
      ) as free
      from (select v_today + n as day from generate_series(1, 180) n) d
      where extract(dow from d.day)::smallint = any (c.workdays)
        and not d.day = any (c.days_off)
        and (d.day = any (c.days_open)
             or not exists (select 1 from public.holidays h where h.day = d.day and h.region in ('US', c.region)))
    ), runs as (
      select w.day, array_agg(w.day) over ahead as needed, bool_and(w.free) over ahead as all_free
      from working w
      window ahead as (order by w.day rows between current row and p_quote.work_days - 1 following)
    )
    select r.day, r.needed from runs r
    where r.all_free and cardinality(r.needed) = p_quote.work_days and r.day <= v_today + 90
    order by r.day;
end $$;

-- Books the days, replacing any this quote already had. False if that start isn't open.
create function public.take_days(p_quote public.quotes, p_day date) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  v_days date[];
begin
  select s.days into v_days from public.open_starts(p_quote) s where s.start_day = p_day;
  if v_days is null then return false; end if;
  delete from public.booked_days where quote_id = p_quote.id;
  insert into public.booked_days (contractor_id, day, quote_id)
    select p_quote.contractor_id, d, p_quote.id from unnest(v_days) d;
  return true;
exception when unique_violation then -- someone else got there first; this undoes the delete too
  return false;
end $$;

create function public.starts_json(p_quote public.quotes) returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(s.days order by s.start_day), '[]'::jsonb) from public.open_starts(p_quote) s
$$;

-- ---------------------------------------------------------------- What a contractor can do

create function public.my_open_days(p_quote uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q public.quotes;
begin
  select * into q from public.quotes where id = p_quote and contractor_id = auth.uid() and approved_at is not null;
  if not found then raise exception 'That approved quote was not found'; end if;
  return public.starts_json(q);
end $$;

-- Books or moves the work. No day takes it off the schedule so the customer can pick again.
create function public.set_start_day(p_quote uuid, p_day date) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  q public.quotes;
begin
  select * into q from public.quotes where id = p_quote and contractor_id = auth.uid() and approved_at is not null for update;
  if not found then raise exception 'That approved quote was not found'; end if;
  if p_day is null then
    delete from public.booked_days where quote_id = q.id;
    return true;
  end if;
  return public.take_days(q, p_day);
end $$;

-- ---------------------------------------------------------------- What a customer can do

create function public.open_days(p_token text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare
  q public.quotes;
begin
  select q2.* into q from public.quotes q2 join public.contractors c on c.id = q2.contractor_id
  where q2.token_hash = sha256(convert_to(coalesce(left(p_token, 100), ''), 'UTF8'))
    and q2.approved_at is not null and c.booking_on;
  if not found then return '[]'::jsonb; end if;
  return public.starts_json(q);
end $$;

-- Returns a word, not an error, so wrong codes still count. Once booked, only the contractor can move it.
create function public.book_day(p_token text, p_code text, p_day date) returns text
language plpgsql security definer set search_path = '' as $$
declare
  q public.quotes;
begin
  select * into q from public.quotes
  where token_hash = sha256(convert_to(coalesce(left(p_token, 100), ''), 'UTF8')) for update;
  if not found or q.approved_at is null then return 'not_found'; end if;
  if q.wrong_codes >= 5 then return 'locked'; end if;
  if q.code_hash is distinct from sha256(convert_to(q.id::text || coalesce(left(p_code, 20), ''), 'UTF8')) then
    update public.quotes set wrong_codes = wrong_codes + 1 where id = q.id;
    return case when q.wrong_codes + 1 >= 5 then 'locked' else 'wrong_code' end;
  end if;
  if exists (select 1 from public.booked_days b where b.quote_id = q.id) then return 'booked'; end if;
  if not exists (select 1 from public.contractors c where c.id = q.contractor_id and c.booking_on) then return 'off'; end if;
  return case when public.take_days(q, p_day) then 'booked' else 'taken' end;
end $$;

-- The same as before, plus how long the work takes and the days booked.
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
    'customer_name', q.customer_name, 'customer_address', q.customer_address, 'notes', q.notes, 'work', q.work,
    'total_cents', q.total_cents, 'deposit_cents', q.deposit_cents, 'sent_at', q.sent_at, 'good_until', q.good_until,
    'approved_at', q.approved_at, 'approved_name', q.approved_name, 'work_days', q.work_days,
    'can_book', (select c.booking_on from public.contractors c where c.id = q.contractor_id),
    'booked_days', (select coalesce(jsonb_agg(b.day order by b.day), '[]'::jsonb) from public.booked_days b where b.quote_id = q.id));
end $$;

-- ---------------------------------------------------------------- Sending a quote, now with how many days it takes

drop function public.send_quote(uuid, jsonb, integer, integer, integer);
create function public.send_quote(p_job uuid, p_work jsonb, p_total_cents integer, p_deposit_cents integer, p_valid_days integer,
                                  p_work_days integer default 1)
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
  if p_work_days is null or p_work_days not between 1 and 30 then
    raise exception 'The work can take 1 to 30 days';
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
                             notes, work, total_cents, deposit_cents, good_until, work_days, token_hash, code_hash)
  values (v_id, v_job.id, v_job.contractor_id, v_maker.business_name, v_maker.contact, v_maker.license,
          v_job.customer_name, v_job.customer_address, v_job.notes, p_work, p_total_cents, p_deposit_cents,
          (now() at time zone 'America/Los_Angeles')::date + p_valid_days, p_work_days,
          sha256(convert_to(v_token, 'UTF8')), sha256(convert_to(v_id::text || v_code, 'UTF8')));
  return query select v_id, v_token, v_code;
end $$;

-- Functions are open to everyone by default, so close them all and open only what's needed.
revoke all on function public.open_starts(public.quotes), public.take_days(public.quotes, date), public.starts_json(public.quotes),
  public.my_open_days(uuid), public.set_start_day(uuid, date), public.open_days(text), public.book_day(text, text, date),
  public.send_quote(uuid, jsonb, integer, integer, integer, integer)
  from public, anon, authenticated;
grant execute on function public.send_quote(uuid, jsonb, integer, integer, integer, integer),
  public.my_open_days(uuid), public.set_start_day(uuid, date) to authenticated;
grant execute on function public.open_days(text), public.book_day(text, text, date) to anon, authenticated;

insert into public.holidays (day, region, name) values
  ('2026-01-01', 'US', 'New Year’s Day'),
  ('2026-01-19', 'US', 'Martin Luther King Jr. Day'),
  ('2026-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2026-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2026-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2026-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2026-02-16', 'US', 'Presidents’ Day'),
  ('2026-02-17', 'LA', 'Mardi Gras'),
  ('2026-03-03', 'VT', 'Town Meeting Day'),
  ('2026-03-26', 'HI', 'Prince Kūhiō Day'),
  ('2026-03-30', 'AK', 'Seward’s Day'),
  ('2026-03-31', 'CA', 'Farmworkers Day'),
  ('2026-04-03', 'CT', 'Good Friday'),
  ('2026-04-03', 'DE', 'Good Friday'),
  ('2026-04-03', 'HI', 'Good Friday'),
  ('2026-04-03', 'IN', 'Good Friday'),
  ('2026-04-03', 'KY', 'Good Friday'),
  ('2026-04-03', 'LA', 'Good Friday'),
  ('2026-04-03', 'NC', 'Good Friday'),
  ('2026-04-03', 'ND', 'Good Friday'),
  ('2026-04-03', 'NJ', 'Good Friday'),
  ('2026-04-03', 'TN', 'Good Friday'),
  ('2026-04-16', 'DC', 'Emancipation Day'),
  ('2026-04-20', 'MA', 'Patriots’ Day'),
  ('2026-04-20', 'ME', 'Patriots’ Day'),
  ('2026-04-24', 'NE', 'Arbor Day'),
  ('2026-05-08', 'MO', 'Truman Day'),
  ('2026-05-25', 'US', 'Memorial Day'),
  ('2026-06-11', 'HI', 'King Kamehameha Day'),
  ('2026-06-19', 'US', 'Juneteenth'),
  ('2026-06-20', 'WV', 'West Virginia Day'),
  ('2026-07-03', 'US', 'Independence Day (observed)'),
  ('2026-07-04', 'US', 'Independence Day'),
  ('2026-07-24', 'UT', 'Pioneer Day'),
  ('2026-08-10', 'RI', 'Victory Day'),
  ('2026-08-16', 'VT', 'Bennington Battle Day'),
  ('2026-08-21', 'HI', 'Statehood Day'),
  ('2026-09-07', 'US', 'Labor Day'),
  ('2026-10-05', 'CO', 'Frances Xavier Cabrini Day'),
  ('2026-10-12', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2026-10-18', 'AK', 'Alaska Day'),
  ('2026-10-30', 'NV', 'Nevada Day'),
  ('2026-11-11', 'US', 'Veterans Day'),
  ('2026-11-26', 'US', 'Thanksgiving Day'),
  ('2026-11-27', 'US', 'Day after Thanksgiving'),
  ('2026-12-25', 'US', 'Christmas Day'),
  ('2027-01-01', 'US', 'New Year’s Day'),
  ('2027-01-18', 'US', 'Martin Luther King Jr. Day'),
  ('2027-02-09', 'LA', 'Mardi Gras'),
  ('2027-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2027-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2027-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2027-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2027-02-15', 'US', 'Presidents’ Day'),
  ('2027-03-02', 'VT', 'Town Meeting Day'),
  ('2027-03-26', 'CT', 'Good Friday'),
  ('2027-03-26', 'DE', 'Good Friday'),
  ('2027-03-26', 'HI', 'Good Friday and Prince Kūhiō Day'),
  ('2027-03-26', 'IN', 'Good Friday'),
  ('2027-03-26', 'KY', 'Good Friday'),
  ('2027-03-26', 'LA', 'Good Friday'),
  ('2027-03-26', 'NC', 'Good Friday'),
  ('2027-03-26', 'ND', 'Good Friday'),
  ('2027-03-26', 'NJ', 'Good Friday'),
  ('2027-03-26', 'TN', 'Good Friday'),
  ('2027-03-29', 'AK', 'Seward’s Day'),
  ('2027-03-31', 'CA', 'Farmworkers Day'),
  ('2027-04-16', 'DC', 'Emancipation Day'),
  ('2027-04-19', 'MA', 'Patriots’ Day'),
  ('2027-04-19', 'ME', 'Patriots’ Day'),
  ('2027-04-30', 'NE', 'Arbor Day'),
  ('2027-05-08', 'MO', 'Truman Day'),
  ('2027-05-31', 'US', 'Memorial Day'),
  ('2027-06-11', 'HI', 'King Kamehameha Day'),
  ('2027-06-18', 'US', 'Juneteenth (observed)'),
  ('2027-06-19', 'US', 'Juneteenth'),
  ('2027-06-20', 'WV', 'West Virginia Day'),
  ('2027-07-04', 'US', 'Independence Day'),
  ('2027-07-05', 'US', 'Independence Day (observed)'),
  ('2027-07-24', 'UT', 'Pioneer Day'),
  ('2027-08-09', 'RI', 'Victory Day'),
  ('2027-08-16', 'VT', 'Bennington Battle Day'),
  ('2027-08-20', 'HI', 'Statehood Day'),
  ('2027-09-06', 'US', 'Labor Day'),
  ('2027-10-04', 'CO', 'Frances Xavier Cabrini Day'),
  ('2027-10-11', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2027-10-18', 'AK', 'Alaska Day'),
  ('2027-10-29', 'NV', 'Nevada Day'),
  ('2027-11-11', 'US', 'Veterans Day'),
  ('2027-11-25', 'US', 'Thanksgiving Day'),
  ('2027-11-26', 'US', 'Day after Thanksgiving'),
  ('2027-12-24', 'US', 'Christmas Day (observed)'),
  ('2027-12-25', 'US', 'Christmas Day'),
  ('2027-12-31', 'US', 'New Year’s Day (observed)'),
  ('2028-01-01', 'US', 'New Year’s Day'),
  ('2028-01-17', 'US', 'Martin Luther King Jr. Day'),
  ('2028-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2028-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2028-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2028-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2028-02-21', 'US', 'Presidents’ Day'),
  ('2028-02-29', 'LA', 'Mardi Gras'),
  ('2028-03-07', 'VT', 'Town Meeting Day'),
  ('2028-03-26', 'HI', 'Prince Kūhiō Day'),
  ('2028-03-27', 'AK', 'Seward’s Day'),
  ('2028-03-31', 'CA', 'Farmworkers Day'),
  ('2028-04-14', 'CT', 'Good Friday'),
  ('2028-04-14', 'DE', 'Good Friday'),
  ('2028-04-14', 'HI', 'Good Friday'),
  ('2028-04-14', 'IN', 'Good Friday'),
  ('2028-04-14', 'KY', 'Good Friday'),
  ('2028-04-14', 'LA', 'Good Friday'),
  ('2028-04-14', 'NC', 'Good Friday'),
  ('2028-04-14', 'ND', 'Good Friday'),
  ('2028-04-14', 'NJ', 'Good Friday'),
  ('2028-04-14', 'TN', 'Good Friday'),
  ('2028-04-16', 'DC', 'Emancipation Day'),
  ('2028-04-17', 'MA', 'Patriots’ Day'),
  ('2028-04-17', 'ME', 'Patriots’ Day'),
  ('2028-04-28', 'NE', 'Arbor Day'),
  ('2028-05-08', 'MO', 'Truman Day'),
  ('2028-05-29', 'US', 'Memorial Day'),
  ('2028-06-11', 'HI', 'King Kamehameha Day'),
  ('2028-06-19', 'US', 'Juneteenth'),
  ('2028-06-20', 'WV', 'West Virginia Day'),
  ('2028-07-04', 'US', 'Independence Day'),
  ('2028-07-24', 'UT', 'Pioneer Day'),
  ('2028-08-14', 'RI', 'Victory Day'),
  ('2028-08-16', 'VT', 'Bennington Battle Day'),
  ('2028-08-18', 'HI', 'Statehood Day'),
  ('2028-09-04', 'US', 'Labor Day'),
  ('2028-10-02', 'CO', 'Frances Xavier Cabrini Day'),
  ('2028-10-09', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2028-10-18', 'AK', 'Alaska Day'),
  ('2028-10-27', 'NV', 'Nevada Day'),
  ('2028-11-10', 'US', 'Veterans Day (observed)'),
  ('2028-11-11', 'US', 'Veterans Day'),
  ('2028-11-23', 'US', 'Thanksgiving Day'),
  ('2028-11-24', 'US', 'Day after Thanksgiving'),
  ('2028-12-25', 'US', 'Christmas Day'),
  ('2029-01-01', 'US', 'New Year’s Day'),
  ('2029-01-15', 'US', 'Martin Luther King Jr. Day'),
  ('2029-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2029-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2029-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2029-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2029-02-13', 'LA', 'Mardi Gras'),
  ('2029-02-19', 'US', 'Presidents’ Day'),
  ('2029-03-06', 'VT', 'Town Meeting Day'),
  ('2029-03-26', 'AK', 'Seward’s Day'),
  ('2029-03-26', 'HI', 'Prince Kūhiō Day'),
  ('2029-03-30', 'CT', 'Good Friday'),
  ('2029-03-30', 'DE', 'Good Friday'),
  ('2029-03-30', 'HI', 'Good Friday'),
  ('2029-03-30', 'IN', 'Good Friday'),
  ('2029-03-30', 'KY', 'Good Friday'),
  ('2029-03-30', 'LA', 'Good Friday'),
  ('2029-03-30', 'NC', 'Good Friday'),
  ('2029-03-30', 'ND', 'Good Friday'),
  ('2029-03-30', 'NJ', 'Good Friday'),
  ('2029-03-30', 'TN', 'Good Friday'),
  ('2029-03-31', 'CA', 'Farmworkers Day'),
  ('2029-04-16', 'DC', 'Emancipation Day'),
  ('2029-04-16', 'MA', 'Patriots’ Day'),
  ('2029-04-16', 'ME', 'Patriots’ Day'),
  ('2029-04-27', 'NE', 'Arbor Day'),
  ('2029-05-08', 'MO', 'Truman Day'),
  ('2029-05-28', 'US', 'Memorial Day'),
  ('2029-06-11', 'HI', 'King Kamehameha Day'),
  ('2029-06-19', 'US', 'Juneteenth'),
  ('2029-06-20', 'WV', 'West Virginia Day'),
  ('2029-07-04', 'US', 'Independence Day'),
  ('2029-07-24', 'UT', 'Pioneer Day'),
  ('2029-08-13', 'RI', 'Victory Day'),
  ('2029-08-16', 'VT', 'Bennington Battle Day'),
  ('2029-08-17', 'HI', 'Statehood Day'),
  ('2029-09-03', 'US', 'Labor Day'),
  ('2029-10-01', 'CO', 'Frances Xavier Cabrini Day'),
  ('2029-10-08', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2029-10-18', 'AK', 'Alaska Day'),
  ('2029-10-26', 'NV', 'Nevada Day'),
  ('2029-11-11', 'US', 'Veterans Day'),
  ('2029-11-12', 'US', 'Veterans Day (observed)'),
  ('2029-11-22', 'US', 'Thanksgiving Day'),
  ('2029-11-23', 'US', 'Day after Thanksgiving'),
  ('2029-12-25', 'US', 'Christmas Day'),
  ('2030-01-01', 'US', 'New Year’s Day'),
  ('2030-01-21', 'US', 'Martin Luther King Jr. Day'),
  ('2030-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2030-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2030-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2030-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2030-02-18', 'US', 'Presidents’ Day'),
  ('2030-03-05', 'LA', 'Mardi Gras'),
  ('2030-03-05', 'VT', 'Town Meeting Day'),
  ('2030-03-25', 'AK', 'Seward’s Day'),
  ('2030-03-26', 'HI', 'Prince Kūhiō Day'),
  ('2030-03-31', 'CA', 'Farmworkers Day'),
  ('2030-04-15', 'MA', 'Patriots’ Day'),
  ('2030-04-15', 'ME', 'Patriots’ Day'),
  ('2030-04-16', 'DC', 'Emancipation Day'),
  ('2030-04-19', 'CT', 'Good Friday'),
  ('2030-04-19', 'DE', 'Good Friday'),
  ('2030-04-19', 'HI', 'Good Friday'),
  ('2030-04-19', 'IN', 'Good Friday'),
  ('2030-04-19', 'KY', 'Good Friday'),
  ('2030-04-19', 'LA', 'Good Friday'),
  ('2030-04-19', 'NC', 'Good Friday'),
  ('2030-04-19', 'ND', 'Good Friday'),
  ('2030-04-19', 'NJ', 'Good Friday'),
  ('2030-04-19', 'TN', 'Good Friday'),
  ('2030-04-26', 'NE', 'Arbor Day'),
  ('2030-05-08', 'MO', 'Truman Day'),
  ('2030-05-27', 'US', 'Memorial Day'),
  ('2030-06-11', 'HI', 'King Kamehameha Day'),
  ('2030-06-19', 'US', 'Juneteenth'),
  ('2030-06-20', 'WV', 'West Virginia Day'),
  ('2030-07-04', 'US', 'Independence Day'),
  ('2030-07-24', 'UT', 'Pioneer Day'),
  ('2030-08-12', 'RI', 'Victory Day'),
  ('2030-08-16', 'HI', 'Statehood Day'),
  ('2030-08-16', 'VT', 'Bennington Battle Day'),
  ('2030-09-02', 'US', 'Labor Day'),
  ('2030-10-07', 'CO', 'Frances Xavier Cabrini Day'),
  ('2030-10-14', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2030-10-18', 'AK', 'Alaska Day'),
  ('2030-10-25', 'NV', 'Nevada Day'),
  ('2030-11-11', 'US', 'Veterans Day'),
  ('2030-11-28', 'US', 'Thanksgiving Day'),
  ('2030-11-29', 'US', 'Day after Thanksgiving'),
  ('2030-12-25', 'US', 'Christmas Day'),
  ('2031-01-01', 'US', 'New Year’s Day'),
  ('2031-01-20', 'US', 'Martin Luther King Jr. Day'),
  ('2031-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2031-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2031-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2031-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2031-02-17', 'US', 'Presidents’ Day'),
  ('2031-02-25', 'LA', 'Mardi Gras'),
  ('2031-03-04', 'VT', 'Town Meeting Day'),
  ('2031-03-26', 'HI', 'Prince Kūhiō Day'),
  ('2031-03-31', 'AK', 'Seward’s Day'),
  ('2031-03-31', 'CA', 'Farmworkers Day'),
  ('2031-04-11', 'CT', 'Good Friday'),
  ('2031-04-11', 'DE', 'Good Friday'),
  ('2031-04-11', 'HI', 'Good Friday'),
  ('2031-04-11', 'IN', 'Good Friday'),
  ('2031-04-11', 'KY', 'Good Friday'),
  ('2031-04-11', 'LA', 'Good Friday'),
  ('2031-04-11', 'NC', 'Good Friday'),
  ('2031-04-11', 'ND', 'Good Friday'),
  ('2031-04-11', 'NJ', 'Good Friday'),
  ('2031-04-11', 'TN', 'Good Friday'),
  ('2031-04-16', 'DC', 'Emancipation Day'),
  ('2031-04-21', 'MA', 'Patriots’ Day'),
  ('2031-04-21', 'ME', 'Patriots’ Day'),
  ('2031-04-25', 'NE', 'Arbor Day'),
  ('2031-05-08', 'MO', 'Truman Day'),
  ('2031-05-26', 'US', 'Memorial Day'),
  ('2031-06-11', 'HI', 'King Kamehameha Day'),
  ('2031-06-19', 'US', 'Juneteenth'),
  ('2031-06-20', 'WV', 'West Virginia Day'),
  ('2031-07-04', 'US', 'Independence Day'),
  ('2031-07-24', 'UT', 'Pioneer Day'),
  ('2031-08-11', 'RI', 'Victory Day'),
  ('2031-08-15', 'HI', 'Statehood Day'),
  ('2031-08-16', 'VT', 'Bennington Battle Day'),
  ('2031-09-01', 'US', 'Labor Day'),
  ('2031-10-06', 'CO', 'Frances Xavier Cabrini Day'),
  ('2031-10-13', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2031-10-18', 'AK', 'Alaska Day'),
  ('2031-10-31', 'NV', 'Nevada Day'),
  ('2031-11-11', 'US', 'Veterans Day'),
  ('2031-11-27', 'US', 'Thanksgiving Day'),
  ('2031-11-28', 'US', 'Day after Thanksgiving'),
  ('2031-12-25', 'US', 'Christmas Day'),
  ('2032-01-01', 'US', 'New Year’s Day'),
  ('2032-01-19', 'US', 'Martin Luther King Jr. Day'),
  ('2032-02-10', 'LA', 'Mardi Gras'),
  ('2032-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2032-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2032-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2032-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2032-02-16', 'US', 'Presidents’ Day'),
  ('2032-03-02', 'VT', 'Town Meeting Day'),
  ('2032-03-26', 'CT', 'Good Friday'),
  ('2032-03-26', 'DE', 'Good Friday'),
  ('2032-03-26', 'HI', 'Good Friday and Prince Kūhiō Day'),
  ('2032-03-26', 'IN', 'Good Friday'),
  ('2032-03-26', 'KY', 'Good Friday'),
  ('2032-03-26', 'LA', 'Good Friday'),
  ('2032-03-26', 'NC', 'Good Friday'),
  ('2032-03-26', 'ND', 'Good Friday'),
  ('2032-03-26', 'NJ', 'Good Friday'),
  ('2032-03-26', 'TN', 'Good Friday'),
  ('2032-03-29', 'AK', 'Seward’s Day'),
  ('2032-03-31', 'CA', 'Farmworkers Day'),
  ('2032-04-16', 'DC', 'Emancipation Day'),
  ('2032-04-19', 'MA', 'Patriots’ Day'),
  ('2032-04-19', 'ME', 'Patriots’ Day'),
  ('2032-04-30', 'NE', 'Arbor Day'),
  ('2032-05-08', 'MO', 'Truman Day'),
  ('2032-05-31', 'US', 'Memorial Day'),
  ('2032-06-11', 'HI', 'King Kamehameha Day'),
  ('2032-06-18', 'US', 'Juneteenth (observed)'),
  ('2032-06-19', 'US', 'Juneteenth'),
  ('2032-06-20', 'WV', 'West Virginia Day'),
  ('2032-07-04', 'US', 'Independence Day'),
  ('2032-07-05', 'US', 'Independence Day (observed)'),
  ('2032-07-24', 'UT', 'Pioneer Day'),
  ('2032-08-09', 'RI', 'Victory Day'),
  ('2032-08-16', 'VT', 'Bennington Battle Day'),
  ('2032-08-20', 'HI', 'Statehood Day'),
  ('2032-09-06', 'US', 'Labor Day'),
  ('2032-10-04', 'CO', 'Frances Xavier Cabrini Day'),
  ('2032-10-11', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2032-10-18', 'AK', 'Alaska Day'),
  ('2032-10-29', 'NV', 'Nevada Day'),
  ('2032-11-11', 'US', 'Veterans Day'),
  ('2032-11-25', 'US', 'Thanksgiving Day'),
  ('2032-11-26', 'US', 'Day after Thanksgiving'),
  ('2032-12-24', 'US', 'Christmas Day (observed)'),
  ('2032-12-25', 'US', 'Christmas Day'),
  ('2032-12-31', 'US', 'New Year’s Day (observed)'),
  ('2033-01-01', 'US', 'New Year’s Day'),
  ('2033-01-17', 'US', 'Martin Luther King Jr. Day'),
  ('2033-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2033-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2033-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2033-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2033-02-21', 'US', 'Presidents’ Day'),
  ('2033-03-01', 'LA', 'Mardi Gras'),
  ('2033-03-01', 'VT', 'Town Meeting Day'),
  ('2033-03-26', 'HI', 'Prince Kūhiō Day'),
  ('2033-03-28', 'AK', 'Seward’s Day'),
  ('2033-03-31', 'CA', 'Farmworkers Day'),
  ('2033-04-15', 'CT', 'Good Friday'),
  ('2033-04-15', 'DE', 'Good Friday'),
  ('2033-04-15', 'HI', 'Good Friday'),
  ('2033-04-15', 'IN', 'Good Friday'),
  ('2033-04-15', 'KY', 'Good Friday'),
  ('2033-04-15', 'LA', 'Good Friday'),
  ('2033-04-15', 'NC', 'Good Friday'),
  ('2033-04-15', 'ND', 'Good Friday'),
  ('2033-04-15', 'NJ', 'Good Friday'),
  ('2033-04-15', 'TN', 'Good Friday'),
  ('2033-04-16', 'DC', 'Emancipation Day'),
  ('2033-04-18', 'MA', 'Patriots’ Day'),
  ('2033-04-18', 'ME', 'Patriots’ Day'),
  ('2033-04-29', 'NE', 'Arbor Day'),
  ('2033-05-08', 'MO', 'Truman Day'),
  ('2033-05-30', 'US', 'Memorial Day'),
  ('2033-06-11', 'HI', 'King Kamehameha Day'),
  ('2033-06-19', 'US', 'Juneteenth'),
  ('2033-06-20', 'US', 'Juneteenth (observed)'),
  ('2033-06-20', 'WV', 'West Virginia Day'),
  ('2033-07-04', 'US', 'Independence Day'),
  ('2033-07-24', 'UT', 'Pioneer Day'),
  ('2033-08-08', 'RI', 'Victory Day'),
  ('2033-08-16', 'VT', 'Bennington Battle Day'),
  ('2033-08-19', 'HI', 'Statehood Day'),
  ('2033-09-05', 'US', 'Labor Day'),
  ('2033-10-03', 'CO', 'Frances Xavier Cabrini Day'),
  ('2033-10-10', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2033-10-18', 'AK', 'Alaska Day'),
  ('2033-10-28', 'NV', 'Nevada Day'),
  ('2033-11-11', 'US', 'Veterans Day'),
  ('2033-11-24', 'US', 'Thanksgiving Day'),
  ('2033-11-25', 'US', 'Day after Thanksgiving'),
  ('2033-12-25', 'US', 'Christmas Day'),
  ('2033-12-26', 'US', 'Christmas Day (observed)'),
  ('2034-01-01', 'US', 'New Year’s Day'),
  ('2034-01-02', 'US', 'New Year’s Day (observed)'),
  ('2034-01-16', 'US', 'Martin Luther King Jr. Day'),
  ('2034-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2034-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2034-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2034-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2034-02-20', 'US', 'Presidents’ Day'),
  ('2034-02-21', 'LA', 'Mardi Gras'),
  ('2034-03-07', 'VT', 'Town Meeting Day'),
  ('2034-03-26', 'HI', 'Prince Kūhiō Day'),
  ('2034-03-27', 'AK', 'Seward’s Day'),
  ('2034-03-31', 'CA', 'Farmworkers Day'),
  ('2034-04-07', 'CT', 'Good Friday'),
  ('2034-04-07', 'DE', 'Good Friday'),
  ('2034-04-07', 'HI', 'Good Friday'),
  ('2034-04-07', 'IN', 'Good Friday'),
  ('2034-04-07', 'KY', 'Good Friday'),
  ('2034-04-07', 'LA', 'Good Friday'),
  ('2034-04-07', 'NC', 'Good Friday'),
  ('2034-04-07', 'ND', 'Good Friday'),
  ('2034-04-07', 'NJ', 'Good Friday'),
  ('2034-04-07', 'TN', 'Good Friday'),
  ('2034-04-16', 'DC', 'Emancipation Day'),
  ('2034-04-17', 'MA', 'Patriots’ Day'),
  ('2034-04-17', 'ME', 'Patriots’ Day'),
  ('2034-04-28', 'NE', 'Arbor Day'),
  ('2034-05-08', 'MO', 'Truman Day'),
  ('2034-05-29', 'US', 'Memorial Day'),
  ('2034-06-11', 'HI', 'King Kamehameha Day'),
  ('2034-06-19', 'US', 'Juneteenth'),
  ('2034-06-20', 'WV', 'West Virginia Day'),
  ('2034-07-04', 'US', 'Independence Day'),
  ('2034-07-24', 'UT', 'Pioneer Day'),
  ('2034-08-14', 'RI', 'Victory Day'),
  ('2034-08-16', 'VT', 'Bennington Battle Day'),
  ('2034-08-18', 'HI', 'Statehood Day'),
  ('2034-09-04', 'US', 'Labor Day'),
  ('2034-10-02', 'CO', 'Frances Xavier Cabrini Day'),
  ('2034-10-09', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2034-10-18', 'AK', 'Alaska Day'),
  ('2034-10-27', 'NV', 'Nevada Day'),
  ('2034-11-10', 'US', 'Veterans Day (observed)'),
  ('2034-11-11', 'US', 'Veterans Day'),
  ('2034-11-23', 'US', 'Thanksgiving Day'),
  ('2034-11-24', 'US', 'Day after Thanksgiving'),
  ('2034-12-25', 'US', 'Christmas Day'),
  ('2035-01-01', 'US', 'New Year’s Day'),
  ('2035-01-15', 'US', 'Martin Luther King Jr. Day'),
  ('2035-02-06', 'LA', 'Mardi Gras'),
  ('2035-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2035-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2035-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2035-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2035-02-19', 'US', 'Presidents’ Day'),
  ('2035-03-06', 'VT', 'Town Meeting Day'),
  ('2035-03-23', 'CT', 'Good Friday'),
  ('2035-03-23', 'DE', 'Good Friday'),
  ('2035-03-23', 'HI', 'Good Friday'),
  ('2035-03-23', 'IN', 'Good Friday'),
  ('2035-03-23', 'KY', 'Good Friday'),
  ('2035-03-23', 'LA', 'Good Friday'),
  ('2035-03-23', 'NC', 'Good Friday'),
  ('2035-03-23', 'ND', 'Good Friday'),
  ('2035-03-23', 'NJ', 'Good Friday'),
  ('2035-03-23', 'TN', 'Good Friday'),
  ('2035-03-26', 'AK', 'Seward’s Day'),
  ('2035-03-26', 'HI', 'Prince Kūhiō Day'),
  ('2035-03-31', 'CA', 'Farmworkers Day'),
  ('2035-04-16', 'DC', 'Emancipation Day'),
  ('2035-04-16', 'MA', 'Patriots’ Day'),
  ('2035-04-16', 'ME', 'Patriots’ Day'),
  ('2035-04-27', 'NE', 'Arbor Day'),
  ('2035-05-08', 'MO', 'Truman Day'),
  ('2035-05-28', 'US', 'Memorial Day'),
  ('2035-06-11', 'HI', 'King Kamehameha Day'),
  ('2035-06-19', 'US', 'Juneteenth'),
  ('2035-06-20', 'WV', 'West Virginia Day'),
  ('2035-07-04', 'US', 'Independence Day'),
  ('2035-07-24', 'UT', 'Pioneer Day'),
  ('2035-08-13', 'RI', 'Victory Day'),
  ('2035-08-16', 'VT', 'Bennington Battle Day'),
  ('2035-08-17', 'HI', 'Statehood Day'),
  ('2035-09-03', 'US', 'Labor Day'),
  ('2035-10-01', 'CO', 'Frances Xavier Cabrini Day'),
  ('2035-10-08', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2035-10-18', 'AK', 'Alaska Day'),
  ('2035-10-26', 'NV', 'Nevada Day'),
  ('2035-11-11', 'US', 'Veterans Day'),
  ('2035-11-12', 'US', 'Veterans Day (observed)'),
  ('2035-11-22', 'US', 'Thanksgiving Day'),
  ('2035-11-23', 'US', 'Day after Thanksgiving'),
  ('2035-12-25', 'US', 'Christmas Day'),
  ('2036-01-01', 'US', 'New Year’s Day'),
  ('2036-01-21', 'US', 'Martin Luther King Jr. Day'),
  ('2036-02-12', 'CT', 'Lincoln’s Birthday'),
  ('2036-02-12', 'IL', 'Lincoln’s Birthday'),
  ('2036-02-12', 'MO', 'Lincoln’s Birthday'),
  ('2036-02-12', 'NY', 'Lincoln’s Birthday'),
  ('2036-02-18', 'US', 'Presidents’ Day'),
  ('2036-02-26', 'LA', 'Mardi Gras'),
  ('2036-03-04', 'VT', 'Town Meeting Day'),
  ('2036-03-26', 'HI', 'Prince Kūhiō Day'),
  ('2036-03-31', 'AK', 'Seward’s Day'),
  ('2036-03-31', 'CA', 'Farmworkers Day'),
  ('2036-04-11', 'CT', 'Good Friday'),
  ('2036-04-11', 'DE', 'Good Friday'),
  ('2036-04-11', 'HI', 'Good Friday'),
  ('2036-04-11', 'IN', 'Good Friday'),
  ('2036-04-11', 'KY', 'Good Friday'),
  ('2036-04-11', 'LA', 'Good Friday'),
  ('2036-04-11', 'NC', 'Good Friday'),
  ('2036-04-11', 'ND', 'Good Friday'),
  ('2036-04-11', 'NJ', 'Good Friday'),
  ('2036-04-11', 'TN', 'Good Friday'),
  ('2036-04-16', 'DC', 'Emancipation Day'),
  ('2036-04-21', 'MA', 'Patriots’ Day'),
  ('2036-04-21', 'ME', 'Patriots’ Day'),
  ('2036-04-25', 'NE', 'Arbor Day'),
  ('2036-05-08', 'MO', 'Truman Day'),
  ('2036-05-26', 'US', 'Memorial Day'),
  ('2036-06-11', 'HI', 'King Kamehameha Day'),
  ('2036-06-19', 'US', 'Juneteenth'),
  ('2036-06-20', 'WV', 'West Virginia Day'),
  ('2036-07-04', 'US', 'Independence Day'),
  ('2036-07-24', 'UT', 'Pioneer Day'),
  ('2036-08-11', 'RI', 'Victory Day'),
  ('2036-08-15', 'HI', 'Statehood Day'),
  ('2036-08-16', 'VT', 'Bennington Battle Day'),
  ('2036-09-01', 'US', 'Labor Day'),
  ('2036-10-06', 'CO', 'Frances Xavier Cabrini Day'),
  ('2036-10-13', 'US', 'Columbus Day or Indigenous Peoples’ Day'),
  ('2036-10-18', 'AK', 'Alaska Day'),
  ('2036-10-31', 'NV', 'Nevada Day'),
  ('2036-11-11', 'US', 'Veterans Day'),
  ('2036-11-27', 'US', 'Thanksgiving Day'),
  ('2036-11-28', 'US', 'Day after Thanksgiving'),
  ('2036-12-25', 'US', 'Christmas Day');
