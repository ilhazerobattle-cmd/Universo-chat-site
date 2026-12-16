# UNIVERSO CHAT 3D — site (separado do jogo)

Site de divulgação do Universo Chat 3D, com novidades, compartilhamento,
links oficiais (APK, versão Web, Instagram, Discord) e área do fundador
protegida para editar esses links. Não é o jogo: o jogo fica em outro
repositório.

Marca desta versão: `site-postar-fotos · 16/12` (aparece no rodapé do site).

## Arquivos
- `index.html`, `style.css`, `app.js` — a página (só estes três são públicos)
- `server.js` — servidor Node/Express: entrega a página, a API de novidades
  e o login do dono. Qualquer outro arquivo responde 404.
- `novidades.json` — novidades e links iniciais (editável pelo GitHub;
  o painel do dono tem prioridade quando salva links)
- `render.yaml`, `package.json`, `package-lock.json` — publicação no Render

## Render
- Runtime: Node
- Build Command: `npm install`
- Start Command: `npm start`

Em Render > Environment configure:
- `OWNER_USERNAME` = `IIBERTOX`
- `OWNER_PASSWORD` = uma senha NOVA, forte e exclusiva (nunca no GitHub)
- `SESSION_SECRET` = segredo aleatório com no mínimo 32 caracteres
- `NODE_ENV` = `production`
- `GITHUB_TOKEN` = token fine-grained do GitHub só para este repositório
  (Universo-chat-site), permissão Contents: Read and write. É ele que deixa
  o Painel do fundador publicar foto de novidade salvando a foto em
  `fotos/` e o item em `novidades.json` neste repositório, sem sumir no
  disco temporário do Render. Sem essa variável o painel avisa e não
  publica. Nunca coloque o token no GitHub nem mande no chat.

Nunca coloque senha ou segredo no GitHub. O `.env.example` é só um modelo,
sem credenciais reais.

**Atenção ao disco:** no plano gratuito do Render o disco é temporário.
Links salvos pelo painel podem sumir num novo deploy/reinício (voltam os
oficiais de `novidades.json`). Já as novidades com foto publicadas pelo
Painel do fundador são gravadas neste repositório pelo `GITHUB_TOKEN`, então
não somem e aparecem pra todo mundo sem precisar de deploy por post.

## Proteção
- Login do dono validado no servidor, senha só em variável de ambiente,
  comparação em tempo constante, limite de tentativas com bloqueio e espera
- Sessão em cookie HttpOnly/Secure/SameSite=Strict, expira em 8 horas e o
  botão Sair invalida a sessão de verdade
- Salvar links exige login; só links `https://` sem senha embutida
- Publicar/apagar novidade exige login; foto é diminuída no celular e o
  servidor confere se é JPEG de verdade, tamanho e limites de título/texto
- Cabeçalhos de segurança e CSP fechada (script/estilo só do próprio site,
  sem fonte nem script de terceiros)
- API pública devolve só os campos públicos das novidades
- Só `index.html`, `style.css` e `app.js` são servidos; o resto é 404
