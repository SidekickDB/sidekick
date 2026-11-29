-- SidekickDB: reverses 127_sidekick_names.up.sql. Run with every server stopped.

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
    if position('sidekick.' in def) = 0 then
      raise exception 'function % does not read a sidekick.* setting', fn;
    end if;
    def := replace(def, 'sidekick.wal_msg_', 'instant.wal_msg_');
    def := replace(def, 'sidekick.allow_system_catalog_', 'instant.allow_system_catalog_');
    if position('sidekick.' in def) > 0 then
      raise exception 'function % still names a sidekick.* setting', fn;
    end if;
    execute def;
  end loop;
end
$$;

alter type sidekick_oauth_app_redirect_status rename to instant_oauth_app_redirect_status;

alter table sidekick_user_refresh_tokens rename constraint fk_sidekick_user_id to fk_instant_user_id;
alter table sidekick_profiles rename constraint sidekick_profiles_id_fkey to instant_profiles_id_fkey;
alter table sidekick_oauth_redirects rename constraint sidekick_oauth_redirects_ticket_fkey to instant_oauth_redirects_ticket_fkey;
alter table sidekick_oauth_codes rename constraint sidekick_oauth_codes_user_id_fkey to instant_oauth_codes_user_id_fkey;
alter table sidekick_stripe_customers rename constraint sidekick_stripe_customers_org_id_fkey to instant_stripe_customers_org_id_fkey;
alter table sidekick_stripe_customers rename constraint sidekick_stripe_customers_user_id_fkey to instant_stripe_customers_user_id_fkey;
alter table sidekick_subscriptions rename constraint sidekick_subscriptions_app_id_fkey to instant_subscriptions_app_id_fkey;
alter table sidekick_subscriptions rename constraint sidekick_subscriptions_org_id_fkey to instant_subscriptions_org_id_fkey;
alter table sidekick_subscriptions rename constraint sidekick_subscriptions_stripe_customer_id_fkey to instant_subscriptions_stripe_customer_id_fkey;
alter table sidekick_subscriptions rename constraint sidekick_subscriptions_subscription_type_id_fkey to instant_subscriptions_subscription_type_id_fkey;
alter table sidekick_subscriptions rename constraint sidekick_subscriptions_user_id_fkey to instant_subscriptions_user_id_fkey;
alter table sidekick_cli_logins rename constraint sidekick_cli_logins_user_id_fkey to instant_cli_logins_user_id_fkey;
alter table sidekick_personal_access_tokens rename constraint sidekick_personal_access_tokens_user_id_fkey to instant_personal_access_tokens_user_id_fkey;
alter table sidekick_oauth_apps rename constraint sidekick_oauth_apps_app_id_fkey to instant_oauth_apps_app_id_fkey;
alter table sidekick_oauth_app_clients rename constraint sidekick_oauth_app_clients_oauth_app_id_fkey to instant_oauth_app_clients_oauth_app_id_fkey;
alter table sidekick_oauth_app_client_secrets rename constraint sidekick_oauth_app_client_secrets_client_id_fkey to instant_oauth_app_client_secrets_client_id_fkey;
alter table sidekick_oauth_app_redirects rename constraint sidekick_oauth_app_redirects_client_id_fkey to instant_oauth_app_redirects_client_id_fkey;
alter table sidekick_oauth_app_redirects rename constraint sidekick_oauth_app_redirects_user_id_fkey to instant_oauth_app_redirects_user_id_fkey;
alter table sidekick_oauth_app_codes rename constraint sidekick_oauth_app_codes_client_id_fkey to instant_oauth_app_codes_client_id_fkey;
alter table sidekick_oauth_app_codes rename constraint sidekick_oauth_app_codes_user_id_fkey to instant_oauth_app_codes_user_id_fkey;
alter table sidekick_user_oauth_refresh_tokens rename constraint sidekick_user_oauth_refresh_tokens_client_id_fkey to instant_user_oauth_refresh_tokens_client_id_fkey;
alter table sidekick_user_oauth_refresh_tokens rename constraint sidekick_user_oauth_refresh_tokens_user_id_fkey to instant_user_oauth_refresh_tokens_user_id_fkey;
alter table sidekick_user_oauth_access_tokens rename constraint sidekick_user_oauth_access_tokens_client_id_fkey to instant_user_oauth_access_tokens_client_id_fkey;
alter table sidekick_user_oauth_access_tokens rename constraint sidekick_user_oauth_access_tokens_refresh_token_lookup_key_fkey to instant_user_oauth_access_tokens_refresh_token_lookup_key_fkey;
alter table sidekick_user_oauth_access_tokens rename constraint sidekick_user_oauth_access_tokens_user_id_fkey to instant_user_oauth_access_tokens_user_id_fkey;

alter index sidekick_users_email_key rename to instant_users_email_key;
alter index sidekick_users_google_sub_key rename to instant_users_google_sub_key;
alter index sidekick_users_pkey rename to instant_users_pkey;
alter index sidekick_user_refresh_tokens_pkey rename to instant_user_refresh_tokens_pkey;
alter index sidekick_user_magic_codes_pkey rename to instant_user_magic_codes_pkey;
alter index sidekick_user_outreaches_pkey rename to instant_user_outreaches_pkey;
alter index sidekick_profiles_pkey rename to instant_profiles_pkey;
alter index sidekick_oauth_redirects_pkey rename to instant_oauth_redirects_pkey;
alter index sidekick_oauth_codes_pkey rename to instant_oauth_codes_pkey;
alter index sidekick_oauth_codes_user_id_idx rename to instant_oauth_codes_user_id_idx;
alter index sidekick_stripe_customers_org_id_idx rename to instant_stripe_customers_org_id_idx;
alter index sidekick_stripe_customers_pkey rename to instant_stripe_customers_pkey;
alter index sidekick_stripe_customers_user_id_idx rename to instant_stripe_customers_user_id_idx;
alter index sidekick_subscription_types_pkey rename to instant_subscription_types_pkey;
alter index sidekick_subscriptions_app_id_user_id_idx rename to instant_subscriptions_app_id_user_id_idx;
alter index sidekick_subscriptions_org_id_idx rename to instant_subscriptions_org_id_idx;
alter index sidekick_subscriptions_pkey rename to instant_subscriptions_pkey;
alter index sidekick_subscriptions_stripe_event_id_idx rename to instant_subscriptions_stripe_event_id_idx;
alter index sidekick_subscriptions_stripe_event_id_key rename to instant_subscriptions_stripe_event_id_key;
alter index sidekick_subscriptions_user_id_idx rename to instant_subscriptions_user_id_idx;
alter index sidekick_cli_logins_pkey rename to instant_cli_logins_pkey;
alter index sidekick_cli_logins_user_id_index rename to instant_cli_logins_user_id_index;
alter index sidekick_personal_access_tokens_lookup_key_idx rename to instant_personal_access_tokens_lookup_key_idx;
alter index sidekick_personal_access_tokens_pkey rename to instant_personal_access_tokens_pkey;
alter index sidekick_personal_access_tokens_user_id_index rename to instant_personal_access_tokens_user_id_index;
alter index sidekick_oauth_apps_app_id_app_name_key rename to instant_oauth_apps_app_id_app_name_key;
alter index sidekick_oauth_apps_app_id_idx rename to instant_oauth_apps_app_id_idx;
alter index sidekick_oauth_apps_pkey rename to instant_oauth_apps_pkey;
alter index sidekick_oauth_app_clients_oauth_app_id_client_name_key rename to instant_oauth_app_clients_oauth_app_id_client_name_key;
alter index sidekick_oauth_app_clients_oauth_app_id_idx rename to instant_oauth_app_clients_oauth_app_id_idx;
alter index sidekick_oauth_app_clients_pkey rename to instant_oauth_app_clients_pkey;
alter index sidekick_oauth_app_client_secrets_client_id_idx rename to instant_oauth_app_client_secrets_client_id_idx;
alter index sidekick_oauth_app_client_secrets_pkey rename to instant_oauth_app_client_secrets_pkey;
alter index sidekick_oauth_app_redirects_client_id_idx rename to instant_oauth_app_redirects_client_id_idx;
alter index sidekick_oauth_app_redirects_expires_at_idx rename to instant_oauth_app_redirects_expires_at_idx;
alter index sidekick_oauth_app_redirects_pkey rename to instant_oauth_app_redirects_pkey;
alter index sidekick_oauth_app_redirects_user_id_idx rename to instant_oauth_app_redirects_user_id_idx;
alter index sidekick_oauth_app_codes_client_id_idx rename to instant_oauth_app_codes_client_id_idx;
alter index sidekick_oauth_app_codes_expires_at_idx rename to instant_oauth_app_codes_expires_at_idx;
alter index sidekick_oauth_app_codes_pkey rename to instant_oauth_app_codes_pkey;
alter index sidekick_oauth_app_codes_user_id_idx rename to instant_oauth_app_codes_user_id_idx;
alter index sidekick_user_oauth_refresh_tokens_client_id_idx rename to instant_user_oauth_refresh_tokens_client_id_idx;
alter index sidekick_user_oauth_refresh_tokens_pkey rename to instant_user_oauth_refresh_tokens_pkey;
alter index sidekick_user_oauth_refresh_tokens_user_id_idx rename to instant_user_oauth_refresh_tokens_user_id_idx;
alter index sidekick_user_oauth_access_tokens_client_id_idx rename to instant_user_oauth_access_tokens_client_id_idx;
alter index sidekick_user_oauth_access_tokens_expires_at_idx rename to instant_user_oauth_access_tokens_expires_at_idx;
alter index sidekick_user_oauth_access_tokens_pkey rename to instant_user_oauth_access_tokens_pkey;
alter index sidekick_user_oauth_access_tokens_refresh_token_lookup_key_idx rename to instant_user_oauth_access_tokens_refresh_token_lookup_key_idx;
alter index sidekick_user_oauth_access_tokens_user_id_idx rename to instant_user_oauth_access_tokens_user_id_idx;

alter table sidekick_users rename to instant_users;
alter table sidekick_user_refresh_tokens rename to instant_user_refresh_tokens;
alter table sidekick_user_magic_codes rename to instant_user_magic_codes;
alter table sidekick_user_outreaches rename to instant_user_outreaches;
alter table sidekick_profiles rename to instant_profiles;
alter table sidekick_oauth_redirects rename to instant_oauth_redirects;
alter table sidekick_oauth_codes rename to instant_oauth_codes;
alter table sidekick_stripe_customers rename to instant_stripe_customers;
alter table sidekick_subscription_types rename to instant_subscription_types;
alter table sidekick_subscriptions rename to instant_subscriptions;
alter table sidekick_cli_logins rename to instant_cli_logins;
alter table sidekick_personal_access_tokens rename to instant_personal_access_tokens;
alter table sidekick_oauth_apps rename to instant_oauth_apps;
alter table sidekick_oauth_app_clients rename to instant_oauth_app_clients;
alter table sidekick_oauth_app_client_secrets rename to instant_oauth_app_client_secrets;
alter table sidekick_oauth_app_redirects rename to instant_oauth_app_redirects;
alter table sidekick_oauth_app_codes rename to instant_oauth_app_codes;
alter table sidekick_user_oauth_refresh_tokens rename to instant_user_oauth_refresh_tokens;
alter table sidekick_user_oauth_access_tokens rename to instant_user_oauth_access_tokens;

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
       where n.nspname = 'public' and c.relname like '%sidekick\_%'
      union all
      select c.conname::text
        from pg_constraint c
        join pg_namespace n on n.oid = c.connamespace
       where n.nspname = 'public' and c.conname like '%sidekick\_%'
      union all
      select t.typname::text
        from pg_type t
        join pg_namespace n on n.oid = t.typnamespace
       where n.nspname = 'public' and t.typname like '%sidekick\_%'
      union all
      select p.proname::text
        from pg_proc p
        join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'public' and p.prosrc like '%sidekick.%'
    ) s;
  if leftover is not null then
    raise exception 'still named sidekick: %', leftover;
  end if;
end
$$;
