import express from 'express';
import crypto from 'crypto';
import fs from 'fs';
import { promisify } from 'util';
import pg from 'pg';
import path from 'path';
import { fileURLToPath } from 'url';

const { Pool } = pg;
const app = express();
const PORT = process.env.PORT || 3000;

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : false,
});

app.set('trust proxy', 1); // o Render fica na frente do servidor
app.use(express.json());

// Evita 304 Not Modified em rotas dinâmicas entre celular e desktop
app.use('/api', (req, res, next) => {
  res.set('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
  res.set('Pragma', 'no-cache');
  res.set('Expires', '0');
  next();
});

// Só a pasta public fica acessível pelo navegador.
app.use(express.static(path.join(__dirname, 'public')));

// Normaliza itens vindos do front para o JSONB de mesas_estado / vendas
function normalizarItens(itens) {
  if (!Array.isArray(itens)) return [];
  return itens
    .map((item) => ({
      produto_id: Number(item.produto_id ?? item.id),
      nome: String(item.nome ?? ''),
      quantidade: Number(item.quantidade ?? item.qtd ?? 0),
      preco: Number(item.preco ?? 0),
    }))
    .filter((item) => Number.isInteger(item.produto_id) && item.produto_id > 0 && item.quantidade > 0);
}

// --- LOGIN ---
const scrypt = promisify(crypto.scrypt);
const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
const campo = (v) => String(v ?? '').trim().slice(0, 100);

async function criarSenha(senha) {
  const sal = crypto.randomBytes(16).toString('hex');
  return `${sal}:${(await scrypt(senha, sal, 64)).toString('hex')}`;
}
async function senhaConfere(senha, guardada) {
  const [sal, hash] = guardada.split(':');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), await scrypt(senha, sal, 64));
}
const lerToken = (req) => /(?:^|;\s*)sessao=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
const opcoesCookie = (req) => ({ httpOnly: true, sameSite: 'strict', secure: req.secure, path: '/' });

async function buscarUsuario(id) {
  const { rows } = await pool.query(
    `SELECT u.id, u.nome, u.papel, u.empresa_id, e.nome AS empresa, e.cores
     FROM controle_mesas.usuarios u JOIN controle_mesas.empresas e ON e.id = u.empresa_id WHERE u.id = $1`, [id]);
  return rows[0];
}
async function abrirSessao(req, res, usuarioId) {
  const token = crypto.randomBytes(32).toString('hex');
  await pool.query(`INSERT INTO controle_mesas.sessoes VALUES ($1, $2, now() + interval '12 hours')`, [sha(token), usuarioId]);
  res.cookie('sessao', token, { ...opcoesCookie(req), maxAge: 12 * 60 * 60 * 1000 });
  res.json(await buscarUsuario(usuarioId));
}

// Freia tentativas repetidas de senha ou de código.
const tentativas = new Map();
function limitar(req, res, next) {
  const agora = Date.now();
  const t = tentativas.get(req.ip);
  if (!t || agora > t.ate) tentativas.set(req.ip, { n: 1, ate: agora + 15 * 60 * 1000 });
  else if (++t.n > 30) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 15 minutos.' });
  next();
}

async function inserirUsuario(db, empresaId, dados, papel) {
  const nome = campo(dados.nome);
  const login = campo(dados.usuario).toLowerCase();
  const senha = String(dados.senha ?? '');
  if (!nome || !login || senha.length < 8) throw Object.assign(new Error('Preencha nome, usuário e senha de 8 ou mais caracteres'), { status: 400 });
  const { rows } = await db.query(
    `INSERT INTO controle_mesas.usuarios (empresa_id, nome, login, senha, papel) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
    [empresaId, nome, login, await criarSenha(senha), papel]);
  return rows[0].id;
}

async function criarMesa(db, empresaId) {
  // Reativa uma mesa removida antes; senão cria a próxima.
  const volta = await db.query(
    `UPDATE controle_mesas.mesas SET ativa = true, status = 'livre'
     WHERE id = (SELECT id FROM controle_mesas.mesas WHERE empresa_id = $1 AND NOT ativa ORDER BY id LIMIT 1)
     RETURNING id`, [empresaId]);
  if (volta.rowCount) return;
  const { rows } = await db.query(
    `SELECT COALESCE(MAX(NULLIF(regexp_replace(numero::text, '\D', '', 'g'), '')::int), 0) + 1 AS n
     FROM controle_mesas.mesas WHERE empresa_id = $1`, [empresaId]);
  const mesa = await db.query(
    `INSERT INTO controle_mesas.mesas (numero, status, empresa_id) VALUES ($1, 'livre', $2) RETURNING id`,
    [String(rows[0].n), empresaId]);
  await db.query(
    `INSERT INTO controle_mesas.mesas_estado (mesa_id, itens, total) VALUES ($1, '[]'::jsonb, 0) ON CONFLICT (mesa_id) DO NOTHING`,
    [mesa.rows[0].id]);
}

async function transacao(acao) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const resultado = await acao(db);
    await db.query('COMMIT');
    return resultado;
  } catch (err) {
    await db.query('ROLLBACK');
    throw err;
  } finally {
    db.release();
  }
}

app.post('/api/empresas', limitar, async (req, res) => {
  const codigo = process.env.CODIGO_CADASTRO;
  if (!codigo || req.body?.codigo !== codigo) return res.status(403).json({ error: 'Código de cadastro inválido' });
  const nome = campo(req.body.empresa);
  if (!nome) return res.status(400).json({ error: 'Informe o nome da empresa' });

  const usuarioId = await transacao(async (db) => {
    await db.query('LOCK TABLE controle_mesas.empresas IN EXCLUSIVE MODE');
    const primeira = (await db.query('SELECT 1 FROM controle_mesas.empresas LIMIT 1')).rowCount === 0;
    const empresaId = (await db.query('INSERT INTO controle_mesas.empresas (nome) VALUES ($1) RETURNING id', [nome])).rows[0].id;
    // A primeira empresa fica com as mesas, produtos e vendas que já existiam.
    if (primeira) {
      for (const tabela of ['mesas', 'produtos', 'vendas']) {
        await db.query(`UPDATE controle_mesas.${tabela} SET empresa_id = $1 WHERE empresa_id IS NULL`, [empresaId]);
      }
    }
    const temMesas = (await db.query('SELECT 1 FROM controle_mesas.mesas WHERE empresa_id = $1 LIMIT 1', [empresaId])).rowCount > 0;
    if (!temMesas) for (let i = 0; i < 10; i++) await criarMesa(db, empresaId);
    return inserirUsuario(db, empresaId, req.body, 'admin');
  });
  await abrirSessao(req, res, usuarioId);
});

app.post('/api/login', limitar, async (req, res) => {
  const { rows } = await pool.query('SELECT id, senha FROM controle_mesas.usuarios WHERE login = $1', [campo(req.body?.usuario).toLowerCase()]);
  if (!rows[0] || !await senhaConfere(String(req.body?.senha ?? ''), rows[0].senha)) {
    return res.status(401).json({ error: 'Usuário ou senha incorretos' });
  }
  await abrirSessao(req, res, rows[0].id);
});

// Daqui para baixo, toda rota da API exige login.
app.use('/api', async (req, res, next) => {
  const token = lerToken(req);
  const { rows } = token
    ? await pool.query('SELECT usuario_id FROM controle_mesas.sessoes WHERE token_hash = $1 AND expira_em > now()', [sha(token)])
    : { rows: [] };
  if (!rows[0]) return res.status(401).json({ error: 'Faça login' });
  req.usuario = await buscarUsuario(rows[0].usuario_id);
  req.empresa = req.usuario.empresa_id;
  next();
});

const soAdmin = (req, res, next) =>
  req.usuario.papel === 'admin' ? next() : res.status(403).json({ error: 'Acesso só para administrador' });

app.get('/api/eu', (req, res) => res.json(req.usuario));

app.post('/api/logout', async (req, res) => {
  await pool.query('DELETE FROM controle_mesas.sessoes WHERE token_hash = $1', [sha(lerToken(req))]);
  res.clearCookie('sessao', opcoesCookie(req)).json({ ok: true });
});

// Cores do restaurante. O fundo precisa deixar o texto legível em cada modo.
app.put('/api/cores', soAdmin, async (req, res) => {
  const cores = {};
  for (const nome of ['principal', 'escuro', 'claro']) {
    const cor = String(req.body?.[nome] ?? '').toLowerCase();
    if (!/^#[0-9a-f]{6}$/.test(cor)) return res.status(400).json({ error: 'Cor inválida' });
    cores[nome] = cor;
  }
  const claridade = (hex) => [0.299, 0.587, 0.114].reduce((s, peso, i) => s + peso * parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16), 0);
  if (claridade(cores.escuro) > 80) return res.status(400).json({ error: 'O fundo do modo escuro precisa ser uma cor escura' });
  if (claridade(cores.claro) < 180) return res.status(400).json({ error: 'O fundo do modo claro precisa ser uma cor clara' });
  await pool.query('UPDATE controle_mesas.empresas SET cores = $1 WHERE id = $2', [JSON.stringify(cores), req.empresa]);
  res.json({ cores });
});

app.get('/api/equipe', soAdmin, async (req, res) => {
  const { rows } = await pool.query('SELECT id, nome, login, papel FROM controle_mesas.usuarios WHERE empresa_id = $1 ORDER BY nome', [req.empresa]);
  res.json(rows);
});
app.post('/api/equipe', soAdmin, async (req, res) => {
  const papel = req.body?.papel === 'admin' ? 'admin' : 'garcom';
  res.status(201).json({ id: await inserirUsuario(pool, req.empresa, req.body, papel) });
});
app.delete('/api/equipe/:id', soAdmin, async (req, res) => {
  const id = Number(req.params.id);
  if (id === req.usuario.id) return res.status(400).json({ error: 'Você não pode excluir o próprio login' });
  await pool.query('DELETE FROM controle_mesas.usuarios WHERE id = $1 AND empresa_id = $2', [id, req.empresa]);
  res.json({ ok: true });
});

// --- MESAS ---
app.get('/api/mesas', async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        m.id,
        m.numero,
        m.status,
        m.criado_em,
        COALESCE(me.itens, '[]'::jsonb) AS itens,
        COALESCE(me.total, 0)::numeric(10,2) AS total,
        me.atualizado_em
      FROM controle_mesas.mesas m
      LEFT JOIN controle_mesas.mesas_estado me ON me.mesa_id = m.id
      WHERE m.empresa_id = $1 AND m.ativa
      ORDER BY m.id ASC
    `, [req.empresa]);
    res.json(rows);
  } catch (err) {
    console.error('GET /api/mesas:', err);
    res.status(500).json({ error: 'Erro ao buscar mesas' });
  }
});

app.post('/api/mesas', soAdmin, async (req, res) => {
  await transacao((db) => criarMesa(db, req.empresa));
  res.status(201).json({ ok: true });
});

app.delete('/api/mesas/:id', soAdmin, async (req, res) => {
  // A mesa só é desativada, para não mexer no histórico de vendas.
  const { rowCount } = await pool.query(
    `UPDATE controle_mesas.mesas SET ativa = false WHERE id = $1 AND empresa_id = $2 AND status = 'livre'`,
    [Number(req.params.id), req.empresa]);
  if (!rowCount) return res.status(409).json({ error: 'Só é possível remover uma mesa livre' });
  res.json({ ok: true });
});

// Atualiza estado/itens/status da mesa (deixa trg_atualiza_total_mesa calcular o total no banco)
app.put('/api/mesas/:id', async (req, res) => {
  const mesaId = Number(req.params.id);
  if (!Number.isInteger(mesaId) || mesaId <= 0) {
    return res.status(400).json({ error: 'ID de mesa inválido' });
  }

  const itens = normalizarItens(req.body?.itens);
  const statusInformado = req.body?.status;
  const status =
    statusInformado === 'livre' || statusInformado === 'ocupada'
      ? statusInformado
      : itens.length > 0
        ? 'ocupada'
        : 'livre';

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const mesaRes = await client.query(
      `UPDATE controle_mesas.mesas
       SET status = $1
       WHERE id = $2 AND empresa_id = $3 AND ativa
       RETURNING id, numero, status, criado_em`,
      [status, mesaId, req.empresa]
    );

    if (mesaRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Mesa não encontrada' });
    }

    const doCardapio = await client.query('SELECT id FROM controle_mesas.produtos WHERE empresa_id = $1', [req.empresa]);
    if (itens.some((i) => !doCardapio.rows.some((p) => p.id === i.produto_id))) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Produto não encontrado' });
    }

    const estadoRes = await client.query(
      `INSERT INTO controle_mesas.mesas_estado AS me (mesa_id, itens, total, atualizado_em, garcom_id)
       VALUES ($1, $2::jsonb, 0, CURRENT_TIMESTAMP, $3)
       ON CONFLICT (mesa_id) DO UPDATE
       SET itens = EXCLUDED.itens,
           garcom_id = CASE WHEN me.itens = '[]'::jsonb THEN EXCLUDED.garcom_id ELSE COALESCE(me.garcom_id, EXCLUDED.garcom_id) END,
           atualizado_em = CURRENT_TIMESTAMP
       RETURNING mesa_id, itens, total, atualizado_em`,
      [mesaId, JSON.stringify(itens), req.usuario.id]
    );

    await client.query('COMMIT');
    res.json({
      ...mesaRes.rows[0],
      itens: estadoRes.rows[0].itens,
      total: Number(estadoRes.rows[0].total),
      atualizado_em: estadoRes.rows[0].atualizado_em,
    });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('PUT /api/mesas/:id:', err);
    res.status(500).json({ error: 'Erro ao atualizar mesa' });
  } finally {
    client.release();
  }
});

// --- PRODUTOS ---
app.get('/api/produtos', async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, nome, categoria, preco::numeric(10,2) AS preco, estoque, criado_em
       FROM controle_mesas.produtos
       WHERE empresa_id = $1
       ORDER BY nome ASC`,
      [req.empresa]
    );
    res.json(rows);
  } catch (err) {
    console.error('GET /api/produtos:', err);
    res.status(500).json({ error: 'Erro ao buscar produtos' });
  }
});

app.post('/api/produtos', soAdmin, async (req, res) => {
  const nome = String(req.body?.nome ?? '').trim();
  const categoria = String(req.body?.categoria ?? 'geral').trim() || 'geral';
  const preco = Number(req.body?.preco);
  const estoque = Number(req.body?.estoque ?? 0);

  if (!nome || Number.isNaN(preco) || preco < 0 || !Number.isInteger(estoque) || estoque < 0) {
    return res.status(400).json({ error: 'Dados de produto inválidos' });
  }

  try {
    const { rows } = await pool.query(
      `INSERT INTO controle_mesas.produtos (nome, categoria, preco, estoque, empresa_id)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, nome, categoria, preco::numeric(10,2) AS preco, estoque, criado_em`,
      [nome, categoria, preco, estoque, req.empresa]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error('POST /api/produtos:', err);
    res.status(500).json({ error: 'Erro ao criar produto' });
  }
});

app.put('/api/produtos/:id', soAdmin, async (req, res) => {
  const nome = campo(req.body?.nome);
  const categoria = campo(req.body?.categoria) || 'Outros';
  const preco = Number(req.body?.preco);
  const estoque = Number(req.body?.estoque);
  if (!nome || !(preco >= 0) || !Number.isInteger(estoque) || estoque < 0) {
    return res.status(400).json({ error: 'Dados de produto inválidos' });
  }
  const { rowCount } = await pool.query(
    'UPDATE controle_mesas.produtos SET nome = $1, categoria = $2, preco = $3, estoque = $4 WHERE id = $5 AND empresa_id = $6',
    [nome, categoria, preco, estoque, Number(req.params.id), req.empresa]);
  if (!rowCount) return res.status(404).json({ error: 'Produto não encontrado' });
  res.json({ ok: true });
});

app.delete('/api/produtos/:id', soAdmin, async (req, res) => {
  const produtoId = Number(req.params.id);
  if (!Number.isInteger(produtoId) || produtoId <= 0) {
    return res.status(400).json({ error: 'ID de produto inválido' });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    const delRes = await client.query(
      `DELETE FROM controle_mesas.produtos WHERE id = $1 AND empresa_id = $2 RETURNING id`,
      [produtoId, req.empresa]
    );

    if (delRes.rowCount === 0) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Produto não encontrado' });
    }

    // Remove o produto de qualquer pedido aberto em mesas_estado
    await client.query(
      `UPDATE controle_mesas.mesas_estado me
       SET itens = COALESCE((
         SELECT jsonb_agg(elem)
         FROM jsonb_array_elements(me.itens) AS elem
         WHERE (elem->>'produto_id')::int IS DISTINCT FROM $1
       ), '[]'::jsonb),
       atualizado_em = CURRENT_TIMESTAMP
       WHERE EXISTS (
         SELECT 1
         FROM jsonb_array_elements(me.itens) AS elem
         WHERE (elem->>'produto_id')::int = $1
       )`,
      [produtoId]
    );

    // Libera mesas que ficaram sem itens após a remoção
    await client.query(
      `UPDATE controle_mesas.mesas m
       SET status = 'livre'
       FROM controle_mesas.mesas_estado me
       WHERE me.mesa_id = m.id
         AND jsonb_array_length(me.itens) = 0
         AND m.status <> 'livre'`
    );

    await client.query('COMMIT');
    res.json({ deleted: true, id: produtoId });
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('DELETE /api/produtos/:id:', err);
    res.status(500).json({ error: 'Erro ao excluir produto' });
  } finally {
    client.release();
  }
});

// --- VENDAS ---
app.get('/api/vendas', soAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, mesa_id, itens, total::numeric(10,2) AS total, acrescimo, garcom_id, garcom_nome, pagamento, criado_em
       FROM controle_mesas.vendas
       WHERE empresa_id = $1
       ORDER BY criado_em DESC, id DESC`,
      [req.empresa]
    );
    res.json(rows);
  } catch (err) {
    console.error('GET /api/vendas:', err);
    res.status(500).json({ error: 'Erro ao buscar vendas' });
  }
});

// Baixa estoque com FOR UPDATE, registra venda e limpa mesa
app.post('/api/vendas', soAdmin, async (req, res) => {
  const mesaId = Number(req.body?.mesa_id);
  const pagamento = ['Pix', 'Dinheiro', 'Crédito', 'Débito'].includes(req.body?.pagamento) ? req.body.pagamento : null;
  if (!Number.isInteger(mesaId) || mesaId <= 0) return res.status(400).json({ error: 'Mesa inválida' });

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Os itens vêm do banco e a mesa fica travada: dois aparelhos não fecham a mesma conta.
    const mesaRes = await client.query(
      `SELECT me.itens, me.garcom_id FROM controle_mesas.mesas m JOIN controle_mesas.mesas_estado me ON me.mesa_id = m.id
       WHERE m.id = $1 AND m.empresa_id = $2 FOR UPDATE`,
      [mesaId, req.empresa]);
    const itensSolicitados = normalizarItens(mesaRes.rows[0]?.itens);
    if (itensSolicitados.length === 0) {
      await client.query('ROLLBACK');
      return res.status(409).json({ error: 'Esta mesa não tem itens (a conta pode já ter sido fechada)' });
    }

    const qtdPorProduto = new Map();
    for (const item of itensSolicitados) {
      qtdPorProduto.set(item.produto_id, (qtdPorProduto.get(item.produto_id) || 0) + item.quantidade);
    }

    const ids = [...qtdPorProduto.keys()];
    const prodRes = await client.query(
      `SELECT id, nome, categoria, preco, estoque
       FROM controle_mesas.produtos
       WHERE id = ANY($1::int[]) AND empresa_id = $2
       ORDER BY id
       FOR UPDATE`,
      [ids, req.empresa]
    );

    if (prodRes.rows.length !== ids.length) {
      await client.query('ROLLBACK');
      return res.status(404).json({ error: 'Um ou mais produtos não existem' });
    }

    const produtosMap = new Map(prodRes.rows.map((p) => [p.id, p]));
    let totalVenda = 0;
    const itensConfirmados = [];

    for (const [produtoId, qtd] of qtdPorProduto.entries()) {
      const prod = produtosMap.get(produtoId);
      if (prod.estoque < qtd) {
        await client.query('ROLLBACK');
        return res.status(409).json({
          error: `Estoque insuficiente para "${prod.nome}" (disponível: ${prod.estoque})`,
        });
      }

      const precoUnit = Number(prod.preco);
      totalVenda += precoUnit * qtd;
      itensConfirmados.push({
        produto_id: prod.id,
        nome: prod.nome,
        categoria: prod.categoria,
        quantidade: qtd,
        preco: precoUnit,
      });

      await client.query(
        `UPDATE controle_mesas.produtos
         SET estoque = estoque - $1
         WHERE id = $2`,
        [qtd, prod.id]
      );
    }

    const totalArredondado = Number(totalVenda.toFixed(2));

    // Conta em centavos para os 10% não sofrerem erro de arredondamento.
    const acrescimo = req.body?.acrescimo === true ? Math.round(Math.round(totalArredondado * 100) / 10) / 100 : 0;
    const totalComAcrescimo = Number((totalArredondado + acrescimo).toFixed(2));

    // A venda é de quem abriu a mesa; se não der para saber, de quem fechou a conta.
    const garcom = (await client.query(
      `SELECT id, nome FROM controle_mesas.usuarios WHERE empresa_id = $1 AND id IN ($2, $3)
       ORDER BY (id = $2) DESC NULLS LAST LIMIT 1`,
      [req.empresa, mesaRes.rows[0].garcom_id, req.usuario.id])).rows[0];

    const vendaRes = await client.query(
      `INSERT INTO controle_mesas.vendas (mesa_id, itens, total, empresa_id, pagamento, acrescimo, garcom_id, garcom_nome)
       VALUES ($1, $2::jsonb, $3, $4, $5, $6, $7, $8)
       RETURNING id, mesa_id, itens, total::numeric(10,2) AS total, acrescimo, garcom_nome, criado_em`,
      [mesaId, JSON.stringify(itensConfirmados), totalComAcrescimo, req.empresa, pagamento, acrescimo, garcom.id, garcom.nome]
    );

    if (mesaId && Number.isInteger(mesaId) && mesaId > 0) {
      await client.query(
        `INSERT INTO controle_mesas.mesas_estado (mesa_id, itens, total, atualizado_em)
         VALUES ($1, '[]'::jsonb, 0, CURRENT_TIMESTAMP)
         ON CONFLICT (mesa_id) DO UPDATE
         SET itens = '[]'::jsonb, atualizado_em = CURRENT_TIMESTAMP`,
        [mesaId]
      );
      await client.query(
        `UPDATE controle_mesas.mesas SET status = 'livre' WHERE id = $1`,
        [mesaId]
      );
    }

    await client.query('COMMIT');
    res.status(201).json(vendaRes.rows[0]);
  } catch (err) {
    await client.query('ROLLBACK');
    console.error('POST /api/vendas:', err);
    res.status(500).json({ error: 'Erro ao registrar venda' });
  } finally {
    client.release();
  }
});

// --- RELATÓRIO DE BEBIDAS ---
app.get('/api/relatorios/bebidas', soAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      WITH itens_vendidos AS (
        SELECT
          v.id AS venda_id,
          (elem->>'produto_id')::int AS produto_id,
          COALESCE((elem->>'quantidade')::int, 0) AS quantidade,
          COALESCE((elem->>'preco')::numeric, 0) AS preco
        FROM controle_mesas.vendas v
        CROSS JOIN LATERAL jsonb_array_elements(v.itens) AS elem
      )
      SELECT
        p.id,
        p.nome,
        p.categoria,
        COALESCE(SUM(iv.quantidade), 0)::int AS total_unidades,
        COALESCE(SUM(iv.quantidade * iv.preco), 0)::numeric(10,2) AS faturamento
      FROM controle_mesas.produtos p
      LEFT JOIN itens_vendidos iv ON iv.produto_id = p.id
      WHERE p.empresa_id = $1 AND LOWER(p.categoria) IN ('bebida', 'bebidas')
      GROUP BY p.id, p.nome, p.categoria
      ORDER BY total_unidades DESC, p.nome ASC
    `, [req.empresa]);
    res.json(rows);
  } catch (err) {
    console.error('GET /api/relatorios/bebidas:', err);
    res.status(500).json({ error: 'Erro ao gerar relatório de bebidas' });
  }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Rota não encontrada' }));

app.use((req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((err, req, res, next) => {
  if (err.code === '23505') return res.status(409).json({ error: 'Esse usuário ou número já existe' });
  if (!err.status) console.error(req.method, req.path, err);
  res.status(err.status || 500).json({ error: err.status ? err.message : 'Erro no servidor' });
});

await pool.query(fs.readFileSync(path.join(__dirname, 'banco', 'migracao.sql'), 'utf8'));
app.listen(PORT, () => {
  console.log(`Servidor rodando na porta ${PORT}`);
});
