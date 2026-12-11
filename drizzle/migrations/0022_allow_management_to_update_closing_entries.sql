DROP POLICY "Team members can update closing entries" ON public.demand_status_entries;

CREATE POLICY "Team members can update closing entries"
ON public.demand_status_entries
FOR UPDATE
TO authenticated
USING (
  (select public.is_team_member((select auth.uid())))
  OR (select public.has_role((select auth.uid()), 'admin'))
)
WITH CHECK (
  filled_by = (select auth.uid())
  AND (
    (select public.is_team_member((select auth.uid())))
    OR (select public.has_role((select auth.uid()), 'admin'))
  )
);