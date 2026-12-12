-- identity: who people are. The only place a username is linked to an account.
create schema identity;
-- nearby: which usernames are around, by grid cell. Exact coordinates are never stored.
create schema nearby;
-- chat: conversations between usernames. Must never hold an account ID, phone number or real name.
create schema chat;

create table identity.accounts (
  id uuid primary key default gen_random_uuid(),
  phone_hmac bytea not null unique,
  adult_declared_at timestamptz,
  refused_until date,
  terms_accepted_at timestamptz,
  candidate_name text,
  is_fake boolean not null default false,
  created_at timestamptz not null default now()
);

create table identity.sessions (
  token_hash bytea primary key,
  account_id uuid not null references identity.accounts on delete cascade,
  expires_at timestamptz not null
);

create table identity.login_codes (
  phone_hmac bytea primary key,
  code_hash bytea not null,
  expires_at timestamptz not null,
  attempts int not null default 0,
  sent_at timestamptz not null default now(),
  window_started_at timestamptz not null default now(),
  sent_in_window int not null default 1
);

create table identity.aliases (
  id uuid primary key default gen_random_uuid(),
  account_id uuid not null references identity.accounts on delete cascade,
  -- Unique across retired names too, so nobody can be mistaken for an earlier holder.
  name text not null unique,
  created_at timestamptz not null default now(),
  visible_from timestamptz not null default now(),
  retired_at timestamptz
);
create unique index one_current_alias on identity.aliases (account_id) where retired_at is null;
create index on identity.aliases (account_id);

create table identity.blocks (
  blocker_id uuid not null references identity.accounts on delete cascade,
  blocked_id uuid not null references identity.accounts on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id)
);
create index on identity.blocks (blocked_id);

-- Counts actions that have a limit, such as opening messages per day.
create table identity.limited_actions (
  account_id uuid not null references identity.accounts on delete cascade,
  kind text not null,
  at timestamptz not null default now()
);
create index on identity.limited_actions (account_id, kind, at);

create table nearby.presence (
  alias_id uuid primary key references identity.aliases on delete cascade,
  cell text,
  last_active timestamptz not null default now(),
  status text,
  status_expires_at timestamptz
);
create index on nearby.presence (cell, last_active);

create table chat.chats (
  id uuid primary key default gen_random_uuid(),
  -- Both alias IDs in sorted order, so two people cannot open two chats under the same names.
  pair_key text not null unique,
  state text not null default 'requested' check (state in ('requested', 'ignored', 'accepted')),
  last_seq int not null default 0,
  created_at timestamptz not null default now()
);

create table chat.members (
  chat_id uuid not null references chat.chats on delete cascade,
  alias_id uuid not null,
  display_name text not null,
  is_sender boolean not null,
  last_read_seq int not null default 0,
  hidden boolean not null default false,
  primary key (chat_id, alias_id)
);
create index on chat.members (alias_id);

create table chat.messages (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid not null references chat.chats on delete cascade,
  alias_id uuid not null,
  seq int not null,
  body text not null,
  -- Written after a block. Its author sees it as sent; the other person never sees it.
  withheld boolean not null default false,
  created_at timestamptz not null default now(),
  unique (chat_id, seq)
);

-- No foreign key to chats: a report has to outlive the chat it is about.
create table chat.reports (
  id uuid primary key default gen_random_uuid(),
  chat_id uuid,
  reporter_alias_id uuid not null,
  reported_alias_id uuid not null,
  reason text not null,
  note text not null default '',
  evidence jsonb not null,
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);
