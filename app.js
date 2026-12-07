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
document.getElementById('instagram').addEventListener('click',()=>{window.open('https://www.instagram.com/','_blank','noopener,noreferrer');status.textContent='Instagram aberto. Escolha uma publicação ou story e selecione a foto do jogo.';});
document.getElementById('sharePhoto').addEventListener('click',()=>picker.click());
picker.addEventListener('change',async()=>{const file=picker.files&&picker.files[0];if(!file)return;if(!file.type.startsWith('image/')){status.textContent='Escolha um arquivo de imagem.';return;}selectedPhoto=file;preview.hidden=false;previewImage.src=URL.createObjectURL(file);previewName.textContent=file.name;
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
async function checkOwner(){try{const r=await fetch('/api/owner/me',{credentials:'same-origin'});const d=await r.json();ownerLogin.hidden=!!d.authenticated;ownerDashboard.hidden=!d.authenticated;}catch(e){ownerLogin.hidden=false;ownerDashboard.hidden=true;}}
document.getElementById('ownerOpen').addEventListener('click',openOwner);
document.getElementById('ownerClose').addEventListener('click',closeOwner);
ownerModal.addEventListener('click',e=>{if(e.target===ownerModal)closeOwner();});
ownerLogin.addEventListener('submit',async e=>{e.preventDefault();loginStatus.textContent='Verificando…';try{const r=await fetch('/api/owner/login',{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify({username:document.getElementById('ownerUser').value.trim(),password:document.getElementById('ownerPass').value})});const d=await r.json();if(!r.ok)throw new Error(d.error||'Falha no login.');ownerLogin.reset();loginStatus.textContent='';await checkOwner();}catch(err){loginStatus.textContent=err.message;}});
document.getElementById('ownerLogout').addEventListener('click',async()=>{await fetch('/api/owner/logout',{method:'POST',credentials:'same-origin'});ownerDashboard.hidden=true;ownerLogin.hidden=false;loginStatus.textContent='Você saiu do painel.';});
