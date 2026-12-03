-- How many days after an order a Supplier delivers (grilling-log Q37). The Reorder list covers that,
-- plus one day until the next order. Retail stock itself is 0016_retail_stock.sql.
alter table suppliers add column lead_days integer not null default 1 check (lead_days between 0 and 60);
