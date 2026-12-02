CREATE SCHEMA IF NOT EXISTS app_private;

CREATE OR REPLACE FUNCTION app_private.has_role(_user_id uuid, _role public.app_role)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role = _role
  )
$$;

CREATE OR REPLACE FUNCTION app_private.is_staff_or_admin(_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles
    WHERE user_id = _user_id
      AND role IN ('admin'::public.app_role, 'staff'::public.app_role)
  )
$$;

GRANT USAGE ON SCHEMA app_private TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.has_role(uuid, public.app_role) TO authenticated;
GRANT EXECUTE ON FUNCTION app_private.is_staff_or_admin(uuid) TO authenticated;

DROP POLICY IF EXISTS "Staff manage attendance" ON public.event_attendance;
CREATE POLICY "Staff manage attendance"
ON public.event_attendance
FOR ALL
TO authenticated
USING (app_private.is_staff_or_admin(auth.uid()))
WITH CHECK (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff delete events" ON public.events;
CREATE POLICY "Staff delete events"
ON public.events
FOR DELETE
TO authenticated
USING (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff insert events" ON public.events;
CREATE POLICY "Staff insert events"
ON public.events
FOR INSERT
TO authenticated
WITH CHECK (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff update events" ON public.events;
CREATE POLICY "Staff update events"
ON public.events
FOR UPDATE
TO authenticated
USING (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff manage group_members" ON public.group_members;
CREATE POLICY "Staff manage group_members"
ON public.group_members
FOR ALL
TO authenticated
USING (app_private.is_staff_or_admin(auth.uid()))
WITH CHECK (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff delete groups" ON public.groups;
CREATE POLICY "Staff delete groups"
ON public.groups
FOR DELETE
TO authenticated
USING (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff insert groups" ON public.groups;
CREATE POLICY "Staff insert groups"
ON public.groups
FOR INSERT
TO authenticated
WITH CHECK (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff update groups" ON public.groups;
CREATE POLICY "Staff update groups"
ON public.groups
FOR UPDATE
TO authenticated
USING (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff delete members" ON public.members;
CREATE POLICY "Staff delete members"
ON public.members
FOR DELETE
TO authenticated
USING (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff insert members" ON public.members;
CREATE POLICY "Staff insert members"
ON public.members
FOR INSERT
TO authenticated
WITH CHECK (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Staff update members" ON public.members;
CREATE POLICY "Staff update members"
ON public.members
FOR UPDATE
TO authenticated
USING (app_private.is_staff_or_admin(auth.uid()));

DROP POLICY IF EXISTS "Admins manage roles" ON public.user_roles;
CREATE POLICY "Admins manage roles"
ON public.user_roles
FOR ALL
TO authenticated
USING (app_private.has_role(auth.uid(), 'admin'::public.app_role))
WITH CHECK (app_private.has_role(auth.uid(), 'admin'::public.app_role));

DROP POLICY IF EXISTS "Users view own roles" ON public.user_roles;
CREATE POLICY "Users view own roles"
ON public.user_roles
FOR SELECT
TO authenticated
USING ((auth.uid() = user_id) OR app_private.has_role(auth.uid(), 'admin'::public.app_role));

REVOKE EXECUTE ON FUNCTION public.has_role(uuid, public.app_role) FROM authenticated, anon, public;
REVOKE EXECUTE ON FUNCTION public.is_staff_or_admin(uuid) FROM authenticated, anon, public;
GRANT EXECUTE ON FUNCTION public.get_my_roles() TO authenticated;

NOTIFY pgrst, 'reload schema';