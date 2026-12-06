-- Sets on the customer shop (ticket real-shop/10; spec "Sets on the customer shop", "Data model additions").
-- A pair rule found in the shop's receipts becomes a two-item set the Owner publishes with one tap. Rules:
-- skills/backend (identity ids, timestamptz, numeric money, text + check for enums, every FK indexed,
-- nothing granted to PUBLIC). Owner only (ADR-0006): Staff get no grant. The customer page (ticket 11)
-- reads `web_sets_published` only.

-- The most a set may take off its items' total, in percent (the Owner's limit; spec default 5%).
alter table agent_settings add column set_discount_cap numeric(4,2) not null default 5
  check (set_discount_cap >= 0 and set_discount_cap <= 30);

-- One row per publishing. Unpublishing stamps the row and keeps it (history); publishing the pair again
-- adds a new row. Prices are computed in code (set price = item total less the discount, rounded up to the
-- next 10 sen) and checked here again: the saving never exceeds the cap the Owner had when publishing.
create table web_sets (
  id bigint generated always as identity primary key,
  item_a bigint not null references products (id),
  item_b bigint not null references products (id),
  discount_percent numeric(4,2) not null check (discount_percent >= 0),
  cap_percent numeric(4,2) not null check (cap_percent >= 0 and cap_percent <= 30),
  items_total numeric(12,2) not null check (items_total > 0),
  price numeric(12,2) not null check (price > 0),
  -- The rule's numbers as they were when it was published (receipts with both, with A, base rate, Wilson
  -- lower bound, lift, p, the last 4 weeks): computed in code, never by the model.
  evidence jsonb not null check (jsonb_typeof(evidence) = 'object'),
  -- The plain-words line customers see ("6 in 10 receipts with this tin also have the board; ...").
  evidence_text text not null check (length(evidence_text) between 1 and 500),
  -- The POS bundle or discount key Staff ring the set up with. Without one the set is for online payment only.
  pos_key text check (pos_key is null or (length(pos_key) between 1 and 40 and pos_key ~ '^[A-Za-z0-9][A-Za-z0-9 ._+/-]*$')),
  published_by text not null check (length(published_by) between 1 and 100),
  published_at timestamptz not null,
  unpublished_by text check (unpublished_by is null or length(unpublished_by) between 1 and 100),
  unpublished_at timestamptz,
  constraint web_sets_two_items check (item_a <> item_b),
  constraint web_sets_discount_within_cap check (discount_percent <= cap_percent),
  constraint web_sets_price_not_above_total check (price <= items_total),
  -- Rounded up to 10 sen, so the saving stays within the discount: total − price ≤ total × discount.
  constraint web_sets_saving_within_discount check ((items_total - price) * 100 <= items_total * discount_percent),
  constraint web_sets_price_in_10_sen check (price = items_total or mod(price * 100, 10) = 0),
  constraint web_sets_unpublished_together check ((unpublished_at is null) = (unpublished_by is null)),
  constraint web_sets_unpublished_after check (unpublished_at is null or unpublished_at >= published_at)
);
create index web_sets_item_a_idx on web_sets (item_a);
create index web_sets_item_b_idx on web_sets (item_b);
-- At most one live set per pair, in either order.
create unique index web_sets_live_pair_idx on web_sets (least(item_a, item_b), greatest(item_a, item_b)) where unpublished_at is null;

grant select, insert on web_sets to rotipilot_owner;
grant update (unpublished_by, unpublished_at) on web_sets to rotipilot_owner;

-- "Not now" on a found set: that pair is not offered again (it stays in Sales intelligence). Removed to
-- offer it again.
create table web_set_dismissals (
  item_a bigint not null references products (id),
  item_b bigint not null references products (id),
  dismissed_by text not null check (length(dismissed_by) between 1 and 100),
  dismissed_at timestamptz not null,
  primary key (item_a, item_b),
  constraint web_set_dismissals_ordered check (item_a < item_b)
);
create index web_set_dismissals_item_b_idx on web_set_dismissals (item_b);

grant select, insert, delete on web_set_dismissals to rotipilot_owner;

-- What the customer page reads (ticket 11 grants it to its own role): live sets only, the items, price,
-- saving and the evidence line; never who published or the full evidence numbers. A plain view runs with
-- its owner's rights, so that role needs no grant on web_sets or products.
create view web_sets_published as
  select s.id, a.name as item_a, b.name as item_b, s.items_total, s.price, s.items_total - s.price as saving,
         s.discount_percent, s.evidence_text, s.pos_key is not null as at_counter, s.published_at
  from web_sets s
  join products a on a.id = s.item_a
  join products b on b.id = s.item_b
  where s.unpublished_at is null;

grant select on web_sets_published to rotipilot_owner;
