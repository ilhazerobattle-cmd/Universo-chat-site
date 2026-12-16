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

// Salvamento durável das novidades (site-postar-fotos): foto e item são
// gravados no próprio repositório do dono no GitHub, porque o disco do
// Render grátis é temporário. O token vem SÓ da variável de ambiente
// GITHUB_TOKEN no Render — nunca do código, do chat ou do navegador.
const GITHUB_TOKEN = process.env.GITHUB_TOKEN || '';
const GITHUB_REPO = /^[\w.-]+\/[\w.-]+$/.test(process.env.GITHUB_REPO || '')
  ? process.env.GITHUB_REPO : 'ilhazerobattle-cmd/Universo-chat-site';
const GITHUB_BRANCH = /^[\w./-]+$/.test(process.env.GITHUB_BRANCH || '')
  ? process.env.GITHUB_BRANCH : 'main';
// Só para testes locais com GitHub falso; em produção fica o endereço oficial.
const GITHUB_API = (process.env.GITHUB_API_URL || 'https://api.github.com').replace(/\/+$/, '');
const FOTO_MAX_BYTES = 900 * 1024;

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
const jsonPequeno = express.json({ limit: '10kb' });
const jsonFoto = express.json({ limit: '2mb' });
app.use((req, res, next) => (req.path === '/api/owner/novidade' ? next() : jsonPequeno(req, res, next)));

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
  const autenticado = valid(cookies(req.headers.cookie).owner_session);
  res.json({ authenticated: autenticado, salvamentoLigado: autenticado ? !!GITHUB_TOKEN : false });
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
function linksAtuais(dadosRepo) {
  const salvos = lerJson(LINKS_FILE);
  if (salvos) return escolherLinks(salvos);
  if (dadosRepo && dadosRepo.links) return escolherLinks(dadosRepo.links);
  const n = lerJson(NOVIDADES_FILE);
  return escolherLinks(n && n.links);
}

// ---- GitHub: ler/gravar novidades.json e fotos no repositório do dono ----
let cacheRepo = { em: 0, dados: null, sha: null };
async function githubFetch(caminho, opcoes = {}) {
  const controle = new AbortController();
  const relogio = setTimeout(() => controle.abort(), 20000);
  try {
    return await fetch(GITHUB_API + caminho, {
      ...opcoes,
      signal: controle.signal,
      headers: {
        'Accept': 'application/vnd.github+json',
        'X-GitHub-Api-Version': '2022-11-28',
        'User-Agent': 'universo-chat-site',
        ...(GITHUB_TOKEN ? { 'Authorization': 'Bearer ' + GITHUB_TOKEN } : {}),
        ...(opcoes.body ? { 'Content-Type': 'application/json' } : {})
      }
    });
  } finally { clearTimeout(relogio); }
}
function caminhoConteudo(arquivo) {
  return '/repos/' + GITHUB_REPO + '/contents/' + arquivo.split('/').map(encodeURIComponent).join('/');
}
// Lê o novidades.json do repositório (onde os posts novos entram sem deploy).
// Se o GitHub falhar, usa o arquivo local do deploy — links oficiais e
// novidades antigas nunca somem da página por causa disso.
async function dadosDoRepo(forcar = false) {
  if (!forcar && cacheRepo.dados && Date.now() - cacheRepo.em < 20000) return cacheRepo;
  try {
    const r = await githubFetch(caminhoConteudo('novidades.json') + '?ref=' + encodeURIComponent(GITHUB_BRANCH));
    if (!r.ok) throw new Error('GitHub respondeu ' + r.status);
    const j = await r.json();
    const dados = JSON.parse(Buffer.from(String(j.content || '').replace(/\n/g, ''), 'base64').toString('utf8'));
    if (!dados || typeof dados !== 'object') throw new Error('novidades.json inválido');
    cacheRepo = { em: Date.now(), dados, sha: j.sha || null };
    return cacheRepo;
  } catch (e) {
    console.error('Não consegui ler novidades do GitHub:', e.message);
    if (cacheRepo.dados) return cacheRepo;
    return { em: 0, dados: lerJson(NOVIDADES_FILE) || {}, sha: null };
  }
}
async function gravarArquivoRepo(arquivo, conteudoBuffer, mensagem, shaAtual) {
  const corpo = { message: mensagem, content: conteudoBuffer.toString('base64'), branch: GITHUB_BRANCH };
  if (shaAtual) corpo.sha = shaAtual;
  const r = await githubFetch(caminhoConteudo(arquivo), { method: 'PUT', body: JSON.stringify(corpo) });
  if (!r.ok) throw new Error('GitHub respondeu ' + r.status + ' ao gravar ' + arquivo);
  return r.json();
}
async function apagarArquivoRepo(arquivo, mensagem) {
  const r = await githubFetch(caminhoConteudo(arquivo) + '?ref=' + encodeURIComponent(GITHUB_BRANCH));
  if (r.status === 404) return;
  if (!r.ok) throw new Error('GitHub respondeu ' + r.status + ' ao ler ' + arquivo);
  const j = await r.json();
  const d = await githubFetch(caminhoConteudo(arquivo), {
    method: 'DELETE',
    body: JSON.stringify({ message: mensagem, sha: j.sha, branch: GITHUB_BRANCH })
  });
  if (!d.ok && d.status !== 404) throw new Error('GitHub respondeu ' + d.status + ' ao apagar ' + arquivo);
}
// Grava o novidades.json novo preservando links e os outros posts.
// Se outra gravação entrar no meio (conflito), relê e tenta de novo uma vez.
async function atualizarNovidadesRepo(transformar, mensagem) {
  for (let tentativa = 0; tentativa < 2; tentativa++) {
    const atual = await dadosDoRepo(true);
    const dados = {
      links: (atual.dados && atual.dados.links) || (lerJson(NOVIDADES_FILE) || {}).links || {},
      itens: Array.isArray(atual.dados && atual.dados.itens) ? atual.dados.itens.slice() : []
    };
    const resultado = transformar(dados);
    try {
      await gravarArquivoRepo('novidades.json',
        Buffer.from(JSON.stringify(dados, null, 2) + '\n', 'utf8'), mensagem, atual.sha);
      cacheRepo = { em: Date.now(), dados, sha: null };
      return resultado;
    } catch (e) {
      if (tentativa === 0 && /respondeu (409|422)/.test(e.message)) continue;
      throw e;
    }
  }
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
// As novidades vêm do repositório, então post novo aparece pra todo mundo
// sem precisar de deploy; o arquivo local é só reserva se o GitHub falhar.
app.get('/api/novidades', async (req, res) => {
  const { dados } = await dadosDoRepo();
  const itens = (Array.isArray(dados.itens) ? dados.itens : [])
    .map(limparNovidade).filter(Boolean).slice(0, 200);
  res.set('Cache-Control', 'no-store');
  res.json({ links: linksAtuais(dados), itens });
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

// Limite simples de publicar/apagar, por endereço, pra não virar spam.
const acoesDono = new Map();
function limiteAcoes(req, res, next) {
  const ip = req.ip || 'unknown', agora = Date.now();
  const lista = (acoesDono.get(ip) || []).filter(t => agora - t < 10 * 60 * 1000);
  if (lista.length >= 30) return res.status(429).json({ error: 'Muitas ações seguidas. Aguarde alguns minutos.' });
  lista.push(agora);
  acoesDono.set(ip, lista);
  if (acoesDono.size > 5000) acoesDono.delete(acoesDono.keys().next().value);
  next();
}
const AVISO_SEM_TOKEN = 'Falta ligar o salvamento das fotos no Render (variável GITHUB_TOKEN). Sem isso a foto sumiria quando o site reiniciar, então nada foi publicado.';

// Só o dono: publicar novidade com foto (foto opcional se tiver texto).
app.post('/api/owner/novidade', exigeDono, limiteAcoes, jsonFoto, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!GITHUB_TOKEN) return res.status(503).json({ error: AVISO_SEM_TOKEN, code: 'sem_token' });
  const corpo = req.body || {};
  const titulo = texto(corpo.titulo, 200).trim();
  const textoPost = texto(corpo.texto, 2000).trim();
  if (!titulo) return res.status(400).json({ error: 'Escreva um título para a novidade.' });
  if (titulo.length > 120) return res.status(400).json({ error: 'Título muito longo (máximo 120 letras).' });
  if (textoPost.length > 1000) return res.status(400).json({ error: 'Texto muito longo (máximo 1000 letras).' });
  let foto = null;
  if (corpo.fotoBase64) {
    if (typeof corpo.fotoBase64 !== 'string' || !/^[A-Za-z0-9+/=\s]+$/.test(corpo.fotoBase64)) {
      return res.status(400).json({ error: 'Foto inválida. Escolha outra imagem.' });
    }
    foto = Buffer.from(corpo.fotoBase64, 'base64');
    if (foto.length > FOTO_MAX_BYTES) return res.status(413).json({ error: 'Foto grande demais. Escolha uma foto menor.' });
    // Só JPEG de verdade (o celular converte e diminui antes de enviar).
    const jpeg = foto.length > 100 && foto[0] === 0xff && foto[1] === 0xd8 && foto[2] === 0xff &&
      foto[foto.length - 2] === 0xff && foto[foto.length - 1] === 0xd9;
    if (!jpeg) return res.status(400).json({ error: 'Foto inválida. Escolha outra imagem.' });
  }
  if (!foto && !textoPost) return res.status(400).json({ error: 'Escolha uma foto ou escreva um texto para publicar.' });
  const id = Date.now().toString(36) + '-' + crypto.randomBytes(4).toString('hex');
  const caminhoFoto = 'fotos/' + id + '.jpg';
  const item = {
    id,
    data: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date()),
    titulo,
    texto: textoPost,
    imagem: foto ? 'https://raw.githubusercontent.com/' + GITHUB_REPO + '/' + GITHUB_BRANCH + '/' + caminhoFoto : ''
  };
  try {
    if (foto) await gravarArquivoRepo(caminhoFoto, foto, 'Foto da novidade: ' + titulo.slice(0, 60));
    try {
      await atualizarNovidadesRepo(dados => { dados.itens.unshift(item); dados.itens = dados.itens.slice(0, 200); },
        'Novidade no site: ' + titulo.slice(0, 60));
    } catch (e) {
      // Não deixa foto órfã no repositório se o item não entrou.
      if (foto) { try { await apagarArquivoRepo(caminhoFoto, 'Desfaz foto de novidade que não publicou'); } catch (_) {} }
      throw e;
    }
    res.json({ ok: true, item: limparNovidade(item) });
  } catch (e) {
    console.error('Erro ao publicar novidade:', e.message);
    res.status(502).json({ error: 'Não consegui salvar a novidade agora. Confira se a chave GITHUB_TOKEN do Render está certa e tente de novo.' });
  }
});

// Só o dono: apagar novidade (item e foto saem do repositório).
app.delete('/api/owner/novidade/:id', exigeDono, limiteAcoes, async (req, res) => {
  res.set('Cache-Control', 'no-store');
  if (!GITHUB_TOKEN) return res.status(503).json({ error: AVISO_SEM_TOKEN, code: 'sem_token' });
  const id = String(req.params.id || '');
  if (!/^[a-z0-9][a-z0-9-]{3,59}$/.test(id)) return res.status(400).json({ error: 'Novidade inválida.' });
  try {
    let removido = null;
    await atualizarNovidadesRepo(dados => {
      const i = dados.itens.findIndex(x => x && x.id === id);
      if (i >= 0) removido = dados.itens.splice(i, 1)[0];
    }, 'Apaga novidade do site');
    if (!removido) return res.status(404).json({ error: 'Essa novidade já não existe.' });
    const m = /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/(fotos\/[a-z0-9-]+\.jpg)$/
      .exec(String(removido.imagem || ''));
    if (m) { try { await apagarArquivoRepo(m[1], 'Apaga foto da novidade'); } catch (e) { console.error('Foto não apagada:', e.message); } }
    res.json({ ok: true });
  } catch (e) {
    console.error('Erro ao apagar novidade:', e.message);
    res.status(502).json({ error: 'Não consegui apagar agora. Tente de novo em instantes.' });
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
