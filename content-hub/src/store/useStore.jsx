import { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react'
import { supabase, loadCollection, addItem as addToSupabase, updateItem as updateInSupabase, deleteItem as deleteFromSupabase } from '../lib/supabase'

const StoreContext = createContext(null)

const TABLE_MAP = {
  videosLongos: 'videos_longos',
  videosCurtos: 'videos_curtos',
  videosTiago: 'videos_tiago',
  reelsTeste: 'reels_teste',
  cortes: 'cortes',
  frases: 'frases',
  equipe: 'equipe',
  calendario: 'calendario',
  producao: 'producao',
}

export function StoreProvider({ children }) {
  const [state, setState] = useState({
    videosLongos: [],
    videosCurtos: [],
    videosTiago: [],
    reelsTeste: [],
    cortes: [],
    frases: [],
    equipe: [],
    calendario: [],
    producao: [],
    loaded: false,
    // true quando a última tentativa de ler o banco falhou por completo
    erroBanco: false,
  })

  const loadedRef = useRef(false)

  useEffect(() => {
    if (loadedRef.current) return
    loadedRef.current = true

    const collections = Object.keys(TABLE_MAP)

    // Lê todas as tabelas e aplica o que veio. Tabela que falhou (null) fica
    // como estava; se todas falharam, marca erroBanco para o aviso na tela.
    async function sincronizar() {
      let results
      try {
        results = await Promise.all(collections.map(name => loadCollection(name)))
      } catch (err) {
        console.error('Error syncing store:', err)
        results = collections.map(() => null)
      }
      const todasFalharam = results.every(r => r === null)
      setState(prev => {
        const updated = { ...prev, loaded: true, erroBanco: todasFalharam }
        let changed = prev.loaded !== true || prev.erroBanco !== todasFalharam
        collections.forEach((name, i) => {
          const cloudItems = results[i]
          if (cloudItems === null) return
          if (JSON.stringify(cloudItems) !== JSON.stringify(prev[name])) {
            updated[name] = cloudItems
            changed = true
          }
        })
        return changed ? updated : prev
      })
    }

    // Sincronização entre dispositivos por polling, sem sobrepor pedidos:
    // a próxima leitura só é marcada quando a anterior termina. Com a aba
    // escondida não lê; ao voltar para a aba, lê na hora. Antes era a cada
    // 4 s em toda aba aberta, o que sobrecarregava a instância gratuita.
    const INTERVALO_MS = 20000
    let timer = null
    let rodando = false
    let encerrado = false

    async function ciclo() {
      if (encerrado) return
      if (!rodando && !document.hidden) {
        rodando = true
        try { await sincronizar() } finally { rodando = false }
      }
      if (!encerrado) timer = setTimeout(ciclo, INTERVALO_MS)
    }

    function aoVoltar() {
      if (document.hidden || rodando) return
      clearTimeout(timer)
      ciclo()
    }

    ciclo()
    document.addEventListener('visibilitychange', aoVoltar)
    window.addEventListener('focus', aoVoltar)

    return () => {
      encerrado = true
      clearTimeout(timer)
      document.removeEventListener('visibilitychange', aoVoltar)
      window.removeEventListener('focus', aoVoltar)
    }
  }, [])

  const updateState = useCallback((name, updater) => {
    setState(prev => {
      const newItems = updater(prev[name])
      return {
        ...prev,
        [name]: newItems,
      }
    })
  }, [])

  const addItem = useCallback(async (name, item) => {
    const result = await addToSupabase(name, item)
    if (result) {
      updateState(name, items => [result, ...items])
      return result
    }
    return null
  }, [updateState])

  const updateItem = useCallback(async (name, id, updates) => {
    const result = await updateInSupabase(name, id, updates)
    if (result) {
      updateState(name, items => items.map(i => i.id === id ? result : i))
      return result
    }
    return null
  }, [updateState])

  const deleteItem = useCallback(async (name, id) => {
    const ok = await deleteFromSupabase(name, id)
    if (ok) {
      updateState(name, items => items.filter(i => i.id !== id))
      return true
    }
    return false
  }, [updateState])

  const toggleStage = useCallback(async (name, id, stage, stages) => {
    const theItem = state[name]?.find(i => i.id === id)
    if (!theItem) return

    const currentValue = theItem[stage]
    const newValue = !currentValue
    const updates = {}

    if (newValue) {
      const idx = stages.indexOf(stage)
      for (let i = 0; i <= idx; i++) updates[stages[i]] = true
    } else {
      const idx = stages.indexOf(stage)
      for (let i = idx; i < stages.length; i++) updates[stages[i]] = false
    }

    await updateItem(name, id, updates)
  }, [state, updateItem])

  return (
    <StoreContext.Provider value={{ state, addItem, updateItem, deleteItem, toggleStage }}>
      {children}
    </StoreContext.Provider>
  )
}

// Estado da conexão com o banco, para o aviso no topo do app.
export function useBancoStatus() {
  const ctx = useContext(StoreContext)
  return { loaded: !!ctx?.state?.loaded, erroBanco: !!ctx?.state?.erroBanco }
}

export function useStore() {
  const ctx = useContext(StoreContext)
  return ctx?.state
}

export function useCollection(name) {
  const ctx = useContext(StoreContext)

  const items = ctx?.state?.[name] || []

  const add = useCallback((item) => ctx ? ctx.addItem(name, item) : Promise.resolve(null), [ctx, name])
  const update = useCallback((id, updates) => ctx ? ctx.updateItem(name, id, updates) : Promise.resolve(null), [ctx, name])
  const remove = useCallback((id) => ctx ? ctx.deleteItem(name, id) : Promise.resolve(false), [ctx, name])
  const toggle = useCallback((id, stage, stages) => ctx ? ctx.toggleStage(name, id, stage, stages) : Promise.resolve(), [ctx, name])

  return { items, addItem: add, updateItem: update, deleteItem: remove, toggleStage: toggle }
}

export function useApprovedItems() {
  const state = useStore()
  if (!state) return []
  const approved = []

  ;(state.videosLongos || []).forEach(item => {
    if (item.aprovado) approved.push({ type: 'Vídeo Longo', title: item.tema, id: item.id })
  })
  ;(state.videosCurtos || []).forEach(item => {
    if (item.aprovado) approved.push({ type: 'Vídeo Curto', title: item.titulo, id: item.id })
  })
  ;(state.videosTiago || []).forEach(item => {
    if (item.aprovado) approved.push({ type: 'Vídeo Tiago', title: item.titulo, id: item.id })
  })
  ;(state.cortes || []).forEach(item => {
    if (item.aprovado) approved.push({ type: 'Corte', title: item.titulo, id: item.id })
  })
  ;(state.frases || []).forEach(item => {
    approved.push({ type: 'Frase', title: item.frase?.slice(0, 60) + (item.frase?.length > 60 ? '…' : ''), id: item.id })
  })

  return approved
}
