# Cópia automática para o Google Drive — Vídeos Curtos

Todo **vídeo** subido na aba **Vídeos Curtos** (tanto pelo botão "Subir" do
Link Finalizado quanto pelos anexos) ganha automaticamente uma cópia na pasta
do Google Drive configurada. Imagens e `.txt` não vão; as outras abas
(Vídeos Tiago, Reels Teste, etc.) não espelham.

Como funciona: ao terminar o upload no R2, o Worker abre um upload retomável
na API do Drive e manda os bytes em stream, em segundo plano
(`cf/lib/driveSync.js`). Se o Drive falhar, o upload do portal **não** é
afetado — só fica registro no log do Worker.

## Configuração (uma vez)

O Worker entra no Drive por uma *service account* do Google Cloud:

1. Acesse [console.cloud.google.com](https://console.cloud.google.com) (pode
   criar um projeto novo, ex. `conteudo-extremo`).
2. **APIs & Services → Library** → procure **Google Drive API** → **Enable**.
3. **IAM & Admin → Service Accounts → Create service account** (ex.
   `drive-portal`). Não precisa de papel/role nenhum. Anote o e-mail criado
   (algo como `drive-portal@conteudo-extremo.iam.gserviceaccount.com`).
4. Na service account: **Keys → Add key → Create new key → JSON** — baixa um
   arquivo `.json`.
5. No Google Drive, abra a pasta de destino → **Compartilhar** → cole o
   e-mail da service account → permissão **Editor**.
6. No Cloudflare: Workers & Pages → `conteudoextremo` → **Settings →
   Variables and Secrets** → Add → tipo **Secret** → nome `GDRIVE_SA_JSON` →
   cole o **conteúdo inteiro** do arquivo `.json` → Deploy.
   (Ou: `npx wrangler@4 secret put GDRIVE_SA_JSON` na pasta content-hub.)

O id da pasta fica em `GDRIVE_FOLDER_ID` no `wrangler.jsonc` (é o trecho
depois de `/folders/` no link da pasta). Sem o secret ou sem a var, o
espelhamento simplesmente não roda — o portal segue normal.

## Atenção: espaço da service account

Arquivos criados pela service account em uma pasta do "Meu Drive" **contam no
espaço dela** (15 GB, separados do seu). Para não esbarrar nesse limite:

- **Melhor opção:** use uma pasta dentro de um **Drive compartilhado**
  (Google Workspace) e adicione a service account como participante
  (Administrador de conteúdo). Aí o espaço é o da organização.
- Alternativa: esvaziar a pasta de tempos em tempos (mover os vídeos esvazia
  o espaço só se remover da lixeira da service account também).

## Diagnóstico

- O espelhamento registra sucesso/erro no log do Worker (painel → Logs).
- Erro `403` ao criar o arquivo: a pasta não foi compartilhada com o e-mail
  da service account, ou a Drive API não foi ativada no projeto.
- Erro de quota (`storageQuotaExceeded`): acabou o espaço da service account
  — veja a seção acima.
