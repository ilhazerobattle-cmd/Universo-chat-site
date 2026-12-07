const express = require('express');
const path = require('path');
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
app.use(express.static(__dirname));
app.get('*',(req,res)=>res.sendFile(path.join(__dirname,'index.html')));
app.listen(PORT,()=>console.log('Universo Chat 3D ativo na porta '+PORT));
