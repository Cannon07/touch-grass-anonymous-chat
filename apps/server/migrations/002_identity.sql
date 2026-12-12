-- A username can now be one of three kinds:
--   nearby:  shown in the nearby list. One current one per person.
--   search:  a one-off name for writing to someone found by real name. Never in any list.
--   profile: stands for someone's real name in search chats. Has no name of its own, because the
--            real name must stay in this schema and be looked up when it's shown.
alter table identity.aliases add column kind text not null default 'nearby' check (kind in ('nearby', 'search', 'profile'));
alter table identity.aliases alter column name drop not null;
alter table identity.aliases add check ((name is null) = (kind = 'profile'));
drop index identity.one_current_alias;
create unique index one_current_alias on identity.aliases (account_id) where kind = 'nearby' and retired_at is null;
create unique index one_profile_alias on identity.aliases (account_id) where kind = 'profile';

create table identity.profiles (
  account_id uuid primary key references identity.accounts on delete cascade,
  state text not null default 'pending' check (state in ('pending', 'declined', 'verified')),
  real_name text not null,
  -- Lower case without accents, with a space before every word, so ' pri' finds the start of a word.
  search_name text not null,
  about text not null default '',
  photo bytea,
  searchable boolean not null default false,
  show_distance boolean not null default false,
  verified_at timestamptz,
  check (not searchable or state = 'verified'),
  check (not show_distance or searchable)
);

-- The names a block was made through. A block always stops messages, but only hides these names and
-- ones created later. Hiding the rest would reveal which names belong to the same person.
create table identity.block_aliases (
  blocker_id uuid not null,
  blocked_id uuid not null,
  alias_id uuid not null references identity.aliases on delete cascade,
  primary key (blocker_id, blocked_id, alias_id),
  foreign key (blocker_id, blocked_id) references identity.blocks on delete cascade
);

alter table chat.chats add column kind text not null default 'nearby' check (kind in ('nearby', 'search'));
alter table chat.members alter column display_name drop not null;
-- Only whether someone revealed themselves, never the name. "withheld" happens after a block: the
-- person who did it sees it as done, and the other person sees nothing.
alter table chat.members add column reveal text not null default 'none' check (reveal in ('none', 'shown', 'withheld'));
alter table chat.members add column offer text not null default 'none' check (offer in ('none', 'open', 'withheld', 'closed'));
