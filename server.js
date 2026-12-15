const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const zlib = require('zlib');
const app = express();
const PORT = process.env.PORT || 3000;
const PRODUCAO = process.env.NODE_ENV === 'production';
const OWNER_USERNAME = process.env.OWNER_USERNAME;
const OWNER_PASSWORD = process.env.OWNER_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;
if (!OWNER_USERNAME || !OWNER_PASSWORD || !SESSION_SECRET || SESSION_SECRET.length < 32) {
  console.error('Configure OWNER_USERNAME, OWNER_PASSWORD e SESSION_SECRET no Render.');
  process.exit(1);
}
if (OWNER_PASSWORD.length < 10) {
  console.warn('Aviso: OWNER_PASSWORD curta. Use uma senha longa e exclusiva do painel.');
}

// Dados que o dono altera pelo painel. Ficam fora da parte pública do site.
// Atenção: no plano gratuito do Render o disco é temporário; links salvos
// pelo painel podem sumir num novo deploy — nesse caso voltam os links
// oficiais gravados em novidades.json (padrão durável, site-links-fixos).
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const LINKS_FILE = path.join(DATA_DIR, 'links.json');
const NOVIDADES_FILE = path.join(__dirname, 'novidades.json');
const LINK_KEYS = ['apk', 'web', 'instagram', 'discord'];

app.disable('x-powered-by');
app.set('trust proxy', 1);

// Cabeçalhos de segurança em todas as respostas.
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self' data: blob: https:",
      "connect-src 'self'",
      "font-src 'self'",
      "media-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "frame-ancestors 'none'",
      "form-action 'self'",
      "worker-src 'none'",
      PRODUCAO ? 'upgrade-insecure-requests' : ''
    ].filter(Boolean).join('; '),
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
    'Cross-Origin-Opener-Policy': 'same-origin'
  });
  if (PRODUCAO) res.set('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  next();
});
app.use(express.json({ limit: '10kb' }));

const attempts = new Map();
const sessoesRevogadas = new Map(); // hash do token -> validade (logout de verdade)
function cookies(header = '') {
  const out = {};
  for (const parte of String(header).split(';')) {
    const i = parte.indexOf('=');
    if (i < 1) continue;
    const nome = parte.slice(0, i).trim();
    try { out[nome] = decodeURIComponent(parte.slice(i + 1).trim()); }
    catch { out[nome] = ''; } // cookie malformado não derruba o servidor
  }
  return out;
}
function equal(a, b) {
  const x = crypto.createHash('sha256').update(String(a)).digest();
  const y = crypto.createHash('sha256').update(String(b)).digest();
  return crypto.timingSafeEqual(x, y);
}
function token() {
  const body = Buffer.from(JSON.stringify({
    sub: OWNER_USERNAME,
    jti: crypto.randomBytes(16).toString('base64url'),
    exp: Date.now() + 8 * 60 * 60 * 1000
  })).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(body).digest('base64url');
  return body + '.' + sig;
}
function valid(value) {
  if (!value || typeof value !== 'string' || value.length > 500) return false;
  const p = value.split('.');
  if (p.length !== 2) return false;
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(p[0]).digest('base64url');
  if (!equal(p[1], sig)) return false;
  const hash = crypto.createHash('sha256').update(value).digest('hex');
  if (sessoesRevogadas.has(hash)) return false;
  try {
    const d = JSON.parse(Buffer.from(p[0], 'base64url').toString());
    return d.sub === OWNER_USERNAME && typeof d.exp === 'number' && d.exp > Date.now();
  } catch { return false; }
}
function limparMapas() {
  const agora = Date.now();
  for (const [k, v] of attempts) if (agora - v.start > 10 * 60 * 1000 && v.blocked <= agora) attempts.delete(k);
  for (const [k, exp] of sessoesRevogadas) if (exp <= agora) sessoesRevogadas.delete(k);
  while (attempts.size > 5000) attempts.delete(attempts.keys().next().value);
}

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.post('/api/owner/login', (req, res) => {
  limparMapas();
  const ip = req.ip || 'unknown', now = Date.now();
  let a = attempts.get(ip) || { count: 0, start: now, blocked: 0 };
  if (now - a.start > 10 * 60 * 1000) a = { count: 0, start: now, blocked: 0 };
  if (a.blocked > now) return res.status(429).json({ error: 'Muitas tentativas. Aguarde 10 minutos.' });
  const corpo = req.body || {};
  const username = typeof corpo.username === 'string' ? corpo.username.slice(0, 100) : '';
  const password = typeof corpo.password === 'string' ? corpo.password.slice(0, 500) : '';
  if (!equal(username, OWNER_USERNAME) || !equal(password, OWNER_PASSWORD)) {
    a.count++;
    if (a.count >= 8) a.blocked = now + 10 * 60 * 1000;
    attempts.set(ip, a);
    // Pequena espera dificulta testar senha em massa.
    return setTimeout(() => res.status(401).json({ error: 'Usuário ou senha incorretos.' }), 300);
  }
  attempts.delete(ip);
  res.cookie('owner_session', token(), {
    httpOnly: true, secure: PRODUCAO, sameSite: 'strict', path: '/', maxAge: 8 * 60 * 60 * 1000
  });
  res.set('Cache-Control', 'no-store');
  res.json({ authenticated: true });
});
app.get('/api/owner/me', (req, res) => {
  res.set('Cache-Control', 'no-store');
  res.json({ authenticated: valid(cookies(req.headers.cookie).owner_session) });
});
app.post('/api/owner/logout', (req, res) => {
  const atual = cookies(req.headers.cookie).owner_session;
  if (atual) {
    sessoesRevogadas.set(
      crypto.createHash('sha256').update(atual).digest('hex'),
      Date.now() + 8 * 60 * 60 * 1000
    );
  }
  res.clearCookie('owner_session', { httpOnly: true, secure: PRODUCAO, sameSite: 'strict', path: '/' });
  res.set('Cache-Control', 'no-store');
  res.json({ ok: true });
});

function exigeDono(req, res, next) {
  if (!valid(cookies(req.headers.cookie).owner_session)) {
    return res.status(401).json({ error: 'Entre no painel do dono.' });
  }
  next();
}
function lerJson(arquivo) {
  try { return JSON.parse(fs.readFileSync(arquivo, 'utf8')); }
  catch (e) {
    if (e.code !== 'ENOENT') console.error(path.basename(arquivo) + ' inválido:', e.message);
    return null;
  }
}
function limpaUrl(v) {
  if (typeof v !== 'string') return '';
  const t = v.trim();
  if (!t) return '';
  if (t.length > 300) return null;
  try {
    const u = new URL(t);
    // Só https e sem usuário/senha embutidos no endereço.
    if (u.protocol !== 'https:' || u.username || u.password) return null;
    return u.href;
  } catch { return null; }
}
function escolherLinks(obj) {
  const out = {};
  LINK_KEYS.forEach(k => { out[k] = limpaUrl(obj && obj[k]) || ''; });
  return out;
}
// Links salvos pelo painel têm prioridade total (inclusive apagar um link:
// campo vazio salvo pelo painel continua vazio). Sem nada salvo pelo painel
// (ex.: deploy novo no Render grátis), valem os oficiais do novidades.json.
function linksAtuais() {
  const salvos = lerJson(LINKS_FILE);
  if (salvos) return escolherLinks(salvos);
  const n = lerJson(NOVIDADES_FILE);
  return escolherLinks(n && n.links);
}
function texto(v, max) { return typeof v === 'string' ? v.slice(0, max) : ''; }
function limparNovidade(i) {
  if (!i || typeof i.id !== 'string' || !i.id) return null;
  const imagem = texto(i.imagem, 300);
  return {
    id: i.id.slice(0, 100),
    data: texto(i.data, 20),
    titulo: texto(i.titulo, 200),
    texto: texto(i.texto, 2000),
    // Imagem só https ou caminho do próprio site; nunca javascript:/data:
    imagem: imagem.startsWith('/') && !imagem.startsWith('//') ? imagem : (limpaUrl(imagem) || '')
  };
}

// Público: novidades e links (só os campos públicos, nada a mais vaza).
app.get('/api/novidades', (req, res) => {
  const dados = lerJson(NOVIDADES_FILE) || {};
  const itens = (Array.isArray(dados.itens) ? dados.itens : [])
    .map(limparNovidade).filter(Boolean).slice(0, 200);
  res.set('Cache-Control', 'no-store');
  res.json({ links: linksAtuais(), itens });
});

// Só o dono: salvar links.
app.post('/api/owner/links', exigeDono, (req, res) => {
  const corpo = req.body || {};
  const novos = {};
  for (const k of LINK_KEYS) {
    const u = limpaUrl(corpo[k]);
    if (u === null) {
      return res.status(400).json({ error: 'Link inválido no campo ' + k + '. Use um endereço que comece com https://' });
    }
    novos[k] = u;
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = LINKS_FILE + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(novos, null, 2));
    fs.renameSync(tmp, LINKS_FILE);
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, links: novos });
  } catch (e) {
    console.error('Erro ao salvar links:', e.message);
    res.status(500).json({ error: 'Não foi possível salvar. Tente de novo.' });
  }
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Não encontrado.' }));

// Só estes arquivos são públicos. Todo o resto (server.js, dados, configs)
// simplesmente não é servido — lista de permitidos, não de bloqueados.
const PUBLICOS = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8']
};
const cacheArquivos = new Map();
function servirPublico(req, res, arquivo, tipo) {
  const caminho = path.join(__dirname, arquivo);
  let stat;
  try { stat = fs.statSync(caminho); } catch { return res.status(404).end(); }
  const etag = '"' + stat.size + '-' + Math.floor(stat.mtimeMs) + '"';
  res.set({ 'Content-Type': tipo, 'Cache-Control': 'no-cache', ETag: etag, Vary: 'Accept-Encoding' });
  if (req.headers['if-none-match'] === etag) return res.status(304).end();
  let entrada = cacheArquivos.get(arquivo);
  if (!entrada || entrada.mtimeMs !== stat.mtimeMs) {
    const conteudo = fs.readFileSync(caminho);
    entrada = { mtimeMs: stat.mtimeMs, conteudo, gzip: zlib.gzipSync(conteudo, { level: 9 }) };
    cacheArquivos.set(arquivo, entrada);
  }
  if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
    res.set('Content-Encoding', 'gzip');
    return res.send(entrada.gzip);
  }
  res.send(entrada.conteudo);
}
app.get('*', (req, res) => {
  const alvo = PUBLICOS[req.path];
  if (alvo) return servirPublico(req, res, alvo[0], alvo[1]);
  // Endereço de página (sem extensão) abre o site; arquivo pedido e
  // inexistente ou interno responde 404 de verdade.
  const ultimo = req.path.split('/').pop() || '';
  if (!ultimo.includes('.')) return servirPublico(req, res, 'index.html', PUBLICOS['/'][1]);
  res.status(404).type('text').send('Página não encontrada.');
});

// Erros sem vazar detalhe interno (nada de pilha de erro para o visitante).
app.use((err, req, res, next) => {
  if (err && err.type === 'entity.too.large') return res.status(413).json({ error: 'Dados grandes demais.' });
  if (err instanceof SyntaxError) return res.status(400).json({ error: 'Dados inválidos.' });
  console.error('Erro:', err && err.message);
  res.status(500).json({ error: 'Algo deu errado. Tente de novo.' });
});

app.listen(PORT, () => console.log('Universo Chat 3D (site) ativo na porta ' + PORT));
