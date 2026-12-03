CREATE TABLE public.client_link_warnings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tabela text NOT NULL,
  registro_id uuid NOT NULL,
  client_name text NOT NULL,
  client_id_escolhido uuid,
  candidatos integer NOT NULL,
  motivo text NOT NULL,
  revisado boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, UPDATE ON public.client_link_warnings TO authenticated;
GRANT ALL ON public.client_link_warnings TO service_role;
ALTER TABLE public.client_link_warnings ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Staff read link warnings" ON public.client_link_warnings FOR SELECT TO authenticated
  USING ((select public.is_active_staff((select auth.uid()))));
CREATE POLICY "Coord update link warnings" ON public.client_link_warnings FOR UPDATE TO authenticated
  USING ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()),'admin')))
  WITH CHECK ((select public.is_coordenacao((select auth.uid()))) OR (select public.has_role((select auth.uid()),'admin')));
CREATE POLICY "Partner blocked" ON public.client_link_warnings AS RESTRICTIVE FOR ALL TO authenticated
  USING (NOT (select public.is_partner())) WITH CHECK (NOT (select public.is_partner()));

CREATE OR REPLACE FUNCTION public.fill_client_id_from_name()
 RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'public'
AS $function$
DECLARE v_n int; v_matriz uuid; v_nm int;
BEGIN
  IF NEW.client_id IS NULL OR (TG_OP = 'UPDATE' AND NEW.client_name IS DISTINCT FROM OLD.client_name) THEN
    SELECT count(*) INTO v_n FROM public.clients WHERE razao_social = NEW.client_name;
    IF v_n <= 1 THEN
      NEW.client_id := public.client_id_by_name(NEW.client_name);
    ELSE
      SELECT count(*), min(id::text)::uuid INTO v_nm, v_matriz FROM public.clients
       WHERE razao_social = NEW.client_name AND substr(regexp_replace(cnpj,'\D','','g'),9,4) = '0001';
      NEW.client_id := CASE WHEN v_nm = 1 THEN v_matriz END;
      INSERT INTO public.client_link_warnings (tabela, registro_id, client_name, client_id_escolhido, candidatos, motivo)
      VALUES (TG_TABLE_NAME, NEW.id, NEW.client_name, NEW.client_id, v_n,
        CASE WHEN v_nm = 1 THEN 'Razão social em mais de um cadastro; ligado à matriz (0001)'
             ELSE 'Razão social em mais de um cadastro sem matriz única; ficou sem vínculo' END);
    END IF;
  END IF;
  RETURN NEW;
END $function$;