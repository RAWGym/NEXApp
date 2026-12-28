import { useEffect } from 'react'
import { useApp } from '../store'
import { Coin, TopBar, Wave } from '../components/ui'
import { IChat, IDownLeft, IEye, IEyeOff, IScan, IUp, IWallet } from '../components/Icons'
import { crossRate, type Market } from '../lib/market'
import { CRYPTO } from '../lib/currencies'
import { fmtAmount, fmtDate, fmtMoney } from '../lib/format'
import type { Balance as BalanceData, BalanceOp, OpKind } from '../lib/api'
import { CONFIG } from '../config'
import { openTgLink } from '../lib/tg'

/** Стоимость всех монет на балансе в тенге по текущему курсу */
export const balanceTotal = (b: BalanceData, m: Market) => b.balances.reduce((s, x) => s + x.amount * crossRate(m, x.currency, 'KZT'), 0)

/** Главные действия с балансом */
export function WalletActions() {
  const { push } = useApp()
  return (
    <div className="actions rise-2">
      <button className="action main" onClick={() => push({ name: 'transfer' })}>
        <IUp />
        Перевести
      </button>
      <button className="action" onClick={() => push({ name: 'scan' })}>
        <IScan />
        Оплатить QR
      </button>
      <button className="action" onClick={() => push({ name: 'receive' })}>
        <IDownLeft />
        Получить
      </button>
    </div>
  )
}
const opTitle = (o: BalanceOp) => (o.kind === 'admin' ? (o.delta > 0 ? 'Начисление' : 'Списание') : o.title || (o.kind === 'payment' ? 'Оплата' : 'Перевод'))
const OP_SUB: Record<OpKind, string> = { admin: '', transfer_out: 'Перевод · ', transfer_in: 'Поступление · ', payment: 'Оплата · ' }

export function Balance() {
  const { pop, balance, balanceError, refreshBalance, market, hideAmounts, setHideAmounts } = useApp()
  useEffect(() => {
    refreshBalance()
  }, [refreshBalance])
  const hide = (s: string) => (hideAmounts ? '••••' : s)

  return (
    <div className="screen sub">
      <TopBar title="Мой баланс" onBack={pop} />
      {!balance ? (
        balanceError ? (
          <div className="empty">
            <IWallet size={44} />
            <div>Не удалось загрузить баланс</div>
            <button className="btn btn-ghost btn-sm" style={{ margin: '16px auto 0' }} onClick={refreshBalance}>
              Повторить
            </button>
          </div>
        ) : (
          <div className="skeleton" style={{ height: 130, borderRadius: 26 }} />
        )
      ) : (
        <>
          <div className="hero rise">
            <Wave className="wave" />
            <div style={{ position: 'relative' }}>
              <div className="row small" style={{ gap: 6, color: 'rgba(234,225,215,0.75)' }}>
                Всего по текущему курсу
                <button onClick={() => setHideAmounts(!hideAmounts)} aria-label="Скрыть суммы" style={{ display: 'flex' }}>
                  {hideAmounts ? <IEyeOff size={18} /> : <IEye size={18} />}
                </button>
              </div>
              <div className="big mt8">{hide(`${fmtAmount(balanceTotal(balance, market), 'KZT')} ₸`)}</div>
            </div>
          </div>

          <WalletActions />

          <h2 className="section">Монеты</h2>
          <div className="list stagger">
            {CRYPTO.map((c) => {
              const amount = balance.balances.find((b) => b.currency === c.code)?.amount ?? 0
              return (
                <div key={c.code} className="list-item">
                  <Coin code={c.code} />
                  <div className="grow">
                    <div className="title">{c.code}</div>
                    <div className="sub">{c.name}</div>
                  </div>
                  <div className="right">
                    <div style={{ fontWeight: 600 }} className={amount ? '' : 'faint'}>{hide(fmtMoney(amount, c.code))}</div>
                    {!!amount && <div className="xs faint" style={{ marginTop: 2 }}>≈ {hide(`${fmtAmount(amount * crossRate(market, c.code, 'KZT'), 'KZT')} ₸`)}</div>}
                  </div>
                </div>
              )
            })}
          </div>

          <button className="btn btn-ghost mt16" onClick={() => openTgLink(`https://t.me/${CONFIG.supportUsername}`)}>
            <IChat size={18} /> Написать в поддержку
          </button>

          <h2 className="section">История</h2>
          {balance.ops.length ? (
            <div className="list stagger">
              {balance.ops.map((o) => (
                <div key={o.id} className="list-item">
                  <Coin code={o.currency} size="sm" />
                  <div className="grow">
                    <div className="title">{opTitle(o)}</div>
                    <div className="sub">{OP_SUB[o.kind]}{fmtDate(o.created_at)}</div>
                    {o.note && <div className="sub" style={{ overflowWrap: 'anywhere' }}>«{o.note}»</div>}
                  </div>
                  <div className="right">
                    <div style={{ fontWeight: 600 }} className={o.delta > 0 ? 'green' : ''}>{hide(`${o.delta > 0 ? '+' : ''}${fmtMoney(o.delta, o.currency)}`)}</div>
                    <div className="xs faint" style={{ marginTop: 2 }}>Остаток {hide(fmtMoney(o.balance_after, o.currency))}</div>
                  </div>
                </div>
              ))}
            </div>
          ) : (
            <div className="card small muted">Здесь появятся переводы, оплаты и начисления</div>
          )}
        </>
      )}
    </div>
  )
}
