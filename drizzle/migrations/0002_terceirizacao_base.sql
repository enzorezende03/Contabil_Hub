ALTER TYPE public.app_role ADD VALUE IF NOT EXISTS 'parceiro';

-- ===== Tabelas =====
CREATE TABLE public.outsourcing_partners (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nome text NOT NULL,
  cnpj text,
  contato text,
  email text,
  ativo boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE public.partner_users (
  user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  partner_id uuid NOT NULL REFERENCES public.outsourcing_partners(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX partner_users_partner_id_idx ON public.partner_users(partner_id);

CREATE TABLE public.client_outsourcing (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  client_id uuid NOT NULL REFERENCES public.clients(id) ON DELETE CASCADE,
  partner_id uuid NOT NULL REFERENCES public.outsourcing_partners(id),
  competencia_inicio date NOT NULL,
  competencia_fim date,
  servicos text[] NOT NULL DEFAULT '{}',
  responsavel_2m uuid,
  responsavel_parceiro text,
  enviada_em date,
  prazo_sugerido_2m date,
  prazo_parceiro date,
  acesso_contabil boolean NOT NULL DEFAULT false,
  acesso_contabil_em date,
  acesso_documentos boolean NOT NULL DEFAULT false,
  acesso_documentos_em date,
  acesso_ecac boolean NOT NULL DEFAULT false,
  acesso_ecac_em date,
  situacao text NOT NULL DEFAULT 'aguardando_acesso',
  concluida_em date,
  acessos_revogados boolean NOT NULL DEFAULT false,
  acessos_revogados_em timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  created_by uuid DEFAULT auth.uid(),
  CONSTRAINT client_outsourcing_situacao_chk CHECK (situacao IN ('aguardando_acesso','liberada','em_andamento','pendencia_2m','em_revisao','concluida','encerrada')),
  CONSTRAINT client_outsourcing_servicos_chk CHECK (servicos <@ ARRAY['lancamentos','conciliacoes','conf_provisoes_fiscal','conf_provisoes_dp']::text[]),
  CONSTRAINT client_outsourcing_periodo_chk CHECK (competencia_fim IS NULL OR competencia_fim >= competencia_inicio)
);
CREATE INDEX client_outsourcing_client_id_idx ON public.client_outsourcing(client_id);
CREATE INDEX client_outsourcing_partner_id_idx ON public.client_outsourcing(partner_id, client_id);

CREATE TABLE public.client_outsourcing_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  outsourcing_id uuid NOT NULL REFERENCES public.client_outsourcing(id) ON DELETE CASCADE,
  autor uuid NOT NULL DEFAULT auth.uid(),
  lado text NOT NULL CHECK (lado IN ('2M','Parceiro')),
  tipo text NOT NULL DEFAULT 'nota' CHECK (tipo IN ('nota','evento')),
  texto text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX client_outsourcing_events_oid_idx ON public.client_outsourcing_events(outsourcing_id, created_at DESC);

GRANT SELECT, INSERT, UPDATE, DELETE ON public.outsourcing_partners, public.partner_users, public.client_outsourcing, public.client_outsourcing_events TO authenticated;
GRANT ALL ON public.outsourcing_partners, public.partner_users, public.client_outsourcing, public.client_outsourcing_events TO service_role;

-- ===== client_id nas tabelas que usam razão social =====
ALTER TABLE public.demand_status_entries ADD COLUMN IF NOT EXISTS client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL;
ALTER TABLE public.closing_attachments ADD COLUMN IF NOT EXISTS client_id uuid REFERENCES public.clients(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS demand_status_entries_client_id_idx ON public.demand_status_entries(client_id);
CREATE INDEX IF NOT EXISTS closing_attachments_client_id_idx ON public.closing_attachments(client_id);

CREATE OR REPLACE FUNCTION public.client_id_by_name(_name text)
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE WHEN count(*) = 1 THEN min(id::text)::uuid END FROM public.clients WHERE razao_social = _name;
$$;

ALTER TABLE public.demand_status_entries DISABLE TRIGGER USER;
UPDATE public.demand_status_entries d SET client_id = public.client_id_by_name(d.client_name) WHERE d.client_id IS NULL;
ALTER TABLE public.demand_status_entries ENABLE TRIGGER USER;
ALTER TABLE public.closing_attachments DISABLE TRIGGER USER;
UPDATE public.closing_attachments d SET client_id = public.client_id_by_name(d.client_name) WHERE d.client_id IS NULL;
ALTER TABLE public.closing_attachments ENABLE TRIGGER USER;

CREATE OR REPLACE FUNCTION public.fill_client_id_from_name()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF NEW.client_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.client_name IS DISTINCT FROM OLD.client_name) THEN
    NEW.client_id := public.client_id_by_name(NEW.client_name);
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER trg_dse_fill_client_id BEFORE INSERT OR UPDATE ON public.demand_status_entries
  FOR EACH ROW EXECUTE FUNCTION public.fill_client_id_from_name();
CREATE TRIGGER trg_ca_fill_client_id BEFORE INSERT OR UPDATE ON public.closing_attachments
  FOR EACH ROW EXECUTE FUNCTION public.fill_client_id_from_name();

-- ===== Funções de acesso =====
CREATE OR REPLACE FUNCTION public.is_partner(_user_id uuid DEFAULT auth.uid())
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = _user_id AND role::text = 'parceiro')
      OR EXISTS (SELECT 1 FROM public.partner_users WHERE user_id = _user_id);
$$;

CREATE OR REPLACE FUNCTION public.current_partner_id()
RETURNS uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT pu.partner_id
    FROM public.partner_users pu
    JOIN public.outsourcing_partners op ON op.id = pu.partner_id AND op.ativo
    JOIN public.profiles pr ON pr.user_id = pu.user_id AND pr.archived_at IS NULL
   WHERE pu.user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.partner_client_ids()
RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT o.client_id
    FROM public.client_outsourcing o
   WHERE o.partner_id = public.current_partner_id()
     AND o.situacao <> 'encerrada'
     AND NOT o.acessos_revogados;
$$;

CREATE OR REPLACE FUNCTION public.partner_can_access(_client_id uuid, _competencia date)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT _client_id IS NOT NULL AND _competencia IS NOT NULL AND EXISTS (
    SELECT 1 FROM public.client_outsourcing o
     WHERE o.partner_id = public.current_partner_id()
       AND o.client_id = _client_id
       AND o.situacao <> 'encerrada'
       AND NOT o.acessos_revogados
       AND date_trunc('month', _competencia)::date >= date_trunc('month', o.competencia_inicio)::date
       AND (o.competencia_fim IS NULL OR date_trunc('month', _competencia)::date <= date_trunc('month', o.competencia_fim)::date)
  );
$$;

-- competência de uma linha mensal/anual ('closing' = dezembro do ano)
CREATE OR REPLACE FUNCTION public.comp_from_text(_month text, _year text)
RETURNS date LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN _year !~ '^[0-9]{4}$' THEN NULL
    WHEN _month ~ '^[0-9]{1,2}$' AND _month::int BETWEEN 1 AND 12 THEN make_date(_year::int, _month::int, 1)
    WHEN _month = 'closing' THEN make_date(_year::int, 12, 1)
    ELSE NULL END;
$$;

CREATE OR REPLACE FUNCTION public.try_uuid(_t text)
RETURNS uuid LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
BEGIN RETURN _t::uuid; EXCEPTION WHEN others THEN RETURN NULL; END $$;

CREATE OR REPLACE FUNCTION public.try_date(_t text)
RETURNS date LANGUAGE plpgsql IMMUTABLE SET search_path = public AS $$
BEGIN
  IF _t ~ '^[0-9]{4}-[0-9]{2}$' THEN RETURN (_t || '-01')::date; END IF;
  RETURN _t::date;
EXCEPTION WHEN others THEN RETURN NULL; END $$;

CREATE OR REPLACE FUNCTION public.partner_can_access_pendency(_pendency_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.pendencies p WHERE p.id = _pendency_id AND public.partner_can_access(p.client_id, p.competencia));
$$;

CREATE OR REPLACE FUNCTION public.partner_can_access_submission(_submission_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.review_submissions s WHERE s.id = _submission_id AND public.partner_can_access(s.client_id, s.competencia));
$$;

CREATE OR REPLACE FUNCTION public.partner_can_access_item(_item_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT EXISTS (SELECT 1 FROM public.pendency_items i WHERE i.id = _item_id AND public.partner_can_access_pendency(i.pendency_id));
$$;

CREATE OR REPLACE FUNCTION public.partner_can_access_storage(_bucket text, _name text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT CASE _bucket
    WHEN 'closing-deliverables' THEN public.partner_can_access(public.try_uuid(split_part(_name,'/',1)), public.try_date(split_part(_name,'/',2)))
    WHEN 'pendency-attachments' THEN public.partner_can_access_pendency(public.try_uuid(split_part(_name,'/',1)))
    WHEN 'demonstracoes-contabeis' THEN EXISTS (
      SELECT 1 FROM public.closing_attachments ca
       WHERE ca.file_path = _name AND public.partner_can_access(ca.client_id, public.comp_from_text('closing', ca.year)))
    ELSE false END;
$$;

-- Lista segura de empresas para o parceiro (sem dados contratuais)
CREATE OR REPLACE FUNCTION public.partner_clients()
RETURNS TABLE(id uuid, cnpj text, razao_social text, apelido text, tributacao text, unidade text, perfil text, obrigatoriedade_ecd boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT c.id, c.cnpj, c.razao_social, c.apelido, c.tributacao, c.unidade, c.perfil, c.obrigatoriedade_ecd
    FROM public.clients c
   WHERE c.id IN (SELECT public.partner_client_ids());
$$;

-- Funções internas deixam de valer para parceiros
CREATE OR REPLACE FUNCTION public.is_active_staff(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT public.is_partner(_user_id) AND (
    public.has_role(_user_id, 'admin'::app_role)
    OR EXISTS (SELECT 1 FROM public.profiles WHERE user_id = _user_id AND archived_at IS NULL));
$$;

CREATE OR REPLACE FUNCTION public.has_action_permission(_user_id uuid, _action text)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT NOT public.is_partner(_user_id) AND EXISTS (
    SELECT 1 FROM public.settings s JOIN public.profiles p ON p.user_id = _user_id
     WHERE s.key = 'action_permissions' AND s.value ? _action AND (s.value -> _action) ? p.role);
$$;

REVOKE EXECUTE ON FUNCTION public.client_id_by_name(text), public.fill_client_id_from_name() FROM public, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_partner(uuid), public.current_partner_id(), public.partner_client_ids(), public.partner_can_access(uuid, date),
  public.partner_can_access_pendency(uuid), public.partner_can_access_submission(uuid), public.partner_can_access_item(uuid),
  public.partner_can_access_storage(text, text), public.partner_clients(), public.try_uuid(text), public.try_date(text), public.comp_from_text(text, text) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.is_partner(uuid), public.current_partner_id(), public.partner_client_ids(), public.partner_can_access(uuid, date),
  public.partner_can_access_pendency(uuid), public.partner_can_access_submission(uuid), public.partner_can_access_item(uuid),
  public.partner_can_access_storage(text, text), public.partner_clients(), public.try_uuid(text), public.try_date(text), public.comp_from_text(text, text) TO authenticated, service_role;

-- ===== Guarda de alteração do parceiro no vínculo =====
CREATE OR REPLACE FUNCTION public.guard_client_outsourcing_partner_update()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_allowed text[] := ARRAY['em_andamento','pendencia_2m','em_revisao'];
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_partner(auth.uid()) THEN RETURN NEW; END IF;
  IF (to_jsonb(NEW) - ARRAY['responsavel_parceiro','prazo_parceiro','concluida_em','situacao','updated_at'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['responsavel_parceiro','prazo_parceiro','concluida_em','situacao','updated_at']) THEN
    RAISE EXCEPTION 'Parceiro só pode alterar responsável do parceiro, prazo do parceiro, data de conclusão e situação';
  END IF;
  IF NEW.situacao IS DISTINCT FROM OLD.situacao
     AND NOT (OLD.situacao = ANY(v_allowed) AND NEW.situacao = ANY(v_allowed)) THEN
    RAISE EXCEPTION 'Parceiro só pode mover a situação entre em andamento, pendência 2M e em revisão';
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_client_outsourcing_partner_update() FROM public, anon, authenticated;
CREATE TRIGGER trg_guard_client_outsourcing_partner BEFORE UPDATE ON public.client_outsourcing
  FOR EACH ROW EXECUTE FUNCTION public.guard_client_outsourcing_partner_update();
CREATE TRIGGER trg_client_outsourcing_updated_at BEFORE UPDATE ON public.client_outsourcing
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at_column();

-- ===== RLS das novas tabelas =====
ALTER TABLE public.outsourcing_partners ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.partner_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_outsourcing ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.client_outsourcing_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY "Partners: read staff or own" ON public.outsourcing_partners FOR SELECT TO authenticated
  USING ((select public.is_active_staff((select auth.uid()))) OR id = (select public.current_partner_id()));
CREATE POLICY "Partners: insert coord/admin" ON public.outsourcing_partners FOR INSERT TO authenticated
  WITH CHECK ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Partners: update coord/admin" ON public.outsourcing_partners FOR UPDATE TO authenticated
  USING ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Partners: delete admin" ON public.outsourcing_partners FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

CREATE POLICY "Partner users: read" ON public.partner_users FOR SELECT TO authenticated
  USING (user_id = (select auth.uid()) OR (select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Partner users: insert coord/admin" ON public.partner_users FOR INSERT TO authenticated
  WITH CHECK ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Partner users: update coord/admin" ON public.partner_users FOR UPDATE TO authenticated
  USING ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')))
  WITH CHECK ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Partner users: delete coord/admin" ON public.partner_users FOR DELETE TO authenticated
  USING ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')));

CREATE POLICY "Outsourcing: read staff or own partner" ON public.client_outsourcing FOR SELECT TO authenticated
  USING ((select public.is_active_staff((select auth.uid())))
      OR (partner_id = (select public.current_partner_id()) AND situacao <> 'encerrada' AND NOT acessos_revogados));
CREATE POLICY "Outsourcing: insert coord/admin" ON public.client_outsourcing FOR INSERT TO authenticated
  WITH CHECK ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')));
CREATE POLICY "Outsourcing: update coord/admin or own partner" ON public.client_outsourcing FOR UPDATE TO authenticated
  USING ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin'))
      OR (partner_id = (select public.current_partner_id()) AND situacao <> 'encerrada' AND NOT acessos_revogados))
  WITH CHECK ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin'))
      OR (partner_id = (select public.current_partner_id()) AND situacao <> 'encerrada' AND NOT acessos_revogados));
CREATE POLICY "Outsourcing: delete coord/admin" ON public.client_outsourcing FOR DELETE TO authenticated
  USING ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()), 'admin')));

CREATE POLICY "Outsourcing events: read" ON public.client_outsourcing_events FOR SELECT TO authenticated
  USING ((select public.is_active_staff((select auth.uid())))
      OR outsourcing_id IN (SELECT o.id FROM public.client_outsourcing o WHERE o.partner_id = (select public.current_partner_id()) AND o.situacao <> 'encerrada' AND NOT o.acessos_revogados));
CREATE POLICY "Outsourcing events: insert" ON public.client_outsourcing_events FOR INSERT TO authenticated
  WITH CHECK (autor = (select auth.uid()) AND (
       (lado = '2M' AND (select public.is_active_staff((select auth.uid()))))
    OR (lado = 'Parceiro' AND outsourcing_id IN (SELECT o.id FROM public.client_outsourcing o WHERE o.partner_id = (select public.current_partner_id()) AND o.situacao <> 'encerrada' AND NOT o.acessos_revogados))));
CREATE POLICY "Outsourcing events: delete admin" ON public.client_outsourcing_events FOR DELETE TO authenticated
  USING ((select public.has_role((select auth.uid()), 'admin')));

-- ===== Escopo do parceiro nas tabelas operacionais (RESTRICTIVE: não muda nada para a equipe interna) =====
CREATE POLICY "Partner scope" ON public.client_notes AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR client_id IN (SELECT public.partner_client_ids()))
  WITH CHECK (NOT (select public.is_partner()) OR client_id IN (SELECT public.partner_client_ids()));
CREATE POLICY "Partner scope" ON public.demand_status_entries AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access(client_id, public.comp_from_text(month, year)))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access(client_id, public.comp_from_text(month, year)));
CREATE POLICY "Partner scope" ON public.closing_attachments AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access(client_id, public.comp_from_text('closing', year)))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access(client_id, public.comp_from_text('closing', year)));
CREATE POLICY "Partner scope" ON public.closing_deliverables AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access(client_id, competencia))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access(client_id, competencia));
CREATE POLICY "Partner scope" ON public.review_submissions AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access(client_id, competencia))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access(client_id, competencia));
CREATE POLICY "Partner scope" ON public.review_apontamentos AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access_submission(submission_id))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access_submission(submission_id));
CREATE POLICY "Partner scope" ON public.pendencies AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access(client_id, competencia))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access(client_id, competencia));
CREATE POLICY "Partner scope" ON public.pendency_items AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id));
CREATE POLICY "Partner scope" ON public.pendency_attachments AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id));
CREATE POLICY "Partner scope" ON public.pendency_communications AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id));
CREATE POLICY "Partner scope" ON public.pendency_item_comments AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id));
CREATE POLICY "Partner scope" ON public.pendency_item_responses AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id))
  WITH CHECK (NOT (select public.is_partner()) OR public.partner_can_access_pendency(pendency_id));

-- Bloqueio total para parceiros
CREATE POLICY "Partner blocked" ON public.clients AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.client_contacts AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.demands AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.demand_deletions AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.plannings AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.gestao_metas AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.backlog_snapshots AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.productivity_snapshots AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.briefing_drafts AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.settings AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.nibo_document_alerts AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.pendency_access_tokens AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.pendency_import_batches AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner blocked" ON public.team_availability AS RESTRICTIVE FOR ALL TO authenticated USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));
CREATE POLICY "Partner only own profile" ON public.profiles AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR user_id = (select auth.uid()))
  WITH CHECK (NOT (select public.is_partner()) OR user_id = (select auth.uid()));

-- Permissões positivas do parceiro (dentro do escopo acima)
CREATE POLICY "Partner reads client notes" ON public.client_notes FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND client_id IN (SELECT public.partner_client_ids()));
CREATE POLICY "Partner inserts client notes" ON public.client_notes FOR INSERT TO authenticated
  WITH CHECK ((select public.is_partner()) AND author_id = (select auth.uid()) AND client_id IN (SELECT public.partner_client_ids()));
CREATE POLICY "Partner reads status entries" ON public.demand_status_entries FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access(client_id, public.comp_from_text(month, year)));
CREATE POLICY "Partner updates status entries" ON public.demand_status_entries FOR UPDATE TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access(client_id, public.comp_from_text(month, year)))
  WITH CHECK ((select public.is_partner()) AND filled_by = (select auth.uid()) AND public.partner_can_access(client_id, public.comp_from_text(month, year)));
CREATE POLICY "Partner reads closing attachments" ON public.closing_attachments FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access(client_id, public.comp_from_text('closing', year)));
CREATE POLICY "Partner reads deliverables" ON public.closing_deliverables FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access(client_id, competencia));
CREATE POLICY "Partner reads submissions" ON public.review_submissions FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access(client_id, competencia));
CREATE POLICY "Partner reads apontamentos" ON public.review_apontamentos FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access_submission(submission_id));
CREATE POLICY "Partner reads pendencies" ON public.pendencies FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access(client_id, competencia));
CREATE POLICY "Partner updates pendencies" ON public.pendencies FOR UPDATE TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access(client_id, competencia))
  WITH CHECK ((select public.is_partner()) AND public.partner_can_access(client_id, competencia));
CREATE POLICY "Partner reads pendency items" ON public.pendency_items FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access_pendency(pendency_id));
CREATE POLICY "Partner updates pendency items" ON public.pendency_items FOR UPDATE TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access_pendency(pendency_id))
  WITH CHECK ((select public.is_partner()) AND public.partner_can_access_pendency(pendency_id));
CREATE POLICY "Partner reads pendency attachments" ON public.pendency_attachments FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access_pendency(pendency_id));
CREATE POLICY "Partner reads pendency comms" ON public.pendency_communications FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access_pendency(pendency_id));
CREATE POLICY "Partner inserts pendency comms" ON public.pendency_communications FOR INSERT TO authenticated
  WITH CHECK ((select public.is_partner()) AND realizado_por = (select auth.uid()) AND public.partner_can_access_pendency(pendency_id));

-- ===== Storage =====
CREATE POLICY "Partner storage scope" ON storage.objects AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner()) OR public.partner_can_access_storage(bucket_id, name))
  WITH CHECK (NOT (select public.is_partner()) OR (bucket_id IN ('closing-deliverables','pendency-attachments') AND public.partner_can_access_storage(bucket_id, name)));
CREATE POLICY "Partner reads linked files" ON storage.objects FOR SELECT TO authenticated
  USING ((select public.is_partner()) AND public.partner_can_access_storage(bucket_id, name));
CREATE POLICY "Partner uploads linked files" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK ((select public.is_partner()) AND owner = (select auth.uid()) AND bucket_id IN ('closing-deliverables','pendency-attachments') AND public.partner_can_access_storage(bucket_id, name));

-- ===== Funções de painel que ignoram RLS: bloquear parceiro =====
CREATE OR REPLACE FUNCTION public.expected_pending_cells(p_unidade text DEFAULT NULL::text, p_tributacao text DEFAULT NULL::text, p_demand_types text[] DEFAULT ARRAY['lancamentos'::text, 'conciliacao_bancaria'::text, 'conciliacao_contabil'::text, 'fechamento'::text])
 RETURNS TABLE(client_id uuid, client_name text, unidade text, tributacao text, year integer, month integer, demand_type text)
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  WITH default_start AS (
    SELECT COALESCE((SELECT (value #>> '{}')::date FROM public.settings WHERE key = 'backlog_default_start'), '2022-01-01'::date) AS d
  ),
  expected AS (
    SELECT c.id AS client_id, c.razao_social AS client_name, c.unidade, c.tributacao,
      EXTRACT(YEAR FROM gs.competencia)::int AS year, EXTRACT(MONTH FROM gs.competencia)::int AS month, dt AS demand_type
    FROM public.clients c
    CROSS JOIN LATERAL (
      SELECT generate_series(
        COALESCE(CASE WHEN c.competencia_inicio ~ '^[0-9]{2}/[0-9]{4}$' THEN to_date(c.competencia_inicio, 'MM/YYYY') ELSE NULL END, (SELECT d FROM default_start))::timestamp,
        LEAST(date_trunc('month', current_date - interval '1 month')::date,
              COALESCE(date_trunc('month', c.data_fim_contrato)::date, date_trunc('month', current_date - interval '1 month')::date))::timestamp,
        interval '1 month') AS competencia
    ) gs
    CROSS JOIN unnest(p_demand_types) AS dt
    WHERE (p_unidade IS NULL OR c.unidade = p_unidade)
      AND (p_tributacao IS NULL OR c.tributacao = p_tributacao)
      AND NOT public.is_partner(auth.uid())
  )
  SELECT e.client_id, e.client_name, e.unidade, e.tributacao, e.year, e.month, e.demand_type
  FROM expected e
  WHERE NOT EXISTS (
    SELECT 1 FROM public.demand_status_entries d
    WHERE d.client_name = e.client_name AND d.demand_type = e.demand_type AND d.status = 'completed'
      AND d.year ~ '^[0-9]{4}$' AND d.month ~ '^[0-9]{1,2}$'
      AND d.year::int = e.year AND d.month::int = e.month
  );
$function$;

CREATE OR REPLACE FUNCTION public.partner_guard()
RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN RETURN NEW; END $$;
DROP FUNCTION public.partner_guard();

DO $$
DECLARE v_src text;
BEGIN
  -- backlog_overview: abortar para parceiros
  SELECT pg_get_functiondef('public.backlog_overview(text,text)'::regprocedure) INTO v_src;
  IF position('is_partner' in v_src) = 0 THEN
    v_src := replace(v_src, E'BEGIN\n  WITH pend AS', E'BEGIN\n  IF public.is_partner(auth.uid()) THEN RAISE EXCEPTION ''not authorized''; END IF;\n  WITH pend AS');
    IF position('is_partner' in v_src) = 0 THEN RAISE EXCEPTION 'could not patch backlog_overview'; END IF;
    EXECUTE v_src;
  END IF;
  SELECT pg_get_functiondef('public.generate_backlog_snapshot(boolean)'::regprocedure) INTO v_src;
  IF position('is_partner' in v_src) = 0 THEN
    v_src := regexp_replace(v_src, E'\\nBEGIN\\n', E'\nBEGIN\n  IF public.is_partner(auth.uid()) THEN RAISE EXCEPTION ''not authorized''; END IF;\n');
    IF position('is_partner' in v_src) = 0 THEN RAISE EXCEPTION 'could not patch generate_backlog_snapshot'; END IF;
    EXECUTE v_src;
  END IF;
END $$;