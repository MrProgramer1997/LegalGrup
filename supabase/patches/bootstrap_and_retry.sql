begin;
CREATE OR REPLACE FUNCTION public.lg_save_document(p jsonb, p_file text, p_sha text, p_actor uuid, p_invite_hash text)
 RETURNS uuid
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare v_invite public.lg_invites%rowtype; v_lawyer public.lg_lawyers%rowtype; v_template public.lg_templates%rowtype; v_id uuid := (p->>'id')::uuid; v_import bigint := (p->>'import_id')::bigint; v_existing uuid; v_source text;
begin
 if p_actor is not null then
   if not exists(select 1 from public.lg_staff where user_id=p_actor and active) then raise exception 'FORBIDDEN'; end if;
   v_source:=case when v_import is null then 'staff' else 'import' end;
 else
   select * into v_invite from public.lg_invites where token_hash=p_invite_hash for update;
   if not found or v_invite.revoked_at is not null or v_invite.expires_at<=now() then raise exception 'INVITE_INVALID'; end if;
   if v_invite.radicado<>p->>'radicado' or v_invite.lawyer_code<>p->>'lawyer_code' or v_import is not null then raise exception 'INVITE_MISMATCH'; end if;
   v_source:='invite';
 end if;
 select id into v_existing from public.lg_documents where request_id=(p->>'request_id')::uuid and created_by is not distinct from p_actor and invite_id is not distinct from v_invite.id;
 if found then return v_existing; end if;
 if p_actor is null and v_invite.used_at is not null then raise exception 'INVITE_INVALID'; end if;
 if v_import is not null then
  perform 1 from public.lg_import_rows where id=v_import and document_id is null for update;
  if not found then raise exception 'IMPORT_ALREADY_PROCESSED'; end if;
 end if;
 select * into v_lawyer from public.lg_lawyers where code=p->>'lawyer_code' and active;
 if not found or v_lawyer.name<>p->>'lawyer_name' then raise exception 'LAWYER_INVALID'; end if;
 select * into v_template from public.lg_templates where id=(p->>'template_id')::uuid and active;
 if not found then raise exception 'TEMPLATE_CHANGED'; end if;
 insert into public.lg_documents(id,request_id,template_id,lawyer_code,client_name,identification,city,radicado,lawyer_name,document_date,source,import_id,invite_id,created_by)
 values(v_id,(p->>'request_id')::uuid,v_template.id,v_lawyer.code,p->>'client_name',p->>'identification',p->>'city',p->>'radicado',v_lawyer.name,(p->>'document_date')::date,v_source,v_import,v_invite.id,p_actor);
 insert into public.lg_document_files values(v_id,p_file,p_sha);
 if v_import is not null then update public.lg_import_rows set document_id=v_id where id=v_import; end if;
 if v_invite.id is not null then update public.lg_invites set used_at=now() where id=v_invite.id; end if;
 insert into public.lg_audit(action,actor_id,actor_type,document_id,details) values('document_generated',p_actor,case when p_actor is null then 'client' else 'staff' end,v_id,jsonb_build_object('source',v_source,'template_version',v_template.version,'sha256',p_sha,'import_id',v_import,'invite_id',v_invite.id));
 return v_id;
end $function$;

-- All functions run as the calling service role. Anonymous/authenticated users
-- cannot invoke these RPCs or directly read the underlying application tables.
create or replace function public.lg_finish_setup(p_hash text, p_user uuid)
returns void language plpgsql security invoker set search_path='' as $$
declare v_setup public.lg_setup%rowtype;
begin
  select * into v_setup from public.lg_setup where id=true and token_hash=p_hash for update;
  if not found or v_setup.claimed_at is null or v_setup.expires_at<=now() then raise exception 'SETUP_INVALID'; end if;
  if exists(select 1 from public.lg_staff where user_id=p_user and role='admin' and active) then return; end if;
  if exists(select 1 from public.lg_staff) then raise exception 'SETUP_INVALID'; end if;
  -- The Auth Admin API confirms email before calling this RPC. The existing
  -- lg_staff foreign key guarantees the user exists without granting auth reads.
  insert into public.lg_staff(user_id,role,active) values(p_user,'admin',true);
  insert into public.lg_audit(action,actor_id,actor_type,details)
    values('setup_completed',p_user,'staff',jsonb_build_object('method','private_activation_link'));
end $$;

create or replace function public.lg_release_setup(p_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  update public.lg_setup set claimed_at=null
  where id=true and token_hash=p_hash and claimed_at is not null
    and not exists(select 1 from public.lg_staff);
  get diagnostics n=row_count;
  return n=1;
end $$;

create or replace function public.lg_recover_invite_document(p_invite_hash text,p_request_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare v_invite public.lg_invites%rowtype; v_result jsonb; v_document uuid;
begin
  select * into v_invite from public.lg_invites where token_hash=p_invite_hash for update;
  if not found or v_invite.revoked_at is not null or v_invite.expires_at<=now() then raise exception 'INVITE_INVALID'; end if;
  if v_invite.used_at is null then return null; end if;
  select d.id,jsonb_build_object('id',d.id,'file',f.content_b64,'sha256',f.sha256,'radicado',d.radicado)
    into v_document,v_result
  from public.lg_documents d join public.lg_document_files f on f.document_id=d.id
  where d.invite_id=v_invite.id and d.request_id=p_request_id and d.status='generated';
  if not found then raise exception 'INVITE_INVALID'; end if;
  insert into public.lg_audit(action,actor_type,document_id,details)
    values('document_downloaded','client',v_document,jsonb_build_object('via','invite'));
  return v_result;
end $$;

revoke all on function public.lg_finish_setup(text,uuid), public.lg_release_setup(text), public.lg_recover_invite_document(text,uuid) from public,anon,authenticated;
grant execute on function public.lg_finish_setup(text,uuid), public.lg_release_setup(text), public.lg_recover_invite_document(text,uuid) to service_role;
revoke all on function public.lg_save_document(jsonb,text,text,uuid,text) from public,anon,authenticated;
grant execute on function public.lg_save_document(jsonb,text,text,uuid,text) to service_role;

commit;

