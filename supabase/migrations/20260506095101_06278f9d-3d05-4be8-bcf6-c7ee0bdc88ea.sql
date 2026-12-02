
ALTER TABLE public.preaching_schedule ADD COLUMN IF NOT EXISTS leader text;
ALTER TABLE public.yearly_themes ADD COLUMN IF NOT EXISTS image_url text;

INSERT INTO storage.buckets (id, name, public)
VALUES ('theme-images', 'theme-images', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Theme images public read"
ON storage.objects FOR SELECT
USING (bucket_id = 'theme-images');

CREATE POLICY "Pastors upload theme images"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (bucket_id = 'theme-images' AND app_private.is_pastor_or_admin(auth.uid()));

CREATE POLICY "Pastors update theme images"
ON storage.objects FOR UPDATE
TO authenticated
USING (bucket_id = 'theme-images' AND app_private.is_pastor_or_admin(auth.uid()));

CREATE POLICY "Pastors delete theme images"
ON storage.objects FOR DELETE
TO authenticated
USING (bucket_id = 'theme-images' AND app_private.is_pastor_or_admin(auth.uid()));
