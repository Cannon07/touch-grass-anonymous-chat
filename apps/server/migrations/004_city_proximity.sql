alter table identity.accounts add column if not exists city text;
alter table nearby.presence add column if not exists city text;
create index if not exists presence_city_active on nearby.presence (lower(city), last_active);
