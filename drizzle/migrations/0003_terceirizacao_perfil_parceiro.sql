ALTER TABLE public.profiles DROP CONSTRAINT profiles_role_check;
ALTER TABLE public.profiles ADD CONSTRAINT profiles_role_check CHECK (role = ANY (ARRAY['estagiario'::text, 'assistente'::text, 'analista'::text, 'coordenacao'::text, 'parceiro'::text]));

CREATE OR REPLACE FUNCTION public.is_team_member(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT NOT public.is_partner(_user_id) AND EXISTS (
    SELECT 1 FROM public.profiles WHERE user_id = _user_id AND role IN ('coordenacao','analista','assistente','estagiario'));
$$;

CREATE OR REPLACE FUNCTION public.is_coordenacao(_user_id uuid)
RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public' AS $$
  SELECT NOT public.is_partner(_user_id) AND EXISTS (SELECT 1 FROM public.profiles WHERE user_id = _user_id AND role = 'coordenacao');
$$;