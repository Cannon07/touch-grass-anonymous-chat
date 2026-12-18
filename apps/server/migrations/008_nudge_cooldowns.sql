-- Track per-recipient nudge cooldowns and opt-outs by phone HMAC only (never plaintext numbers).
create table if not exists identity.nudge_limits (
  phone_hmac bytea primary key,
  optout_token text not null unique,
  last_nudged_at timestamptz,
  opted_out boolean not null default false,
  created_at timestamptz not null default now()
);
