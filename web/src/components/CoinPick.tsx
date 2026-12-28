import { useApp } from '../store'
import { CRYPTO, type CurrencyCode } from '../lib/currencies'
import { fmtMoney } from '../lib/format'
import { Coin } from './ui'

/** Выбор монеты из баланса. hint: подпись вместо остатка, например цена в этой монете */
export function CoinPick({ value, onChange, hint }: { value: CurrencyCode; onChange: (c: CurrencyCode) => void; hint?: (c: CurrencyCode, have: number) => { text: string; bad?: boolean } }) {
  const { balance } = useApp()
  return (
    <div className="list">
      {CRYPTO.map((c) => {
        const have = balance?.balances.find((b) => b.currency === c.code)?.amount ?? 0
        const h = hint?.(c.code, have) ?? { text: fmtMoney(have, c.code), bad: !have }
        return (
          <button key={c.code} className={`list-item pick ${value === c.code ? 'on' : ''}`} style={{ opacity: h.bad ? 0.5 : 1 }} onClick={() => onChange(c.code)} aria-pressed={value === c.code}>
            <Coin code={c.code} size="sm" />
            <div className="grow">
              <div className="title">{c.code}</div>
              <div className="sub">На балансе {fmtMoney(have, c.code)}</div>
            </div>
            {hint && <div style={{ fontWeight: 600 }}>{h.text}</div>}
            <span className="radio" />
          </button>
        )
      })}
    </div>
  )
}
