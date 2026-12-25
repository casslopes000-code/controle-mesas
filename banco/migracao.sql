-- Roda ao iniciar o servidor. Só acrescenta; não apaga dados.
CREATE SCHEMA IF NOT EXISTS controle_mesas;
-- Tabelas base, para o app subir em um banco vazio. Tabelas que já existem não são alteradas.
CREATE TABLE IF NOT EXISTS controle_mesas.mesas (
  id serial PRIMARY KEY,
  numero text NOT NULL,
  status text NOT NULL DEFAULT 'livre' CHECK (status IN ('livre', 'ocupada')),
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS controle_mesas.produtos (
  id serial PRIMARY KEY,
  nome text NOT NULL,
  categoria text NOT NULL DEFAULT 'geral',
  preco numeric(10,2) NOT NULL CHECK (preco >= 0),
  estoque int NOT NULL DEFAULT 0 CHECK (estoque >= 0),
  criado_em timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS controle_mesas.vendas (
  id serial PRIMARY KEY,
  mesa_id int REFERENCES controle_mesas.mesas(id),
  itens jsonb NOT NULL,
  total numeric(10,2) NOT NULL,
  criado_em timestamptz NOT NULL DEFAULT now()
);
-- O total da mesa é calculado pelo banco. Só é criado junto com a tabela nova.
DO $$
BEGIN
  IF to_regclass('controle_mesas.mesas_estado') IS NULL THEN
    CREATE TABLE controle_mesas.mesas_estado (
      mesa_id int PRIMARY KEY REFERENCES controle_mesas.mesas(id) ON DELETE CASCADE,
      itens jsonb NOT NULL DEFAULT '[]'::jsonb,
      total numeric(10,2) NOT NULL DEFAULT 0,
      atualizado_em timestamptz NOT NULL DEFAULT now()
    );
    CREATE FUNCTION controle_mesas.atualiza_total_mesa() RETURNS trigger LANGUAGE plpgsql AS $f$
    BEGIN
      SELECT COALESCE(SUM((i->>'quantidade')::numeric * (i->>'preco')::numeric), 0)
      INTO NEW.total FROM jsonb_array_elements(NEW.itens) AS i;
      RETURN NEW;
    END $f$;
    CREATE TRIGGER trg_atualiza_total_mesa BEFORE INSERT OR UPDATE ON controle_mesas.mesas_estado
      FOR EACH ROW EXECUTE FUNCTION controle_mesas.atualiza_total_mesa();
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS controle_mesas.empresas (
  id serial PRIMARY KEY,
  nome text NOT NULL
);
ALTER TABLE controle_mesas.empresas ADD COLUMN IF NOT EXISTS cores jsonb;
CREATE TABLE IF NOT EXISTS controle_mesas.usuarios (
  id serial PRIMARY KEY,
  empresa_id int NOT NULL REFERENCES controle_mesas.empresas(id),
  nome text NOT NULL,
  login text NOT NULL UNIQUE,
  senha text NOT NULL,
  papel text NOT NULL CHECK (papel IN ('admin', 'garcom'))
);
CREATE TABLE IF NOT EXISTS controle_mesas.sessoes (
  token_hash text PRIMARY KEY,
  usuario_id int NOT NULL REFERENCES controle_mesas.usuarios(id) ON DELETE CASCADE,
  expira_em timestamptz NOT NULL
);

ALTER TABLE controle_mesas.mesas ADD COLUMN IF NOT EXISTS empresa_id int REFERENCES controle_mesas.empresas(id);
ALTER TABLE controle_mesas.mesas ADD COLUMN IF NOT EXISTS ativa boolean NOT NULL DEFAULT true;
ALTER TABLE controle_mesas.produtos ADD COLUMN IF NOT EXISTS empresa_id int REFERENCES controle_mesas.empresas(id);
ALTER TABLE controle_mesas.vendas ADD COLUMN IF NOT EXISTS empresa_id int REFERENCES controle_mesas.empresas(id);
ALTER TABLE controle_mesas.vendas ADD COLUMN IF NOT EXISTS pagamento text;
-- Garçom que abriu a mesa. O nome fica gravado na venda para o relatório não mudar se o login for excluído.
ALTER TABLE controle_mesas.mesas_estado ADD COLUMN IF NOT EXISTS garcom_id int;
ALTER TABLE controle_mesas.vendas ADD COLUMN IF NOT EXISTS garcom_id int;
ALTER TABLE controle_mesas.vendas ADD COLUMN IF NOT EXISTS garcom_nome text;
ALTER TABLE controle_mesas.vendas ADD COLUMN IF NOT EXISTS acrescimo numeric(10,2) NOT NULL DEFAULT 0;

-- O número da mesa passa a ser único por empresa, e não no banco inteiro.
DO $$
DECLARE r record;
BEGIN
  FOR r IN
    SELECT i.indexrelid::regclass AS indice, c.conname
    FROM pg_index i
    JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
    LEFT JOIN pg_constraint c ON c.conindid = i.indexrelid AND c.contype = 'u'
    WHERE i.indrelid = 'controle_mesas.mesas'::regclass AND i.indisunique AND NOT i.indisprimary
      AND i.indnatts = 1 AND a.attname = 'numero'
  LOOP
    IF r.conname IS NOT NULL THEN
      EXECUTE format('ALTER TABLE controle_mesas.mesas DROP CONSTRAINT %I', r.conname);
    ELSE
      EXECUTE format('DROP INDEX %s', r.indice);
    END IF;
  END LOOP;
END $$;
CREATE UNIQUE INDEX IF NOT EXISTS mesas_empresa_numero ON controle_mesas.mesas (empresa_id, numero);
