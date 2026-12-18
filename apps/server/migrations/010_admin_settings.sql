-- Persistent admin moderation preferences (auto-approve toggle and customizable WhatsApp templates).
create table if not exists identity.admin_settings (
  id smallint primary key default 1 check (id = 1),
  auto_approve_nudges boolean not null default false,
  nudge_template text not null default '',
  otp_template text not null default '',
  updated_at timestamptz not null default now()
);

insert into identity.admin_settings (id) values (1) on conflict (id) do nothing;
