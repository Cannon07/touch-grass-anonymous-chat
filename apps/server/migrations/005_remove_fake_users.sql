-- Remove any seeded fake/test accounts left in the database from earlier test builds.
delete from chat.chats c
where exists (
  select 1
  from chat.members m
  join identity.aliases al on al.id = m.alias_id
  join identity.accounts a on a.id = al.account_id
  left join identity.profiles pr on pr.account_id = a.id
  where m.chat_id = c.id
    and (
      a.is_fake
      or (pr.real_name = 'Alice Moreau' and pr.about = 'Paints the canal boats')
      or (pr.real_name = 'Ben Kowalski' and pr.about = 'Repairs old radios')
      or (pr.real_name = 'Chloe Vance' and pr.about = 'Grows prize tomatoes')
    )
);

delete from chat.reports r
where exists (
  select 1
  from identity.aliases al
  join identity.accounts a on a.id = al.account_id
  left join identity.profiles pr on pr.account_id = a.id
  where (al.id = r.reported_alias_id or al.id = r.reporter_alias_id)
    and (
      a.is_fake
      or (pr.real_name = 'Alice Moreau' and pr.about = 'Paints the canal boats')
      or (pr.real_name = 'Ben Kowalski' and pr.about = 'Repairs old radios')
      or (pr.real_name = 'Chloe Vance' and pr.about = 'Grows prize tomatoes')
    )
);

delete from identity.accounts a
where a.is_fake
   or exists (
     select 1 from identity.profiles pr
     where pr.account_id = a.id
       and (
         (pr.real_name = 'Alice Moreau' and pr.about = 'Paints the canal boats')
         or (pr.real_name = 'Ben Kowalski' and pr.about = 'Repairs old radios')
         or (pr.real_name = 'Chloe Vance' and pr.about = 'Grows prize tomatoes')
       )
   );
