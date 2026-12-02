## Scope

Replace the church-management schema with the minimal one you pasted. Drop dependent finance/relationship tables, recreate `members` and friends, then rewrite every page that touches the removed columns/tables so the app compiles and runs.

## Database migration (single migration)

Drop in dependency order:
- `auxiliary_transfers`, `auxiliary_dues`, `pledges`, `tithes`, `offerings`
- `event_attendance`, `group_members`, `family_heads`, `guest_preacher_access`
- `members` (CASCADE)

Create enums: `member_status` (Active/Inactive/Dormant/Deceased/Removed), `church_family` (SHALOM/JIREH/MYSTERIO/RAPHA), `training_status` (Certified/In-Training/Probation), `ledger_stream` (Offering/Tithe/Pledge/Auxiliary Dues), `request_type` (Member_Removal/Worker_Appointment).

Create tables exactly per your spec: `members`, `workers`, `financial_ledger`, `financial_inquiries`, `approval_queue`. Each gets:
- `GRANT SELECT, INSERT, UPDATE, DELETE … TO authenticated; GRANT ALL … TO service_role`
- `ENABLE ROW LEVEL SECURITY`
- Policy: authenticated read; admin/staff/pastor/finance write (using existing `has_role`).

Also recreate minimal `event_attendance(event_id, member_id, present, created_at)` and `group_members(group_id, member_id, created_at)` with new FK to the rebuilt `members` so Events/Groups still function.

## Code rewrites

- **Members.tsx** — list + add/edit with only first_name, last_name, phone_number, email, family, status. Drop all other fields and filters.
- **MemberDetail.tsx** — show the six fields only; remove Address/DOB/Occupation/Department/Role/Baptism/Membership/Notes sections.
- **Finance.tsx** — rewrite to a single Financial Ledger view: list/add rows in `financial_ledger` with member dropdown (nullable for anonymous), amount, stream_type, auxiliary_name (shown only when stream is "Auxiliary Dues"). Replace tithes/offerings/pledges/dues tabs with one ledger table grouped by stream.
- **Dashboard.tsx** — counts now from `members` and aggregate by `stream_type` from `financial_ledger`.
- **Attendance.tsx** — display members by `first_name || ' ' || last_name`.
- **Groups.tsx** — same name handling; group_members rebuilt.
- **Events.tsx** — same name handling for attendance.
- **Liturgy.tsx**, **SMS.tsx**, **Admin.tsx** — update any `full_name`/old-column reads to the new fields; remove references to removed tables.
- **supabase/functions/run-reminders/index.ts** — switch to `members.first_name`/`phone_number`; drop tithe/pledge reminders that referenced deleted tables (reminders become event-only).
- Workers, Inquiries, Approval Queue — schema only for now; no UI added in this pass (call out as next step).

## What you lose

All existing rows in members, offerings, tithes, pledges, auxiliary_dues/transfers, event_attendance, group_members, family_heads, guest_preacher_access are permanently deleted. Profiles, user_roles, events, groups, preaching_schedule, notifications, yearly_themes, auxiliary_secretaries are kept.

## After approval

I'll send the migration first (one tool call, you approve), then push the page rewrites in a follow-up batch.