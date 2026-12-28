import { useEffect, useRef, useState } from 'react'
import { AppProvider, useApp, type Tab } from './store'
import { Backdrop, ToastProvider } from './components/ui'
import { IChart, IHistory, IHome, ISwap, IUser } from './components/Icons'
import { Home } from './screens/Home'
import { Exchange } from './screens/Exchange'
import { Rates } from './screens/Rates'
import { History } from './screens/History'
import { Profile } from './screens/Profile'
import { OrderView } from './screens/OrderView'
import { CoinView } from './screens/CoinView'
import { Kyc } from './screens/Kyc'
import { DocsList, DocView, Faq, Install } from './screens/Docs'
import { Alerts } from './screens/Alerts'
import { Welcome } from './screens/Welcome'
import { Loyalty, Personal } from './screens/Loyalty'
import { Balance } from './screens/Balance'
import { Transfer } from './screens/Transfer'
import { Receive, Scan } from './screens/Qr'
import { Pay } from './screens/Pay'
import { Email } from './screens/Email'
import { startRoute } from './lib/link'
import { Security } from './screens/Security'
import { LockScreen, PushPrompt } from './components/Lock'
import { lockEnabled, syncPush } from './lib/security'
import { api } from './lib/api'
import { haptic, inTelegram, setBackButton, tgInit } from './lib/tg'

export default function App() {
  const [state, setState] = useState<'loading' | 'login' | 'ready' | 'error'>('loading')
  const [err, setErr] = useState('')
  // Замок приложения (код-пароль или Face ID): при запуске и после минуты в фоне
  const [locked, setLocked] = useState(() => !inTelegram && api.hasSession() && lockEnabled())
  useEffect(() => {
    if (inTelegram) return
    let hiddenAt = 0
    const onVis = () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now()
      else if (hiddenAt && Date.now() - hiddenAt > 60_000 && api.hasSession() && lockEnabled()) setLocked(true)
    }
    document.addEventListener('visibilitychange', onVis)
    return () => document.removeEventListener('visibilitychange', onVis)
  }, [])

  useEffect(() => {
    tgInit()
    ;(async () => {
      try {
        if (inTelegram) await api.authTelegram()
        setState(api.hasSession() ? 'ready' : 'login')
        if (api.hasSession()) syncPush()
      } catch (e) {
        setErr((e as Error).message)
        setState('error')
      }
    })()
  }, [])

  return (
    <ToastProvider>
      <Backdrop />
      {state === 'loading' && (
        <div className="splash">
          <img src="/logo-light.svg" alt="NEX" />
        </div>
      )}
      {state === 'error' && (
        <div className="empty" style={{ paddingTop: '40vh' }}>
          {err}
          <button className="btn btn-ghost btn-sm" style={{ margin: '16px auto' }} onClick={() => location.reload()}>
            Повторить
          </button>
        </div>
      )}
      {state === 'login' && <Welcome onDone={() => (setLocked(false), setState('ready'))} />}
      {state === 'ready' && (
        <AppProvider>
          <Shell />
          {!locked && !inTelegram && <PushPrompt />}
        </AppProvider>
      )}
      {state === 'ready' && locked && <LockScreen onUnlock={() => setLocked(false)} />}
    </ToastProvider>
  )
}

const TABS: { id: Tab; icon: typeof IHome; label: string }[] = [
  { id: 'home', icon: IHome, label: 'Главная' },
  { id: 'exchange', icon: ISwap, label: 'Обмен' },
  { id: 'rates', icon: IChart, label: 'Курсы' },
  { id: 'history', icon: IHistory, label: 'История' },
  { id: 'profile', icon: IUser, label: 'Профиль' },
]

function Shell() {
  const { tab, setTab, stack, pop, orders } = useApp()
  const top = stack[stack.length - 1]
  useEffect(() => setBackButton(!!top, pop), [top, pop])
  const hasActive = orders.some((o) => o.status === 'new' || o.status === 'accepted')

  // Открытие нужного экрана по ссылке из бота: ?startapp=order_123
  const { push } = useApp()
  useEffect(() => {
    const q = new URLSearchParams(location.search)
    const p = q.get('startapp') || q.get('tgWebAppStartParam') || (window as any).Telegram?.WebApp?.initDataUnsafe?.start_param // eslint-disable-line @typescript-eslint/no-explicit-any
    const first = startRoute(p || '')
    if (first) push(first)
    // Нажатие на уведомление, когда приложение уже открыто
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type !== 'open') return
      const r = startRoute(new URLSearchParams(String(e.data.url).split('?')[1] ?? '').get('startapp') ?? '')
      if (r) push(r)
    }
    navigator.serviceWorker?.addEventListener('message', onMsg)
    return () => navigator.serviceWorker?.removeEventListener('message', onMsg)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  let content
  if (top) {
    switch (top.name) {
      case 'order': content = <OrderView id={top.id} />; break
      case 'coin': content = <CoinView code={top.code} />; break
      case 'kyc': content = <Kyc />; break
      case 'docs': content = <DocsList />; break
      case 'doc': content = <DocView id={top.id} />; break
      case 'alerts': content = <Alerts />; break
      case 'faq': content = <Faq />; break
      case 'install': content = <Install />; break
      case 'loyalty': content = <Loyalty />; break
      case 'balance': content = <Balance />; break
      case 'transfer': content = <Transfer code={top.code} />; break
      case 'receive': content = <Receive />; break
      case 'scan': content = <Scan />; break
      case 'pay': content = <Pay code={top.code} />; break
      case 'email': content = <Email />; break
      case 'personal': content = <Personal />; break
      case 'security': content = <Security />; break
    }
  } else {
    content = { home: <Home />, exchange: <Exchange />, rates: <Rates />, history: <History />, profile: <Profile /> }[tab]
  }

  // Направление анимации: вкладка правее выезжает справа, левее слева; вложенный экран справа, возврат слева
  const prev = useRef({ tab, depth: stack.length })
  let dir = 'up'
  if (stack.length > prev.current.depth) dir = 'fwd'
  else if (stack.length < prev.current.depth) dir = 'back'
  else if (!top && tab !== prev.current.tab) dir = TABS.findIndex((t) => t.id === tab) > TABS.findIndex((t) => t.id === prev.current.tab) ? 'right' : 'left'
  useEffect(() => {
    prev.current = { tab, depth: stack.length }
  })

  return (
    <div className="app">
      <div key={top ? JSON.stringify(top) : tab} className="view" data-dir={dir}>{content}</div>
      {!top && (
        <nav className="tabbar">
          <div className="tabbar-inner">
            {TABS.map((t) => (
              <button
                key={t.id}
                className={`tab ${tab === t.id ? 'on' : ''}`}
                aria-label={t.label}
                onClick={() => {
                  haptic('select')
                  setTab(t.id)
                }}
              >
                <t.icon size={23} />
                {t.id === 'history' && hasActive && <span className="dot" />}
              </button>
            ))}
          </div>
        </nav>
      )}
    </div>
  )
}
