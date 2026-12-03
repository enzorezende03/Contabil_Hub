
ALTER TABLE public.clients
  ADD COLUMN IF NOT EXISTS situacao_contratual text NOT NULL DEFAULT 'ativo',
  ADD COLUMN IF NOT EXISTS data_distrato date,
  ADD COLUMN IF NOT EXISTS encerramento_prazo_entrega date,
  ADD COLUMN IF NOT EXISTS encerramento_responsavel_id uuid,
  ADD COLUMN IF NOT EXISTS encerramento_observacoes text,
  ADD COLUMN IF NOT EXISTS encerrado_em timestamptz,
  ADD COLUMN IF NOT EXISTS encerrado_por uuid;
ALTER TABLE public.clients ADD CONSTRAINT clients_situacao_contratual_chk CHECK (situacao_contratual IN ('ativo','em_encerramento','encerrado'));
CREATE INDEX IF NOT EXISTS clients_situacao_contratual_idx ON public.clients (situacao_contratual);

CREATE TABLE public.client_closure_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  item_key text NOT NULL,
  status text CHECK (status IN ('feito','nao_aplica')),
  marcado_por uuid,
  marcado_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (client_id, item_key)
);
GRANT SELECT, INSERT, UPDATE, DELETE ON public.client_closure_items TO authenticated;
GRANT ALL ON public.client_closure_items TO service_role;
ALTER TABLE public.client_closure_items ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Closure items: staff all" ON public.client_closure_items FOR ALL TO authenticated
  USING ((SELECT public.is_active_staff((SELECT auth.uid()))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')))
  WITH CHECK ((SELECT public.is_active_staff((SELECT auth.uid()))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Partner blocked" ON public.client_closure_items AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.is_partner())) WITH CHECK (NOT (SELECT public.is_partner()));

CREATE TABLE public.client_closure_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  autor uuid NOT NULL DEFAULT auth.uid(),
  tipo text NOT NULL DEFAULT 'nota',
  texto text NOT NULL,
  anexos jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_closure_events_client_idx ON public.client_closure_events (client_id, created_at);
GRANT SELECT, INSERT ON public.client_closure_events TO authenticated;
GRANT ALL ON public.client_closure_events TO service_role;
ALTER TABLE public.client_closure_events ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Closure events: staff read" ON public.client_closure_events FOR SELECT TO authenticated
  USING ((SELECT public.is_active_staff((SELECT auth.uid()))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin')));
CREATE POLICY "Closure events: staff insert notes" ON public.client_closure_events FOR INSERT TO authenticated
  WITH CHECK (autor = (SELECT auth.uid()) AND tipo = 'nota' AND ((SELECT public.is_active_staff((SELECT auth.uid()))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'))));
CREATE POLICY "Partner blocked" ON public.client_closure_events AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (SELECT public.is_partner())) WITH CHECK (NOT (SELECT public.is_partner()));

CREATE OR REPLACE FUNCTION public.stamp_closure_item() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF TG_OP = 'INSERT' OR NEW.status IS DISTINCT FROM OLD.status THEN
    NEW.marcado_por := auth.uid();
    NEW.marcado_em := CASE WHEN NEW.status IS NULL THEN NULL ELSE now() END;
    IF NEW.status IS NULL THEN NEW.marcado_por := NULL; END IF;
  ELSE
    NEW.marcado_por := OLD.marcado_por; NEW.marcado_em := OLD.marcado_em;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER stamp_closure_item BEFORE INSERT OR UPDATE ON public.client_closure_items FOR EACH ROW EXECUTE FUNCTION public.stamp_closure_item();

CREATE OR REPLACE FUNCTION public.closure_checklist_complete(_client_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT EXISTS (
    SELECT 1 FROM unnest(ARRAY['fechamento_mensal','balanco_encerramento','ecd','ecf','defis','entrega_arquivos','termo_transferencia','comunicacao_cliente']) k
    WHERE NOT (k = 'defis' AND NOT EXISTS (SELECT 1 FROM clients c WHERE c.id = _client_id AND c.tributacao ILIKE '%simples%'))
      AND NOT EXISTS (SELECT 1 FROM client_closure_items i WHERE i.client_id = _client_id AND i.item_key = k AND i.status IS NOT NULL)
  )
$$;

CREATE OR REPLACE FUNCTION public.guard_client_situacao() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_old text := CASE WHEN TG_OP = 'UPDATE' THEN OLD.situacao_contratual ELSE 'ativo' END;
BEGIN
  IF NEW.situacao_contratual IS DISTINCT FROM v_old THEN
    IF auth.uid() IS NOT NULL AND NOT (public.is_coordenacao(auth.uid()) OR public.has_role(auth.uid(), 'admin')) THEN
      RAISE EXCEPTION 'Somente Coordenação ou Administrador podem alterar a situação contratual';
    END IF;
    IF v_old = 'encerrado' AND coalesce(current_setting('app.closure_reopen', true), '') <> 'on' THEN
      RAISE EXCEPTION 'Use "Reabrir encerramento" com justificativa';
    END IF;
    IF NEW.situacao_contratual = 'encerrado' THEN
      IF NOT public.closure_checklist_complete(NEW.id) THEN
        RAISE EXCEPTION 'Complete o checklist do encerramento antes de concluir';
      END IF;
      NEW.encerrado_em := now(); NEW.encerrado_por := auth.uid();
    END IF;
  END IF;
  IF NEW.situacao_contratual IN ('em_encerramento','encerrado')
     AND (NEW.motivo_distrato IS NULL OR NEW.data_distrato IS NULL OR NEW.data_fim_contrato IS NULL) THEN
    RAISE EXCEPTION 'Informe motivo, data do distrato/baixa e último mês de responsabilidade';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER guard_client_situacao BEFORE INSERT OR UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.guard_client_situacao();

CREATE OR REPLACE FUNCTION public.log_client_situacao() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE lbl text;
BEGIN
  IF NEW.situacao_contratual IS DISTINCT FROM OLD.situacao_contratual AND auth.uid() IS NOT NULL THEN
    lbl := CASE NEW.situacao_contratual WHEN 'ativo' THEN 'Ativo' WHEN 'em_encerramento' THEN 'Em encerramento' ELSE 'Encerrado' END;
    INSERT INTO client_closure_events (client_id, autor, tipo, texto)
    VALUES (NEW.id, auth.uid(), 'evento', 'Situação contratual alterada para "' || lbl || '"'
      || coalesce(' — ' || nullif(current_setting('app.closure_reason', true), ''), ''));
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER log_client_situacao AFTER UPDATE ON public.clients FOR EACH ROW EXECUTE FUNCTION public.log_client_situacao();

CREATE OR REPLACE FUNCTION public.reopen_client_closure(_client_id uuid, _justificativa text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NOT (public.is_coordenacao(auth.uid()) OR public.has_role(auth.uid(), 'admin')) THEN
    RAISE EXCEPTION 'Somente Coordenação ou Administrador podem reabrir';
  END IF;
  IF length(trim(coalesce(_justificativa, ''))) < 5 THEN RAISE EXCEPTION 'Informe a justificativa'; END IF;
  PERFORM set_config('app.closure_reopen', 'on', true);
  PERFORM set_config('app.closure_reason', 'Reaberto: ' || trim(_justificativa), true);
  UPDATE clients SET situacao_contratual = 'em_encerramento', encerrado_em = NULL, encerrado_por = NULL
   WHERE id = _client_id AND situacao_contratual = 'encerrado';
  IF NOT FOUND THEN RAISE EXCEPTION 'Encerramento não encontrado'; END IF;
END $$;
REVOKE EXECUTE ON FUNCTION public.reopen_client_closure(uuid, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.reopen_client_closure(uuid, text) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.closure_checklist_complete(uuid) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.closure_checklist_complete(uuid) TO authenticated;
REVOKE EXECUTE ON FUNCTION public.stamp_closure_item(), public.guard_client_situacao(), public.log_client_situacao() FROM public, anon, authenticated;

CREATE POLICY "Encerramentos: staff read" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'encerramentos-anexos' AND ((SELECT public.is_active_staff((SELECT auth.uid()))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'))));
CREATE POLICY "Encerramentos: staff upload" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'encerramentos-anexos' AND ((SELECT public.is_active_staff((SELECT auth.uid()))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'))));
CREATE POLICY "Encerramentos: coord delete" ON storage.objects FOR DELETE TO authenticated
  USING (bucket_id = 'encerramentos-anexos' AND ((SELECT public.is_coordenacao((SELECT auth.uid()))) OR (SELECT public.has_role((SELECT auth.uid()), 'admin'))));
