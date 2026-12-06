-- Signing in for the real shop (spec "Security and privacy → Accounts", ticket real-shop/02).
--
-- Devices: a browser that signed in, or a phone the Owner enrolled for Staff. The browser keeps a random
-- device secret in a cookie; only its sha256 is stored here. A Staff PIN works only on an enrolled device,
-- and a device someone has signed in on before (`known_devices`) is never locked out by failures elsewhere.
--
-- Failed sign-ins are rows, not counters on `users`: a function instance on Vercel keeps nothing between
-- requests, and the locks are per account *and* IP (or per account and known device), per IP, and per
-- account per day (30), which one counter per person cannot express. Old rows are deleted as new ones come.
--
-- Owner only (ADR-0006): sign-in runs as a desk with the Owner's rights; Staff are granted nothing here.

-- The per-person counter is replaced by sign_in_failures.
alter table users drop column failed_attempts;
alter table users drop column locked_until;
-- The team sets the Owner's first password; the Owner must choose their own at the first sign-in.
alter table users add column must_change_password boolean not null default false;
-- Set when an account reaches 30 failures in a day: new devices wait for a team reset.
alter table users add column new_devices_blocked_at timestamptz;

create table devices (
  id bigint generated always as identity primary key,
  secret_hash text not null unique check (secret_hash ~ '^[0-9a-f]{64}$'),
  label text not null default '' check (length(label) <= 60),
  -- Set when the Owner enrolled this device for Staff; null for a browser that only signed in.
  staff_enrolled_at timestamptz,
  -- One person's phone; null on an enrolled device means shared (the POS computer): every Staff may use it.
  staff_user_id bigint references users (id) on delete cascade,
  created_at timestamptz not null,
  check (staff_user_id is null or staff_enrolled_at is not null)
);
create index devices_staff_user_id_idx on devices (staff_user_id);

-- Who has signed in on which device: those people are never locked out on it by failures from elsewhere.
create table known_devices (
  user_id bigint not null references users (id) on delete cascade,
  device_id bigint not null references devices (id) on delete cascade,
  primary key (user_id, device_id)
);
create index known_devices_device_id_idx on known_devices (device_id);

-- The Owner's one-time link (and its 6-digit code for the iPhone's installed app), valid 15 minutes and
-- used up only by tapping "Enrol this phone". Only hashes are stored.
create table device_enrolments (
  id bigint generated always as identity primary key,
  token_hash text not null unique check (token_hash ~ '^[0-9a-f]{64}$'),
  code_hash text not null check (code_hash ~ '^[0-9a-f]{64}$'),
  staff_user_id bigint references users (id) on delete cascade,
  label text not null check (length(label) between 1 and 60),
  created_at timestamptz not null,
  expires_at timestamptz not null,
  used_at timestamptz,
  device_id bigint references devices (id) on delete set null
);
create index device_enrolments_open_code_idx on device_enrolments (code_hash) where used_at is null;
create index device_enrolments_staff_user_id_idx on device_enrolments (staff_user_id);
create index device_enrolments_device_id_idx on device_enrolments (device_id);

-- One row per failed (or still running) sign-in or enrolment-code try. `user_id` is null for a phone number
-- or code that matched nobody; `device_id` is set when the try came from a device that person knows.
create table sign_in_failures (
  id bigint generated always as identity primary key,
  user_id bigint references users (id) on delete cascade,
  ip text not null check (length(ip) between 1 and 64),
  device_id bigint references devices (id) on delete cascade,
  at timestamptz not null
);
create index sign_in_failures_user_at_idx on sign_in_failures (user_id, at);
create index sign_in_failures_ip_at_idx on sign_in_failures (ip, at);
create index sign_in_failures_device_id_idx on sign_in_failures (device_id);

grant select, insert, update, delete on devices, known_devices, device_enrolments, sign_in_failures to rotipilot_owner;
