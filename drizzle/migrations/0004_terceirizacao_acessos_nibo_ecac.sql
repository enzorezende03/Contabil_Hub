ALTER TABLE public.client_outsourcing
  ADD COLUMN acesso_documentos_por uuid,
  ADD COLUMN acesso_ecac_por uuid,
  ADD COLUMN acessos_revogados_por uuid;

COMMENT ON COLUMN public.client_outsourcing.acesso_documentos IS 'Acesso ao Nibo (exibir como "Nibo"). O Hub só registra liberação/revogação, não integra.';
COMMENT ON COLUMN public.client_outsourcing.acesso_ecac IS 'Acesso ao e-CAC (exibir como "e-CAC").';

CREATE OR REPLACE FUNCTION public.stamp_outsourcing_access()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.acesso_documentos IS DISTINCT FROM OLD.acesso_documentos THEN
    IF NEW.acesso_documentos THEN
      NEW.acesso_documentos_por := auth.uid();
      NEW.acesso_documentos_em := COALESCE(NEW.acesso_documentos_em, current_date);
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.acesso_documentos_por := auth.uid();
      NEW.acesso_documentos_em := current_date;
    END IF;
  END IF;
  IF TG_OP = 'INSERT' OR NEW.acesso_ecac IS DISTINCT FROM OLD.acesso_ecac THEN
    IF NEW.acesso_ecac THEN
      NEW.acesso_ecac_por := auth.uid();
      NEW.acesso_ecac_em := COALESCE(NEW.acesso_ecac_em, current_date);
    ELSIF TG_OP = 'UPDATE' THEN
      NEW.acesso_ecac_por := auth.uid();
      NEW.acesso_ecac_em := current_date;
    END IF;
  END IF;
  IF (TG_OP = 'INSERT' AND NEW.acessos_revogados) OR (TG_OP = 'UPDATE' AND NEW.acessos_revogados IS DISTINCT FROM OLD.acessos_revogados) THEN
    NEW.acessos_revogados_por := auth.uid();
    NEW.acessos_revogados_em := CASE WHEN NEW.acessos_revogados THEN now() ELSE NULL END;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.stamp_outsourcing_access() FROM public, anon, authenticated;

CREATE TRIGGER stamp_outsourcing_access
BEFORE INSERT OR UPDATE ON public.client_outsourcing
FOR EACH ROW EXECUTE FUNCTION public.stamp_outsourcing_access();