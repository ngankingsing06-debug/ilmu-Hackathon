-- AI Purchasing Assistant (grilling-log Q39, ADR-0007). Owner only: buying prices and limits.

-- A Supplier's quote for one stock item: from their reply (read by ILMU, checked by the Owner),
-- their price list, or a clearly marked sample. The newest quote per Supplier and item counts.
create table supplier_quotes (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id),
  ingredient_id bigint not null references ingredients (id),
  unit_price numeric(12,2) not null check (unit_price > 0),
  -- RM per delivery from this Supplier; null when they did not say.
  delivery_fee numeric(12,2) check (delivery_fee >= 0),
  -- Delivery is free when the Supplier's whole order comes to at least this many RM.
  free_delivery_from numeric(12,2) check (free_delivery_from > 0),
  minimum_quantity numeric(12,3) not null default 0 check (minimum_quantity >= 0),
  quoted_on date not null,
  arrives_on date not null check (arrives_on >= quoted_on),
  valid_until date not null check (valid_until >= quoted_on),
  source text not null check (source in ('reply', 'price_list', 'sample')),
  -- The Supplier's own words, kept for a reply so every number can be checked against them.
  reply_text text check (char_length(reply_text) between 1 and 4000),
  -- A reply the Owner must decide on (over a rule, too late): kept, but never compared or ordered
  -- until the Owner agrees to it, so it cannot hide a still-valid better quote.
  held boolean not null default false,
  constraint supplier_quotes_reply_keeps_text check ((source = 'reply') = (reply_text is not null))
);
create index supplier_quotes_supplier_id_idx on supplier_quotes (supplier_id);
create index supplier_quotes_ingredient_id_idx on supplier_quotes (ingredient_id);

-- The Owner's limits for the agent (ADR-0007): the most it may agree to per unit of an item, which
-- Suppliers it may negotiate with (a contract Supplier never, whatever this says), and the most one
-- order may cost. In their own tables: Staff may read ingredients and suppliers, never a limit.
create table agent_item_limits (
  ingredient_id bigint primary key references ingredients (id) on delete cascade,
  max_unit_price numeric(12,2) not null check (max_unit_price > 0)
);
create table agent_supplier_rules (
  supplier_id bigint primary key references suppliers (id) on delete cascade,
  may_negotiate boolean not null
);

create table agent_settings (
  id smallint primary key default 1 check (id = 1),
  max_order_total numeric(12,2) check (max_order_total > 0)
);
insert into agent_settings (id) values (1);

grant select, insert, update, delete on supplier_quotes, agent_item_limits, agent_supplier_rules to rotipilot_owner;
grant select, update on agent_settings to rotipilot_owner;

-- A negotiation with one Supplier for one item (ADR-0007): their first offer, our one counter-offer,
-- and the outcome. At most one open per Supplier and item, so a saved reply never starts another.
create table negotiations (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id),
  ingredient_id bigint not null references ingredients (id),
  quantity numeric(12,3) not null check (quantity > 0),
  deliver_on date not null,
  opened_on date not null,
  first_offer numeric(12,2) not null check (first_offer > 0),
  -- The best recent price it aimed at, and the Owner's limit, as they were when it opened.
  target_price numeric(12,2) check (target_price > 0),
  max_unit_price numeric(12,2) not null check (max_unit_price > 0),
  counter_offer numeric(12,2) not null check (counter_offer > 0 and counter_offer < first_offer),
  -- countered: our counter-offer is out; ready: their reply passed the rules, waiting for the Owner's OK;
  -- accepted: the Owner agreed; owner: the assistant stopped, the Owner decides; closed: ended without a deal.
  status text not null default 'countered' check (status in ('countered', 'ready', 'accepted', 'owner', 'closed')),
  proposed_price numeric(12,2) check (proposed_price > 0),
  agreed_price numeric(12,2) check (agreed_price > 0),
  owner_reason text,
  -- Why it is the Owner's to decide, as a kind screens sort by (review r4: never parsed from owner_reason).
  owner_case text check (owner_case in ('no_price', 'over_limit', 'over_first_offer', 'out_of_rounds', 'too_late', 'yours')),
  -- The quote their reply was saved as (none when the reply gave no price or no arrival day).
  reply_quote_id bigint references supplier_quotes (id),
  constraint negotiations_agreed_when_accepted check ((status = 'accepted') = (agreed_price is not null)),
  constraint negotiations_proposed_when_ready check (status <> 'ready' or proposed_price is not null),
  constraint negotiations_case_when_owner check (status = 'owner' or owner_case is null)
);
create index negotiations_supplier_id_idx on negotiations (supplier_id);
create index negotiations_ingredient_id_idx on negotiations (ingredient_id);
create index negotiations_reply_quote_id_idx on negotiations (reply_quote_id);
create unique index negotiations_one_open on negotiations (supplier_id, ingredient_id) where status in ('countered', 'ready');

-- Every message in and out of a negotiation, kept (ADR-0007). `sent_at`: when it went out (ours, once
-- the Owner says so) or came in (theirs); null for a draft not sent yet.
create table negotiation_messages (
  id bigint generated always as identity primary key,
  negotiation_id bigint not null references negotiations (id) on delete cascade,
  direction text not null check (direction in ('out', 'in')),
  text text not null check (char_length(text) between 1 and 4000),
  sent_at timestamptz,
  -- The Owner typed or changed the reply's values, so no reader read them (review r4).
  entered boolean not null default false,
  constraint negotiation_messages_in_has_time check (direction = 'out' or sent_at is not null)
);
create index negotiation_messages_negotiation_id_idx on negotiation_messages (negotiation_id);

grant select, insert, update, delete on negotiations, negotiation_messages to rotipilot_owner;

-- Whole-order deals (grilling-log Q39, design review N6; review 2026-12-04 r3, I5, I7): the Owner asked a
-- Supplier for free delivery or a discount on one order, and what came of it. A deal is an order-level
-- discount: every line keeps the Supplier's own price, and the order comes to exactly the agreed total.
-- `lines` is the order it was made for ([{"ingredientId": 1, "quantity": 12}, ...]); once the order
-- changes the deal no longer holds (status `changed`) and the Owner asks again.
create table order_deals (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id),
  deliver_on date not null,
  kind text not null check (kind in ('free_delivery', 'discount')),
  asked_text text not null check (char_length(asked_text) between 1 and 4000),
  asked_total numeric(12,2) not null check (asked_total > 0),
  lines jsonb not null check (jsonb_typeof(lines) = 'array'),
  sent_at timestamptz,
  reply_text text check (char_length(reply_text) between 1 and 4000),
  -- owner: code handed their answer to the Owner; closed: the Owner said no discount (review r4, B3).
  status text not null default 'drafted' check (status in ('drafted', 'sent', 'agreed', 'owner', 'changed', 'closed')),
  agreed_total numeric(12,2) check (agreed_total >= 0),
  -- The total their answer gave (as the Owner read it), kept when it was handed to the Owner.
  offered_total numeric(12,2) check (offered_total >= 0),
  -- The Owner agreed it themselves (code had handed it over).
  by_owner boolean not null default false,
  owner_reason text,
  -- A changed deal keeps the total that was agreed, for the record.
  constraint order_deals_agreed_has_total check (status <> 'agreed' or agreed_total is not null),
  constraint order_deals_discount_only check (agreed_total is null or agreed_total <= asked_total)
);
create index order_deals_supplier_id_idx on order_deals (supplier_id);
create unique index order_deals_one_live on order_deals (supplier_id, deliver_on) where status not in ('changed', 'closed');

-- The Supplier the Owner chose for an item on Quotes, for one delivery day (not the recommendation).
create table item_choices (
  ingredient_id bigint not null references ingredients (id) on delete cascade,
  deliver_on date not null,
  supplier_id bigint not null references suppliers (id),
  primary key (ingredient_id, deliver_on)
);
create index item_choices_supplier_id_idx on item_choices (supplier_id);

-- A purchase order's whole-order discount (RM off its lines and delivery), from an agreed deal.
alter table purchase_orders add column discount numeric(12,2) not null default 0 check (discount >= 0);

grant select, insert, update, delete on order_deals, item_choices to rotipilot_owner;
