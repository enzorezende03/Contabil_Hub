ALTER TABLE public.clients ADD COLUMN IF NOT EXISTS encerramento_pendente_desde date;
CREATE OR REPLACE FUNCTION public.guard_client_pendente_desde() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.encerramento_pendente_desde IS DISTINCT FROM OLD.encerramento_pendente_desde
     AND auth.uid() IS NOT NULL AND NOT (public.is_coordenacao(auth.uid()) OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Somente Coordenação ou Administrador podem alterar "Pendente a partir de"';
  END IF;
  IF NEW.encerramento_pendente_desde IS DISTINCT FROM OLD.encerramento_pendente_desde AND auth.uid() IS NOT NULL THEN
    INSERT INTO client_closure_events (client_id, autor, tipo, texto) VALUES (NEW.id, auth.uid(), 'evento',
      CASE WHEN NEW.encerramento_pendente_desde IS NULL THEN '"Pendente a partir de" removido'
      ELSE '"Pendente a partir de" definido em ' || to_char(NEW.encerramento_pendente_desde, 'MM/YYYY') || ' (meses anteriores entregues fora do sistema)' END);
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_client_pendente_desde() FROM public, anon, authenticated;
CREATE TRIGGER guard_client_pendente_desde BEFORE UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.guard_client_pendente_desde();