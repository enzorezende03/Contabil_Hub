CREATE OR REPLACE FUNCTION public.is_coordenacao(_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT NOT public.is_partner(_user_id) AND EXISTS (SELECT 1 FROM public.profiles WHERE user_id = _user_id AND role IN ('coordenacao','diretoria','lider'));
$function$;
CREATE OR REPLACE FUNCTION public.is_team_member(_user_id uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path TO 'public'
AS $function$
  SELECT NOT public.is_partner(_user_id) AND EXISTS (
    SELECT 1 FROM public.profiles WHERE user_id = _user_id AND role IN ('coordenacao','diretoria','lider','analista','assistente','estagiario'));
$function$;