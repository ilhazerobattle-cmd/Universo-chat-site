# UNIVERSO CHAT 3D — versão com área do fundador protegida

## Arquivos para o GitHub
Envie todos os arquivos desta pasta para a raiz do repositório, incluindo `server.js`, `package.json` e `render.yaml`.

## Render
- Runtime: Node
- Build Command: `npm install`
- Start Command: `npm start`

Em Render > Environment configure:
- `OWNER_USERNAME` = `IIBERTOX`
- `OWNER_PASSWORD` = uma senha NOVA, forte e exclusiva
- `SESSION_SECRET` = segredo aleatório com no mínimo 32 caracteres
- `NODE_ENV` = `production`

Nunca coloque senha ou segredo no GitHub. O arquivo `.env.example` é apenas um modelo; não contém credenciais reais. A senha que foi enviada anteriormente na conversa deve ser trocada.

A área do fundador tem login validado no servidor, cookie HttpOnly/Secure em produção e limite básico de tentativas. Este painel inicial não implementa, por si só, ferramentas administrativas do jogo.
