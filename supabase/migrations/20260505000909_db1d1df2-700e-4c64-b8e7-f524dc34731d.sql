
-- Yearly Theme
create table if not exists public.yearly_themes (
  id uuid primary key default gen_random_uuid(),
  year integer not null unique,
  theme text not null,
  scripture text,
  description text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.yearly_themes enable row level security;

create policy "Auth view themes" on public.yearly_themes for select to authenticated using (true);
create policy "Pastor manage themes" on public.yearly_themes for all to authenticated
  using (app_private.is_pastor_or_admin(auth.uid()))
  with check (app_private.is_pastor_or_admin(auth.uid()));

create trigger trg_yearly_themes_updated before update on public.yearly_themes
for each row execute function public.set_updated_at();

-- Preaching schedule
create table if not exists public.preaching_schedule (
  id uuid primary key default gen_random_uuid(),
  service_date date not null,
  service_label text,
  topic text not null,
  scripture text,
  preacher_name text not null,
  preacher_user_id uuid,
  is_guest boolean not null default false,
  family public.family_pillar,
  notes text,
  created_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_preaching_schedule_date on public.preaching_schedule(service_date);

alter table public.preaching_schedule enable row level security;

create policy "Auth view schedule" on public.preaching_schedule for select to authenticated using (true);
create policy "Pastor manage schedule" on public.preaching_schedule for all to authenticated
  using (app_private.is_pastor_or_admin(auth.uid()))
  with check (app_private.is_pastor_or_admin(auth.uid()));

create trigger trg_preaching_schedule_updated before update on public.preaching_schedule
for each row execute function public.set_updated_at();

-- Guest preacher time-bound access
create table if not exists public.guest_preacher_access (
  id uuid primary key default gen_random_uuid(),
  schedule_id uuid not null references public.preaching_schedule(id) on delete cascade,
  user_id uuid not null,
  access_start timestamptz not null,
  access_end timestamptz not null,
  granted_by uuid,
  created_at timestamptz not null default now()
);

create index if not exists idx_guest_access_user on public.guest_preacher_access(user_id);

alter table public.guest_preacher_access enable row level security;

create policy "Auth view guest access" on public.guest_preacher_access for select to authenticated using (
  app_private.is_pastor_or_admin(auth.uid()) or user_id = auth.uid()
);
create policy "Pastor manage guest access" on public.guest_preacher_access for all to authenticated
  using (app_private.is_pastor_or_admin(auth.uid()))
  with check (app_private.is_pastor_or_admin(auth.uid()));

-- Validation trigger to keep window sane
create or replace function public.validate_guest_access()
returns trigger language plpgsql set search_path = public as $$
begin
  if new.access_end <= new.access_start then
    raise exception 'access_end must be after access_start';
  end if;
  return new;
end $$;

create trigger trg_validate_guest_access before insert or update on public.guest_preacher_access
for each row execute function public.validate_guest_access();

-- Notifications (in-app)
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null,
  title text not null,
  body text,
  category text not null default 'info',
  link text,
  read_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user on public.notifications(user_id, created_at desc);

alter table public.notifications enable row level security;

create policy "Users view own notifications" on public.notifications for select to authenticated
  using (user_id = auth.uid());
create policy "Users update own notifications" on public.notifications for update to authenticated
  using (user_id = auth.uid());
create policy "Admins manage notifications" on public.notifications for all to authenticated
  using (app_private.has_role(auth.uid(), 'admin'::app_role))
  with check (app_private.has_role(auth.uid(), 'admin'::app_role));

-- Reminder run log to avoid duplicate sends
create table if not exists public.reminder_log (
  id uuid primary key default gen_random_uuid(),
  reminder_key text not null unique,
  trigger_type text not null,
  payload jsonb,
  created_at timestamptz not null default now()
);

alter table public.reminder_log enable row level security;
create policy "Pastor view reminder log" on public.reminder_log for select to authenticated
  using (app_private.is_pastor_or_admin(auth.uid()));
