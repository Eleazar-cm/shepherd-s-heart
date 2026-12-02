
-- Family pillar enum
DO $$ BEGIN
  CREATE TYPE public.family_pillar AS ENUM ('shalom','jireh','mysterio','rapha');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE public.auxiliary_group AS ENUM ('youth','men','women','lydia_ladies');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

ALTER TABLE public.members
  ADD COLUMN IF NOT EXISTS family public.family_pillar;

CREATE SCHEMA IF NOT EXISTS app_private;

CREATE OR REPLACE FUNCTION app_private.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role = _role);
$$;

CREATE OR REPLACE FUNCTION app_private.is_finance(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role IN ('admin','finance'));
$$;

CREATE OR REPLACE FUNCTION app_private.is_pastor_or_admin(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles
    WHERE user_id = _user_id AND role IN ('admin','pastor'));
$$;

CREATE TABLE IF NOT EXISTS public.family_heads (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  family public.family_pillar NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, family)
);
ALTER TABLE public.family_heads ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION app_private.is_head_of_family(_user_id uuid, _family public.family_pillar)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.family_heads
    WHERE user_id = _user_id AND family = _family);
$$;

DROP POLICY IF EXISTS "Auth view family_heads" ON public.family_heads;
CREATE POLICY "Auth view family_heads" ON public.family_heads
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admins manage family_heads" ON public.family_heads;
CREATE POLICY "Admins manage family_heads" ON public.family_heads
  FOR ALL TO authenticated
  USING (app_private.has_role(auth.uid(),'admin'))
  WITH CHECK (app_private.has_role(auth.uid(),'admin'));

CREATE TABLE IF NOT EXISTS public.auxiliary_secretaries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  auxiliary public.auxiliary_group NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(user_id, auxiliary)
);
ALTER TABLE public.auxiliary_secretaries ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION app_private.is_secretary_of(_user_id uuid, _aux public.auxiliary_group)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.auxiliary_secretaries
    WHERE user_id = _user_id AND auxiliary = _aux);
$$;

DROP POLICY IF EXISTS "Auth view aux_secretaries" ON public.auxiliary_secretaries;
CREATE POLICY "Auth view aux_secretaries" ON public.auxiliary_secretaries
  FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "Admins manage aux_secretaries" ON public.auxiliary_secretaries;
CREATE POLICY "Admins manage aux_secretaries" ON public.auxiliary_secretaries
  FOR ALL TO authenticated
  USING (app_private.has_role(auth.uid(),'admin'))
  WITH CHECK (app_private.has_role(auth.uid(),'admin'));

CREATE TABLE IF NOT EXISTS public.offerings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  service_date date NOT NULL,
  service_label text,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  notes text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.offerings ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Finance view offerings" ON public.offerings;
CREATE POLICY "Finance view offerings" ON public.offerings
  FOR SELECT TO authenticated
  USING (app_private.is_finance(auth.uid()) OR app_private.is_pastor_or_admin(auth.uid()));
DROP POLICY IF EXISTS "Finance manage offerings" ON public.offerings;
CREATE POLICY "Finance manage offerings" ON public.offerings
  FOR ALL TO authenticated
  USING (app_private.is_finance(auth.uid()))
  WITH CHECK (app_private.is_finance(auth.uid()));

CREATE TABLE IF NOT EXISTS public.tithes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  paid_date date NOT NULL DEFAULT CURRENT_DATE,
  period_month int CHECK (period_month BETWEEN 1 AND 12),
  period_year int,
  notes text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.tithes ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Finance view tithes" ON public.tithes;
CREATE POLICY "Finance view tithes" ON public.tithes
  FOR SELECT TO authenticated
  USING (app_private.is_finance(auth.uid()) OR app_private.is_pastor_or_admin(auth.uid()));
DROP POLICY IF EXISTS "Finance manage tithes" ON public.tithes;
CREATE POLICY "Finance manage tithes" ON public.tithes
  FOR ALL TO authenticated
  USING (app_private.is_finance(auth.uid()))
  WITH CHECK (app_private.is_finance(auth.uid()));

CREATE TABLE IF NOT EXISTS public.pledges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  member_id uuid NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  purpose text NOT NULL,
  pledged_amount numeric(12,2) NOT NULL CHECK (pledged_amount >= 0),
  paid_amount numeric(12,2) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  pledge_date date NOT NULL DEFAULT CURRENT_DATE,
  fulfillment_date date,
  status text NOT NULL DEFAULT 'open',
  notes text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.pledges ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Finance view pledges" ON public.pledges;
CREATE POLICY "Finance view pledges" ON public.pledges
  FOR SELECT TO authenticated
  USING (app_private.is_finance(auth.uid()) OR app_private.is_pastor_or_admin(auth.uid()));
DROP POLICY IF EXISTS "Finance manage pledges" ON public.pledges;
CREATE POLICY "Finance manage pledges" ON public.pledges
  FOR ALL TO authenticated
  USING (app_private.is_finance(auth.uid()))
  WITH CHECK (app_private.is_finance(auth.uid()));

CREATE TABLE IF NOT EXISTS public.auxiliary_dues (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auxiliary public.auxiliary_group NOT NULL,
  member_id uuid REFERENCES public.members(id) ON DELETE SET NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  paid_date date NOT NULL DEFAULT CURRENT_DATE,
  notes text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.auxiliary_dues ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Aux view own dues" ON public.auxiliary_dues;
CREATE POLICY "Aux view own dues" ON public.auxiliary_dues
  FOR SELECT TO authenticated
  USING (
    app_private.has_role(auth.uid(),'admin')
    OR app_private.is_secretary_of(auth.uid(), auxiliary)
  );
DROP POLICY IF EXISTS "Aux manage own dues" ON public.auxiliary_dues;
CREATE POLICY "Aux manage own dues" ON public.auxiliary_dues
  FOR ALL TO authenticated
  USING (app_private.has_role(auth.uid(),'admin') OR app_private.is_secretary_of(auth.uid(), auxiliary))
  WITH CHECK (app_private.has_role(auth.uid(),'admin') OR app_private.is_secretary_of(auth.uid(), auxiliary));

CREATE TABLE IF NOT EXISTS public.auxiliary_transfers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  auxiliary public.auxiliary_group NOT NULL,
  amount numeric(12,2) NOT NULL CHECK (amount >= 0),
  transfer_date date NOT NULL DEFAULT CURRENT_DATE,
  reference text,
  notes text,
  recorded_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.auxiliary_transfers ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Finance & aux view transfers" ON public.auxiliary_transfers;
CREATE POLICY "Finance & aux view transfers" ON public.auxiliary_transfers
  FOR SELECT TO authenticated
  USING (
    app_private.is_finance(auth.uid())
    OR app_private.is_pastor_or_admin(auth.uid())
    OR app_private.is_secretary_of(auth.uid(), auxiliary)
  );
DROP POLICY IF EXISTS "Aux record transfers" ON public.auxiliary_transfers;
CREATE POLICY "Aux record transfers" ON public.auxiliary_transfers
  FOR INSERT TO authenticated
  WITH CHECK (
    app_private.has_role(auth.uid(),'admin') OR app_private.is_secretary_of(auth.uid(), auxiliary)
  );
DROP POLICY IF EXISTS "Finance update transfers" ON public.auxiliary_transfers;
CREATE POLICY "Finance update transfers" ON public.auxiliary_transfers
  FOR UPDATE TO authenticated
  USING (app_private.is_finance(auth.uid()) OR app_private.has_role(auth.uid(),'admin'));
DROP POLICY IF EXISTS "Admin delete transfers" ON public.auxiliary_transfers;
CREATE POLICY "Admin delete transfers" ON public.auxiliary_transfers
  FOR DELETE TO authenticated
  USING (app_private.has_role(auth.uid(),'admin'));

DROP TRIGGER IF EXISTS set_offerings_updated ON public.offerings;
CREATE TRIGGER set_offerings_updated BEFORE UPDATE ON public.offerings
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_tithes_updated ON public.tithes;
CREATE TRIGGER set_tithes_updated BEFORE UPDATE ON public.tithes
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_pledges_updated ON public.pledges;
CREATE TRIGGER set_pledges_updated BEFORE UPDATE ON public.pledges
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_aux_dues_updated ON public.auxiliary_dues;
CREATE TRIGGER set_aux_dues_updated BEFORE UPDATE ON public.auxiliary_dues
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS set_aux_transfers_updated ON public.auxiliary_transfers;
CREATE TRIGGER set_aux_transfers_updated BEFORE UPDATE ON public.auxiliary_transfers
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
