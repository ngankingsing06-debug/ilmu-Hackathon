# Permissions are enforced by Postgres roles, not filtered in the application layer

"Staff cannot see Recipes or prices" (Q15, Q18) is enforced in the database. The system creates two database roles without login rights, `rotipilot_owner` and `rotipilot_staff`, and every request first runs `set local role` inside its transaction to switch to the role of the current Actor: the `recipes` table has RLS enabled and forced, with a policy written only for the Owner; the price columns (`delivery_lines.unit_price`, `supplier_prices`, `purchase_orders`) are not granted to Staff. So even if the application layer has a bug, or someone writes SQL directly, Staff cannot read this data. When Staff confirm baking production, stock has to be "deducted by Recipe", but they cannot read Recipes, so this step is carried out on their behalf by a `security definer` function, `consume_for_production`: it only writes stock movements and does not return the Recipe to the caller.

## Considered Options

- Filtering by role in the application layer: the simplest, but forgetting the filter in a single place leaks data, and it is hard for tests to prove "it is filtered everywhere".
- An RLS policy on every table: prices are "certain columns", not "certain rows", so column grants express this more directly.

## 2026-11-29 addendum (after code review)

The holes in the first version were found by an independent review: Staff could read the stock movements and work the Recipes out from them; they could change production directly, write Returns, and change closed Deliveries; temporary tables could fool the definer function. Migration 0005 fixes this as follows: Staff no longer read or write these tables directly; confirming production (`confirm_bake_day`), closing a Delivery (`close_delivery`) and recording Waste (`record_waste`) can only be done through `security definer` functions (`search_path = public, pg_temp`); confirmed production and closed Deliveries are locked by triggers; the right to create temporary tables is revoked from all roles.

The trust boundary must be stated clearly: the connection itself is a superuser, and each transaction switches role, just like Supabase's authenticator. So the precondition is "users can never send SQL directly"; the Session in the application code also refuses any statement that switches role or session identity.

## Consequences

- When moving to Supabase, keep the roles with the same names: Supabase switches to the Postgres role of the same name according to the `role` claim in the JWT, so at login just write `owner` / `staff` into that claim.
- Every new table must state in its migration the grants for each of the two roles; otherwise Staff are denied by default (better to deny than to leak).
