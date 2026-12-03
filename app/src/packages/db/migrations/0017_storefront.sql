-- The Stockvia retail web app (frontend branch stockvia-frontend) on this database: what a retail
-- catalog, supplier directory, quotation and purchase order carry beyond the bakery model.
-- Expand phase as in 0016: columns are added, nothing the bakery screens use is changed.

-- A product as the shop lists it. `unit_label` is what one sold unit is called ("pack", "bottle");
-- the stock item keeps counting in kg / l / pcs.
alter table products add column sku text unique check (sku is null or length(sku) between 1 and 60);
alter table products add column barcode text not null default '';
alter table products add column brand text not null default '';
alter table products add column packaging text;
alter table products add column unit_label text;
alter table products add column image_url text check (image_url is null or image_url ~ '^(https://|/)[^\s]*$');
alter table products add column active boolean not null default true;

-- Who to talk to at a Supplier. WhatsApp stays the number the Owner sends from (ADR-0003).
alter table suppliers add column contact_name text not null default '';
alter table suppliers add column email text not null default '';
alter table suppliers add column phone text not null default '';
alter table suppliers add column active boolean not null default true;

-- A quotation, not only a price (grilling-log Q39): what the Owner pays in total and when it arrives.
alter table supplier_prices add column delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0);
alter table supplier_prices add column discount numeric(12,2) not null default 0 check (discount >= 0);
alter table supplier_prices add column minimum_quantity numeric(12,3) not null default 0 check (minimum_quantity >= 0);
alter table supplier_prices add column pack_size numeric(12,3) not null default 1 check (pack_size > 0);
alter table supplier_prices add column lead_days integer not null default 1 check (lead_days between 0 and 60);
alter table supplier_prices add column valid_until date;

-- A purchase order the Owner writes by hand, and what each line has actually received.
alter table purchase_orders add column created_on date not null default current_date;
alter table purchase_orders add column delivery_fee numeric(12,2) not null default 0 check (delivery_fee >= 0);
alter table purchase_orders add column discount numeric(12,2) not null default 0 check (discount >= 0);
alter table purchase_orders add column note text not null default '';
alter table purchase_order_lines add column received_quantity numeric(12,3) not null default 0 check (received_quantity >= 0);
