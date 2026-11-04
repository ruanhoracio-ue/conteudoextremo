import { useBancoStatus } from '../../store/useStore'
import { AlertTriangle } from 'lucide-react'
import { useState } from 'react'
import { Sidebar } from './Sidebar'

export function AppShell({ activePage, onNavigate, children }) {
  const [collapsed, setCollapsed] = useState(false)

  return (
    <div className="ds-app flex h-screen overflow-hidden bg-canvas text-body antialiased">
      <Sidebar
        activePage={activePage}
        onNavigate={onNavigate}
        collapsed={collapsed}
        onToggleCollapse={() => setCollapsed(!collapsed)}
      />
      <main className="flex-1 overflow-y-auto custom-scrollbar relative">
        <AvisoBanco />
        <div className="mx-auto max-w-container-wide px-6 py-6 lg:px-8">
          {children}
        </div>
      </main>
    </div>
  )
}

// Aviso quando o banco não responde: antes o app ficava simplesmente vazio e
// parecia que os dados tinham sumido. Some sozinho quando a leitura volta.
function AvisoBanco() {
  const { loaded, erroBanco } = useBancoStatus()
  if (!loaded || !erroBanco) return null
  return (
    <div role="alert" className="flex items-start gap-3 border-b border-amber-200 bg-amber-50 px-6 py-3 text-sm text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 lg:px-8">
      <AlertTriangle size={18} className="mt-0.5 shrink-0" />
      <div>
        <p className="font-semibold">O banco de dados não está respondendo.</p>
        <p className="text-[13px] opacity-90">
          Nada foi apagado: as listas aparecem vazias só porque a leitura falhou. O app tenta de novo a cada 20 segundos e volta ao normal sozinho.
        </p>
      </div>
    </div>
  )
}
