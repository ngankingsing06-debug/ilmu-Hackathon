-- Festival calendar and Festival Kits (ticket real-shop/15; grilling log Q52). Rules: skills/backend (identity
-- ids, timestamptz, numeric money, text + check for enums, every FK indexed, nothing granted to PUBLIC, pinned
-- search_path on every security definer function). Owner only (ADR-0006), except what the customer page reads
-- and calls: web_festival_kits() and place_online_order_with_kits(), as rotipilot_customer_web.
--
-- What is stored of a recipe: its title, batch size, the ingredient lines mapped to products, what the shop does
-- not sell ("also need") and the source link. Never a method or any copied recipe text.

-- The Owner's one-time confirmation of a gazetted, moon-sighted date (Raya, Haji, Deepavali), possibly moved
-- a day from the list; also a date the list does not have yet. CNY and Mid-Autumn are computed in code.
create table festival_dates (
  festival text not null check (festival in ('raya', 'haji', 'deepavali')),
  year integer not null check (year between 2024 and 2100),
  day1 date not null,
  confirmed_by text not null check (length(confirmed_by) between 1 and 100),
  confirmed_at timestamptz not null,
  primary key (festival, year),
  constraint festival_dates_in_its_year check (extract(year from day1)::integer = year)
);
grant select, insert, update on festival_dates to rotipilot_owner;

-- One row per publishing; unpublishing stamps it and keeps it (history), as web_sets. The price is computed in
-- code (items at today's prices less the discount, rounded up to the next 10 sen; ticket 10's rule) and checked
-- here again. The customer page re-prices from today's prices and the customer's unticks.
create table festival_kits (
  id bigint generated always as identity primary key,
  festival text not null check (festival in ('cny', 'raya', 'haji', 'mid-autumn', 'deepavali', 'christmas')),
  -- Day 1 of the festival the kit is for: offered until then; ticket 16's window reads it.
  festival_day date not null,
  title text not null check (length(title) between 1 and 80),
  recipe_key text not null check (recipe_key ~ '^[a-z0-9-]{1,60}$'),
  source_kind text not null check (source_kind in ('team', 'web')),
  source_url text check (source_url is null or (length(source_url) <= 500 and source_url ~ '^https?://')),
  source_label text not null check (length(source_label) between 1 and 100),
  batch_size integer not null check (batch_size between 1 and 2000),
  batch_unit text not null check (batch_unit in ('pieces', 'cakes')),
  -- Lines the shop does not sell: [{"name": "Egg yolks", "amount": 4, "unit": "pc"}].
  also_need jsonb not null default '[]'::jsonb check (jsonb_typeof(also_need) = 'array'),
  discount_percent numeric(4,2) not null check (discount_percent >= 0),
  cap_percent numeric(4,2) not null check (cap_percent >= 0 and cap_percent <= 30),
  items_total numeric(12,2) not null check (items_total > 0),
  price numeric(12,2) not null check (price > 0),
  -- The Owner's estimate of how many kits will sell before the festival (ticket 16's expected kit demand).
  expected_kits integer not null check (expected_kits between 0 and 10000),
  -- The POS discount key Staff ring a kit up with. Without one the kit is for online payment only.
  pos_key text check (pos_key is null or (length(pos_key) between 1 and 40 and pos_key ~ '^[A-Za-z0-9][A-Za-z0-9 ._+/-]*$')),
  published_by text not null check (length(published_by) between 1 and 100),
  published_at timestamptz not null,
  unpublished_by text check (unpublished_by is null or length(unpublished_by) between 1 and 100),
  unpublished_at timestamptz,
  constraint festival_kits_web_has_link check ((source_kind = 'web') = (source_url is not null)),
  constraint festival_kits_discount_within_cap check (discount_percent <= cap_percent),
  constraint festival_kits_price_not_above_total check (price <= items_total),
  constraint festival_kits_saving_within_discount check ((items_total - price) * 100 <= items_total * discount_percent),
  constraint festival_kits_price_in_10_sen check (price = items_total or mod(price * 100, 10) = 0),
  constraint festival_kits_unpublished_together check ((unpublished_at is null) = (unpublished_by is null)),
  constraint festival_kits_unpublished_after check (unpublished_at is null or unpublished_at >= published_at)
);
create index festival_kits_live_idx on festival_kits (festival_day) where unpublished_at is null;
grant select, insert on festival_kits to rotipilot_owner;
grant update (unpublished_by, unpublished_at) on festival_kits to rotipilot_owner;

create table festival_kit_items (
  kit_id bigint not null references festival_kits (id) on delete cascade,
  position smallint not null check (position between 1 and 60),
  product_id bigint not null references products (id),
  ingredient text not null check (length(ingredient) between 1 and 60),
  role text not null check (role in ('ingredient', 'tool', 'packaging')),
  need_amount numeric(10,1) not null check (need_amount > 0),
  need_unit text not null check (need_unit in ('g', 'ml', 'pc')),
  packs integer not null check (packs between 1 and 99),
  -- The selling price when published (the page re-prices from today's prices).
  unit_price numeric(12,2) not null check (unit_price > 0),
  -- matched: code; swapped: the Owner's pick; proposed: the model's pick, confirmed by the Owner before publishing.
  how text not null check (how in ('matched', 'swapped', 'proposed')),
  primary key (kit_id, position)
);
create index festival_kit_items_product_id_idx on festival_kit_items (product_id);
grant select, insert on festival_kit_items to rotipilot_owner;

-- A kit bought in an online order: which kit, how many, the items the customer already had (unticked), and the
-- kit's total and price (today's prices) at ordering. Its items are ordinary lines of the order.
create table online_order_kits (
  id bigint generated always as identity primary key,
  order_id bigint not null references online_orders (id) on delete cascade,
  kit_id bigint not null references festival_kits (id),
  quantity integer not null check (quantity between 1 and 20),
  without_products bigint[] not null default '{}',
  items_total numeric(12,2) not null check (items_total > 0),
  price numeric(12,2) not null check (price > 0 and price <= items_total)
);
create index online_order_kits_order_id_idx on online_order_kits (order_id);
create index online_order_kits_kit_id_idx on online_order_kits (kit_id);
grant select on online_order_kits to rotipilot_owner;

-- The kit price in sen: the total less the discount, rounded UP to the next 10 sen (web-sets setPrice).
create function kit_price_sen(p_total_sen bigint, p_discount numeric) returns bigint
language sql immutable set search_path = public, pg_temp as $$
  select case when round(p_discount * 100) = 0 then p_total_sen
              else least(p_total_sen, (ceil((p_total_sen * (10000 - round(p_discount * 100)))::numeric / 100000) * 10)::bigint) end
$$;
revoke all on function kit_price_sen(bigint, numeric) from public;

-- What the customer page reads: live kits up to their festival's day 1, each item at today's price and
-- whether it can be ordered now (above its buffer after holds, for one kit). Never a count, a cost or who published.
create function web_festival_kits(p_now timestamptz) returns jsonb
language sql stable security definer set search_path = public, pg_temp as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', k.id, 'festival', k.festival, 'festivalDay', k.festival_day, 'title', k.title,
    'sourceLabel', k.source_label, 'sourceUrl', k.source_url, 'batch', k.batch_size, 'batchUnit', k.batch_unit,
    'alsoNeed', k.also_need, 'discountPercent', k.discount_percent, 'atCounter', k.pos_key is not null,
    'items', (
      select jsonb_agg(jsonb_build_object(
        'productId', i.product_id, 'name', p.name, 'ingredient', i.ingredient, 'role', i.role,
        'needAmount', i.need_amount, 'needUnit', i.need_unit, 'packs', i.packs, 'price', p.price,
        'available', w.listed is true and p.price > 0 and a.product_id is not null
                     and floor(a.projected - a.buffer - coalesce(r.held, 0)) >= i.packs
      ) order by i.position)
      from festival_kit_items i
      join products p on p.id = i.product_id
      left join web_products w on w.product_id = i.product_id
      left join web_availability a on a.product_id = i.product_id
      left join online_reserved(p_now) r on r.product_id = i.product_id
      where i.kit_id = k.id)
  ) order by k.festival_day, k.published_at desc, k.id), '[]'::jsonb)
  from festival_kits k
  where k.unpublished_at is null and k.festival_day >= (p_now at time zone 'Asia/Kuala_Lumpur')::date
$$;
revoke all on function web_festival_kits(timestamptz) from public;
grant execute on function web_festival_kits(timestamptz) to rotipilot_customer_web, rotipilot_owner;

-- Placing an order with kits. Each kit entry {"kitId": 3, "quantity": 1, "without": [12]} becomes its items
-- (less the ones the customer already has) as ordinary lines of place_online_order, whatever version of it is
-- current (tickets 11, 12); then the kit's saving, priced here from today's prices, comes off the order. Never
-- more than the items cost apart. A kit without a POS key is for online payment only.
create function place_online_order_with_kits(
  p_now timestamptz, p_kind text, p_cart jsonb, p_customer jsonb, p_door jsonb, p_token_hash text, p_device text, p_ip text
) returns jsonb
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_entry record;
  v_kit festival_kits%rowtype;
  v_items jsonb := case when jsonb_typeof(p_cart -> 'items') = 'array' then p_cart -> 'items' else '[]'::jsonb end;
  v_without bigint[];
  v_qty integer;
  v_lines integer;
  v_priced integer;
  v_total_sen bigint;
  v_price_sen bigint;
  v_saving numeric(12,2) := 0;
  v_kits jsonb := '[]'::jsonb;
  v_placed jsonb;
  v_order bigint;
  v_today date := (p_now at time zone 'Asia/Kuala_Lumpur')::date;
begin
  for v_entry in
    select e ->> 'kitId' as kit_id, e ->> 'quantity' as quantity, e -> 'without' as without
    from jsonb_array_elements(case when jsonb_typeof(p_cart -> 'kits') = 'array' then p_cart -> 'kits' else '[]'::jsonb end) e
  loop
    if v_entry.kit_id is null or v_entry.kit_id !~ '^[0-9]{1,15}$' or v_entry.quantity is null or v_entry.quantity !~ '^[0-9]{1,6}$'
       or (v_entry.without is not null and jsonb_typeof(v_entry.without) <> 'array') then
      raise exception 'That cart cannot be read. Open the shop page again.';
    end if;
    select * into v_kit from festival_kits where id = v_entry.kit_id::bigint and unpublished_at is null and festival_day >= v_today;
    if not found then raise exception 'A kit in your cart is no longer offered. Remove it and try again.'; end if;
    if v_kit.pos_key is null and p_kind is distinct from 'delivery' then
      raise exception 'That kit can only be bought with online payment, which is not open yet';
    end if;
    v_qty := v_entry.quantity::integer;
    if v_qty < 1 or v_qty > 20 then raise exception 'One order can take at most 20 of the kit %', v_kit.title; end if;
    v_without := array(select x::bigint from jsonb_array_elements_text(coalesce(v_entry.without, '[]'::jsonb)) x where x ~ '^[0-9]{1,15}$');
    select count(*) into v_lines from festival_kit_items i where i.kit_id = v_kit.id and not (i.product_id = any(v_without));
    if v_lines = 0 then raise exception 'A kit needs at least one item'; end if;
    -- Today's prices, items still on the page only.
    select count(*), coalesce(sum(i.packs * round(p.price * 100)), 0) into v_priced, v_total_sen
    from festival_kit_items i join products p on p.id = i.product_id join web_products w on w.product_id = i.product_id
    where i.kit_id = v_kit.id and not (i.product_id = any(v_without)) and w.listed and p.price > 0;
    if v_priced <> v_lines then raise exception 'A kit in your cart is no longer offered. Remove it and try again.'; end if;
    v_price_sen := kit_price_sen(v_total_sen, v_kit.discount_percent);
    v_saving := v_saving + v_qty * (v_total_sen - v_price_sen) / 100.0;
    v_items := v_items || (
      select jsonb_agg(jsonb_build_object('productId', i.product_id, 'quantity', i.packs * v_qty) order by i.position)
      from festival_kit_items i where i.kit_id = v_kit.id and not (i.product_id = any(v_without)));
    v_kits := v_kits || jsonb_build_array(jsonb_build_object('kit', v_kit.id, 'quantity', v_qty, 'without', to_jsonb(v_without),
                                                             'total', v_qty * v_total_sen / 100.0, 'price', v_qty * v_price_sen / 100.0));
  end loop;

  v_placed := place_online_order(p_now, p_kind, jsonb_set(p_cart - 'kits', '{items}', v_items), p_customer, p_door, p_token_hash, p_device, p_ip);
  update online_orders
     set items_total = items_total - v_saving, saving = saving + v_saving, total = total - v_saving
   where order_number = v_placed ->> 'orderNumber'
  returning id into v_order;
  insert into online_order_kits (order_id, kit_id, quantity, without_products, items_total, price)
    select v_order, (k ->> 'kit')::bigint, (k ->> 'quantity')::integer,
           array(select x::bigint from jsonb_array_elements_text(k -> 'without') x), (k ->> 'total')::numeric, (k ->> 'price')::numeric
    from jsonb_array_elements(v_kits) k;
  return jsonb_set(v_placed, '{total}', to_jsonb((v_placed ->> 'total')::numeric - v_saving));
end $$;
revoke all on function place_online_order_with_kits(timestamptz, text, jsonb, jsonb, jsonb, text, text, text) from public;
grant execute on function place_online_order_with_kits(timestamptz, text, jsonb, jsonb, jsonb, text, text, text) to rotipilot_customer_web;
