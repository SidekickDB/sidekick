-- SidekickDB: renames the objects named after the old project. Every row is
-- kept: tables, indexes, constraints and the enum type are renamed in place,
-- and the trigger functions are redefined to read the sidekick.* settings
-- (sidekick.wal_msg_*, sidekick.allow_system_catalog_*) that the server sets.
-- Run with every server stopped: a server from before this migration names
-- the old tables and settings. Applied migrations before this one keep the
-- old names as history.

-- Tables. Foreign keys, triggers, views and column defaults refer to a table
-- by its identity, not its name, so they follow the rename.
alter table instant_users rename to sidekick_users;
alter table instant_user_refresh_tokens rename to sidekick_user_refresh_tokens;
alter table instant_user_magic_codes rename to sidekick_user_magic_codes;
alter table instant_user_outreaches rename to sidekick_user_outreaches;
alter table instant_profiles rename to sidekick_profiles;
alter table instant_oauth_redirects rename to sidekick_oauth_redirects;
alter table instant_oauth_codes rename to sidekick_oauth_codes;
alter table instant_stripe_customers rename to sidekick_stripe_customers;
alter table instant_subscription_types rename to sidekick_subscription_types;
alter table instant_subscriptions rename to sidekick_subscriptions;
alter table instant_cli_logins rename to sidekick_cli_logins;
alter table instant_personal_access_tokens rename to sidekick_personal_access_tokens;
alter table instant_oauth_apps rename to sidekick_oauth_apps;
alter table instant_oauth_app_clients rename to sidekick_oauth_app_clients;
alter table instant_oauth_app_client_secrets rename to sidekick_oauth_app_client_secrets;
alter table instant_oauth_app_redirects rename to sidekick_oauth_app_redirects;
alter table instant_oauth_app_codes rename to sidekick_oauth_app_codes;
alter table instant_user_oauth_refresh_tokens rename to sidekick_user_oauth_refresh_tokens;
alter table instant_user_oauth_access_tokens rename to sidekick_user_oauth_access_tokens;

-- Indexes, with the primary key and unique constraints they back.
alter index instant_users_email_key rename to sidekick_users_email_key;
alter index instant_users_google_sub_key rename to sidekick_users_google_sub_key;
alter index instant_users_pkey rename to sidekick_users_pkey;
alter index instant_user_refresh_tokens_pkey rename to sidekick_user_refresh_tokens_pkey;
alter index instant_user_magic_codes_pkey rename to sidekick_user_magic_codes_pkey;
alter index instant_user_outreaches_pkey rename to sidekick_user_outreaches_pkey;
alter index instant_profiles_pkey rename to sidekick_profiles_pkey;
alter index instant_oauth_redirects_pkey rename to sidekick_oauth_redirects_pkey;
alter index instant_oauth_codes_pkey rename to sidekick_oauth_codes_pkey;
alter index instant_oauth_codes_user_id_idx rename to sidekick_oauth_codes_user_id_idx;
alter index instant_stripe_customers_org_id_idx rename to sidekick_stripe_customers_org_id_idx;
alter index instant_stripe_customers_pkey rename to sidekick_stripe_customers_pkey;
alter index instant_stripe_customers_user_id_idx rename to sidekick_stripe_customers_user_id_idx;
alter index instant_subscription_types_pkey rename to sidekick_subscription_types_pkey;
alter index instant_subscriptions_app_id_user_id_idx rename to sidekick_subscriptions_app_id_user_id_idx;
alter index instant_subscriptions_org_id_idx rename to sidekick_subscriptions_org_id_idx;
alter index instant_subscriptions_pkey rename to sidekick_subscriptions_pkey;
alter index instant_subscriptions_stripe_event_id_idx rename to sidekick_subscriptions_stripe_event_id_idx;
alter index instant_subscriptions_stripe_event_id_key rename to sidekick_subscriptions_stripe_event_id_key;
alter index instant_subscriptions_user_id_idx rename to sidekick_subscriptions_user_id_idx;
alter index instant_cli_logins_pkey rename to sidekick_cli_logins_pkey;
alter index instant_cli_logins_user_id_index rename to sidekick_cli_logins_user_id_index;
alter index instant_personal_access_tokens_lookup_key_idx rename to sidekick_personal_access_tokens_lookup_key_idx;
alter index instant_personal_access_tokens_pkey rename to sidekick_personal_access_tokens_pkey;
alter index instant_personal_access_tokens_user_id_index rename to sidekick_personal_access_tokens_user_id_index;
alter index instant_oauth_apps_app_id_app_name_key rename to sidekick_oauth_apps_app_id_app_name_key;
alter index instant_oauth_apps_app_id_idx rename to sidekick_oauth_apps_app_id_idx;
alter index instant_oauth_apps_pkey rename to sidekick_oauth_apps_pkey;
alter index instant_oauth_app_clients_oauth_app_id_client_name_key rename to sidekick_oauth_app_clients_oauth_app_id_client_name_key;
alter index instant_oauth_app_clients_oauth_app_id_idx rename to sidekick_oauth_app_clients_oauth_app_id_idx;
alter index instant_oauth_app_clients_pkey rename to sidekick_oauth_app_clients_pkey;
alter index instant_oauth_app_client_secrets_client_id_idx rename to sidekick_oauth_app_client_secrets_client_id_idx;
alter index instant_oauth_app_client_secrets_pkey rename to sidekick_oauth_app_client_secrets_pkey;
alter index instant_oauth_app_redirects_client_id_idx rename to sidekick_oauth_app_redirects_client_id_idx;
alter index instant_oauth_app_redirects_expires_at_idx rename to sidekick_oauth_app_redirects_expires_at_idx;
alter index instant_oauth_app_redirects_pkey rename to sidekick_oauth_app_redirects_pkey;
alter index instant_oauth_app_redirects_user_id_idx rename to sidekick_oauth_app_redirects_user_id_idx;
alter index instant_oauth_app_codes_client_id_idx rename to sidekick_oauth_app_codes_client_id_idx;
alter index instant_oauth_app_codes_expires_at_idx rename to sidekick_oauth_app_codes_expires_at_idx;
alter index instant_oauth_app_codes_pkey rename to sidekick_oauth_app_codes_pkey;
alter index instant_oauth_app_codes_user_id_idx rename to sidekick_oauth_app_codes_user_id_idx;
alter index instant_user_oauth_refresh_tokens_client_id_idx rename to sidekick_user_oauth_refresh_tokens_client_id_idx;
alter index instant_user_oauth_refresh_tokens_pkey rename to sidekick_user_oauth_refresh_tokens_pkey;
alter index instant_user_oauth_refresh_tokens_user_id_idx rename to sidekick_user_oauth_refresh_tokens_user_id_idx;
alter index instant_user_oauth_access_tokens_client_id_idx rename to sidekick_user_oauth_access_tokens_client_id_idx;
alter index instant_user_oauth_access_tokens_expires_at_idx rename to sidekick_user_oauth_access_tokens_expires_at_idx;
alter index instant_user_oauth_access_tokens_pkey rename to sidekick_user_oauth_access_tokens_pkey;
alter index instant_user_oauth_access_tokens_refresh_token_lookup_key_idx rename to sidekick_user_oauth_access_tokens_refresh_token_lookup_key_idx;
alter index instant_user_oauth_access_tokens_user_id_idx rename to sidekick_user_oauth_access_tokens_user_id_idx;

-- Foreign key constraints.
alter table sidekick_user_refresh_tokens rename constraint fk_instant_user_id to fk_sidekick_user_id;
alter table sidekick_profiles rename constraint instant_profiles_id_fkey to sidekick_profiles_id_fkey;
alter table sidekick_oauth_redirects rename constraint instant_oauth_redirects_ticket_fkey to sidekick_oauth_redirects_ticket_fkey;
alter table sidekick_oauth_codes rename constraint instant_oauth_codes_user_id_fkey to sidekick_oauth_codes_user_id_fkey;
alter table sidekick_stripe_customers rename constraint instant_stripe_customers_org_id_fkey to sidekick_stripe_customers_org_id_fkey;
alter table sidekick_stripe_customers rename constraint instant_stripe_customers_user_id_fkey to sidekick_stripe_customers_user_id_fkey;
alter table sidekick_subscriptions rename constraint instant_subscriptions_app_id_fkey to sidekick_subscriptions_app_id_fkey;
alter table sidekick_subscriptions rename constraint instant_subscriptions_org_id_fkey to sidekick_subscriptions_org_id_fkey;
alter table sidekick_subscriptions rename constraint instant_subscriptions_stripe_customer_id_fkey to sidekick_subscriptions_stripe_customer_id_fkey;
alter table sidekick_subscriptions rename constraint instant_subscriptions_subscription_type_id_fkey to sidekick_subscriptions_subscription_type_id_fkey;
alter table sidekick_subscriptions rename constraint instant_subscriptions_user_id_fkey to sidekick_subscriptions_user_id_fkey;
alter table sidekick_cli_logins rename constraint instant_cli_logins_user_id_fkey to sidekick_cli_logins_user_id_fkey;
alter table sidekick_personal_access_tokens rename constraint instant_personal_access_tokens_user_id_fkey to sidekick_personal_access_tokens_user_id_fkey;
alter table sidekick_oauth_apps rename constraint instant_oauth_apps_app_id_fkey to sidekick_oauth_apps_app_id_fkey;
alter table sidekick_oauth_app_clients rename constraint instant_oauth_app_clients_oauth_app_id_fkey to sidekick_oauth_app_clients_oauth_app_id_fkey;
alter table sidekick_oauth_app_client_secrets rename constraint instant_oauth_app_client_secrets_client_id_fkey to sidekick_oauth_app_client_secrets_client_id_fkey;
alter table sidekick_oauth_app_redirects rename constraint instant_oauth_app_redirects_client_id_fkey to sidekick_oauth_app_redirects_client_id_fkey;
alter table sidekick_oauth_app_redirects rename constraint instant_oauth_app_redirects_user_id_fkey to sidekick_oauth_app_redirects_user_id_fkey;
alter table sidekick_oauth_app_codes rename constraint instant_oauth_app_codes_client_id_fkey to sidekick_oauth_app_codes_client_id_fkey;
alter table sidekick_oauth_app_codes rename constraint instant_oauth_app_codes_user_id_fkey to sidekick_oauth_app_codes_user_id_fkey;
alter table sidekick_user_oauth_refresh_tokens rename constraint instant_user_oauth_refresh_tokens_client_id_fkey to sidekick_user_oauth_refresh_tokens_client_id_fkey;
alter table sidekick_user_oauth_refresh_tokens rename constraint instant_user_oauth_refresh_tokens_user_id_fkey to sidekick_user_oauth_refresh_tokens_user_id_fkey;
alter table sidekick_user_oauth_access_tokens rename constraint instant_user_oauth_access_tokens_client_id_fkey to sidekick_user_oauth_access_tokens_client_id_fkey;
alter table sidekick_user_oauth_access_tokens rename constraint instant_user_oauth_access_tokens_refresh_token_lookup_key_fkey to sidekick_user_oauth_access_tokens_refresh_token_lookup_key_fkey;
alter table sidekick_user_oauth_access_tokens rename constraint instant_user_oauth_access_tokens_user_id_fkey to sidekick_user_oauth_access_tokens_user_id_fkey;

-- The enum type (its array type follows).
alter type instant_oauth_app_redirect_status rename to sidekick_oauth_app_redirect_status;

-- The trigger functions that read the settings, redefined from their current
-- definitions with only the setting names changed.
do $$
declare
  fn text;
  def text;
begin
  foreach fn in array array[
    'prevent_delete_system_catalog_attr',
    'prevent_delete_system_catalog_ident',
    'prevent_update_system_catalog_attr',
    'prevent_update_system_catalog_ident',
    'triples_insert_batch_trigger',
    'triples_update_batch_trigger',
    'triples_delete_batch_trigger'
  ]
  loop
    def := pg_get_functiondef(('public.' || fn || '()')::regprocedure);
    if position('instant.' in def) = 0 then
      raise exception 'function % does not read a instant.* setting', fn;
    end if;
    def := replace(def, 'instant.wal_msg_', 'sidekick.wal_msg_');
    def := replace(def, 'instant.allow_system_catalog_', 'sidekick.allow_system_catalog_');
    if position('instant.' in def) > 0 then
      raise exception 'function % still names a instant.* setting', fn;
    end if;
    execute def;
  end loop;
end
$$;

-- Fails the migration, and rolls it back, if anything is still named instant.
do $$
declare
  leftover text;
begin
  select string_agg(name, ', ' order by name)
    into leftover
    from (
      select c.relname::text as name
        from pg_class c
        join pg_namespace n on n.oid = c.relnamespace
       where n.nspname = 'public' and c.relname like '%instant\_%'
      union all
      select c.conname::text
        from pg_constraint c
        join pg_namespace n on n.oid = c.connamespace
       where n.nspname = 'public' and c.conname like '%instant\_%'
      union all
      select t.typname::text
        from pg_type t
        join pg_namespace n on n.oid = t.typnamespace
       where n.nspname = 'public' and t.typname like '%instant\_%'
      union all
      select p.proname::text
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosrc like '%instant.%'
    ) s;
  if leftover is not null then
    raise exception 'still named instant: %', leftover;
  end if;
end
$$;
