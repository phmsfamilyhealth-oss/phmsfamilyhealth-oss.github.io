# PHMS Production Connection Status — 2026-12-05

## Appointment — production
- Canonical UI: v2.4.90.77.
- Production confirm endpoint v9 and read endpoint v15 are ACTIVE.
- Persistent appointment drafts are enabled; draft CI covers save/open/delete.
- Appointment photos use private storage, signed reads, medical_documents and appointment_document_links.
- LINE webhook v1451 keeps appointment LIFF entry on v2.4.90.77.

## Medication — production
- Canonical UI: v2.4.43.
- Production read endpoint phms-v24-medication-read v1 is ACTIVE.
- Production write endpoint phms-v24-medication-write v2 is ACTIVE.
- Persistent drafts and private medication source images are enabled, including delete and signed read URLs.
- Final submit creates provenance-backed intake data, validates and reconciles duplicates, then canonical-commits safe new/current medication through phms_commit_confirmed_intake.
- Duplicate/conflicting records and refill receipts that cannot be safely linked remain PENDING_REVIEW; the system does not create duplicate medication or infer inventory changes.
- Canonically committed photos are linked to medication_media and medical_documents provenance.
- LINE webhook v1451 opens medication through the existing LIFF app with view=medication. The appointment endpoint performs LINE initialization first and passes the ID token only via same-origin sessionStorage; token is not placed in URL.
- Medication server still re-verifies LINE ID token and medications:view/create for the selected family person.

## Release/security gates
- Production real-data gate remains enabled and enforced.
- Client never receives service-role or database credentials.
- Live unauthenticated endpoint smoke must fail closed with HTTP 401.
- GitHub browser smoke includes LIFF medication gateway handoff with a synthetic token and no real health data.
- An authorized human LINE session is the only part that CI cannot fabricate; production endpoints validate it at runtime.
