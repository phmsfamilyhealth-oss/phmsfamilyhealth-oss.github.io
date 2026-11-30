-- PHMS LINE self-unlink: one-time confirmation is verified by server RPC.
-- Preserve account, persons, memberships, appointments, medications, and records.
CREATE OR REPLACE FUNCTION public.phms_unlink_current_line(p_line_user_id text, p_expected_line_identity_id uuid, p_expected_account_id uuid, p_confirmation_nonce text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_line public.line_identities%rowtype;
  v_state public.line_conversation_states%rowtype;
  v_remaining integer;
begin
  if p_line_user_id is null or btrim(p_line_user_id) = ''
     or p_expected_line_identity_id is null or p_expected_account_id is null
     or p_confirmation_nonce is null or length(p_confirmation_nonce) < 30 then
    raise exception 'unlink_invalid_request';
  end if;

  select * into v_line
  from public.line_identities
  where line_user_id = p_line_user_id
  for update;

  if not found or v_line.user_id is null or v_line.account_id is null
     or coalesce(v_line.is_active, false) is not true then
    raise exception 'line_not_linked';
  end if;

  if v_line.id is distinct from p_expected_line_identity_id
     or v_line.account_id is distinct from p_expected_account_id then
    raise exception 'line_link_changed';
  end if;

  select * into v_state
  from public.line_conversation_states
  where line_user_id = p_line_user_id
  for update;

  if not found or v_state.state_key <> 'line_unlink_confirm'
     or v_state.expires_at is null or v_state.expires_at <= now()
     or v_state.state_data->>'nonce' is distinct from p_confirmation_nonce
     or v_state.state_data->>'line_identity_id' is distinct from v_line.id::text
     or v_state.state_data->>'account_id' is distinct from v_line.account_id::text
     or v_state.state_data->>'user_id' is distinct from v_line.user_id::text then
    raise exception 'unlink_confirmation_invalid_or_expired';
  end if;

  -- Legacy LINE login mapping would silently recreate an old connection.
  delete from public.line_login_accounts where line_user_id = p_line_user_id;

  -- Per-LINE selection context must not leak into the next linked account.
  delete from private.line_identity_contexts where line_identity_id = v_line.id;

  update public.line_identities
  set user_id = null, account_id = null,
      linking_completed_at = null,
      onboarding_status = 'new',
      onboarding_started_at = null,
      onboarding_completed_at = null,
      rich_menu_key = 'setup',
      rich_menu_id = null,
      rich_menu_synced_at = null,
      updated_at = now()
  where id = v_line.id;

  delete from public.line_conversation_states where line_user_id = p_line_user_id;

  insert into public.audit_logs(
    actor_user_id, target_user_id, event_type, resource, record_id,
    old_data, new_data, description
  ) values (
    v_line.user_id, v_line.user_id, 'line_identity_unlinked',
    'line_identity', v_line.id,
    jsonb_build_object('account_id', v_line.account_id, 'line_identity_id', v_line.id),
    jsonb_build_object('account_id', null, 'line_identity_id', v_line.id),
    'User confirmed unlink of this LINE identity; account and medical records retained.'
  );

  select count(*) into v_remaining
  from public.line_identities
  where account_id = v_line.account_id and is_active is true;

  return jsonb_build_object(
    'ok', true,
    'line_identity_id', v_line.id,
    'remaining_linked_lines', v_remaining,
    'data_retained', true
  );
end;
$function$
;
revoke all on function public.phms_unlink_current_line(text,uuid,uuid,text) from public, anon, authenticated;
grant execute on function public.phms_unlink_current_line(text,uuid,uuid,text) to service_role;
