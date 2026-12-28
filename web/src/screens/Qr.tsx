import { useCallback, useEffect, useRef, useState } from 'react'
import { useApp } from '../store'
import { TopBar, useToast } from '../components/ui'
import { QrCode } from '../components/QrCode'
import { ICopy, IShare } from '../components/Icons'
import { qrRoute } from '../lib/link'
import { TG, haptic, inTelegram } from '../lib/tg'
import { DEMO } from '../config'

/** Личный QR: другой клиент сканирует его и переводит на этот баланс */
export function Receive() {
  const { user, pop, push } = useApp()
  const toast = useToast()
  const link = `${location.origin}/?startapp=to_${user?.loyalty?.ref_code ?? ''}`
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link)
      haptic('success')
      toast('Ссылка скопирована')
    } catch {
      toast('Не удалось скопировать')
    }
  }
  return (
    <div className="screen sub" style={{ textAlign: 'center' }}>
      <TopBar title="Получить" onBack={pop} />
      <div className="card hero-soft rise qr-card">
        <div style={{ fontWeight: 600, fontSize: 18 }}>{user?.first_name}</div>
        <div className="small muted">Покажите код другому клиенту NEX</div>
        {user?.loyalty && <div className="qr-box mt16"><QrCode text={link} size={228} /></div>}
      </div>
      <div className="row mt16">
        <button className="btn btn-ghost" onClick={copy}><ICopy size={18} /> Копировать</button>
        {'share' in navigator && (
          <button className="btn btn-primary" onClick={() => navigator.share({ title: 'Перевод в NEX', url: link }).catch(() => {})}><IShare size={18} /> Поделиться</button>
        )}
      </div>
      <p className="small muted mt16">
        {user?.phone_verified ? <>Ещё вам могут перевести по номеру {user.phone}{user.email_verified ? ` или почте ${user.email}` : ''}.</> : 'Чтобы получать переводы по номеру, подтвердите его: отправьте свой контакт боту NEX.'}
      </p>
      {user?.email_enabled && !user.email_verified && <button className="link-btn" onClick={() => push({ name: 'email' })}>Привязать почту</button>}
      <p className="xs faint">Код только для переводов внутри NEX. Монеты из внешних кошельков на него отправлять нельзя.</p>
    </div>
  )
}

/** Камера: в Telegram системный сканер, в остальных случаях собственный */
export function Scan() {
  const { pop, replace } = useApp()
  const video = useRef<HTMLVideoElement>(null)
  const [err, setErr] = useState('')
  const [hint, setHint] = useState('')
  const found = useRef(false)
  const nativeScan = inTelegram && typeof TG.showScanQrPopup === 'function' && TG.isVersionAtLeast?.('6.4')

  const onText = useCallback(
    (text: string) => {
      if (found.current) return true
      const r = qrRoute(text)
      if (!r) {
        setHint('Это не QR NEX')
        return false
      }
      found.current = true
      haptic('success')
      replace(r)
      return true
    },
    [replace],
  )
  const openNative = useCallback(() => TG.showScanQrPopup({ text: 'Наведите на QR кассы или клиента NEX' }, onText), [onText])

  useEffect(() => {
    if (nativeScan) {
      openNative()
      return () => TG.closeScanQrPopup?.()
    }
    let stop = false
    let timer = 0
    let stream: MediaStream | null = null
    ;(async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment', width: { ideal: 1280 } }, audio: false })
        const { default: jsQR } = await import('jsqr')
        const el = video.current
        if (stop || !el) return stream.getTracks().forEach((t) => t.stop())
        el.srcObject = stream
        await el.play()
        const c = document.createElement('canvas')
        const g = c.getContext('2d', { willReadFrequently: true })!
        const tick = () => {
          if (stop) return
          if (el.videoWidth) {
            const k = Math.min(1, 640 / Math.max(el.videoWidth, el.videoHeight))
            c.width = Math.round(el.videoWidth * k)
            c.height = Math.round(el.videoHeight * k)
            g.drawImage(el, 0, 0, c.width, c.height)
            const q = jsQR(g.getImageData(0, 0, c.width, c.height).data, c.width, c.height, { inversionAttempts: 'dontInvert' })
            if (q?.data && onText(q.data)) return
          }
          timer = window.setTimeout(tick, 150)
        }
        tick()
      } catch (e) {
        if (!stop) setErr((e as Error).name === 'NotAllowedError' ? 'Разрешите доступ к камере в настройках телефона и откройте сканер снова.' : 'Камера недоступна на этом устройстве.')
      }
    })()
    return () => {
      stop = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
    }
  }, [nativeScan, openNative, onText])

  return (
    <div className="screen sub" style={{ textAlign: 'center' }}>
      <TopBar title="Сканировать QR" onBack={pop} />
      {nativeScan ? (
        <button className="btn btn-primary mt24" onClick={openNative}>Открыть камеру</button>
      ) : err ? (
        <div className="empty">{err}</div>
      ) : (
        <div className="scanner">
          <video ref={video} playsInline muted />
          <i />
        </div>
      )}
      <p className="small muted mt16">{hint || 'Наведите камеру на QR кассы или на код другого клиента'}</p>
      {DEMO && (
        <div className="demo-bar">
          Демо: камера не нужна
          <div className="row" style={{ justifyContent: 'center' }}><button onClick={() => replace({ name: 'pay', code: 'DEMOCASSA2' })}>Открыть счёт кассы</button></div>
        </div>
      )}
    </div>
  )
}
