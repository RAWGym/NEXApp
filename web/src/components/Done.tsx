import type { ReactNode } from 'react'

/** Экран успешной операции */
export function Done({ title, amount, sub, onClose }: { title: string; amount: string; sub?: ReactNode; onClose: () => void }) {
  return (
    <div className="screen sub done-screen">
      <div className="done-ring pop-in">
        <svg className="check-draw" width="52" height="52" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="m5 12.5 4.5 4.5L19 7.5" />
        </svg>
      </div>
      <div className="muted mt24">{title}</div>
      <div className="big mt8">{amount}</div>
      {sub && <div className="small muted mt8">{sub}</div>}
      <button className="btn btn-primary done-btn" onClick={onClose}>
        Готово
      </button>
    </div>
  )
}
