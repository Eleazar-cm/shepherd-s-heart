
CREATE POLICY "Authenticated read member photos"
ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'member-photos');

CREATE POLICY "Staff upload member photos"
ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'member-photos' AND public.is_staff_or_admin(auth.uid()));

CREATE POLICY "Staff update member photos"
ON storage.objects FOR UPDATE TO authenticated
USING (bucket_id = 'member-photos' AND public.is_staff_or_admin(auth.uid()));

CREATE POLICY "Staff delete member photos"
ON storage.objects FOR DELETE TO authenticated
USING (bucket_id = 'member-photos' AND public.is_staff_or_admin(auth.uid()));
