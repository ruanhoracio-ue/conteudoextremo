import { VideosCurtosTab } from './VideosCurtosTab'
import { STAGES_VIDEOS_CURTOS } from '../../lib/agendamento'

// Reels Teste: mesmo fluxo dos Vídeos Curtos (com "Agendado"), em tabela própria
// (reels_teste no Supabase), com preferências e anexos separados.
const CONFIG_REELS_TESTE = {
  collection: 'reelsTeste',
  scope: 'reels-teste',
  tipo: 'Reel Teste',
  novo: 'Novo Reel',
  csv: 'reels-teste',
  attachmentsType: 'reelsTeste',
  vazioTitulo: 'Nenhum reel encontrado',
  vazioDescricao: 'Adicione um novo reel ou ajuste os filtros.',
  redes: [], // sem sub-abas TikTok/Shorts (a tabela reels_teste não tem as colunas postado_*)
  driveSync: false, // só os Vídeos Curtos espelham para o Google Drive
  stages: STAGES_VIDEOS_CURTOS,
}

export function ReelsTesteTab(props) {
  return <VideosCurtosTab {...props} config={CONFIG_REELS_TESTE} />
}
