-- Roda ao iniciar o servidor. Só acrescenta; não apaga dados.
CREATE TABLE IF NOT EXISTS public.empresas (
  id serial PRIMARY KEY,
  nome text NOT NULL
);
CREATE TABLE IF NOT EXISTS public.usuarios (
  id serial PRIMARY KEY,
  empresa_id int NOT NULL REFERENCES public.empresas(id),
  nome text NOT NULL,
  login text NOT NULL UNIQUE,
  senha text NOT NULL,
  papel text NOT NULL CHECK (papel IN ('admin', 'garcom'))
);
CREATE TABLE IF NOT EXISTS public.sessoes (
  token_hash text PRIMARY KEY,
  usuario_id int NOT NULL REFERENCES public.usuarios(id) ON DELETE CASCADE,
  expira_em timestamptz NOT NULL
);

ALTER TABLE public.mesas ADD COLUMN IF NOT EXISTS empresa_id int REFERENCES public.empresas(id);
ALTER TABLE public.mesas ADD COLUMN IF NOT EXISTS ativa boolean NOT NULL DEFAULT true;
ALTER TABLE public.produtos ADD COLUMN IF NOT EXISTS empresa_id int REFERENCES public.empresas(id);
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS empresa_id int REFERENCES public.empresas(id);
ALTER TABLE public.vendas ADD COLUMN IF NOT EXISTS pagamento text;

-- O número da mesa passa a ser único por empresa, e não no banco inteiro.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT i.indexrelid::regclass AS indice, c.conname
    FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    LEFT JOIN pg_constraint c ON c.conindid = i.indexrelid AND c.contype = 'u'
    WHERE i.indrelid = 'public.mesas'::regclass AND i.indisunique AND NOT i.indisprimary
      AND i.indnatts = 1 AND a.attname = 'numero'
  LOOP
    IF r.conname IS NOT NULL THEN
      EXECUTE format('ALTER TABLE public.mesas DROP CONSTRAINT %I', r.conname);
    ELSE
      EXECUTE format('DROP INDEX %s', r.indice);
    END IF;
  END LOOP;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS mesas_empresa_numero ON public.mesas (empresa_id, numero);
