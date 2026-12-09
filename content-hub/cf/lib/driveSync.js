// Espelha vídeos do R2 para uma pasta do Google Drive, logo após o upload.
//
// Config no Worker:
//   GDRIVE_SA_JSON   (secret) — o JSON completo da service account do Google
//                     Cloud (wrangler secret put GDRIVE_SA_JSON, ou painel).
//   GDRIVE_FOLDER_ID (var em wrangler.jsonc) — id da pasta de destino no Drive.
//
// A pasta precisa estar compartilhada com o e-mail da service account
// (como Editor). Sem a config completa, nada acontece: o upload segue normal.
// Só arquivos de vídeo (content-type video/*) são espelhados.
//
// Veja o passo a passo em docs/drive-sync.md.

function configDe(env) {
  const folderId = ((env && env.GDRIVE_FOLDER_ID) || '').trim()
  const raw = ((env && env.GDRIVE_SA_JSON) || '').trim()
  if (!folderId || !raw) return null
  try {
    const sa = JSON.parse(raw)
    if (!sa.client_email || !sa.private_key) return null
    return { folderId, email: sa.client_email, privateKey: sa.private_key }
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

// Token OAuth da service account (JWT RS256 assinado no próprio Worker).
// Cache no módulo: isolates reaproveitam o token enquanto ele vale.
let tokenCache = { token: null, expira: 0, email: '' }

async function tokenDrive(cfg) {
  const agora = Math.floor(Date.now() / 1000)
  if (tokenCache.token && tokenCache.email === cfg.email && tokenCache.expira - 60 > agora) {
    return tokenCache.token
  }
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
  tokenCache = { token: data.access_token, expira: agora + (data.expires_in || 3600), email: cfg.email }
  return data.access_token
}

// Copia um objeto do R2 para a pasta do Drive (upload retomável, em stream —
// não carrega o vídeo inteiro na memória). Erros só vão para o log: o upload
// do usuário nunca falha por causa do espelhamento.
export async function enviarParaDrive(env, bucket, key) {
  const cfg = configDe(env)
  if (!cfg || !bucket) return
  try {
    const obj = await bucket.get(key)
    if (!obj) return
    const contentType = (obj.httpMetadata && obj.httpMetadata.contentType) || 'application/octet-stream'
    if (!/^video\//i.test(contentType)) return // só vídeos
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
    console.log(`Drive: "${nome}" copiado para a pasta (${obj.size} bytes)`)
  } catch (err) {
    console.error(`Drive: falha ao espelhar ${key}:`, err && err.message ? err.message : err)
  }
}
