-- Invoice numbers BFS/2627/0001: financial year from the invoice date, a counter per year,
-- the series changeable. Run on a local test copy; everything is rolled back.
--   psql -d bf_qa -f database/tests/invoice_series_test.sql
begin;

create or replace function pg_temp.check(p_what text, p_got text, p_want text) returns void language plpgsql as $$
begin
  raise notice '% | % → % (expected %)', case when p_got is not distinct from p_want then 'PASS' else 'FAIL' end, p_what, p_got, p_want;
end $$;

create or replace function pg_temp.fy(d date) returns text language sql as $$ select public.invoice_financial_year(d) $$;

create or replace function pg_temp.draft(d date) returns uuid language plpgsql as $$
declare v_lender uuid;
begin
  select id into v_lender from lenders where code = 'SERIES-T';
  return create_invoice(v_lender, d, null, d, d, 'Uttar Pradesh (09)', false, 18, '9962', null,
    '[{"description":"Commission","amount":1000}]'::jsonb);
end $$;

do $$
declare a uuid; b uuid; c uuid; d uuid; e uuid; info jsonb;
begin
  perform set_config('request.jwt.claim.sub', (select auth_user_id::text from users where email = 'superadmin@borofirst.test'), true);
  insert into lenders (code, name, lender_type) values ('SERIES-T', 'Series Test Bank', 'bank');

  perform pg_temp.check('31 Mar 2027 is still 2026-27', pg_temp.fy('2027-03-31'), '2627');
  perform pg_temp.check('1 Apr 2027 starts 2027-28',   pg_temp.fy('2027-04-01'), '2728');
  perform pg_temp.check('1 Apr 2026 starts 2026-27',   pg_temp.fy('2026-04-01'), '2627');
  perform pg_temp.check('31 Mar 2026 is 2025-26',      pg_temp.fy('2026-03-31'), '2526');
  perform pg_temp.check('Jan 2028 is 2027-28',         pg_temp.fy('2028-01-15'), '2728');
  perform pg_temp.check('Dec 2026 is 2026-27',         pg_temp.fy('2026-12-09'), '2627');
  perform pg_temp.check('2099-2100 rolls over',        pg_temp.fy('2099-05-01'), '9900');

  update number_series set prefix = 'BFS', padding = 4 where series_type = 'invoice' and financial_year is null;
  delete from number_series where series_type = 'invoice' and financial_year is not null;

  info := invoice_series_info('2026-12-09');
  perform pg_temp.check('preview of the first number', info ->> 'next_number', 'BFS/2627/0001');

  a := pg_temp.draft('2026-12-09'); b := pg_temp.draft('2027-02-10');
  perform pg_temp.check('first invoice',  raise_invoice(a), 'BFS/2627/0001');
  perform pg_temp.check('second invoice', raise_invoice(b), 'BFS/2627/0002');
  perform pg_temp.check('preview moves on', invoice_series_info('2026-12-09') ->> 'next_number', 'BFS/2627/0003');

  c := pg_temp.draft('2027-04-02');
  perform pg_temp.check('new financial year restarts at 0001', raise_invoice(c), 'BFS/2728/0001');
  d := pg_temp.draft('2027-03-31');
  perform pg_temp.check('an invoice dated in the old year keeps counting there', raise_invoice(d), 'BFS/2627/0003');

  info := set_invoice_series(' abc ');
  perform pg_temp.check('series changed (upper-cased, trimmed)', info ->> 'series', 'ABC');
  e := pg_temp.draft('2026-12-20');
  perform pg_temp.check('next number uses the new series', raise_invoice(e), 'ABC/2627/0004');

  begin perform set_invoice_series('TOO-LONG-X'); perform pg_temp.check('long series refused', 'allowed', 'refused');
  exception when others then perform pg_temp.check('long series refused', 'refused', 'refused'); end;
  begin perform set_invoice_series('BF/S'); perform pg_temp.check('slash refused', 'allowed', 'refused');
  exception when others then perform pg_temp.check('slash refused', 'refused', 'refused'); end;
  begin perform set_invoice_series(''); perform pg_temp.check('empty refused', 'allowed', 'refused');
  exception when others then perform pg_temp.check('empty refused', 'refused', 'refused'); end;

  -- a number past 9999 is not cut short
  update number_series set current_value = 9999 where series_type = 'invoice' and financial_year = '2627';
  perform pg_temp.check('past 9999 keeps all digits', raise_invoice(pg_temp.draft('2026-12-21')), 'ABC/2627/10000');

  -- someone without permission cannot change it
  perform set_config('request.jwt.claim.sub', (select auth_user_id::text from users where email = 'rm.indore@borofirst.test'), true);
  begin perform set_invoice_series('XYZ'); perform pg_temp.check('a sales user cannot change the series', 'allowed', 'refused');
  exception when others then perform pg_temp.check('a sales user cannot change the series', 'refused', 'refused'); end;
end $$;

rollback;
