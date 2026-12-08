# PHMS Shared Header UI Standard
Reference: medication v2.4.53 / appointment v2.4.90.90.
- Selected member: `👤 เพิ่ม[ประเภทข้อมูล]ให้: [ชื่อบุคคล]`, derived from the selected authorized member (not URL display text). Medication: `👤 เพิ่มยาให้: …`; appointment: `👤 เพิ่มนัดให้: …`.
- No selection: `ยังไม่ได้เลือกบุคคล`.
- Preserve this wording on LINE entry and direct member selection.
- Card outer radius 17px (appointment visual baseline; mandatory for all new forms); one physical 6px category-colored top border following the rounded corners; no square pseudo-element stripe.
- Use medication header geometry as baseline: identity gap 7px; heading 26/22px, selected member 20/16px (large/normal); 15px 18px 17px header padding; 10px mode gap; 48px mode controls; 16px mode radius; 44px font-toggle hit target and compact visible pill.
- Category colors remain independent. Keep authentication, member locking, record saving, and database behavior unchanged.
- Future PHMS forms should apply this wording and geometry, and add browser regression checks for selected/unselected states.

## PHMS Independent UI Preferences (v3)
- Shared typography sizes and header geometry; separate settings per form, browser/device and verified LINE account (not the patient).
- Use localStorage key prefix `phms.ui.typography.v3.<form>.` and a SHA-256 hash of the verified LINE audience and subject. No raw tokens, patient names, or patient IDs in preference keys.
- Bind account preference only after the read API accepts LINE identity; decoded claims are for display preference namespacing only, never authorization. Invalid identity scope falls back to non-persistent defaults. Guest preview uses its own form-local guest key.
- Default large; remember the last selection in each scope; no cross-device sync and no migration from the previous shared key.
- Only matching storage keys may trigger updates. Form changes never affect another form. No clinical database writes.

## Shared Required Field Legend (v1)
- All new PHMS forms import `shared/form-required-legend.css` and use the common `phms-required-legend` markup: `* จำเป็นต้องกรอก`.
- Large 18px; normal 16px; weight 700; line height 1.5; color #B42318; bottom margin 12px; no padding or decorative background. Star and label share identical typography.
- Follow each form's independent typography preference; never change field required attributes or validation. Do not override this component with category-local CSS.

## Shared Person Picker (v1)
- Account identity and patient selection are distinct. No patient default from LINE login, activePersonId, last patient or device. Only an explicit authorized member deep link preselects and locks a patient.
- Locked LINE selection is shown once in the Header; hide redundant picker and success text. Preserve error messages. To change a LINE-selected person, return to LINE and select again.
- Both forms use shared/person-picker.mjs and shared/person-picker.css with permission-filtered select options. Two-column cards, 14px radius, typography tokens and category palette. Show first three authorized members; if more exist, show dashed “＋ ดูสมาชิกทั้งหมด”. Expand to all authorized options; no invented real patients.
- Manual selection stays editable via dashed “＋ เปลี่ยนบุคคล”; confirm before changing, start a fresh form, never transfer the old patient's draft or photos. Backend authorization and draft ownership remain mandatory.

## Shared Person Picker v1.1 — Smart & Visual Identity
- Retain all v1 rules. Rank by latest explicitly accepted selection first, then most frequent selections (ties: recency), then authorized source order. No automatic selection. Display three then dashed full list.
- Local selection history scoped to verified LINE account hash, form and browser/device. Stores only authorized opaque member IDs, counts and timestamps, at most 100 entries. No names, photos, health records or cross-device synchronization. Re-filter against current authorized list. Unverified scope never persists.
- Both read APIs enrich the permission-filtered list with cardColor and avatarUrl, after additional persons/view permission. Use existing person_ui_preferences and per-viewer selected photo, then shared default; restrict active photos to same family/person and shared or uploader-owned visibility. Private bucket signed URLs expire in 900 seconds. No public bucket or permission change.
- Circular avatar 40px on picker, 32px in header; person color on avatar ring only. Missing color uses neutral gray; missing/expired photo uses 👤. Category theme retained; selected member has dark category background and checkmark. Existing selected-person wording and locking remain unchanged.

## Shared Connection & Access Standard v1.1
- All forms import shared/connection-status.css and shared/connection-status.mjs. Place the status above the editor card; same geometry and responsive help typography; progress text, border, background and retry button use category palette (medication pink/burgundy, appointment cream/brown). Use semantic red for failures and amber for explicit preview warnings. New forms declare their theme and shared color tokens; unregistered themes use neutral gray. Do not override state semantics. Hide successful status entirely; preserve actionable errors and explicit preview warnings.
- Three real startup phases: open LINE SDK, establish LINE session, check access and load authorized member options. A valid gateway handoff starts at step 3, not fake earlier progress. Category-specific loading may follow without changing the common three-step count.
- Shared SDK initialization (8s SDK load, 12s initialization), shared bearer-authenticated person_options read with 12s timeout, 3.5s slow warning and 9s retry control; no identity token in URL. Shared failure copy, no automatic patient selection, fail closed on invalid explicit member or empty authorized list. Appointment retains existing bounded re-auth; medication reconnects through the same LINE gateway. Preview cannot write production data.
- Category-specific backend permissions and canonical writes remain independent; the shared client never grants access or bypasses authorization.
