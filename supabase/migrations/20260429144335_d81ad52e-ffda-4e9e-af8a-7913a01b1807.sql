create or replace function public.get_my_roles()
returns public.app_role[]
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(
    array_agg(
      role
      order by case role
        when 'admin'::public.app_role then 1
        when 'staff'::public.app_role then 2
        else 3
      end
    ),
    '{}'::public.app_role[]
  )
  from public.user_roles
  where user_id = auth.uid();
$$;

grant execute on function public.get_my_roles() to authenticated;
revoke execute on function public.has_role(uuid, public.app_role) from anon, authenticated;
revoke execute on function public.is_staff_or_admin(uuid) from anon, authenticated;
notify pgrst, 'reload schema';