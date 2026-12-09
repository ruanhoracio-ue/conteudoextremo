# Cópia automática para o Google Drive — Vídeos Curtos

Todo **vídeo** subido na aba **Vídeos Curtos** (tanto pelo botão "Subir" do
Link Finalizado quanto pelos anexos) ganha automaticamente uma cópia na pasta
do Google Drive configurada. Imagens e `.txt` não vão; as outras abas
(Vídeos Tiago, Reels Teste, etc.) não espelham.

Como funciona: ao terminar o upload no R2, o Worker abre um upload retomável
na API do Drive e manda os bytes em stream, em segundo plano
(`cf/lib/driveSync.js`). Se o Drive falhar, o upload do portal **não** é
afetado — só fica registro no log do Worker.

O id da pasta fica em `GDRIVE_FOLDER_ID` no `wrangler.jsonc` (é o trecho
depois de `/folders/` no link da pasta). Além dele, o Worker precisa de
credenciais do Google por **um** dos dois modos abaixo. Sem a config
completa, o espelhamento simplesmente não roda — o portal segue normal.

## Modo recomendado: OAuth (conta do dono da pasta)

Entra no Drive como a própria conta Google do dono da pasta: não depende de
chave de service account (que muitas organizações bloqueiam, política
`iam.disableServiceAccountKeyCreation`) e os vídeos contam no espaço dessa
conta, não num limite à parte.

1. [console.cloud.google.com](https://console.cloud.google.com) → crie/abra
   um projeto (ex. `conteudo-extremo`).
2. **APIs e serviços → Biblioteca** → **Google Drive API** → **Ativar**.
3. **APIs e serviços → Tela de permissão OAuth** (ou "Google Auth Platform →
   Branding"): tipo de usuário **Interno**, nome qualquer, salvar.
   (Interno = só contas da organização; dispensa verificação do Google e o
   refresh token não expira.)
4. **APIs e serviços → Credenciais → Criar credenciais → ID do cliente
   OAuth** → tipo **Aplicativo da Web** → em "URIs de redirecionamento
   autorizados" adicione `https://developers.google.com/oauthplayground` →
   Criar. Anote o **ID do cliente** e a **Chave secreta**.
5. Abra [developers.google.com/oauthplayground](https://developers.google.com/oauthplayground)
   → engrenagem ⚙️ (canto superior direito) → marque **Use your own OAuth
   credentials** → cole o ID e a chave secreta.
6. No passo 1 da página, no campo de escopo, digite
   `https://www.googleapis.com/auth/drive` → **Authorize APIs** → entre com a
   conta dona da pasta e autorize.
7. No passo 2, clique **Exchange authorization code for tokens** → copie o
   **Refresh token**.
8. No Cloudflare (Workers & Pages → `conteudoextremo` → Settings →
   Variables and Secrets), crie **três Secrets**:
   - `GDRIVE_CLIENT_ID` — o ID do cliente
   - `GDRIVE_CLIENT_SECRET` — a chave secreta
   - `GDRIVE_REFRESH_TOKEN` — o refresh token

Pronto. Não precisa compartilhar a pasta com ninguém: é a sua própria conta.

## Alternativa: service account

Só se a organização permitir criar chave JSON de service account:

1. Mesmos passos 1–2 acima; depois **IAM e administrador → Contas de
   serviço → Criar** (sem papel). **Chaves → Adicionar chave → JSON**.
2. Compartilhe a pasta do Drive com o e-mail da service account (**Editor**).
3. Secret `GDRIVE_SA_JSON` no Worker = conteúdo inteiro do arquivo JSON.

Atenção: arquivos criados pela service account contam no espaço **dela**
(15 GB). Prefira uma pasta em **Drive compartilhado** com a SA como
participante (Administrador de conteúdo), ou use o modo OAuth acima.

## Diagnóstico

- O espelhamento registra sucesso/erro no log do Worker (painel → Logs).
- `invalid_grant` no token (modo OAuth): o refresh token foi revogado ou a
  tela de permissão está em "Teste" com público Externo (tokens expiram em
  7 dias) — use público Interno, ou publique o app, e gere outro token.
- `403` ao criar o arquivo: Drive API não ativada no projeto, ou (modo SA)
  a pasta não foi compartilhada com o e-mail da service account.
- `storageQuotaExceeded`: acabou o espaço da conta usada — no modo SA, veja
  a seção acima; no modo OAuth, libere espaço na conta.
