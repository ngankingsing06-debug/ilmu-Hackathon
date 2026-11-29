-- Receiving: Deliveries, their lines, the stock ledger and Return drafts.

create table deliveries (
  id bigint generated always as identity primary key,
  supplier_id bigint not null references suppliers (id),
  received_at timestamptz not null,
  status text not null default 'open' check (status in ('open', 'closed')),
  invoice_photo_ref text,
  received_by text not null
);
create index deliveries_supplier_id_idx on deliveries (supplier_id);

create table delivery_lines (
  id bigint generated always as identity primary key,
  delivery_id bigint not null references deliveries (id) on delete cascade,
  ingredient_id bigint not null references ingredients (id),
  invoice_item text,
  delivered_quantity numeric(12,3) check (delivered_quantity >= 0),
  accepted_quantity numeric(12,3),
  rejected_quantity numeric(12,3),
  unit_price numeric(12,2), -- Owner only (column grants below)
  expiry_date date,
  photo_ref text,
  ai_status text check (ai_status in ('fresh', 'questionable', 'spoiled')),
  ai_confidence numeric(4,3),
  ai_defects text,
  status text not null default 'pending'
    check (status in ('pending', 'accept_suggested', 'needs_inspection', 'reject_suggested', 'confirmed')),
  confirmed_by text,
  -- delivered = accepted + rejected, enforced where it cannot be bypassed
  constraint delivery_lines_quantities_add_up check (
    status <> 'confirmed'
    or (accepted_quantity >= 0 and rejected_quantity >= 0 and accepted_quantity + rejected_quantity = delivered_quantity)
  )
);
create index delivery_lines_delivery_id_idx on delivery_lines (delivery_id);
create index delivery_lines_ingredient_id_idx on delivery_lines (ingredient_id);

-- Stock is a ledger: on-hand = sum of movements. Nothing is ever deducted twice because
-- each source (a Delivery line, a day's production) may write only once.
create table stock_movements (
  id bigint generated always as identity primary key,
  ingredient_id bigint not null references ingredients (id),
  quantity numeric(12,3) not null,
  kind text not null check (kind in ('received', 'consumed', 'waste', 'adjustment')),
  delivery_line_id bigint references delivery_lines (id),
  expiry_date date,
  occurred_at timestamptz not null,
  note text,
  constraint stock_movements_sign check (
    (kind = 'received' and quantity > 0)
    or (kind in ('consumed', 'waste') and quantity < 0)
    or (kind = 'adjustment' and quantity <> 0)
  )
);
create index stock_movements_ingredient_id_idx on stock_movements (ingredient_id);
create unique index stock_movements_one_receipt_per_line on stock_movements (delivery_line_id) where kind = 'received';

create table supplier_returns (
  id bigint generated always as identity primary key,
  delivery_line_id bigint not null references delivery_lines (id),
  quantity numeric(12,3) not null check (quantity > 0),
  reason text not null,
  photo_ref text,
  remedy text not null default 'replace' check (remedy in ('replace', 'refund', 'credit')),
  status text not null default 'draft'
    check (status in ('draft', 'requested', 'replied', 'replaced', 'credited', 'refused')),
  requested_at timestamptz
);
create index supplier_returns_delivery_line_id_idx on supplier_returns (delivery_line_id);

grant select, insert, update, delete on deliveries, delivery_lines, stock_movements, supplier_returns to rotipilot_owner;

-- Staff receive goods: they create and confirm lines but never read the invoice price.
grant select, insert, update on deliveries to rotipilot_staff;
grant insert on delivery_lines to rotipilot_staff;
grant select (id, delivery_id, ingredient_id, invoice_item, delivered_quantity, accepted_quantity, rejected_quantity,
              expiry_date, photo_ref, ai_status, ai_confidence, ai_defects, status, confirmed_by)
  on delivery_lines to rotipilot_staff;
grant update (delivered_quantity, accepted_quantity, rejected_quantity, expiry_date, photo_ref,
              ai_status, ai_confidence, ai_defects, status, confirmed_by)
  on delivery_lines to rotipilot_staff;
grant select, insert on stock_movements to rotipilot_staff;
grant select, insert on supplier_returns to rotipilot_staff;
grant usage on all sequences in schema public to rotipilot_owner, rotipilot_staff;
