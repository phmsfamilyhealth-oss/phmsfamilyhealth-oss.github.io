# PHMS Shared Header UI Standard
Reference: medication v2.4.47 / appointment v2.4.90.84.
- Selected member: `👤 เพิ่ม[ประเภทข้อมูล]ให้: [ชื่อบุคคล]`, derived from the selected authorized member (not URL display text). Medication: `👤 เพิ่มยาให้: …`; appointment: `👤 เพิ่มนัดให้: …`.
- No selection: `ยังไม่ได้เลือกบุคคล`.
- Preserve this wording on LINE entry and direct member selection.
- Card outer radius 24px; one physical 6px category-colored top border following the rounded corners; no square pseudo-element stripe.
- Use medication header geometry as baseline: identity gap 7px; heading 26/22px, selected member 20/16px (large/normal); 15px 18px 17px header padding; 10px mode gap; 48px mode controls; 16px mode radius; 44px font-toggle hit target and compact visible pill.
- Category colors remain independent. Keep authentication, member locking, record saving, and database behavior unchanged.
- Future PHMS forms should apply this wording and geometry, and add browser regression checks for selected/unselected states.
