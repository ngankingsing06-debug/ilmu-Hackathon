-- Running on Supabase (ADR-0004, grilling-log Q30).

-- The connection's user switches to the app roles in every transaction (db/lib/open.ts). On PGlite
-- it is a superuser; on Supabase "postgres" is not, so it needs to be a member of both roles. It
-- created them (0001), which lets it grant them to itself.
do $$
begin
  execute format('grant rotipilot_owner, rotipilot_staff to %I', current_user);
end $$;

-- Supabase's Data API lets anyone with the public anon key act as `anon` (or `authenticated`), and
-- Supabase grants those roles everything new in schema public by default. The app never uses the
-- Data API: take it all back, now and for objects later migrations create.
do $$
declare
  api_role text;
begin
  foreach api_role in array array['anon', 'authenticated'] loop
    if exists (select 1 from pg_roles where rolname = api_role) then
      execute format('revoke all on all tables in schema public from %I', api_role);
      execute format('revoke all on all sequences in schema public from %I', api_role);
      execute format('revoke all on all functions in schema public from %I', api_role);
      execute format('alter default privileges in schema public revoke all on tables from %I', api_role);
      execute format('alter default privileges in schema public revoke all on sequences from %I', api_role);
      execute format('alter default privileges in schema public revoke all on functions from %I', api_role);
    end if;
  end loop;
end $$;

-- Every role, anon included, is a member of PUBLIC, and Postgres lets PUBLIC run any new function.
-- The app roles are granted what they call; nobody else runs anything (triggers fire regardless).
revoke execute on all functions in schema public from public;
alter default privileges in schema public revoke execute on functions from public;
