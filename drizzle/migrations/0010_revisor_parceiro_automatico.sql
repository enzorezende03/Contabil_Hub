CREATE OR REPLACE FUNCTION public.set_partner_submission_reviewer()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE _rev uuid;
BEGIN
  IF NOT public.is_partner() THEN RETURN NEW; END IF;
  SELECT s.reviewer_id INTO _rev FROM public.review_submissions s
   WHERE s.client_id = NEW.client_id AND date_trunc('month', s.competencia) = date_trunc('month', NEW.competencia)
   ORDER BY s.cycle_number DESC, s.created_at DESC LIMIT 1;
  IF _rev IS NULL THEN
    SELECT o.responsavel_2m INTO _rev FROM public.client_outsourcing o
     WHERE o.partner_id = public.current_partner_id() AND o.client_id = NEW.client_id
       AND o.situacao <> 'encerrada' AND NOT o.acessos_revogados
       AND date_trunc('month', NEW.competencia) >= date_trunc('month', o.competencia_inicio)
       AND (o.competencia_fim IS NULL OR date_trunc('month', NEW.competencia) <= date_trunc('month', o.competencia_fim))
     ORDER BY o.created_at DESC LIMIT 1;
  END IF;
  IF _rev IS NULL THEN
    RAISE EXCEPTION 'O vínculo não tem responsável 2M definido. Peça à 2M para definir antes de enviar.';
  END IF;
  NEW.reviewer_id := _rev;
  NEW.reviewer_assigned_at := now();
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.set_partner_submission_reviewer() FROM public, anon, authenticated;
DROP TRIGGER IF EXISTS trg_partner_submission_reviewer ON public.review_submissions;
CREATE TRIGGER trg_partner_submission_reviewer BEFORE INSERT ON public.review_submissions
FOR EACH ROW EXECUTE FUNCTION public.set_partner_submission_reviewer();