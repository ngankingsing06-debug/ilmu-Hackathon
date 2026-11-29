import { expect, test } from "vitest";
import { openDb, OWNER } from "../index.js";

// On Supabase every role, including the public API's `anon`, is a member of PUBLIC. A security
// definer function or a table that PUBLIC may use is open to anyone holding the anon key, so
// each one must say who may use it (revoke from public, grant to the app roles).

test("no security definer function can be run by PUBLIC", async () => {
  const db = await openDb();
  // Superuser view of the catalog: the Owner role cannot read every ACL, so ask as the owner of the functions.
  const rows = await db.as(OWNER).query<{ name: string }>(
    `select p.proname as name
     from pg_proc p
     where p.pronamespace = 'public'::regnamespace and p.prosecdef
       and (p.proacl is null or exists (select 1 from aclexplode(p.proacl) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))
     order by 1`,
  );
  expect(rows).toEqual([]);
});

test("no table grants anything to PUBLIC", async () => {
  const db = await openDb();
  const rows = await db.as(OWNER).query<{ name: string }>(
    `select c.relname as name
     from pg_class c
     where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm')
       and exists (select 1 from aclexplode(c.relacl) a where a.grantee = 0)
     order by 1`,
  );
  expect(rows).toEqual([]);
});
