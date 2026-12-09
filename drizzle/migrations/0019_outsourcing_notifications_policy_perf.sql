DROP POLICY "Own notifications read" ON public.outsourcing_notifications;
DROP POLICY "Own notifications mark read" ON public.outsourcing_notifications;
CREATE POLICY "Own notifications read" ON public.outsourcing_notifications FOR SELECT TO authenticated USING (user_id = (select auth.uid()));
CREATE POLICY "Own notifications mark read" ON public.outsourcing_notifications FOR UPDATE TO authenticated USING (user_id = (select auth.uid())) WITH CHECK (user_id = (select auth.uid()));