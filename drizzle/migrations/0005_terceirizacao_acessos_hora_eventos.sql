ALTER TABLE public.client_outsourcing
  ADD COLUMN IF NOT EXISTS acesso_documentos_marcado_em timestamptz,
  ADD COLUMN IF NOT EXISTS acesso_ecac_marcado_em timestamptz;
UPDATE public.client_outsourcing SET
  acesso_documentos_marcado_em = COALESCE(acesso_documentos_marcado_em, acesso_documentos_em::timestamptz),
  acesso_ecac_marcado_em = COALESCE(acesso_ecac_marcado_em, acesso_ecac_em::timestamptz);
COMMENT ON COLUMN public.client_outsourcing.acesso_documentos_marcado_em IS 'Data/hora da última marcação do Nibo (acesso_documentos)';
COMMENT ON COLUMN public.client_outsourcing.acesso_ecac_marcado_em IS 'Data/hora da última marcação do e-CAC';

CREATE OR REPLACE FUNCTION public.stamp_outsourcing_access()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
BEGIN
  IF NEW.acessos_revogados AND (TG_OP = 'INSERT' OR NOT OLD.acessos_revogados)
     AND NEW.situacao <> 'concluida' THEN
    RAISE EXCEPTION 'Conclua a empresa antes de revogar os acessos';
  END IF;
  IF TG_OP = 'INSERT' OR NEW.acesso_documentos IS DISTINCT FROM OLD.acesso_documentos THEN
    IF NEW.acesso_documentos OR TG_OP = 'UPDATE' THEN
      NEW.acesso_documentos_por := auth.uid();
      NEW.acesso_documentos_marcado_em := now();
      NEW.acesso_documentos_em := current_date;
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.acesso_ecac IS DISTINCT FROM OLD.acesso_ecac THEN
    IF NEW.acesso_ecac OR TG_OP = 'UPDATE' THEN
      NEW.acesso_ecac_por := auth.uid();
      NEW.acesso_ecac_marcado_em := now();
      NEW.acesso_ecac_em := current_date;
    END IF;
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.acessos_revogados) OR (TG_OP = 'UPDATE' AND NEW.acessos_revogados IS DISTINCT FROM OLD.acessos_revogados) THEN
    NEW.acessos_revogados_por := auth.uid();
    NEW.acessos_revogados_em := CASE WHEN NEW.acessos_revogados THEN now() ELSE NULL END;
  END IF;
  RETURN NEW;
END $function$;

CREATE OR REPLACE FUNCTION public.log_outsourcing_access_events()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_autor uuid := COALESCE(auth.uid(), NEW.created_by);
BEGIN
  IF v_autor IS NULL THEN RETURN NULL; END IF;
  IF (TG_OP = 'INSERT' AND NEW.acesso_documentos) OR (TG_OP = 'UPDATE' AND NEW.acesso_documentos IS DISTINCT FROM OLD.acesso_documentos) THEN
    INSERT INTO public.client_outsourcing_events (outsourcing_id, autor, lado, tipo, texto)
    VALUES (NEW.id, v_autor, '2M', 'evento', CASE WHEN NEW.acesso_documentos THEN 'Nibo liberado' ELSE 'Nibo retirado' END);
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.acesso_ecac) OR (TG_OP = 'UPDATE' AND NEW.acesso_ecac IS DISTINCT FROM OLD.acesso_ecac) THEN
    INSERT INTO public.client_outsourcing_events (outsourcing_id, autor, lado, tipo, texto)
    VALUES (NEW.id, v_autor, '2M', 'evento', CASE WHEN NEW.acesso_ecac THEN 'e-CAC liberado' ELSE 'e-CAC retirado' END);
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.acessos_revogados) OR (TG_OP = 'UPDATE' AND NEW.acessos_revogados IS DISTINCT FROM OLD.acessos_revogados) THEN
    INSERT INTO public.client_outsourcing_events (outsourcing_id, autor, lado, tipo, texto)
    VALUES (NEW.id, v_autor, '2M', 'evento', CASE WHEN NEW.acessos_revogados THEN 'Acessos revogados' ELSE 'Revogação de acessos desfeita' END);
  END IF;
  RETURN NULL;
END $function$;
REVOKE EXECUTE ON FUNCTION public.log_outsourcing_access_events() FROM public, anon, authenticated;

DROP TRIGGER IF EXISTS log_outsourcing_access_events ON public.client_outsourcing;
CREATE TRIGGER log_outsourcing_access_events AFTER INSERT OR UPDATE ON public.client_outsourcing
FOR EACH ROW EXECUTE FUNCTION public.log_outsourcing_access_events();