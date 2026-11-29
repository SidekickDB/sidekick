-- SidekickDB: the users that earlier migrations seed (34, 61, 62, 63, 105)
-- get addresses on the reserved domain sidekick.invalid, which never
-- delivers. The server finds them by id. A row changes only when both its
-- id and its address are the seeded ones; nothing is inserted or deleted.
-- Reversed by 128_sidekick_seed_user_emails.down.sql.

update sidekick_users as u
   set email = s.new_email
  from (values
    ('e1111111-1111-1111-1111-111111111ca7'::uuid, 'system-catalog-user@instantdb.com', 'system-catalog-user@sidekick.invalid'),
    ('f487bef2-59f7-4176-9ad2-9f05c0c5db26'::uuid, 'testuser@instantdb.com', 'testuser@sidekick.invalid'),
    ('dda67f26-6962-479e-b476-60e4b6963b74'::uuid, 'hello+ephemeralappsdev@instantdb.com', 'ephemeral-apps-dev@sidekick.invalid'),
    ('ee25bd4e-b968-4c1c-bde4-df046ef0dade'::uuid, 'hello+ephemeralapps@instantdb.com', 'ephemeral-apps@sidekick.invalid'),
    ('6f0f64c9-207f-4b35-aec7-82739dcde58e'::uuid, 'stopa@instantdb.com', 'homepage-app@sidekick.invalid'),
    ('9bacaf3d-0c7d-46e6-bb1b-4b9fdb9c5b61'::uuid, 'hello+getadbapps@instantdb.com', 'getadb-apps@sidekick.invalid')
  ) as s (id, old_email, new_email)
 where u.id = s.id
   and u.email = s.old_email;
