import { useEffect, useRef } from 'react'
import { cn } from '../../lib/cn'

/**
 * Watermark — wordmark gigante e quase invisível no rodapé de uma página.
 * O SVG se ajusta (getBBox) para as bordas visíveis das letras encostarem
 * nas bordas do container, em qualquer largura. Herda a cor do tema via
 * currentColor (text-ink + opacity), então funciona no claro e no escuro.
 */
export function Watermark({ text = 'Conteúdo Extremo', className }) {
  const svgRef = useRef(null)
  const textRef = useRef(null)

  useEffect(() => {
    function fit() {
      const svg = svgRef.current
      const node = textRef.current
      if (!svg || !node) return
      try {
        const b = node.getBBox()
        if (b.width > 0) svg.setAttribute('viewBox', `${b.x} ${b.y} ${b.width} ${b.height}`)
      } catch (e) { /* fonte ainda carregando */ }
    }
    if (document.fonts?.ready) document.fonts.ready.then(fit)
    fit()
    window.addEventListener('resize', fit)
    return () => window.removeEventListener('resize', fit)
  }, [text])

  return (
    <div
      aria-hidden="true"
      className={cn('pointer-events-none select-none text-ink opacity-[0.04] dark:opacity-[0.05] pt-2', className)}
      style={{ lineHeight: 0 }}
    >
      <svg
        ref={svgRef}
        viewBox="0 0 1000 220"
        preserveAspectRatio="xMidYMid meet"
        xmlns="http://www.w3.org/2000/svg"
        style={{ display: 'block', width: '100%', height: 'auto', overflow: 'visible' }}
      >
        <text
          ref={textRef}
          x="500"
          y="170"
          textAnchor="middle"
          fontSize="170"
          fontWeight="700"
          fill="currentColor"
          style={{ fontFamily: "'Geist', sans-serif", letterSpacing: '-0.03em' }}
        >
          {text}
        </text>
      </svg>
    </div>
  )
}
