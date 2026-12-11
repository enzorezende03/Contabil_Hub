DROP POLICY "Holidays: viewable by authenticated" ON public.holidays;

CREATE POLICY "Holidays: viewable by authenticated"
ON public.holidays
FOR SELECT
TO authenticated
USING ((select public.is_active_staff((select auth.uid()))));