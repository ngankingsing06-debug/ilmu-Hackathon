-- SST is confirmed once per Supplier (build review round 2: 31 of 45 replies were held for SST, because Suppliers
-- rarely say it). The spec's hold stays for a Supplier whose SST basis nobody knows yet. It is known once:
--   * they say it in a reply ("harga termasuk SST", "+SST", "含税"): 'included' or 'excluded' (the latest said);
--   * the Owner orders at a price that was held for SST: 'confirmed' (the one tap the spec asks for).
-- Null: not known, so a reply that does not say SST is held for the Owner.
alter table suppliers add column sst_basis text check (sst_basis in ('included', 'excluded', 'confirmed'));
