-- Someone can ask to be found by name before the name has been checked. It takes effect on approval.
alter table identity.profiles add column search_when_verified boolean not null default false;
