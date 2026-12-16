// Música ambiente original, sintetizada localmente pelo navegador.
const musicButton=document.getElementById('music'), musicText=document.getElementById('musicText'), musicIcon=document.getElementById('musicIcon');
document.getElementById('year').textContent=new Date().getFullYear();
let audioContext,master,oscillators=[],musicOn=false;
function startMusic(){
 const AC=window.AudioContext||window.webkitAudioContext;if(!AC){musicText.textContent='Áudio indisponível';return false;}
 audioContext=audioContext||new AC();if(audioContext.state==='suspended')audioContext.resume();
 master=audioContext.createGain();master.gain.value=.0001;master.connect(audioContext.destination);
 [110,164.81,220,329.63].forEach((hz,i)=>{const o=audioContext.createOscillator(),g=audioContext.createGain();o.type=i%2?'sine':'triangle';o.frequency.value=hz;g.gain.value=i===0?.12:.035;o.connect(g);g.connect(master);o.start();oscillators.push(o);});
 master.gain.setTargetAtTime(.14,audioContext.currentTime,1);return true;
}
function stopMusic(){if(audioContext&&master){master.gain.setTargetAtTime(.0001,audioContext.currentTime,.2);const old=oscillators.slice();setTimeout(()=>old.forEach(o=>{try{o.stop()}catch(e){}}),900);oscillators=[];}}
musicButton.addEventListener('click',()=>{if(!musicOn){if(!startMusic())return;musicOn=true;musicText.textContent='Música ligada';musicIcon.textContent='♫';musicButton.setAttribute('aria-pressed','true');}else{stopMusic();musicOn=false;musicText.textContent='Música desligada';musicIcon.textContent='♪';musicButton.setAttribute('aria-pressed','false');}});

const status=document.getElementById('shareStatus'), picker=document.getElementById('photoPicker'), preview=document.getElementById('photoPreview'), previewImage=document.getElementById('previewImage'), previewName=document.getElementById('previewName');
let selectedPhoto=null;
function pageUrl(){return window.location.href;}
async function copyText(value){try{await navigator.clipboard.writeText(value);return true;}catch(e){const area=document.createElement('textarea');area.value=value;document.body.appendChild(area);area.select();let ok=false;try{ok=document.execCommand('copy')}catch(_){}area.remove();return ok;}}
document.getElementById('copyLink').addEventListener('click',async()=>{const ok=await copyText(pageUrl());status.textContent=ok?'Link copiado! Agora é só colar onde quiser.':'Não foi possível copiar automaticamente. Copie o endereço do navegador.';});
document.getElementById('shareLink').addEventListener('click',async()=>{const data={title:'Universo Chat 3D',text:'Vem conhecer o Universo Chat 3D!',url:pageUrl()};if(navigator.share){try{await navigator.share(data);status.textContent='Compartilhamento aberto.';}catch(e){if(e.name!=='AbortError')status.textContent='Não foi possível abrir o compartilhamento.';}}else{const ok=await copyText(pageUrl());status.textContent=ok?'Seu navegador não oferece compartilhamento direto. Link copiado!':'Copie o endereço do navegador para compartilhar.';}});
document.getElementById('instagram').addEventListener('click',()=>{window.open((window.UC_LINKS&&window.UC_LINKS.instagram)||'https://www.instagram.com/','_blank','noopener,noreferrer');status.textContent='Instagram aberto. Escolha uma publicação ou story e selecione a foto do jogo.';});
document.getElementById('sharePhoto').addEventListener('click',()=>picker.click());
picker.addEventListener('change',async()=>{const file=picker.files&&picker.files[0];if(!file)return;if(!file.type.startsWith('image/')){status.textContent='Escolha um arquivo de imagem.';return;}if(file.size>15*1024*1024){status.textContent='Foto muito grande (máximo 15 MB). Escolha outra.';return;}selectedPhoto=file;preview.hidden=false;if(previewImage.src.startsWith('blob:'))URL.revokeObjectURL(previewImage.src);previewImage.src=URL.createObjectURL(file);previewName.textContent=file.name;
 if(navigator.canShare&&navigator.share&&navigator.canShare({files:[file]})){try{await navigator.share({files:[file],title:'Universo Chat 3D',text:'Olha essa imagem do Universo Chat 3D!'});status.textContent='Compartilhamento da foto aberto.';}catch(e){if(e.name!=='AbortError')status.textContent='Foto selecionada. Use o Instagram ou o menu de compartilhar do celular.';}}
 else{status.textContent='Foto selecionada! Abra o Instagram ou use o menu de compartilhar do seu celular para publicar.';}
});

// Acesso do fundador: credenciais verificadas exclusivamente no servidor.
const ownerModal=document.getElementById('ownerModal');
const ownerLogin=document.getElementById('ownerLogin');
const ownerDashboard=document.getElementById('ownerDashboard');
const loginStatus=document.getElementById('loginStatus');
function openOwner(){ownerModal.hidden=false;checkOwner();}
function closeOwner(){ownerModal.hidden=true;}
async function checkOwner(){try{const r=await fetch('/api/owner/me',{credentials:'same-origin'});const d=await r.json();ownerLogin.hidden=!!d.authenticated;ownerDashboard.hidden=!d.authenticated;if(window.__ucPainel)window.__ucPainel(d);}catch(e){ownerLogin.hidden=false;ownerDashboard.hidden=true;}}
document.getElementById('ownerOpen').addEventListener('click',openOwner);
document.getElementById('ownerClose').addEventListener('click',closeOwner);
ownerModal.addEventListener('click',e=>{if(e.target===ownerModal)closeOwner();});
document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!ownerModal.hidden)closeOwner();});
ownerLogin.addEventListener('submit',async e=>{e.preventDefault();loginStatus.textContent='Verificando…';try{const r=await fetch('/api/owner/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({username:document.getElementById('ownerUser').value.trim(),password:document.getElementById('ownerPass').value})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Falha no login.');ownerLogin.reset();loginStatus.textContent='';await checkOwner();}catch(err){loginStatus.textContent=err.message;}});
document.getElementById('ownerLogout').addEventListener('click',async()=>{await fetch('/api/owner/logout',{method:'POST',credentials:'same-origin'});ownerDashboard.hidden=true;ownerLogin.hidden=false;loginStatus.textContent='Você saiu do painel.';});


// Novidades, links e painel do dono: os links vêm do servidor, então todo mundo vê a mesma coisa.
(function(){
 const $=id=>document.getElementById(id);
 const CHAVE_VISTAS='uc3d_novidades_vistas';
 const TEXTO_PADRAO={officialApkLink:'BAIXAR APK ⬇',officialWebLink:'VERSÃO WEB EM BREVE ✦',instagramLink:'INSTAGRAM 📸',discordLink:'DISCORD 💬'};
 const CAMPOS=[['ownerApk','apk'],['ownerWeb','web'],['ownerInstagram','instagram'],['ownerDiscord','discord']];
 function safeUrl(v){
  if(typeof v!=='string'||!v.trim())return '';
  try{const u=new URL(v.trim(),window.location.href);return (u.protocol==='https:'||u.origin===window.location.origin)?u.href:'';}catch(e){return '';}
 }
 function setBotao(el,url,textoAtivo){
  if(!el)return;
  if(url){el.href=url;el.textContent=textoAtivo;el.classList.remove('disabled');el.removeAttribute('aria-disabled');el.target='_blank';el.rel='noopener noreferrer';}
  else{el.href='#';el.textContent=TEXTO_PADRAO[el.id];el.classList.add('disabled');el.setAttribute('aria-disabled','true');el.removeAttribute('target');el.removeAttribute('rel');}
 }
 function aplicarLinks(links){
  window.UC_LINKS={instagram:safeUrl(links.instagram)};
  setBotao($('officialApkLink'),safeUrl(links.apk),'BAIXAR APK ⬇');
  setBotao($('officialWebLink'),safeUrl(links.web),'ABRIR VERSÃO WEB ➜');
  setBotao($('instagramLink'),safeUrl(links.instagram),'INSTAGRAM 📸');
  setBotao($('discordLink'),safeUrl(links.discord),'DISCORD 💬');
  const avisoLinks=$('avisoLinks');
  if(avisoLinks)avisoLinks.hidden=!!(safeUrl(links.apk)||safeUrl(links.web)||safeUrl(links.instagram)||safeUrl(links.discord));
 }
 let camposPreenchidos=false;
 function preencherCampos(links){
  if(camposPreenchidos)return;
  camposPreenchidos=true;
  CAMPOS.forEach(([id,k])=>{const el=$(id);if(el)el.value=links[k]||'';});
 }

 // Novidades
 const vistasAoAbrir=new Set();
 try{JSON.parse(localStorage.getItem(CHAVE_VISTAS)||'[]').forEach(id=>vistasAoAbrir.add(id));}catch(e){}
 const conhecidas=new Set();
 const chegaramAoVivo=new Set();
 const root=$('novidadesLista'), aviso=$('novidadesAviso');
 let carregouAlgumaVez=false;
 function formatarData(s){const d=new Date(s+'T12:00:00');return isNaN(d)?'':d.toLocaleDateString('pt-BR');}
 function desenharPosts(itens){
  const lista=$('postsPublicados');if(!lista)return;
  lista.textContent='';
  if(!itens.length){const p=document.createElement('p');p.className='postar-dica';p.textContent='Nenhum post publicado ainda. O primeiro pode ser o de teste!';lista.append(p);return;}
  itens.forEach(item=>{
   const linha=document.createElement('div');linha.className='post-publicado';
   const img=safeUrl(item.imagem);
   if(img){const i=document.createElement('img');i.src=img;i.alt='';i.loading='lazy';linha.append(i);}
   else{const d=document.createElement('div');d.className='sem-foto';d.textContent='📝';linha.append(d);}
   const meio=document.createElement('div');
   const b=document.createElement('b');b.textContent=String(item.titulo||'Novidade do jogo');meio.append(b);
   const sm=document.createElement('small');sm.textContent=item.data?formatarData(String(item.data)):'';meio.append(sm);
   linha.append(meio);
   const apagar=document.createElement('button');apagar.type='button';apagar.className='apagar-post';apagar.textContent='Apagar';
   apagar.addEventListener('click',async()=>{
    if(!confirm('Apagar o post "'+String(item.titulo||'')+'" pra todo mundo?'))return;
    apagar.disabled=true;apagar.textContent='Apagando…';
    try{
     const r=await fetch('/api/owner/novidade/'+encodeURIComponent(item.id),{method:'DELETE',credentials:'same-origin'});
     const d=await r.json().catch(()=>({}));
     if(!r.ok)throw new Error(d.error||'Não foi possível apagar.');
     $('postStatus').textContent='Post apagado.';
     await carregar();
    }catch(e){apagar.disabled=false;apagar.textContent='Apagar';$('postStatus').textContent=e.message;}
   });
   linha.append(apagar);
   lista.append(linha);
  });
 }
 function desenhar(itens){
  desenharPosts(itens);
  root.textContent='';
  if(!itens.length){const p=document.createElement('p');p.textContent='Nenhuma novidade por enquanto. Volte mais tarde!';root.append(p);return;}
  itens.forEach(item=>{
   const card=document.createElement('article');card.className='novidade';
   if(!vistasAoAbrir.has(item.id)||chegaramAoVivo.has(item.id)){const tag=document.createElement('span');tag.className='novo-tag';tag.textContent='NOVO';card.append(tag);}
   if(item.data){const t=document.createElement('time');t.textContent=formatarData(String(item.data));card.append(t);}
   const h=document.createElement('h3');h.textContent=String(item.titulo||'Novidade do jogo');card.append(h);
   if(item.texto){const p=document.createElement('p');p.textContent=String(item.texto);card.append(p);}
   const img=safeUrl(item.imagem);
   if(img){const i=document.createElement('img');i.src=img;i.alt=String(item.titulo||'Imagem da novidade');i.loading='lazy';card.append(i);}
   root.append(card);
  });
 }
 async function carregar(){
  try{
   const r=await fetch('/api/novidades?t='+Date.now(),{cache:'no-store'});
   if(!r.ok)throw new Error('falha');
   const d=await r.json();
   const links=d.links||{};
   aplicarLinks(links);
   preencherCampos(links);
   const itens=Array.isArray(d.itens)?d.itens:[];
   if(carregouAlgumaVez){
    const novos=itens.filter(i=>!conhecidas.has(i.id));
    if(novos.length){novos.forEach(i=>chegaramAoVivo.add(i.id));aviso.textContent='Chegou novidade nova! Confira abaixo.';}
   }
   itens.forEach(i=>conhecidas.add(i.id));
   carregouAlgumaVez=true;
   desenhar(itens);
   localStorage.setItem(CHAVE_VISTAS,JSON.stringify(itens.map(i=>i.id)));
  }catch(e){
   if(!carregouAlgumaVez){root.textContent='';const p=document.createElement('p');p.textContent='Não foi possível carregar as novidades agora. Tente de novo em instantes.';root.append(p);}
  }
 }
 carregar();
 setInterval(carregar,60000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)carregar();});

 // Painel do dono: salvar links (o servidor só aceita se o dono estiver logado)
 const botaoSalvar=$('saveOwnerLinks');
 if(botaoSalvar)botaoSalvar.addEventListener('click',async()=>{
  const st=$('ownerLinksStatus');
  st.textContent='Salvando…';
  const corpo={};
  CAMPOS.forEach(([id,k])=>{const el=$(id);corpo[k]=el?el.value.trim():'';});
  try{
   const r=await fetch('/api/owner/links',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(corpo)});
   const d=await r.json().catch(()=>({}));
   if(r.status===401){st.textContent='Sessão expirou. Entre no painel de novo.';return;}
   if(!r.ok)throw new Error(d.error||'Não foi possível salvar.');
   aplicarLinks(d.links||{});
   camposPreenchidos=false;preencherCampos(d.links||{});
   st.textContent='Links salvos! Já aparecem para o público.';
  }catch(e){st.textContent=e.message;}
 });

 // Painel do dono: postar novidade com foto (o servidor só aceita logado)
 let salvamentoLigado=true;
 window.__ucPainel=function(d){
  salvamentoLigado=!!(d&&d.salvamentoLigado);
  const avisoSalv=$('avisoSalvamento');
  if(avisoSalv)avisoSalv.hidden=!(d&&d.authenticated&&!salvamentoLigado);
  if(d&&d.authenticated)carregar();
 };
 const postFoto=$('postFoto'), postPreview=$('postPreview'), postPreviewImg=$('postPreviewImg');
 let fotoPronta=null; // Blob JPEG já diminuído no celular
 async function diminuirFoto(file){
  const url=URL.createObjectURL(file);
  try{
   const img=await new Promise((ok,erro)=>{const i=new Image();i.onload=()=>ok(i);i.onerror=erro;i.src=url;});
   for(const [lado,qualidade] of [[1280,.82],[1024,.7],[800,.6]]){
    const escala=Math.min(1,lado/Math.max(img.naturalWidth,img.naturalHeight));
    const canvas=document.createElement('canvas');
    canvas.width=Math.max(1,Math.round(img.naturalWidth*escala));
    canvas.height=Math.max(1,Math.round(img.naturalHeight*escala));
    canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
    const blob=await new Promise(ok=>canvas.toBlob(ok,'image/jpeg',qualidade));
    if(blob&&(blob.size<=850*1024||lado===800))return blob;
   }
   return null;
  }finally{URL.revokeObjectURL(url);}
 }
 if(postFoto)postFoto.addEventListener('change',async()=>{
  const file=postFoto.files&&postFoto.files[0];
  fotoPronta=null;postPreview.hidden=true;
  if(!file)return;
  if(!file.type.startsWith('image/')){$('postStatus').textContent='Escolha um arquivo de imagem.';return;}
  $('postStatus').textContent='Preparando a foto…';
  try{
   fotoPronta=await diminuirFoto(file);
   if(!fotoPronta)throw new Error('sem foto');
   if(postPreviewImg.src.startsWith('blob:'))URL.revokeObjectURL(postPreviewImg.src);
   postPreviewImg.src=URL.createObjectURL(fotoPronta);
   postPreview.hidden=false;
   $('postStatus').textContent='Foto pronta! Escreva o título e toque em PUBLICAR.';
  }catch(e){$('postStatus').textContent='Não consegui ler essa foto. Escolha outra imagem.';}
 });
 function blobParaBase64(blob){
  return blob.arrayBuffer().then(buf=>{
   const bytes=new Uint8Array(buf);let bin='';
   for(let i=0;i<bytes.length;i+=32768)bin+=String.fromCharCode.apply(null,bytes.subarray(i,i+32768));
   return btoa(bin);
  });
 }
 const botaoPublicar=$('publicarNovidade');
 if(botaoPublicar)botaoPublicar.addEventListener('click',async()=>{
  const st=$('postStatus');
  const titulo=$('postTitulo').value.trim(), textoPost=$('postTexto').value.trim();
  if(!salvamentoLigado){st.textContent='Falta ligar o salvamento das fotos no Render (GITHUB_TOKEN). Nada foi publicado.';return;}
  if(!titulo){st.textContent='Escreva um título para a novidade.';$('postTitulo').focus();return;}
  if(!fotoPronta&&!textoPost){st.textContent='Escolha uma foto ou escreva um texto para publicar.';return;}
  botaoPublicar.disabled=true;botaoPublicar.textContent='PUBLICANDO…';
  try{
   const corpo={titulo,texto:textoPost};
   if(fotoPronta)corpo.fotoBase64=await blobParaBase64(fotoPronta);
   const r=await fetch('/api/owner/novidade',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(corpo)});
   const d=await r.json().catch(()=>({}));
   if(r.status===401)throw new Error('Sessão expirou. Entre no painel de novo.');
   if(!r.ok)throw new Error(d.error||'Não foi possível publicar.');
   $('postTitulo').value='';$('postTexto').value='';postFoto.value='';
   fotoPronta=null;postPreview.hidden=true;
   st.textContent='Publicado! Já aparece nas Novidades pra todo mundo. 🎉';
   await carregar();
  }catch(e){st.textContent=e.message;}
  botaoPublicar.disabled=false;botaoPublicar.textContent='PUBLICAR NOVIDADE 📸';
 });

 // Barra inferior: destaque acompanha a seção que está na tela
 const navLinks=[...document.querySelectorAll('.bottom-nav a')];
 const secoes=navLinks.map(a=>document.querySelector(a.getAttribute('href'))).filter(Boolean);
 function destacarNav(){
  const marca=window.scrollY+window.innerHeight*0.45;
  let atual=secoes[0];
  secoes.forEach(sec=>{if(sec.offsetTop<=marca)atual=sec;});
  navLinks.forEach(a=>a.classList.toggle('selected',a.getAttribute('href')==='#'+(atual&&atual.id)));
 }
 navLinks.forEach(a=>a.addEventListener('click',()=>{
  navLinks.forEach(x=>x.classList.toggle('selected',x===a));
 }));
 window.addEventListener('scroll',destacarNav,{passive:true});
 window.addEventListener('resize',destacarNav);
 destacarNav();
})();
