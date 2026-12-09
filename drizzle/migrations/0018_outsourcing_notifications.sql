CREATE TABLE public.outsourcing_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  actor_id uuid,
  outsourcing_id uuid,
  client_name text NOT NULL DEFAULT '—',
  titulo text NOT NULL,
  texto text NOT NULL DEFAULT '',
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX outsourcing_notifications_user_idx ON public.outsourcing_notifications (user_id, created_at DESC);
GRANT SELECT ON public.outsourcing_notifications TO authenticated;
GRANT UPDATE (read_at) ON public.outsourcing_notifications TO authenticated;
GRANT ALL ON public.outsourcing_notifications TO service_role;
ALTER TABLE public.outsourcing_notifications ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Own notifications read" ON public.outsourcing_notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "Own notifications mark read" ON public.outsourcing_notifications FOR UPDATE TO authenticated USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION public.notify_outsourcing(_actor uuid, _partner_id uuid, _outsourcing_id uuid, _client_id uuid, _titulo text, _texto text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_name text;
BEGIN
  IF _actor IS NULL THEN RETURN; END IF;
  SELECT COALESCE(NULLIF(apelido, ''), razao_social) INTO v_name FROM public.clients WHERE id = _client_id;
  IF public.is_partner(_actor) THEN
    -- parceiro alterou: avisa coordenação, liderança e diretoria
    INSERT INTO public.outsourcing_notifications (user_id, actor_id, outsourcing_id, client_name, titulo, texto)
    SELECT pr.user_id, _actor, _outsourcing_id, COALESCE(v_name, '—'), _titulo, COALESCE(_texto, '')
      FROM public.profiles pr
     WHERE pr.role IN ('coordenacao', 'diretoria', 'lider') AND pr.archived_at IS NULL
       AND NOT public.is_partner(pr.user_id) AND pr.user_id <> _actor;
  ELSE
    -- 2M alterou: avisa os usuários do parceiro
    INSERT INTO public.outsourcing_notifications (user_id, actor_id, outsourcing_id, client_name, titulo, texto)
    SELECT pu.user_id, _actor, _outsourcing_id, COALESCE(v_name, '—'), _titulo, COALESCE(_texto, '')
      FROM public.partner_users pu
      JOIN public.profiles pr ON pr.user_id = pu.user_id AND pr.archived_at IS NULL
     WHERE pu.partner_id = _partner_id AND pu.user_id <> _actor;
  END IF;
END $$;
REVOKE ALL ON FUNCTION public.notify_outsourcing(uuid, uuid, uuid, uuid, text, text) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.outsourcing_situacao_label(_s text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path TO 'public' AS $$
  SELECT CASE _s WHEN 'aguardando_acesso' THEN 'Aguardando acesso' WHEN 'liberada' THEN 'Liberada' WHEN 'em_andamento' THEN 'Em andamento'
    WHEN 'pendencia_2m' THEN 'Pendência 2M' WHEN 'em_revisao' THEN 'Em revisão' WHEN 'concluida' THEN 'Concluída' WHEN 'encerrada' THEN 'Encerrada' ELSE _s END;
$$;

CREATE OR REPLACE FUNCTION public.notify_outsourcing_link_change()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE
  v_actor uuid := auth.uid();
  v_parts text[] := '{}';
  v_per text;
BEGIN
  IF v_actor IS NULL THEN RETURN NULL; END IF;
  IF TG_OP = 'INSERT' THEN
    v_per := to_char(NEW.competencia_inicio, 'MM/YYYY') || COALESCE(' a ' || to_char(NEW.competencia_fim, 'MM/YYYY'), ' em diante');
    PERFORM public.notify_outsourcing(v_actor, NEW.partner_id, NEW.id, NEW.client_id, 'Novo repasse', 'Período ' || v_per);
    RETURN NULL;
  ELSIF TG_OP = 'DELETE' THEN
    PERFORM public.notify_outsourcing(v_actor, OLD.partner_id, OLD.id, OLD.client_id, 'Repasse excluído', '');
    RETURN NULL;
  END IF;

  IF NEW.partner_id IS DISTINCT FROM OLD.partner_id THEN
    PERFORM public.notify_outsourcing(v_actor, OLD.partner_id, NEW.id, NEW.client_id, 'Repasse retirado', 'A empresa foi passada para outro parceiro');
    PERFORM public.notify_outsourcing(v_actor, NEW.partner_id, NEW.id, NEW.client_id, 'Novo repasse',
      'Período ' || to_char(NEW.competencia_inicio, 'MM/YYYY') || COALESCE(' a ' || to_char(NEW.competencia_fim, 'MM/YYYY'), ' em diante'));
  END IF;
  IF NEW.situacao IS DISTINCT FROM OLD.situacao THEN
    v_parts := v_parts || ('Situação: ' || public.outsourcing_situacao_label(OLD.situacao) || ' → ' || public.outsourcing_situacao_label(NEW.situacao));
  END IF;
  IF NEW.prazo_sugerido_2m IS DISTINCT FROM OLD.prazo_sugerido_2m THEN
    v_parts := v_parts || ('Prazo sugerido pela 2M: ' || COALESCE(to_char(NEW.prazo_sugerido_2m, 'DD/MM/YYYY'), 'sem data'));
  END IF;
  IF NEW.prazo_parceiro IS DISTINCT FROM OLD.prazo_parceiro THEN
    v_parts := v_parts || ('Prazo do parceiro: ' || COALESCE(to_char(NEW.prazo_parceiro, 'DD/MM/YYYY'), 'sem data'));
  END IF;
  IF NEW.competencia_inicio IS DISTINCT FROM OLD.competencia_inicio OR NEW.competencia_fim IS DISTINCT FROM OLD.competencia_fim THEN
    v_parts := v_parts || ('Período: ' || to_char(NEW.competencia_inicio, 'MM/YYYY') || COALESCE(' a ' || to_char(NEW.competencia_fim, 'MM/YYYY'), ' em diante'));
  END IF;
  IF NEW.servicos IS DISTINCT FROM OLD.servicos THEN v_parts := v_parts || 'Serviços alterados'::text; END IF;
  IF NEW.responsavel_parceiro IS DISTINCT FROM OLD.responsavel_parceiro THEN
    v_parts := v_parts || ('Responsável do parceiro: ' || COALESCE(NULLIF(NEW.responsavel_parceiro, ''), '—'));
  END IF;
  IF NEW.responsavel_2m IS DISTINCT FROM OLD.responsavel_2m THEN v_parts := v_parts || 'Responsável 2M alterado'::text; END IF;

  IF array_length(v_parts, 1) > 0 THEN
    PERFORM public.notify_outsourcing(v_actor, NEW.partner_id, NEW.id, NEW.client_id,
      CASE WHEN NEW.situacao IS DISTINCT FROM OLD.situacao AND array_length(v_parts, 1) = 1 THEN 'Situação alterada' ELSE 'Repasse atualizado' END,
      array_to_string(v_parts, ' · '));
  END IF;
  RETURN NULL;
END $$;

CREATE TRIGGER notify_outsourcing_link_change AFTER INSERT OR UPDATE OR DELETE ON public.client_outsourcing
  FOR EACH ROW EXECUTE FUNCTION public.notify_outsourcing_link_change();

CREATE OR REPLACE FUNCTION public.notify_outsourcing_note()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public' AS $$
DECLARE v_link public.client_outsourcing;
BEGIN
  IF NEW.tipo <> 'nota' THEN RETURN NULL; END IF;
  SELECT * INTO v_link FROM public.client_outsourcing WHERE id = NEW.outsourcing_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  PERFORM public.notify_outsourcing(NEW.autor, v_link.partner_id, v_link.id, v_link.client_id,
    CASE WHEN jsonb_array_length(COALESCE(NEW.anexos, '[]'::jsonb)) > 0 THEN 'Nova nota com anexo' ELSE 'Nova nota' END,
    left(NEW.texto, 160));
  RETURN NULL;
END $$;

CREATE TRIGGER notify_outsourcing_note AFTER INSERT ON public.client_outsourcing_events
  FOR EACH ROW EXECUTE FUNCTION public.notify_outsourcing_note();