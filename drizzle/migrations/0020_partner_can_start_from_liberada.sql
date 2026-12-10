CREATE OR REPLACE FUNCTION public.guard_client_outsourcing_partner_update()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE
  v_allowed text[] := ARRAY['em_andamento','pendencia_2m','em_revisao'];
  v_start text[] := ARRAY['aguardando_acesso','liberada'];
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_partner(auth.uid()) THEN RETURN NEW; END IF;
  IF (to_jsonb(NEW) - ARRAY['responsavel_parceiro','prazo_parceiro','concluida_em','situacao','updated_at'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['responsavel_parceiro','prazo_parceiro','concluida_em','situacao','updated_at']) THEN
    RAISE EXCEPTION 'Parceiro só pode alterar responsável do parceiro, prazo do parceiro, data de conclusão e situação';
  END IF;
  IF NEW.situacao IS DISTINCT FROM OLD.situacao
     AND NOT ((OLD.situacao = ANY(v_allowed) OR OLD.situacao = ANY(v_start)) AND NEW.situacao = ANY(v_allowed)) THEN
    RAISE EXCEPTION 'Parceiro só pode mover a situação para em andamento, pendência 2M ou em revisão';
  END IF;
  RETURN NEW;
END $function$;