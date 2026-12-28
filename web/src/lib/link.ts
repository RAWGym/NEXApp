import type { Route } from '../store'

/** Экран по параметру ?startapp= из ссылки, QR или уведомления */
export function startRoute(p: string): Route | null {
  const order = /^order_(\d+)$/.exec(p)
  if (order) return { name: 'order', id: Number(order[1]) }
  const pay = /^pay_([A-Z2-9]{10})$/.exec(p)
  if (pay) return { name: 'pay', code: pay[1] }
  const to = /^to_([A-Z2-9]{5,10})$/.exec(p)
  if (to) return { name: 'transfer', code: to[1] }
  if (p === 'kyc' || p === 'loyalty' || p === 'balance') return { name: p }
  return null
}

/** Содержимое QR: ссылка NEX на счёт кассы или на перевод клиенту */
export function qrRoute(text: string): Route | null {
  let p = ''
  try {
    p = new URL(text).searchParams.get('startapp') ?? ''
  } catch {
    return null
  }
  const r = startRoute(p)
  return r?.name === 'pay' || r?.name === 'transfer' ? r : null
}
