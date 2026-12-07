-- Customer order alerts (grilling-log Q56): opt-in Web Push for one order's status only (ready for pickup, on its
-- way), never marketing. Rules: skills/backend (identity ids, timestamptz, text + check for enums, every FK indexed,
-- nothing granted to PUBLIC, pinned search_path on every security definer function).
--
-- One row per order per browser that tapped "Tell me when it is ready". The customer is not signed in: the page
-- reaches the table only through web_order_alerts below, by the order's private token (its hash), so nobody can
-- turn alerts on or read them for an order they do not hold. The Owner's desk reads the rows to send (the store
-- runs the sender as the Owner) and removes them when the push service says gone or the order is closed.
create table customer_order_alerts (
  id bigint generated always as identity primary key,
  order_id bigint not null references online_orders (id) on delete cascade,
  -- The browser's push service address: a capability, so only the browsers' own push services are accepted
  -- (the same hosts as packages/push; an address inside the hosting network must never be reachable).
  endpoint text not null check (
    length(endpoint) <= 1000
    and endpoint ~ '^https://(fcm\.googleapis\.com|updates\.push\.services\.mozilla\.com|web\.push\.apple\.com|[a-z0-9-]+\.push\.apple\.com|[a-z0-9-]+\.notify\.windows\.com)/[^\s]*$'),
  p256dh text not null check (p256dh ~ '^[A-Za-z0-9_-]{87}$'),
  auth text not null check (auth ~ '^[A-Za-z0-9_-]{22}$'),
  locale text not null default 'en' check (locale in ('en', 'zh', 'ms')),
  created_at timestamptz not null,
  last_sent_at timestamptz,
  last_failed_at timestamptz,
  last_failure text check (last_failure is null or length(last_failure) <= 300),
  constraint customer_order_alerts_once unique (order_id, endpoint)
);
-- order_id leads the unique index above, so the foreign key is indexed.

grant select, update, delete on customer_order_alerts to rotipilot_owner;

-- The customer's switch, by the order's token hash: 'state' (is this browser on?), 'on', 'off'. Only while the
-- order is still open (nothing more to tell after it is collected, delivered or cancelled); at most 3 browsers
-- per order. Returns whether this browser's alerts are on afterwards.
create function web_order_alerts(
  p_now timestamptz, p_token_hash text, p_action text, p_endpoint text, p_p256dh text, p_auth text, p_locale text
) returns boolean
language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_order online_orders%rowtype;
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'That order was not found';
  end if;
  select * into v_order from online_orders where token_hash = p_token_hash;
  if not found then
    raise exception 'That order was not found';
  end if;
  if p_action = 'state' then
    return exists (select 1 from customer_order_alerts where order_id = v_order.id and endpoint = p_endpoint);
  elsif p_action = 'off' then
    delete from customer_order_alerts where order_id = v_order.id and endpoint = p_endpoint;
    return false;
  elsif p_action <> 'on' then
    raise exception 'Unknown alerts action';
  end if;
  if v_order.closed_at is not null
     or v_order.status in ('handed_over', 'picked_up', 'not_home', 'cancelled', 'refunded_part', 'refunded') then
    raise exception 'This order is finished: there is nothing more to tell you';
  end if;
  if not exists (select 1 from customer_order_alerts where order_id = v_order.id and endpoint = p_endpoint)
     and (select count(*) from customer_order_alerts where order_id = v_order.id) >= 3 then
    raise exception 'Alerts are already on for this order on 3 phones';
  end if;
  insert into customer_order_alerts (order_id, endpoint, p256dh, auth, locale, created_at)
  values (v_order.id, p_endpoint, p_p256dh, p_auth, case when p_locale in ('zh', 'ms') then p_locale else 'en' end, p_now)
  on conflict (order_id, endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth, locale = excluded.locale,
    created_at = excluded.created_at, last_sent_at = null, last_failed_at = null, last_failure = null;
  return true;
end;
$$;
revoke all on function web_order_alerts(timestamptz, text, text, text, text, text, text) from public;
grant execute on function web_order_alerts(timestamptz, text, text, text, text, text, text) to rotipilot_customer_web;
