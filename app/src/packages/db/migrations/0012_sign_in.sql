-- Signing in (grilling-log Q18; review round 4, I8): the Owner with a phone number and a password,
-- Staff with a 4-digit PIN. Only hashes are stored (scrypt, src/packages/auth).

alter table users add column phone text unique check (phone is null or phone ~ '^[0-9]{8,15}$');
alter table users add column secret_hash text;
alter table users add column failed_attempts integer not null default 0 check (failed_attempts >= 0);
alter table users add column locked_until timestamptz;

-- Staff pick their name on the PIN pad; they never read a hash or a phone number.
revoke select on users from rotipilot_staff;
grant select (id, name, role) on users to rotipilot_staff;
