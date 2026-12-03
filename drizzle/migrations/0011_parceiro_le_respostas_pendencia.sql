CREATE POLICY "Partner reads item responses" ON public.pendency_item_responses FOR SELECT TO authenticated
USING ((SELECT public.is_partner()) AND public.partner_can_access_pendency(pendency_id));
CREATE POLICY "Partner reads item comments" ON public.pendency_item_comments FOR SELECT TO authenticated
USING ((SELECT public.is_partner()) AND public.partner_can_access_pendency(pendency_id));