import QRCode from 'qrcode'
import { useEffect, useState } from 'react'
import { useApp } from '../lib/app-context.ts'
import { copyText, joinLink } from '../lib/links.ts'
import { Button } from './ui.tsx'

export function QrCode({ text, className = '' }: { text: string; className?: string }) {
  const [src, setSrc] = useState('')
  useEffect(() => {
    void QRCode.toDataURL(text, { width: 640, margin: 2 }).then(setSrc)
  }, [text])
  return src ? <img src={src} alt="QR code to join the room" className={`mx-auto aspect-square w-full rounded-xl ${className}`} /> : null
}

export function Invite({ code }: { code: string }) {
  const { toast } = useApp()
  const [qr, setQr] = useState(false)
  const link = joinLink(code)

  async function share() {
    try {
      if (navigator.share) await navigator.share({ title: "Liar's Table", url: link })
      else toast((await copyText(link)) ? 'Link copied' : link)
    } catch (e) {
      // Closing the share sheet is not an error; anything else means copying by hand.
      if ((e as Error).name !== 'AbortError') toast(link)
    }
  }

  async function copyCode() {
    toast((await copyText(code)) ? `Code ${code} copied` : `Could not copy. The code is ${code}`)
  }

  return (
    <div className="text-center">
      <p className="text-sm text-ivory/60">Room code</p>
      <p className="font-mono text-4xl font-bold tracking-[0.3em] text-gold">{code}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-sm">
        <Button className="px-1" onClick={copyCode}>Copy code</Button>
        <Button className="px-1" onClick={share}>Share link</Button>
        <Button className="px-1" onClick={() => setQr(!qr)}>{qr ? 'Hide QR' : 'Show QR'}</Button>
        <a href={`/screen/${code}`} target="_blank" rel="noreferrer" className="grid min-h-12 place-items-center rounded-xl border border-ivory/20 bg-felt-700/60 px-1 font-semibold">
          Big screen
        </a>
      </div>
      {qr && <QrCode text={link} className="mt-3 max-w-60" />}
    </div>
  )
}
