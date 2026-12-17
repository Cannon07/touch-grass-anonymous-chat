-- Store pending anonymous opening messages for unregistered phone numbers (stored only as HMAC hashes).
create table if not exists identity.invites (
  id uuid primary key default gen_random_uuid(),
  token text not null unique,
  sender_account_id uuid not null references identity.accounts on delete cascade,
  sender_alias_id uuid not null references identity.aliases on delete cascade,
  recipient_phone_hmac bytea not null,
  opening_text text not null,
  claimed_by_account_id uuid references identity.accounts on delete set null,
  claimed_chat_id uuid,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists invites_phone_unclaimed_idx
  on identity.invites (recipient_phone_hmac)
  where claimed_at is null;
