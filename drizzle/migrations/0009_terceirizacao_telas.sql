ALTER TABLE public.client_outsourcing_events ADD COLUMN IF NOT EXISTS anexos jsonb NOT NULL DEFAULT '[]'::jsonb;

CREATE OR REPLACE FUNCTION public.partner_can_access_storage(_bucket text, _name text)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT CASE _bucket
    WHEN 'closing-deliverables' THEN public.partner_can_access(public.try_uuid(split_part(_name,'/',1)), public.try_date(split_part(_name,'/',2)))
    WHEN 'pendency-attachments' THEN public.partner_can_access_pendency(public.try_uuid(split_part(_name,'/',1)))
    WHEN 'demonstracoes-contabeis' THEN EXISTS (
      SELECT 1 FROM public.closing_attachments ca
       WHERE ca.file_path = _name AND public.partner_can_access(ca.client_id, public.comp_from_text('closing', ca.year)))
    WHEN 'terceirizacao-anexos' THEN EXISTS (
      SELECT 1 FROM public.client_outsourcing o
       WHERE o.id = public.try_uuid(split_part(_name,'/',1))
         AND o.partner_id = public.current_partner_id()
         AND o.situacao <> 'encerrada' AND NOT o.acessos_revogados)
    ELSE false END;
$function$;

DROP POLICY IF EXISTS "Partner storage scope" ON storage.objects;
CREATE POLICY "Partner storage scope" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
USING ((NOT (SELECT public.is_partner())) OR public.partner_can_access_storage(bucket_id, name))
WITH CHECK ((NOT (SELECT public.is_partner())) OR ((bucket_id = ANY (ARRAY['closing-deliverables','pendency-attachments','terceirizacao-anexos'])) AND public.partner_can_access_storage(bucket_id, name)));

DROP POLICY IF EXISTS "Partner uploads linked files" ON storage.objects;
CREATE POLICY "Partner uploads linked files" ON storage.objects FOR INSERT TO authenticated
WITH CHECK ((SELECT public.is_partner()) AND owner = (SELECT auth.uid()) AND (bucket_id = ANY (ARRAY['closing-deliverables','pendency-attachments','terceirizacao-anexos'])) AND public.partner_can_access_storage(bucket_id, name));

CREATE POLICY "Staff read outsourcing files" ON storage.objects FOR SELECT TO authenticated
USING (bucket_id = 'terceirizacao-anexos' AND ((SELECT public.is_active_staff((SELECT auth.uid()))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'))));
CREATE POLICY "Staff upload outsourcing files" ON storage.objects FOR INSERT TO authenticated
WITH CHECK (bucket_id = 'terceirizacao-anexos' AND ((SELECT public.is_active_staff((SELECT auth.uid()))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'))));

CREATE OR REPLACE FUNCTION public.outsourcing_people(_outsourcing_id uuid)
 RETURNS TABLE(user_id uuid, display_name text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $$
  SELECT p.user_id, p.display_name FROM public.profiles p
   WHERE EXISTS (SELECT 1 FROM public.client_outsourcing o
                  WHERE o.id = _outsourcing_id
                    AND (public.is_active_staff(auth.uid()) OR public.has_role(auth.uid(),'admin')
                         OR (o.partner_id = public.current_partner_id() AND o.situacao <> 'encerrada' AND NOT o.acessos_revogados)))
     AND (p.user_id IN (SELECT e.autor FROM public.client_outsourcing_events e WHERE e.outsourcing_id = _outsourcing_id)
       OR p.user_id IN (SELECT unnest(ARRAY[o.responsavel_2m, o.acesso_documentos_por, o.acesso_ecac_por, o.acessos_revogados_por])
                          FROM public.client_outsourcing o WHERE o.id = _outsourcing_id));
$$;
REVOKE EXECUTE ON FUNCTION public.outsourcing_people(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.outsourcing_people(uuid) TO authenticated;

CREATE OR REPLACE FUNCTION public.resolve_client_link_warning(_warning_id uuid, _client_id uuid)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $$
DECLARE w public.client_link_warnings;
BEGIN
  IF NOT (public.is_coordenacao(auth.uid()) OR public.has_role(auth.uid(),'admin')) THEN
    RAISE EXCEPTION 'Apenas coordenação ou administrador';
  END IF;
  SELECT * INTO w FROM public.client_link_warnings WHERE id = _warning_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Aviso não encontrado'; END IF;
  IF _client_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM public.clients WHERE id = _client_id) THEN
    RAISE EXCEPTION 'Cadastro não encontrado';
  END IF;
  IF w.tabela = 'demand_status_entries' THEN
    UPDATE public.demand_status_entries SET client_id = _client_id WHERE id = w.registro_id;
  ELSIF w.tabela = 'closing_attachments' THEN
    UPDATE public.closing_attachments SET client_id = _client_id WHERE id = w.registro_id;
  END IF;
  UPDATE public.client_link_warnings SET client_id_escolhido = _client_id, revisado = true WHERE id = _warning_id;
END $$;
REVOKE EXECUTE ON FUNCTION public.resolve_client_link_warning(uuid, uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.resolve_client_link_warning(uuid, uuid) TO authenticated;