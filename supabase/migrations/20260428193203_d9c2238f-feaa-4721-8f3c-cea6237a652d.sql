DO $$
DECLARE
  new_user_id uuid;
BEGIN
  -- Create the auth user with hashed password ("pin-1234")
  INSERT INTO auth.users (
    instance_id, id, aud, role, email, encrypted_password,
    email_confirmed_at, raw_app_meta_data, raw_user_meta_data,
    created_at, updated_at, confirmation_token, recovery_token,
    email_change_token_new, email_change
  )
  VALUES (
    '00000000-0000-0000-0000-000000000000',
    gen_random_uuid(),
    'authenticated',
    'authenticated',
    'akoto@akotolante.local',
    crypt('pin-1234', gen_salt('bf')),
    now(),
    '{"provider":"email","providers":["email"]}'::jsonb,
    '{"display_name":"akoto"}'::jsonb,
    now(), now(), '', '', '', ''
  )
  RETURNING id INTO new_user_id;

  -- Identity row (required for password sign-in)
  INSERT INTO auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  VALUES (
    gen_random_uuid(), new_user_id,
    jsonb_build_object('sub', new_user_id::text, 'email', 'akoto@akotolante.local'),
    'email', 'akoto@akotolante.local', now(), now(), now()
  );

  -- Profile + admin role (handle_new_user trigger may also fire; use upsert-safe inserts)
  INSERT INTO public.profiles (id, display_name) VALUES (new_user_id, 'akoto')
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role) VALUES (new_user_id, 'admin')
  ON CONFLICT (user_id, role) DO NOTHING;
END $$;