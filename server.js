const express = require('express');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const app = express();
const PORT = process.env.PORT || 3000;
const OWNER_USERNAME = process.env.OWNER_USERNAME;
const OWNER_PASSWORD = process.env.OWNER_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;
if (!OWNER_USERNAME || !OWNER_PASSWORD || !SESSION_SECRET || SESSION_SECRET.length < 32) {
  console.error('Configure OWNER_USERNAME, OWNER_PASSWORD e SESSION_SECRET no Render.');
  process.exit(1);
}

// Dados que o dono altera pelo painel. Ficam fora da parte pública do site.
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const LINKS_FILE = path.join(DATA_DIR, 'links.json');
const NOVIDADES_FILE = path.join(__dirname, 'novidades.json');
const LINK_KEYS = ['apk', 'web', 'instagram', 'discord'];

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '10kb' }));

const attempts = new Map();
function cookies(header='') { return Object.fromEntries(header.split(';').map(v=>v.trim()).filter(Boolean).map(v=>{const i=v.indexOf('=');return [v.slice(0,i),decodeURIComponent(v.slice(i+1))];})); }
function equal(a,b) { const x=Buffer.from(String(a)); const y=Buffer.from(String(b)); return x.length===y.length && crypto.timingSafeEqual(x,y); }
function token() { const body=Buffer.from(JSON.stringify({sub:OWNER_USERNAME,exp:Date.now()+8*60*60*1000})).toString('base64url'); const sig=crypto.createHmac('sha256',SESSION_SECRET).update(body).digest('base64url'); return body+'.'+sig; }
function valid(value) { if(!value)return false; const p=value.split('.'); if(p.length!==2)return false; const sig=crypto.createHmac('sha256',SESSION_SECRET).update(p[0]).digest('base64url'); if(!equal(p[1],sig))return false; try { const d=JSON.parse(Buffer.from(p[0],'base64url').toString()); return d.sub===OWNER_USERNAME && d.exp>Date.now(); } catch { return false; } }

app.post('/api/owner/login',(req,res)=>{
 const ip=req.ip||'unknown', now=Date.now(); let a=attempts.get(ip)||{count:0,start:now,blocked:0};
 if(a.blocked>now)return res.status(429).json({error:'Muitas tentativas. Aguarde 10 minutos.'});
 if(now-a.start>10*60*1000)a={count:0,start:now,blocked:0};
 a.count++; if(a.count>8){a.blocked=now+10*60*1000;attempts.set(ip,a);return res.status(429).json({error:'Muitas tentativas. Aguarde 10 minutos.'});} attempts.set(ip,a);
 const {username='',password=''}=req.body||{};
 if(!equal(username,OWNER_USERNAME)||!equal(password,OWNER_PASSWORD))return res.status(401).json({error:'Usuário ou senha incorretos.'});
 attempts.delete(ip);
 res.cookie('owner_session',token(),{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/',maxAge:8*60*60*1000});
 res.json({authenticated:true});
});
app.get('/api/owner/me',(req,res)=>res.json({authenticated:valid(cookies(req.headers.cookie).owner_session)}));
app.post('/api/owner/logout',(req,res)=>{res.clearCookie('owner_session',{httpOnly:true,secure:process.env.NODE_ENV==='production',sameSite:'strict',path:'/'});res.json({ok:true});});

function exigeDono(req,res,next){
 if(!valid(cookies(req.headers.cookie).owner_session))return res.status(401).json({error:'Entre no painel do dono.'});
 next();
}
function lerJson(arquivo){
 try{return JSON.parse(fs.readFileSync(arquivo,'utf8'));}
 catch(e){if(e.code!=='ENOENT')console.error(path.basename(arquivo)+' inválido:',e.message);return null;}
}
function escolherLinks(obj){
 const out={};
 LINK_KEYS.forEach(k=>{out[k]=obj&&typeof obj[k]==='string'?obj[k]:'';});
 return out;
}
// Links salvos pelo painel têm prioridade; se ainda não houver, usa os do novidades.json.
function linksAtuais(){
 const salvos=lerJson(LINKS_FILE);
 if(salvos)return escolherLinks(salvos);
 const n=lerJson(NOVIDADES_FILE);
 return escolherLinks(n&&n.links);
}
function limpaUrl(v){
 if(typeof v!=='string')return '';
 const t=v.trim();
 if(!t)return '';
 if(t.length>300)return null;
 try{const u=new URL(t);return ['http:','https:'].includes(u.protocol)?u.href:null;}catch(e){return null;}
}

// Público: novidades e links.
app.get('/api/novidades',(req,res)=>{
 const dados=lerJson(NOVIDADES_FILE)||{};
 const itens=(Array.isArray(dados.itens)?dados.itens:[]).filter(i=>i&&typeof i.id==='string').slice(0,200);
 res.set('Cache-Control','no-store');
 res.json({links:linksAtuais(),itens});
});

// Só o dono: salvar links.
app.post('/api/owner/links',exigeDono,(req,res)=>{
 const corpo=req.body||{};
 const novos={};
 for(const k of LINK_KEYS){
  const u=limpaUrl(corpo[k]);
  if(u===null)return res.status(400).json({error:'Link inválido no campo '+k+'. Use um endereço que comece com https://'});
  novos[k]=u;
 }
 try{
  fs.mkdirSync(DATA_DIR,{recursive:true});
  const tmp=LINKS_FILE+'.tmp';
  fs.writeFileSync(tmp,JSON.stringify(novos,null,2));
  fs.renameSync(tmp,LINKS_FILE);
  res.set('Cache-Control','no-store');
  res.json({ok:true,links:novos});
 }catch(e){
  console.error('Erro ao salvar links:',e.message);
  res.status(500).json({error:'Não foi possível salvar. Tente de novo.'});
 }
});

// Arquivos internos nunca são servidos ao público.
const BLOQUEADOS=['/data','/server.js','/package.json','/render.yaml','/.env.example','/app.js','/readme.md'];
app.use((req,res,next)=>{
 const p=req.path.toLowerCase();
 if(BLOQUEADOS.some(b=>p===b||p.startsWith(b+'/')))return res.status(404).end();
 next();
});
app.use(express.static(__dirname,{dotfiles:'deny'}));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'index.html')));
app.listen(PORT,()=>console.log('Universo Chat 3D ativo na porta '+PORT));
