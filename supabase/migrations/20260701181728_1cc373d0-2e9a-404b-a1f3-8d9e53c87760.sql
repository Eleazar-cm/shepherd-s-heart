
CREATE TABLE public.auxiliary_settings (
  id SERIAL PRIMARY KEY,
  key_name VARCHAR(50) UNIQUE NOT NULL,
  display_name VARCHAR(100) NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.auxiliary_settings TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.auxiliary_settings_id_seq TO authenticated;
GRANT ALL ON public.auxiliary_settings TO service_role;
GRANT ALL ON SEQUENCE public.auxiliary_settings_id_seq TO service_role;
ALTER TABLE public.auxiliary_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "aux_settings_read" ON public.auxiliary_settings FOR SELECT TO authenticated USING (true);
CREATE POLICY "aux_settings_manage" ON public.auxiliary_settings FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid())) WITH CHECK (public.can_manage_church_data(auth.uid()));

INSERT INTO public.auxiliary_settings (key_name, display_name) VALUES
  ('youth', 'Youth Fellowship'),
  ('men', 'Men''s Fellowship'),
  ('young_men', 'Young Men'),
  ('women', 'Women''s Fellowship'),
  ('lydia', 'Lydia Ladies');

CREATE TABLE public.departments (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) UNIQUE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.departments TO authenticated;
GRANT USAGE, SELECT ON SEQUENCE public.departments_id_seq TO authenticated;
GRANT ALL ON public.departments TO service_role;
GRANT ALL ON SEQUENCE public.departments_id_seq TO service_role;
ALTER TABLE public.departments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "departments_read" ON public.departments FOR SELECT TO authenticated USING (true);
CREATE POLICY "departments_manage" ON public.departments FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid())) WITH CHECK (public.can_manage_church_data(auth.uid()));

INSERT INTO public.departments (name) VALUES
  ('Choir'), ('Ushering'), ('Media'), ('Protocol'), ('Welfare');

CREATE TABLE public.member_departments (
  member_id UUID NOT NULL REFERENCES public.members(id) ON DELETE CASCADE,
  department_id INT NOT NULL REFERENCES public.departments(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (member_id, department_id)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_departments TO authenticated;
GRANT ALL ON public.member_departments TO service_role;
ALTER TABLE public.member_departments ENABLE ROW LEVEL SECURITY;
CREATE POLICY "member_dept_read" ON public.member_departments FOR SELECT TO authenticated USING (true);
CREATE POLICY "member_dept_manage" ON public.member_departments FOR ALL TO authenticated
  USING (public.can_manage_church_data(auth.uid())) WITH CHECK (public.can_manage_church_data(auth.uid()));
