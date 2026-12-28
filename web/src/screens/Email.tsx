import { useState } from 'react'
import { useApp } from '../store'
import { Spinner, TopBar, useToast } from '../components/ui'
import { api } from '../lib/api'
import { haptic } from '../lib/tg'

/** Привязка почты: после подтверждения кодом на неё можно получать переводы */
export function Email() {
  const { user, setUser, pop } = useApp()
  const toast = useToast()
  const [email, setEmail] = useState(user?.email ?? '')
  const [code, setCode] = useState('')
  const [sent, setSent] = useState(false)
  const [busy, setBusy] = useState(false)
  const run = async (f: () => Promise<void>) => {
    setBusy(true)
    try {
      await f()
      haptic('success')
    } catch (e) {
      haptic('error')
      toast((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const value = email.trim().toLowerCase()
  return (
    <div className="screen sub">
      <TopBar title="Почта" onBack={pop} />
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (!sent) run(async () => (await api.emailStart(value), setSent(true)))
          else
            run(async () => {
              setUser(await api.emailVerify(value, code))
              toast('Почта подтверждена')
              pop()
            })
        }}
      >
        <p className="small muted" style={{ margin: '0 4px' }}>На подтверждённую почту другие клиенты смогут отправлять вам переводы.</p>
        <label className="field">
          <span>Адрес почты</span>
          <input className="input" type="email" autoCapitalize="none" autoComplete="email" value={email} disabled={sent} onChange={(e) => setEmail(e.target.value)} placeholder="name@mail.kz" maxLength={120} />
        </label>
        {sent && (
          <label className="field">
            <span>Код из письма</span>
            <input className="input" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} maxLength={6} autoFocus />
          </label>
        )}
        <button className="btn btn-primary mt16" disabled={busy || (sent ? code.length !== 6 : !/^\S+@\S+\.\S+$/.test(value))}>{busy ? <Spinner /> : sent ? 'Подтвердить' : 'Получить код'}</button>
        {sent && <button type="button" className="btn btn-ghost mt12" onClick={() => (setSent(false), setCode(''))}>Изменить адрес</button>}
      </form>
    </div>
  )
}
