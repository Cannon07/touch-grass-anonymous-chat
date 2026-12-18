-- Store AES-256-GCM encrypted phone only while a WhatsApp nudge awaits admin approval, then wipe it on accept/reject.
alter table identity.invites
  add column if not exists recipient_phone_enc text,
  add column if not exists nudge_status text not null default 'skipped'
    check (nudge_status in ('pending', 'sent', 'rejected', 'skipped', 'failed')),
  add column if not exists decided_at timestamptz,
  add column if not exists nudge_error text;

create index if not exists invites_nudge_pending_idx
  on identity.invites (created_at desc)
  where nudge_status = 'pending';
