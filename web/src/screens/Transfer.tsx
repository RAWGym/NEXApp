import { useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { Sheet, Spinner, TopBar, useToast } from '../components/ui'
import { CoinPick } from '../components/CoinPick'
import { Done } from '../components/Done'
import { VerifiedBadge } from '../components/Icons'
import { api, ApiError, type Recipient } from '../lib/api'
import { cur, type CurrencyCode } from '../lib/currencies'
import { crossRate } from '../lib/market'
import { fmtAmount, fmtMoney } from '../lib/format'
import { haptic } from '../lib/tg'

/** Перевод другому клиенту: по телефону, почте или QR (тогда передан code) */
export function Transfer({ code }: { code?: string }) {
  const { user, pop, push, balance, refreshBalance, market } = useApp()
  const toast = useToast()
  const [by, setBy] = useState<'phone' | 'email'>('phone')
  const [to, setTo] = useState('')
  const [who, setWho] = useState<Recipient | null>(null)
  const [coin, setCoin] = useState<CurrencyCode>(balance?.balances[0]?.currency ?? 'USDT')
  const [v, setV] = useState('')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [ask, setAsk] = useState(false)
  const [done, setDone] = useState<{ name: string; amount: string } | null>(null)
  // Один ключ на одни и те же параметры: повтор после обрыва связи не отправит деньги дважды
  const req = useRef({ key: '', id: '' })

  const fail = (e: unknown) => {
    haptic('error')
    toast((e as Error).message)
    if (e instanceof ApiError && e.data.code === 'profile') push({ name: 'personal' })
  }
  const find = async (kind: 'phone' | 'email' | 'code', value: string) => {
    setBusy(true)
    try {
      setWho(await api.findRecipient(kind, value))
      haptic('success')
    } catch (e) {
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  useEffect(() => {
    refreshBalance()
    if (code) find('code', code)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [code])

  const dp = cur(coin).decimals
  const amount = v.replace(/\s/g, '').replace(',', '.')
  const valid = new RegExp(`^\\d{1,12}(\\.\\d{1,${dp}})?$`).test(amount) && Number(amount) > 0
  const have = balance?.balances.find((b) => b.currency === coin)?.amount ?? 0
  const enough = Number(amount) <= have
  const ready = by === 'phone' ? to.replace(/\D/g, '').length >= 10 : /^\S+@\S+\.\S+$/.test(to.trim())

  const send = async () => {
    const key = [who!.ref, coin, amount].join('|')
    if (req.current.key !== key) req.current = { key, id: crypto.randomUUID() }
    setBusy(true)
    try {
      const r = await api.transfer({ ref: who!.ref, currency: coin, amount, note: note.trim() || undefined, request_id: req.current.id })
      haptic('success')
      setAsk(false)
      setDone({ name: r.name, amount: fmtMoney(Number(amount), coin) })
      refreshBalance()
    } catch (e) {
      setAsk(false)
      fail(e)
      // после обрыва связи перевод мог пройти: показываем настоящий остаток
      refreshBalance()
    } finally {
      setBusy(false)
    }
  }

  if (done) return <Done title="Перевод отправлен" amount={done.amount} sub={`Получатель: ${done.name}`} onClose={pop} />

  return (
    <div className="screen sub">
      <TopBar title="Перевести" onBack={pop} />
      {!who ? (
        code ? (
          <div className="empty">{busy ? <Spinner /> : <button className="btn btn-ghost btn-sm" style={{ margin: '0 auto' }} onClick={() => find('code', code)}>Найти получателя ещё раз</button>}</div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault()
              if (ready && !busy) find(by, to.trim())
            }}
          >
            <div className="segment">
              {(['phone', 'email'] as const).map((k) => (
                <button key={k} type="button" className={by === k ? 'on' : ''} onClick={() => (setBy(k), setTo(''))}>
                  {k === 'phone' ? 'По телефону' : 'По почте'}
                </button>
              ))}
            </div>
            <label className="field">
              <span>{by === 'phone' ? 'Номер получателя в NEX' : 'Почта получателя в NEX'}</span>
              {by === 'phone' ? (
                <input key="p" className="input" type="tel" value={to} onChange={(e) => setTo(e.target.value)} placeholder="+7 700 000 00 00" maxLength={20} />
              ) : (
                <input key="e" className="input" type="email" autoCapitalize="none" value={to} onChange={(e) => setTo(e.target.value)} placeholder="name@mail.kz" maxLength={120} />
              )}
            </label>
            {by === 'email' && !user?.email_enabled && <p className="xs faint" style={{ margin: '8px 4px 0' }}>Привязка почты скоро появится. Пока переводите по телефону или QR.</p>}
            <button className="btn btn-primary mt16" disabled={!ready || busy}>{busy ? <Spinner /> : 'Продолжить'}</button>
            <button type="button" className="btn btn-ghost mt12" onClick={() => push({ name: 'scan' })}>Сканировать QR</button>
          </form>
        )
      ) : (
        <>
          <div className="card row rise">
            <div className="coin lg" style={{ background: 'linear-gradient(140deg,#8f2434,#5b0f1f)' }}>{who.name[0]}</div>
            <div className="grow">
              <div className="row" style={{ gap: 6, fontWeight: 600, fontSize: 17 }}>
                {who.name} {who.verified && <VerifiedBadge size={18} />}
              </div>
              <div className="small muted">Проверьте, что это нужный человек</div>
            </div>
            {!code && <button className="link-btn" onClick={() => setWho(null)}>Сменить</button>}
          </div>
          <label className="amount-field">
            <input inputMode="decimal" value={v} onChange={(e) => setV(e.target.value)} placeholder="0" maxLength={20} aria-label="Сумма" autoFocus />
            <span>{coin}</span>
          </label>
          <div className={`small amount-note ${v && (!valid || !enough) ? 'red' : 'muted'}`}>
            {v && !valid ? `До ${dp} знаков после запятой` : v && !enough ? 'Недостаточно средств' : `≈ ${fmtAmount(Number(valid ? amount : 0) * crossRate(market, coin, 'KZT'), 'KZT')} ₸`}
          </div>
          <CoinPick value={coin} onChange={setCoin} />
          <label className="field">
            <span>Сообщение (необязательно)</span>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} maxLength={100} />
          </label>
          <button className="btn btn-primary mt16" disabled={!valid || !enough || busy} onClick={() => setAsk(true)}>Продолжить</button>
        </>
      )}
      <Sheet open={ask} onClose={() => !busy && setAsk(false)} title="Подтвердите перевод">
        <div className="kv"><span className="k">Получатель</span><span className="v">{who?.name}</span></div>
        <div className="kv"><span className="k">Сумма</span><span className="v">{fmtMoney(Number(amount), coin)}</span></div>
        <div className="kv"><span className="k">Комиссия</span><span className="v">0</span></div>
        {note.trim() && <div className="kv"><span className="k">Сообщение</span><span className="v">{note.trim()}</span></div>}
        <p className="xs faint">Перевод приходит сразу, отменить его нельзя.</p>
        <button className="btn btn-primary mt8" disabled={busy} onClick={send}>{busy ? <Spinner /> : 'Отправить'}</button>
      </Sheet>
    </div>
  )
}
