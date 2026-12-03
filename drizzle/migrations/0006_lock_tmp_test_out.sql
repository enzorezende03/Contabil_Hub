REVOKE ALL ON public._tmp_test_out FROM anon, authenticated;
ALTER TABLE public._tmp_test_out ENABLE ROW LEVEL SECURITY;
COMMENT ON TABLE public._tmp_test_out IS 'DEPRECATED: tabela auxiliar de testes, sem uso no app';