import { cn } from '../../lib/cn'
import { FileQuestion } from 'lucide-react'

export function EmptyState({ icon: Icon = FileQuestion, title, description, action, className }) {
  return (
    <div className={cn('flex flex-col items-center justify-center py-16 px-6 text-center', className)}>
      <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-elevated text-mute">
        <Icon size={28} strokeWidth={1.5} />
      </div>
      <h3 className="text-heading-sm text-ink mb-1">{title}</h3>
      {description && <p className="text-sm text-mute max-w-sm">{description}</p>}
      {action && (
        <div className="mt-5 flex flex-col items-center">
          <div className="mb-1.5 flex items-center gap-1 -rotate-3 text-faint">
            <span className="font-hand text-lg leading-none">comece por aqui</span>
            <svg viewBox="0 0 24 24" className="h-5 w-5 rotate-90" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">
              <path d="M3 20 C 6 14, 10 9, 18 5" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M18 5 L 12 5" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
              <path d="M18 5 L 18 11" stroke="currentColor" fill="none" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </div>
          {action}
        </div>
      )}
    </div>
  )
}
