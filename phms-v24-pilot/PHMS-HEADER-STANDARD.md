# PHMS Shared Header UI Standard
Reference: medication v2.4.67 / appointment v2.4.90.104.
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
- Circular avatar 40px on picker, 32px in header; the saved person color is used on both the avatar ring and the outer outline of that person's picker card. Missing avatar color uses neutral gray; missing card color falls back to the category outline. Category theme still owns the card surface/background; selected member keeps the dark category background and checkmark. Existing selected-person wording and locking remain unchanged.

## Shared Connection & Access Standard v1.1
- All forms import shared/connection-status.css and shared/connection-status.mjs. Place the status above the editor card; same geometry and responsive help typography; progress text, border, background and retry button use category palette (medication pink/burgundy, appointment cream/brown). Use semantic red for failures and amber for explicit preview warnings. New forms declare their theme and shared color tokens; unregistered themes use neutral gray. Do not override state semantics. Hide successful status entirely; preserve actionable errors and explicit preview warnings.
- Three real startup phases: open LINE SDK, establish LINE session, check access and load authorized member options. A valid gateway handoff starts at step 3, not fake earlier progress. Category-specific loading may follow without changing the common three-step count.
- Shared SDK initialization (8s SDK load, 12s initialization), shared bearer-authenticated person_options read with 12s timeout, 3.5s slow warning and 9s retry control; no identity token in URL. Shared failure copy, no automatic patient selection, fail closed on invalid explicit member or empty authorized list. Appointment retains existing bounded re-auth; medication reconnects through the same LINE gateway. Preview cannot write production data.
- Category-specific backend permissions and canonical writes remain independent; the shared client never grants access or bypasses authorization.

## Shared Header-Only Access Gate (Connection & Access v1.2)
- Every form starts with data-phms-access=pending in HTML. CSS hides all editor content except header (title, selected-person line, version, typography and mode controls). Show only category-themed top status and actionable retry/reconnect controls. No sample names, drafts, required legend or inputs during startup.
- Only explicit successful authorization and required initialization calls gate('ready'); status text alone cannot unlock. Generic authorized entry unlocks to the person picker, without selecting a patient. Selected medication entry awaits initial draft list; selected appointment entry awaits provider catalog. Existing save-capability checks remain separate, and cannot be bypassed by the gate.
- Failed startup remains header-only; preserve error and retry. Preview must be explicit (?preview=1), never a fallback for authorization failures; never enable actual writes in preview. Future form modules use the same gate.

## Shared Form Layout & Typography v1.0
- All new forms import shared/form-layout.css. Shared semantic typography and geometry tokens are authoritative; do not create competing category-local sizes. Preserve per-form font preferences, access gate and category colors.
- Page max 680px, horizontal page padding 14px, top 18px; form side 16px (12px at viewport <=390px), bottom 18px, outer margin 14px; radius 17px. Header padding 15/18/17px, header-to-body 14px. Required legend bottom 12px. Section gap 16px, heading-to-content 12px, heading padding 11px vertical and 13px horizontal, heading radius 12px, choice grid gap 8px and radius 14px.
- Large/normal typography (px): title 26/22; section 24/18; label 20/16; control 19/16; help 16/14; date 20/16; required legend 18/16. Heading weight 750, label 650, choice 700. Narrow viewport adapts large control/date to 18px. Specialized UI (calendar, photos, review and other purpose-specific controls) retains its own functional geometry but uses the shared type roles where applicable.
- Person selection uses identical wrapper geometry, heading, grid and label typography. Match rendered bounding-box gaps, not merely declarations. Regression tests compare equivalent visible states at multiple viewport widths and both font modes.


**Person photo transport:** Both forms use the saved viewer-selected or shared-default raster photo, only after category and persons:view authorization. Private Storage is never made public. Small authorized photos travel as bounded raster data URLs in a no-store API response (512 KiB per image, 3 MiB raw total budget); larger images or direct-read failures use short-lived signed URLs. Browser keeps photo data in memory, not localStorage. Fallback icon is used only when no permitted image loads.

Photo preferences and metadata use the existing trusted SQL connection with explicit persons:view and viewer/shared visibility checks. Do not grant PostgREST service_role SELECT on the private photo metadata tables merely to make avatars render.


**Category-correct startup:** Resolve the requested category from direct query or LIFF state before first paint. The shared LIFF endpoint displays a medication-colored, header-only loading shell for medication requests during SDK initialization and LINE authentication; it never shows appointment fields or starts appointment reads. Keep the original destination and requested member through URL normalization. After handoff the actual medication form performs step 3 authorization with the existing access gate. A handoff failure remains in the medication shell with an error, not a fallback appointment form. The startup shell is non-interactive; controls become usable only in the authenticated form.

**LIFF redirect contract v2:** Explicit `view`/`entry` category markers and recognized legacy versions survive primary/secondary document navigation. An unresolved route displays only a neutral PHMS connection header until resolution; an ambiguous authentication callback fails closed rather than selecting an appointment. Preserve the requested route/member in login redirectUri, without copying SDK tokens or modifying SDK query parameters before initialization. Old appointment and medication links remain supported.

**Loading surface continuity:** When access is pending or blocked, the visible header-only card has a continuous category-colored surface through its rounded lower border. The outer card and inner header share the same background, bottom padding and header/body gap are zero. Restore the 14px header/body separation and normal white form surface only after ready/preview. This rule applies to both medication and appointment, and to any future header-only loading states.

**Category canvas continuity (v1.4):** Medication page canvas #EEDCE2, header #FFF4F6, frame #D8B3BE; appointment canvas #EDE2D0, header #FFF8EC, frame #D2BDA1. Canvas is independent of access state and identical across LIFF startup, direct form, pending, blocked, ready and preview for a resolved category. The card header remains distinct from the canvas, with no bottom seam while pending/blocked; ready retains a white data-entry surface. Unresolved routes remain neutral; semantic error and preview colors are unchanged. Versioned medication URL and index must remain identical.

**Pastel canvas refinement v1.5:** Medication page #F7F2F5 and header #FBEAF0; appointment page #F8F5EE and header #FAF0DF. The page is visually lighter and less saturated than the header, but distinct from white entry surfaces. Applies before and after authorization and throughout LIFF handoff. Each visible UI release increments the displayed form version in both startup and ready states; retain legacy medication URLs as compatible aliases. Cache-bust shared layout on palette changes.

**Original header restoration v1.6:** Restore the approved legacy header fills: medication #FFF4F6 and appointment #FFF8EC, for both loading and ready views and the medication gateway shell. Preserve the v1.5 outer canvases (#F7F2F5, #F8F5EE), frame borders, white body, all controls and access logic. This supersedes only the v1.5 header colors. Increment the UI versions and layout cache key; keep older medication paths as compatible aliases.

**Extra-light outer canvas v1.7:** Medication outer canvas #FBF8FA; appointment outer canvas #FCFAF5. Preserve approved original header fills #FFF4F6 and #FFF8EC, white form body, frame colors, controls and access behavior. Apply the same canvas throughout LIFF startup and ready states. Increment UI versions and shared CSS cache key; preserve older medication paths as compatible aliases.

**Reference-matched neutral canvas v1.8:** Appointment outer canvas #F7F6F2 (sampled dominant background from approved reference screenshot); medication outer canvas #F8F5F6 (analogous near-neutral rose tint). Lower color saturation rather than raising brightness toward pure white; keep a visible boundary with the white body. Preserve original header fills #FFF4F6 and #FFF8EC, all controls and access logic. Same canvas for startup and ready. Increment visible UI versions and CSS cache key, preserving legacy medication aliases.

**Elder-friendly person status v1.9:** The first paint and all pending access phases use “กำลังเตรียมข้อมูล…” in the person line, not “ยังไม่ได้เลือกบุคคล”. Only ready/preview may show “กรุณาเลือกบุคคล” when unselected or the authorized avatar/name when selected. Blocked access shows “ไม่สามารถโหลดข้อมูลได้” with existing detailed retry/error banner. Use muted category ink and regular weight for temporary status, retaining accessible font size. Shared renderer observes access transitions and error status; no change to authorization, routing permissions, patient selection rules, background palette or writes. Increment visible versions and cache keys.

**First-paint continuity v1.10:** Static appointment HTML contains the final header inside its unified card and both mode buttons; JS attaches handlers without relocation or duplicate controls. Medication gateway uses matching header/version/font-control dimensions and type tokens. Only category-correct header and status may render before authorization; unknown routes remain neutral. Use a per-tab, per-category last display-size hint before first paint (no identity or medical data); account-specific display preferences remain isolated and apply once ready, not during pending phases. New accounts retain the large default. Legacy medication .44/.45 and subsequent live aliases serve the current release; all known routes keep authorized member checks. Browser regression blocks app modules to inspect first paint. Preserve colors and all backend rules.

**Person picker v1.11:** Remove decorative checkmark from selected person cards in both forms. Keep selected fill, profile border, avatar, name and accessible pressed state unchanged. Medication v2.4.62 / appointment v2.4.90.99.

**Typography default v1.12:** Large text is the initial default for both forms. Reset only display preference namespace once on upgrade to v4, ignoring old normal preferences; retain subsequent explicit choices per account and category. Person-picker scope digest remains unchanged. Medication v2.4.63 / appointment v2.4.90.100.

**PHMS global UI policy v1.13:** All future forms default to Large Text, with optional explicit smaller preference. Selected color cards need no redundant checkmark; retain accessible pressed state. Person changes use inline confirmation when draft data exists, no native browser confirmation. Current implementation medication v2.4.64 / appointment v2.4.90.101; other surfaces require separate audit.

**Person-centric palette and preview v1.14:** Saved person color controls pastel unselected and darker selected fill; contrast-selected black/white text, no checkmark. Missing color falls back to category. Preview banner uses category palette and identical copy, separate LINE action; preview remains non-writing. Medication v2.4.65 / appointment v2.4.90.102.

**v1.15:** White selected member text only; darken saved hue to relative luminance <= .175 (white contrast >= 4.66:1). Immediate person switch, clear unsaved previous-person fields, preserve saved records and busy/access gates. Preview two-line themed notice and separate LINE action. Medication v2.4.66 / appointment v2.4.90.103.


## PHMS Shared Header Geometry v1.16
- Current UI: medication v2.4.67 / appointment v2.4.90.104; shared stylesheet cache key `form-layout.css?v=12`.
- Both forms use one shared geometry contract: metadata column 82px; version pill 23px high; font-size control 44px touch target; mode switch and each mode button 48px high.
- Header identity gap 7px; header padding 15px 18px 17px; mode gap 10px; mode radius 16px; outer card radius 17px with one 6px category-colored top stripe.
- The visible version pill and font pill use the same 82px column width. Category-specific pink/burgundy and cream/brown colors remain separate.
- Header height is content-driven in both forms. Equivalent content states have matching geometry; long person names may expand both headers naturally rather than being clipped.
- Medication and appointment continue to use their existing independent access, patient mapping, validation, draft, and persistence logic. This release changes presentation only.


## Draft Center Header Control (v1)
- Keep the existing font-size toggle visible and unchanged in both medication and appointment headers. It remains large by default and retains each form's independent saved preference.
- Add one 44px folder-icon control beside the font toggle in the shared header-actions area. The version pill and font toggle keep their existing 82px column; the folder icon uses a compact count badge.
- Keep the folder control visible when the draft count is zero; hide only the zero badge. Opening an empty library shows its empty state rather than silently doing nothing.
- A medication form opens only the medication draft library; an appointment form opens only the appointment draft library. The library remains scoped to the currently selected, authorized person. Switching the selected person refreshes the count and list.
- Preserve the existing continue-from-draft prompt after person selection, draft save/open/delete logic, current form data, font preference, and scroll position when closing the library. Do not mix medication and appointment drafts or change backend authorization.


## Draft Center v2 — Retry, compact cards and attachment cover
- Keep the folder shortcut visible at all times in both forms. A zero count hides only the count badge; it never hides the control.
- The same folder control retries the authenticated draft-list request after a failure. Show a refresh icon and warning count when failed, an hourglass while loading, and the folder plus the real count after success. Never require page reload to retry.
- Keep medication drafts and appointment drafts separate and scoped to the currently selected, authorized person. Do not change the existing API authorization or storage model.
- Use one compact card hierarchy in both libraries: item title plus type badge; last-edited timestamp on the next row with boxed “ดูรายละเอียด” and delete at the right; full-width “กรอกต่อ” as the primary action.
- Remove the redundant appointment date and simple/detail mode line from the card. The type badge remains “นัดตามใบนัด”, “ไปโรงพยาบาลเอง”, or “บันทึกย้อนหลัง”.
- Appointment card cover: use the latest private notice image in slots notice-1/notice-2 when available; otherwise show the calendar icon. Never expose a public URL or persist a signed URL. Medication cards may show the latest attached private medication image when the authorized draft response supplies it; otherwise show the pill icon.
- Keep thumbnail fetches asynchronous, person-scoped, and read-only. A thumbnail failure must not block opening the draft or replace the fallback icon.
- The canonical LINE entry point is the configured LIFF endpoint. Do not link appointment users directly to a versioned sibling HTML path; use the LIFF URL with view=appointment and the current version query.
