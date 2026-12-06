-- Phone alerts and the daily jobs (ticket real-shop/13, spec "Push subscriptions", "Daily jobs"; ticket 11's
-- new-order push uses the same table). Rules: skills/backend (identity ids, timestamptz, text + check for
-- enums, every FK indexed, nothing granted to PUBLIC).

-- One row per device that turned on alerts: the browser's push endpoint and its two keys (RFC 8291). The
-- endpoint is a capability (whoever holds it with the keys can send to that phone), so the table is the
-- Owner's only (ADR-0006): a Staff phone's row is written by the store as the Owner after the session
-- showed an enrolled Staff device. Removed when the push service answers that the subscription is gone
-- (404/410), when the person turns alerts off, or with the device (Remove on Manage → Staff).
create table push_subscriptions (
  id bigint generated always as identity primary key,
  endpoint text not null unique check (endpoint ~ '^https://[^\s]+$' and length(endpoint) <= 1000),
  -- The browser's P-256 public key (65 bytes) and auth secret (16 bytes), base64url without padding.
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  user_id bigint not null references users (id) on delete cascade,
  -- One subscription per device: turning alerts on again replaces the old endpoint.
  device_id bigint not null unique references devices (id) on delete cascade,
  -- The language the alert is written in (the app's language when alerts were turned on).
  locale text not null default 'en' check (locale in ('en', 'zh', 'ms')),
  created_at timestamptz not null,
  last_sent_at timestamptz,
  last_failed_at timestamptz,
  last_failure text check (last_failure is null or length(last_failure) <= 300)
);
create index push_subscriptions_user_id_idx on push_subscriptions (user_id);

grant select, insert, update, delete on push_subscriptions to rotipilot_owner;

-- The daily jobs (night run, morning push): one row per job per Malaysian day, claimed with an insert
-- before the work, so a cron that fires twice (Vercel may retry) pushes once. `result`: what the run did
-- (the morning line, how many devices it reached), read by the home page's fallback.
create table job_runs (
  job text not null check (job in ('night', 'morning')),
  day date not null,
  started_at timestamptz not null,
  finished_at timestamptz,
  result jsonb not null default '{}' check (jsonb_typeof(result) = 'object'),
  primary key (job, day)
);

grant select, insert, update on job_runs to rotipilot_owner;
