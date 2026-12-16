-- Add unique public handle/username for clean shareable links (/#/to/<handle>).
alter table identity.profiles add column if not exists handle text;

create unique index if not exists profiles_handle_key
  on identity.profiles (lower(handle))
  where handle is not null;
