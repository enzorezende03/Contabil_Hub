DROP POLICY IF EXISTS "Authenticated users can view demonstracoes" ON storage.objects;
CREATE POLICY "Authenticated users can view demonstracoes" ON storage.objects
FOR SELECT TO authenticated
USING (bucket_id = 'demonstracoes-contabeis' AND public.is_active_staff(auth.uid()));