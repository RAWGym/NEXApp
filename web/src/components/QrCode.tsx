import { useMemo } from 'react'
import qrcode from 'qrcode-generator'

/** QR вектором: тёмные точки на светлом фоне, чтобы считывала любая камера */
export function QrCode({ text, size = 240 }: { text: string; size?: number }) {
  const { n, d } = useMemo(() => {
    const q = qrcode(0, 'M')
    q.addData(text)
    q.make()
    const n = q.getModuleCount()
    let d = ''
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) if (q.isDark(y, x)) d += `M${x} ${y}h1v1h-1z`
    return { n, d }
  }, [text])
  return (
    <svg className="qr" width={size} height={size} viewBox={`-4 -4 ${n + 8} ${n + 8}`} shapeRendering="crispEdges" role="img" aria-label="QR-код">
      <rect x="-4" y="-4" width={n + 8} height={n + 8} fill="#fff" />
      <path d={d} fill="#2a0c13" />
    </svg>
  )
}
