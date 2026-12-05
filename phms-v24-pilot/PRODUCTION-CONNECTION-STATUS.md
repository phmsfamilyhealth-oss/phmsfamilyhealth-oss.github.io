# PHMS Production Connection Status — 2026-12-05

## Appointment
- Canonical UI: v2.4.90.76.
- Production confirm/read/contact/journey APIs are active.
- LINE webhook deployed version already points global and person-scoped appointment actions to v2.4.90.76.
- GitHub Pages is published. Browser smoke must mock production APIs when run from localhost because production CORS intentionally allows the GitHub Pages origin only.

## Medication
- Canonical UI: v2.4.42.
- Production read API: phms-v24-medication-read v1, LINE identity + medications:view/create per selected family person.
- Production write API: phms-v24-medication-write v2.
- Persistent drafts: enabled.
- Private image upload/read/delete: enabled using phms-medical-sources; signed read URLs only.
- Final submit creates an intake session/candidate and runs existing validation + duplicate/conflict reconciliation.
- New/current medication without blocking conflicts may canonical-commit through phms_commit_confirmed_intake and provenance.
- Duplicate/conflicting medication and refill/intake that cannot be safely linked are stored as PENDING_REVIEW; no duplicate clinical medication or inferred inventory adjustment is created.
- Successful canonical medication photos are linked to medication_media and medical_documents provenance.
- Real-data gate remains enforced; no service-role key is exposed to browser.
- Smart schema release_state remains unchanged; this LIFF form uses the generic canonical intake path and existing real-data commit gate.

## Remaining external verification
A real LINE ID token cannot be fabricated by CI. Final identity-bound smoke requires opening the production form from an authorized LINE account. Server-side unauthorized/permission gates remain fail-closed.

## LINE entrypoints
- line-webhook v1450 is ACTIVE.
- Appointment actions keep LIFF v2.4.90.76.
- Medication actions open Smart Medication v2.4.42; person overview links include the authorized family_person member code and server re-checks medications:view/create.
- Chat entry remains available as an explicit fallback; the web form is the primary structured medication entry.
