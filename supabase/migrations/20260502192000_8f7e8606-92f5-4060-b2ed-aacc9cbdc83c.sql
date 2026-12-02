ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS gender text,
  ADD COLUMN IF NOT EXISTS marital_status text,
  ADD COLUMN IF NOT EXISTS occupation text,
  ADD COLUMN IF NOT EXISTS department text,
  ADD COLUMN IF NOT EXISTS church_role text,
  ADD COLUMN IF NOT EXISTS baptism_status text,
  ADD COLUMN IF NOT EXISTS membership_date date;

NOTIFY pgrst, 'reload schema';