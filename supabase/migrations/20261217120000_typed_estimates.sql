-- Better Than Nothing: estimates the contractor types in their own words, with their own price.
-- Run this after 20261216180000_schedule.sql.
--
-- A job is either measured room by room ('rooms') or typed ('typed'). Both kinds of answers are
-- kept, so switching back and forth loses nothing. The existing row rules cover the new columns:
-- a contractor still reaches only their own jobs.

alter table public.jobs
  add column kind        text not null default 'rooms' check (kind in ('rooms', 'typed')),
  add column typed_work  text not null default '' check (char_length(typed_work) <= 4000),
  add column typed_price text not null default '' check (char_length(typed_price) <= 12);
grant insert (kind, typed_work, typed_price), update (kind, typed_work, typed_price) on public.jobs to authenticated;

-- The same as before, plus typed estimates. Replacing a function keeps who may run it.
create or replace function public.send_quote(p_job uuid, p_work jsonb, p_total_cents integer, p_deposit_cents integer, p_valid_days integer,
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

  -- A typed estimate has the contractor's own price, so the rates play no part in it.
  if v_job.kind = 'rooms' and not v_maker.rates_are_mine then raise exception 'Enter your own rates before sending a quote'; end if;
  if btrim(v_maker.business_name) = '' then raise exception 'Add your business name before sending a quote'; end if;
  if btrim(v_job.customer_name) = '' then raise exception 'Add the customer''s name before sending a quote'; end if;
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
  insert into public.quotes (id, job_id, contractor_id, business_name, contact, license, customer_name, customer_address,
                             notes, work, total_cents, deposit_cents, good_until, work_days, token_hash, code_hash)
  values (v_id, v_job.id, v_job.contractor_id, v_maker.business_name, v_maker.contact, v_maker.license,
          v_job.customer_name, v_job.customer_address, v_job.notes, p_work, p_total_cents, p_deposit_cents,
          (now() at time zone 'America/Los_Angeles')::date + p_valid_days, p_work_days,
          sha256(convert_to(v_token, 'UTF8')), sha256(convert_to(v_id::text || v_code, 'UTF8')));
  return query select v_id, v_token, v_code;
end $$;
