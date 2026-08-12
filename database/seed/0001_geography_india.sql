-- ═══════════════════════════════════════════════════════════════════════════
-- SEED — INDIAN GEOGRAPHY  (BUG-03)
-- ═══════════════════════════════════════════════════════════════════════════
-- States and union territories with their GST state codes.
--
-- This is PUBLIC REFERENCE DATA, not client business data: the GST state code
-- for Madhya Pradesh is 23 regardless of what Borofirst decides. Seeding it
-- invents nothing, which is why it is here while products, lenders and
-- commission rates remain empty pending client input.
--
-- Districts and cities are seeded only for the states where Borofirst has a
-- documented presence (Department Structure Manual names Indore and Bhopal).
-- The rest are for the client to supply — see docs/templates/.
-- ═══════════════════════════════════════════════════════════════════════════

insert into states (code, name, gst_state_code, region, is_union_territory) values
  ('JK','Jammu and Kashmir','01','North',   false),
  ('HP','Himachal Pradesh', '02','North',   false),
  ('PB','Punjab',           '03','North',   false),
  ('CH','Chandigarh',       '04','North',   true ),
  ('UK','Uttarakhand',      '05','North',   false),
  ('HR','Haryana',          '06','North',   false),
  ('DL','Delhi',            '07','North',   true ),
  ('RJ','Rajasthan',        '08','North',   false),
  ('UP','Uttar Pradesh',    '09','North',   false),
  ('BR','Bihar',            '10','East',    false),
  ('SK','Sikkim',           '11','North-East', false),
  ('AR','Arunachal Pradesh','12','North-East', false),
  ('NL','Nagaland',         '13','North-East', false),
  ('MN','Manipur',          '14','North-East', false),
  ('MZ','Mizoram',          '15','North-East', false),
  ('TR','Tripura',          '16','North-East', false),
  ('ML','Meghalaya',        '17','North-East', false),
  ('AS','Assam',            '18','North-East', false),
  ('WB','West Bengal',      '19','East',     false),
  ('JH','Jharkhand',        '20','East',     false),
  ('OR','Odisha',           '21','East',     false),
  ('CG','Chhattisgarh',     '22','Central',  false),
  ('MP','Madhya Pradesh',   '23','Central',  false),
  ('GJ','Gujarat',          '24','West',     false),
  ('DH','Dadra and Nagar Haveli and Daman and Diu','26','West', true),
  ('MH','Maharashtra',      '27','West',     false),
  ('KA','Karnataka',        '29','South',    false),
  ('GA','Goa',              '30','West',     false),
  ('LD','Lakshadweep',      '31','South',    true ),
  ('KL','Kerala',           '32','South',    false),
  ('TN','Tamil Nadu',       '33','South',    false),
  ('PY','Puducherry',       '34','South',    true ),
  ('AN','Andaman and Nicobar Islands','35','South', true),
  ('TS','Telangana',        '36','South',    false),
  ('AP','Andhra Pradesh',   '37','South',    false),
  ('LA','Ladakh',           '38','North',    true )
on conflict (code) do nothing;

-- Districts and cities for the documented operating footprint only.
--
-- `districts` and `cities` carry no unique constraint beyond their surrogate
-- primary key, so `on conflict do nothing` would never fire and a second run
-- would duplicate every row. Idempotence is therefore explicit here rather
-- than delegated to a constraint — adding one is a schema change, and this
-- sprint does not change the schema.
do $$
declare v_mp uuid;
begin
  select id into v_mp from states where code = 'MP';
  if v_mp is null then
    raise exception 'MP not seeded; states insert must run first';
  end if;

  insert into districts (state_id, code, name)
  select v_mp, d.code, d.name
    from (values ('IND','Indore'), ('BPL','Bhopal'),
                 ('JBP','Jabalpur'), ('GWL','Gwalior')) as d(code, name)
   where not exists (
     select 1 from districts x where x.state_id = v_mp and x.name = d.name);

  -- Each of the four is its district's headquarter city and shares its name.
  insert into cities (district_id, name, tier)
  select d.id, d.name, 2
    from districts d
   where d.state_id = v_mp
     and not exists (
       select 1 from cities c where c.district_id = d.id and c.name = d.name);
end
$$;

do $$
begin
  raise notice 'Geography seeded: % states, % districts, % cities',
    (select count(*) from states),
    (select count(*) from districts),
    (select count(*) from cities);
  raise warning
    'Districts and cities are seeded for Madhya Pradesh ONLY (the documented '
    'operating footprint). Supply the rest via docs/templates/ — see BUG-03.';
end
$$;
