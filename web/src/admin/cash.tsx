import { useCallback, useEffect, useState } from 'react'
import { api, type CashInvoice } from './api'
import type { PageProps } from './pages'
import { Confirm, Ico, Skel, dt, kzt, nf, useToast, userName } from './ui'
import { QrCode } from '../components/QrCode'
import { CRYPTO } from '../lib/currencies'

const ST: Record<CashInvoice['status'], [string, string]> = { new: ['new', 'Ждёт оплаты'], paid: ['completed', 'Оплачен'], cancelled: ['cancelled', 'Отменён'], expired: ['rejected', 'Истёк'] }
const paidText = (i: CashInvoice) => (i.paid_amount != null ? `${nf(i.paid_amount, CRYPTO.find((c) => c.code === i.paid_currency)?.decimals ?? 8)} ${i.paid_currency}` : '')

/** Касса: сотрудник вводит сумму, клиент сканирует QR и платит с баланса */
export function Cash({ me, tick }: PageProps) {
  const toast = useToast()
  const [rows, setRows] = useState<CashInvoice[] | null>(null)
  const [cur, setCur] = useState<CashInvoice | null>(null)
  const [sum, setSum] = useState('')
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(false)
  const n = Number(sum.replace(/\D/g, ''))

  const load = useCallback(() => {
    api.cash().then((r) => setRows(r.rows)).catch((e) => toast({ title: (e as Error).message, kind: 'bad' }))
  }, [toast])
  useEffect(load, [load, tick])

  // Пока QR на экране, статус проверяется каждые 2 секунды
  const code = cur?.status === 'new' ? cur.code : null
  useEffect(() => {
    if (!code) return
    let stop = false
    let t = 0
    const poll = async () => {
      try {
        const r = await api.cashOne(code)
        if (stop) return
        if (r.status !== 'new') {
          setCur(r)
          load()
          if (r.status === 'paid') toast({ title: `Оплачено ${kzt(r.amount_kzt)}`, text: paidText(r), kind: 'good' })
          return
        }
      } catch {
        /* нет связи: повторим */
      }
      if (!stop) t = window.setTimeout(poll, 2000)
    }
    t = window.setTimeout(poll, 2000)
    return () => {
      stop = true
      clearTimeout(t)
    }
  }, [code, load, toast])

  const create = async () => {
    setBusy(true)
    try {
      setCur(await api.cashCreate(n, title.trim()))
      setSum('')
      setTitle('')
      load()
    } catch (e) {
      toast({ title: (e as Error).message, kind: 'bad' })
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="grid">
      <div className="card s5 rise cash">
        {!cur ? (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault()
              if (n && !busy) create()
            }}
          >
            <div className="card__title">Новый счёт</div>
            <input className="input cash__sum" inputMode="numeric" placeholder="0 ₸" value={n ? nf(n) : ''} onChange={(e) => setSum(e.target.value)} aria-label="Сумма в тенге" maxLength={12} autoFocus />
            <input className="input" placeholder="За что (увидит клиент)" value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} />
            <button className="btn primary block" disabled={n < 100 || n > 5_000_000 || busy}>{busy ? <span className="spinner" /> : 'Показать QR'}</button>
            <div className="muted xs">От 100 до 5 000 000 ₸. Клиент сам выберет монету, сумма пересчитается по курсу. QR действует 15 минут.</div>
          </form>
        ) : (
          <div className="cash__show">
            <div className="cash__big">{kzt(cur.amount_kzt)}</div>
            <div className="muted sm" style={{ overflowWrap: 'anywhere' }}>{cur.title || 'Касса NEX'}</div>
            {cur.status === 'new' ? (
              <>
                <div className="cash__qr"><QrCode text={cur.url} size={260} /></div>
                <div className="muted sm">Клиент открывает NEX и нажимает «Оплатить QR»</div>
                <button className="btn danger" onClick={() => setAsk(true)}>Отменить счёт</button>
              </>
            ) : (
              <>
                <div className={`cash__res ${cur.status === 'paid' ? 'good' : 'bad'}`}>{cur.status === 'paid' ? <Ico.check /> : <Ico.x />}</div>
                <b>{ST[cur.status][1]}{cur.status === 'paid' ? `: ${paidText(cur)}` : ''}</b>
                {cur.payer && <div className="muted sm">{userName(cur.payer)}</div>}
              </>
            )}
            {cur.status !== 'new' && <button className="btn primary" onClick={() => setCur(null)}>Новый счёт</button>}
          </div>
        )}
      </div>
      <div className="card flat s7 rise">
        <div className="table-wrap">
          <table className="t">
            <thead><tr><th>Сумма</th><th>Статус</th><th>Клиент</th><th>Кассир</th><th>Создан</th></tr></thead>
            <tbody>
              {(rows ?? []).map((i) => (
                <tr key={i.code} onClick={() => setCur(i)}>
                  <td><b>{kzt(i.amount_kzt)}</b><div className="sub">{paidText(i) || i.title}</div></td>
                  <td><span className={`st ${ST[i.status][0]}`}>{ST[i.status][1]}</span></td>
                  <td>{i.payer && me.perms.includes('users.read') ? userName(i.payer) : ''}</td>
                  <td className="muted">{i.cashier ?? ''}</td>
                  <td className="muted">{dt(i.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!rows ? <div style={{ padding: 20 }}><Skel h={200} /></div> : !rows.length && <div className="empty">Счетов пока нет</div>}
        </div>
      </div>
      {ask && cur && (
        <Confirm
          title="Отменить счёт?"
          text="Клиент больше не сможет его оплатить."
          okText="Отменить счёт"
          danger
          onOk={async () => {
            try {
              await api.cashCancel(cur.code)
              setCur(null)
              load()
            } catch (e) {
              toast({ title: (e as Error).message, kind: 'bad' })
            }
          }}
          onClose={() => setAsk(false)}
        />
      )}
    </div>
  )
}
