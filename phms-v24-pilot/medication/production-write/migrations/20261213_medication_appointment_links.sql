create table public.medication_appointment_links (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references public.persons(id) on delete cascade,
  person_medication_id uuid null references public.person_medications(id) on delete cascade,
  intake_candidate_id uuid null references public.data_intake_candidates(id) on delete cascade,
  appointment_id uuid not null references public.appointments(id) on delete cascade,
  relationship_type text not null default 'prescribed_at'
    check (relationship_type in ('prescribed_at')),
  linked_by uuid null,
  created_at timestamptz not null default now(),
  constraint medication_appointment_links_target_check
    check (person_medication_id is not null or intake_candidate_id is not null)
);

create unique index medication_appointment_links_med_appt_uq
  on public.medication_appointment_links(person_medication_id, appointment_id)
  where person_medication_id is not null;
create unique index medication_appointment_links_candidate_appt_uq
  on public.medication_appointment_links(intake_candidate_id, appointment_id)
  where intake_candidate_id is not null;
create index medication_appointment_links_person_idx
  on public.medication_appointment_links(person_id, created_at desc);

alter table public.medication_appointment_links enable row level security;
revoke all on table public.medication_appointment_links from anon, authenticated;
grant select, insert, update, delete on table public.medication_appointment_links to service_role;

create or replace function private.phms_validate_medication_appointment_link()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_person_id uuid;
  v_candidate_type text;
begin
  select a.person_id into v_person_id
  from public.appointments a
  where a.id = new.appointment_id and a.deleted_at is null;
  if v_person_id is null or v_person_id is distinct from new.person_id then
    raise exception 'appointment_person_mismatch';
  end if;

  if new.person_medication_id is not null then
    select pm.person_id into v_person_id
    from public.person_medications pm
    where pm.id = new.person_medication_id and pm.deleted_at is null;
    if v_person_id is null or v_person_id is distinct from new.person_id then
      raise exception 'medication_person_mismatch';
    end if;
  end if;

  if new.intake_candidate_id is not null then
    select c.person_id, c.candidate_type into v_person_id, v_candidate_type
    from public.data_intake_candidates c
    where c.id = new.intake_candidate_id;
    if v_person_id is null or v_person_id is distinct from new.person_id
       or v_candidate_type is distinct from 'medication' then
      raise exception 'candidate_person_mismatch';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function private.phms_validate_medication_appointment_link() from public, anon, authenticated;
create trigger medication_appointment_links_validate
before insert or update on public.medication_appointment_links
for each row execute function private.phms_validate_medication_appointment_link();

create or replace function private.phms_resolve_medication_appointment_link()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_medication_id uuid;
begin
  if new.candidate_type is distinct from 'medication'
     or new.review_status is distinct from 'committed' then
    return new;
  end if;
  begin
    v_medication_id := nullif(
      new.reconciliation_data #>> '{canonical_result,person_medication_id}', ''
    )::uuid;
  exception when invalid_text_representation then
    v_medication_id := null;
  end;
  if v_medication_id is not null then
    update public.medication_appointment_links l
       set person_medication_id = v_medication_id
     where l.intake_candidate_id = new.id
       and l.person_id = new.person_id
       and l.person_medication_id is null;
  end if;
  return new;
end;
$$;
revoke all on function private.phms_resolve_medication_appointment_link() from public, anon, authenticated;
create trigger data_intake_candidate_resolve_medication_appointment_link
after update of review_status, reconciliation_data on public.data_intake_candidates
for each row execute function private.phms_resolve_medication_appointment_link();

comment on table public.medication_appointment_links is
  'Patient-scoped provenance link between an existing appointment and a medication record or pending medication intake candidate. No appointment creation occurs from the medication form.';
