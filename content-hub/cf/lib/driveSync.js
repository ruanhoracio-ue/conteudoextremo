// Espelha vídeos do R2 para uma pasta do Google Drive, logo após o upload.
//
// Config no Worker — GDRIVE_FOLDER_ID (var em wrangler.jsonc) + UM dos modos:
//
//   Modo OAuth (preferido — entra como a conta Google do dono da pasta;
//   os arquivos contam no espaço dessa conta):
//     GDRIVE_CLIENT_ID      (secret)
//     GDRIVE_CLIENT_SECRET  (secret)
//     GDRIVE_REFRESH_TOKEN  (secret)
//
//   Modo service account (alternativa; exige chave JSON, que algumas
//   organizações bloqueiam, e os arquivos contam no espaço da própria SA):
//     GDRIVE_SA_JSON        (secret) — o JSON completo da service account
//
// Sem a config completa, nada acontece: o upload segue normal.
// Só arquivos de vídeo (content-type video/*) são espelhados.
//
// Veja o passo a passo em docs/drive-sync.md.

// Onde as credenciais OAuth ficam guardadas no KV (sobrevive a deploys —
// secrets do painel já se perderam mais de uma vez com o deploy automático).
export const KV_CHAVE_OAUTH = 'drive:oauth'

async function configDe(env) {
  const folderId = ((env && env.GDRIVE_FOLDER_ID) || '').trim()
  if (!folderId) return null

  // 1. Secrets do Worker (se existirem)
  const clientId = ((env && env.GDRIVE_CLIENT_ID) || '').trim()
  const clientSecret = ((env && env.GDRIVE_CLIENT_SECRET) || '').trim()
  const refreshToken = ((env && env.GDRIVE_REFRESH_TOKEN) || '').trim()
  if (clientId && clientSecret && refreshToken) {
    return { folderId, modo: 'oauth', fonte: 'env', clientId, clientSecret, refreshToken }
  }

  // 2. Credenciais OAuth guardadas no KV (gravadas via /api/media/drive-config)
  try {
    const kv = env && env.CONTENT_HUB_KV
    if (kv) {
      const salvo = await kv.get(KV_CHAVE_OAUTH, 'json')
      if (salvo && salvo.clientId && salvo.clientSecret && salvo.refreshToken) {
        return { folderId, modo: 'oauth', fonte: 'kv', ...salvo }
      }
    }
  } catch (err) {
    console.error('Drive: falha ao ler config do KV:', err)
  }

  // 3. Service account (alternativa)
  const raw = ((env && env.GDRIVE_SA_JSON) || '').trim()
  if (!raw) return null
  try {
    const sa = JSON.parse(raw)
    if (!sa.client_email || !sa.private_key) return null
    return { folderId, modo: 'sa', fonte: 'env', email: sa.client_email, privateKey: sa.private_key }
  } catch {
    return null
  }
}

function b64url(bytes) {
  let bin = ''
  const arr = new Uint8Array(bytes)
  for (let i = 0; i < arr.length; i++) bin += String.fromCharCode(arr[i])
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function pemParaPkcs8(pem) {
  const b64 = pem.replace(/-----[^-]+-----/g, '').replace(/\s+/g, '')
  const bin = atob(b64)
  const buf = new Uint8Array(bin.length)
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i)
  return buf.buffer
}

// Cache do token no módulo: isolates reaproveitam enquanto ele vale.
let tokenCache = { token: null, expira: 0, quem: '' }

async function tokenDrive(cfg) {
  const agora = Math.floor(Date.now() / 1000)
  const quem = cfg.modo === 'oauth' ? cfg.clientId : cfg.email
  if (tokenCache.token && tokenCache.quem === quem && tokenCache.expira - 60 > agora) {
    return tokenCache.token
  }

  // ---- Modo OAuth: troca o refresh token por um access token ----
  if (cfg.modo === 'oauth') {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'refresh_token',
        client_id: cfg.clientId,
        client_secret: cfg.clientSecret,
        refresh_token: cfg.refreshToken,
      }).toString(),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || !data.access_token) {
      throw new Error(`token recusado (${res.status}): ${JSON.stringify(data).slice(0, 200)}`)
    }
    tokenCache = { token: data.access_token, expira: agora + (data.expires_in || 3600), quem }
    return data.access_token
  }

  // ---- Modo service account: JWT RS256 assinado no próprio Worker ----
  const enc = new TextEncoder()
  const header = b64url(enc.encode(JSON.stringify({ alg: 'RS256', typ: 'JWT' })))
  const claims = b64url(enc.encode(JSON.stringify({
    iss: cfg.email,
    scope: 'https://www.googleapis.com/auth/drive',
    aud: 'https://oauth2.googleapis.com/token',
    iat: agora,
    exp: agora + 3600,
  })))
  const chave = await crypto.subtle.importKey(
    'pkcs8',
    pemParaPkcs8(cfg.privateKey),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  )
  const assinatura = await crypto.subtle.sign('RSASSA-PKCS1-v1_5', chave, enc.encode(`${header}.${claims}`))
  const jwt = `${header}.${claims}.${b64url(assinatura)}`

  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `grant_type=${encodeURIComponent('urn:ietf:params:oauth:grant-type:jwt-bearer')}&assertion=${jwt}`,
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.access_token) {
    throw new Error(`token recusado (${res.status}): ${JSON.stringify(data).slice(0, 200)}`)
  }
  tokenCache = { token: data.access_token, expira: agora + (data.expires_in || 3600), quem }
  return data.access_token
}

// Diagnóstico: diz se a config está presente e testa token + acesso à pasta.
// Não expõe valores de secrets — só o modo, booleans e a mensagem de erro.
export async function diagnosticoDrive(env) {
  const folderId = ((env && env.GDRIVE_FOLDER_ID) || '').trim()
  const temOauth = Boolean(env && env.GDRIVE_CLIENT_ID && env.GDRIVE_CLIENT_SECRET && env.GDRIVE_REFRESH_TOKEN)
  const temSa = Boolean(env && env.GDRIVE_SA_JSON)
  const cfg = await configDe(env)
  const base = { folderId: folderId || null, secretsOauth: temOauth, secretSa: temSa, configValida: Boolean(cfg), modo: cfg ? cfg.modo : null, fonte: cfg ? cfg.fonte : null }
  if (!cfg) return { ...base, teste: 'config incompleta — nada a testar' }
  try {
    const token = await tokenDrive(cfg)
    const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(cfg.folderId)}?fields=id,name&supportsAllDrives=true`, {
      headers: { Authorization: `Bearer ${token}` },
    })
    const corpo = await res.text()
    if (!res.ok) return { ...base, teste: `token ok, mas pasta inacessível (${res.status}): ${corpo.slice(0, 200)}` }
    return { ...base, teste: 'ok', pasta: JSON.parse(corpo).name }
  } catch (err) {
    return { ...base, teste: `falhou: ${err && err.message ? err.message : String(err)}` }
  }
}

// Grava as credenciais OAuth no KV — mas só depois de provar que funcionam:
// troca o refresh token por um access token E acessa a pasta de destino.
// Isso é também a barreira de segurança: só quem tem credenciais válidas com
// acesso à pasta do portal consegue gravar. Credencial inválida não entra.
export async function salvarConfigDrive(env, corpo) {
  const kv = env && env.CONTENT_HUB_KV
  if (!kv) return { ok: false, erro: 'KV não vinculado.' }
  const folderId = ((env && env.GDRIVE_FOLDER_ID) || '').trim()
  if (!folderId) return { ok: false, erro: 'GDRIVE_FOLDER_ID ausente no Worker.' }

  const clientId = String((corpo && corpo.clientId) || '').trim()
  const clientSecret = String((corpo && corpo.clientSecret) || '').trim()
  const refreshToken = String((corpo && corpo.refreshToken) || '').trim()
  if (!clientId || !clientSecret || !refreshToken) {
    return { ok: false, erro: 'Envie clientId, clientSecret e refreshToken.' }
  }

  const cfg = { folderId, modo: 'oauth', clientId, clientSecret, refreshToken }
  let token
  try {
    tokenCache = { token: null, expira: 0, quem: '' } // não reaproveitar token de outra credencial
    token = await tokenDrive(cfg)
  } catch (err) {
    return { ok: false, erro: `Credenciais recusadas pelo Google: ${err.message}` }
  }
  const res = await fetch(`https://www.googleapis.com/drive/v3/files/${encodeURIComponent(folderId)}?fields=id,name&supportsAllDrives=true`, {
    headers: { Authorization: `Bearer ${token}` },
  })
  if (!res.ok) {
    return { ok: false, erro: `Credenciais válidas, mas sem acesso à pasta (${res.status}).` }
  }
  const pasta = await res.json().catch(() => ({}))

  await kv.put(KV_CHAVE_OAUTH, JSON.stringify({ clientId, clientSecret, refreshToken }))
  return { ok: true, pasta: pasta.name || folderId, fonte: 'kv' }
}

// Copia um objeto do R2 para a pasta do Drive (upload retomável, em stream —
// não carrega o vídeo inteiro na memória). Devolve uma descrição do resultado
// e lança erro quando falha (quem chama decide se loga ou propaga).
export async function enviarParaDriveCore(env, bucket, key) {
  const cfg = await configDe(env)
  if (!cfg) return 'sem config — nada enviado'
  if (!bucket) return 'sem bucket — nada enviado'
  {
    const obj = await bucket.get(key)
    if (!obj) return `objeto não encontrado no R2: ${key}`
    const contentType = (obj.httpMetadata && obj.httpMetadata.contentType) || 'application/octet-stream'
    if (!/^video\//i.test(contentType)) return `ignorado (não é vídeo: ${contentType})`
    const nome = (obj.customMetadata && obj.customMetadata.originalName) || key.split('/').pop()

    const token = await tokenDrive(cfg)

    // 1. abre a sessão de upload retomável no Drive
    const inicio = await fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&supportsAllDrives=true', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json; charset=UTF-8',
        'X-Upload-Content-Type': contentType,
        'X-Upload-Content-Length': String(obj.size),
      },
      body: JSON.stringify({ name: nome, parents: [cfg.folderId] }),
    })
    if (!inicio.ok) {
      throw new Error(`sessão recusada (${inicio.status}): ${(await inicio.text()).slice(0, 300)}`)
    }
    const destino = inicio.headers.get('Location')
    if (!destino) throw new Error('resposta do Drive sem Location')

    // 2. manda os bytes direto do R2 (FixedLengthStream dá o Content-Length
    // que o Drive exige, sem bufferizar o arquivo)
    const fluxo = new FixedLengthStream(obj.size)
    const bombear = obj.body.pipeTo(fluxo.writable)
    const envio = await fetch(destino, {
      method: 'PUT',
      headers: { 'Content-Type': contentType },
      body: fluxo.readable,
    })
    await bombear.catch(() => {})
    if (!envio.ok) {
      throw new Error(`upload falhou (${envio.status}): ${(await envio.text()).slice(0, 300)}`)
    }
    return `ok: "${nome}" copiado (${obj.size} bytes)`
  }
}

// Versão para rodar em segundo plano (waitUntil): nunca lança — o upload do
// usuário não pode falhar por causa do espelhamento; erros vão para o log.
export async function enviarParaDrive(env, bucket, key) {
  try {
    const r = await enviarParaDriveCore(env, bucket, key)
    console.log(`Drive: ${key}: ${r}`)
  } catch (err) {
    console.error(`Drive: falha ao espelhar ${key}:`, err && err.message ? err.message : err)
  }
}
