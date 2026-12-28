import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { Spinner, TopBar, Wave, useToast } from '../components/ui'
import { CoinPick } from '../components/CoinPick'
import { Done } from '../components/Done'
import { api, ApiError, type Invoice } from '../lib/api'
import type { CurrencyCode } from '../lib/currencies'
import { fmtAmount, fmtMoney } from '../lib/format'
import { haptic } from '../lib/tg'

const CLOSED: Record<string, string> = { paid: 'Этот счёт уже оплачен', cancelled: 'Касса отменила счёт', expired: 'Срок счёта истёк. Попросите новый QR.' }

/** Оплата счёта кассы с баланса */
export function Pay({ code }: { code: string }) {
  const { pop, push, balance, refreshBalance } = useApp()
  const toast = useToast()
  const [inv, setInv] = useState<Invoice | null>(null)
  const [err, setErr] = useState('')
  const [picked, setPicked] = useState<CurrencyCode | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const req = useRef(crypto.randomUUID())

  const load = useCallback(async () => {
    try {
      setInv(await api.invoice(code))
      setErr('')
    } catch (e) {
      setErr((e as Error).message)
    }
  }, [code])
  // Цена в монетах обновляется вместе с курсом, пока счёт открыт
  useEffect(() => {
    refreshBalance()
    load()
    const t = setInterval(load, 30_000)
    return () => clearInterval(t)
  }, [load, refreshBalance])

  if (done) return <Done title="Оплачено" amount={done} sub={inv?.title || 'Касса NEX'} onClose={pop} />

  const have = (c: CurrencyCode) => balance?.balances.find((b) => b.currency === c)?.amount ?? 0
  const price = (c: CurrencyCode) => inv?.quotes?.[c]
  const enough = (c: CurrencyCode) => price(c) != null && have(c) >= price(c)!
  const coin = picked ?? balance?.balances.find((b) => enough(b.currency))?.currency ?? 'USDT'

  const pay = async () => {
    const amount = price(coin)!
    setBusy(true)
    try {
      await api.payInvoice(code, { currency: coin, amount, request_id: req.current })
      haptic('success')
      setDone(fmtMoney(amount, coin))
      refreshBalance()
    } catch (e) {
      haptic('error')
      toast((e as Error).message)
      if (e instanceof ApiError && e.data.code === 'profile') push({ name: 'personal' })
      else load()
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="screen sub">
      <TopBar title="Оплата" onBack={pop} />
      {!inv ? (
        err ? (
          <div className="empty">
            {err}
            <button className="btn btn-ghost btn-sm" style={{ margin: '16px auto 0' }} onClick={load}>Повторить</button>
          </div>
        ) : (
          <div className="skeleton" style={{ height: 130, borderRadius: 26 }} />
        )
      ) : (
        <>
          <div className="hero rise" style={{ textAlign: 'center' }}>
            <Wave className="wave" />
            <div style={{ position: 'relative' }}>
              <div className="small" style={{ color: 'rgba(234,225,215,0.75)', overflowWrap: 'anywhere' }}>{inv.title || 'Касса NEX'}</div>
              <div className="big mt8">{fmtAmount(inv.amount_kzt, 'KZT')} ₸</div>
            </div>
          </div>
          {inv.status !== 'new' ? (
            <div className="empty">{CLOSED[inv.status]}</div>
          ) : !inv.quotes ? (
            <div className="empty">Курс временно недоступен. Подождите минуту, экран обновится сам.</div>
          ) : (
            <>
              <h2 className="section">Чем оплатить</h2>
              <CoinPick value={coin} onChange={setPicked} hint={(c) => ({ text: price(c) != null ? fmtMoney(price(c)!, c) : '', bad: !enough(c) })} />
              <button className="btn btn-primary mt16" disabled={busy || !enough(coin)} onClick={pay}>
                {busy ? <Spinner /> : enough(coin) ? `Оплатить ${fmtMoney(price(coin)!, coin)}` : 'Недостаточно средств'}
              </button>
              <p className="xs faint" style={{ textAlign: 'center' }}>Без комиссии. Спишется ровно та сумма, что на кнопке.</p>
            </>
          )}
        </>
      )}
    </div>
  )
}
