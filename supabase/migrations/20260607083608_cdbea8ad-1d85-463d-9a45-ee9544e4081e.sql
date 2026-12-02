
-- Drop dependent tables first
DROP TABLE IF EXISTS public.auxiliary_transfers CASCADE;
DROP TABLE IF EXISTS public.auxiliary_dues CASCADE;
DROP TABLE IF EXISTS public.pledges CASCADE;
DROP TABLE IF EXISTS public.tithes CASCADE;
DROP TABLE IF EXISTS public.offerings CASCADE;
DROP TABLE IF EXISTS public.event_attendance CASCADE;
DROP TABLE IF EXISTS public.group_members CASCADE;
DROP TABLE IF EXISTS public.family_heads CASCADE;
DROP TABLE IF EXISTS public.guest_preacher_access CASCADE;
DROP TABLE IF EXISTS public.financial_inquiries CASCADE;
DROP TABLE IF EXISTS public.financial_ledger CASCADE;
DROP TABLE IF EXISTS public.workers CASCADE;
DROP TABLE IF EXISTS public.approval_queue CASCADE;
DROP TABLE IF EXISTS public.members CASCADE;

-- Drop old enums if they exist
DROP TYPE IF EXISTS public.member_status CASCADE;
DROP TYPE IF EXISTS public.church_family CASCADE;
DROP TYPE IF EXISTS public.training_status CASCADE;
DROP TYPE IF EXISTS public.ledger_stream CASCADE;
DROP TYPE IF EXISTS public.request_type CASCADE;

-- Enums
CREATE TYPE public.member_status AS ENUM ('Active', 'Inactive', 'Dormant', 'Deceased', 'Removed');
CREATE TYPE public.church_family AS ENUM ('SHALOM', 'JIREH', 'MYSTERIO', 'RAPHA');
CREATE TYPE public.training_status AS ENUM ('Certified', 'In-Training', 'Probation');
CREATE TYPE public.ledger_stream AS ENUM ('Offering', 'Tithe', 'Pledge', 'Auxiliary Dues');
CREATE TYPE public.request_type AS ENUM ('Member_Removal', 'Worker_Appointment');

-- Helper: staff-level write check
CREATE OR REPLACE FUNCTION public.can_manage_church_data(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id
      AND role IN ('admin','staff','pastor','finance')
  )
$$;

-- 1. MEMBERS
CREATE TABLE public.members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  first_name VARCHAR(100) NOT NULL,
  last_name VARCHAR(100) NOT NULL,
  phone_number VARCHAR(20),
  email VARCHAR(100),
  family public.church_family NOT NULL,
  status public.member_status DEFAULT 'Active',
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.members TO authenticated;
GRANT ALL ON public.members TO service_role;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "members_read" ON public.members FOR SELECT TO authenticated USING (true);
CREATE POLICY "members_write" ON public.members FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid()))
  WITH CHECK (public.can_manage_church_data(auth.uid()));

-- 2. WORKERS
CREATE TABLE public.workers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES public.members(id) ON DELETE CASCADE,
  department VARCHAR(100) NOT NULL,
  role_position VARCHAR(100) NOT NULL,
  commission_date DATE,
  training_status public.training_status DEFAULT 'Probation',
  is_verified BOOLEAN DEFAULT FALSE
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.workers TO authenticated;
GRANT ALL ON public.workers TO service_role;
ALTER TABLE public.workers ENABLE ROW LEVEL SECURITY;
CREATE POLICY "workers_read" ON public.workers FOR SELECT TO authenticated USING (true);
CREATE POLICY "workers_write" ON public.workers FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid()))
  WITH CHECK (public.can_manage_church_data(auth.uid()));

-- 3. FINANCIAL LEDGER
CREATE TABLE public.financial_ledger (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id UUID REFERENCES public.members(id) ON DELETE SET NULL,
  amount NUMERIC(12, 2) NOT NULL,
  stream_type public.ledger_stream NOT NULL,
  auxiliary_name VARCHAR(100),
  date_recorded TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.financial_ledger TO authenticated;
GRANT ALL ON public.financial_ledger TO service_role;
ALTER TABLE public.financial_ledger ENABLE ROW LEVEL SECURITY;
CREATE POLICY "ledger_read" ON public.financial_ledger FOR SELECT TO authenticated USING (true);
CREATE POLICY "ledger_write" ON public.financial_ledger FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid()))
  WITH CHECK (public.can_manage_church_data(auth.uid()));

-- 4. FINANCIAL INQUIRIES
CREATE TABLE public.financial_inquiries (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  ledger_id UUID REFERENCES public.financial_ledger(id) ON DELETE CASCADE,
  pastor_id UUID NOT NULL,
  message TEXT NOT NULL,
  is_resolved BOOLEAN DEFAULT FALSE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.financial_inquiries TO authenticated;
GRANT ALL ON public.financial_inquiries TO service_role;
ALTER TABLE public.financial_inquiries ENABLE ROW LEVEL SECURITY;
CREATE POLICY "inquiries_read" ON public.financial_inquiries FOR SELECT TO authenticated USING (true);
CREATE POLICY "inquiries_write" ON public.financial_inquiries FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid()))
  WITH CHECK (public.can_manage_church_data(auth.uid()));

-- 5. APPROVAL QUEUE
CREATE TABLE public.approval_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  initiated_by_id UUID NOT NULL,
  target_member_id UUID REFERENCES public.members(id) ON DELETE CASCADE,
  type public.request_type NOT NULL,
  details JSONB,
  is_pending BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.approval_queue TO authenticated;
GRANT ALL ON public.approval_queue TO service_role;
ALTER TABLE public.approval_queue ENABLE ROW LEVEL SECURITY;
CREATE POLICY "approval_read" ON public.approval_queue FOR SELECT TO authenticated USING (true);
CREATE POLICY "approval_write" ON public.approval_queue FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid()))
  WITH CHECK (public.can_manage_church_data(auth.uid()));

-- Rebuild minimal event_attendance & group_members so Events/Groups pages still function
CREATE TABLE public.event_attendance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  present BOOLEAN DEFAULT TRUE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(event_id, member_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.event_attendance TO authenticated;
GRANT ALL ON public.event_attendance TO service_role;
ALTER TABLE public.event_attendance ENABLE ROW LEVEL SECURITY;
CREATE POLICY "att_read" ON public.event_attendance FOR SELECT TO authenticated USING (true);
CREATE POLICY "att_write" ON public.event_attendance FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid()))
  WITH CHECK (public.can_manage_church_data(auth.uid()));

CREATE TABLE public.group_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES public.groups(id) ON DELETE CASCADE,
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  created_at TIMESTAMP WITH TIME ZONE DEFAULT NOW(),
  UNIQUE(group_id, member_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.group_members TO authenticated;
GRANT ALL ON public.group_members TO service_role;
ALTER TABLE public.group_members ENABLE ROW LEVEL SECURITY;
CREATE POLICY "gm_read" ON public.group_members FOR SELECT TO authenticated USING (true);
CREATE POLICY "gm_write" ON public.group_members FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid()))
  WITH CHECK (public.can_manage_church_data(auth.uid()));
