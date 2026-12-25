import { useState, type FormEvent } from 'react'
import type { RoomView } from '../../../Backend/src/shared/protocol.ts'
import { useApp } from '../lib/app-context.ts'
import { useCountdown } from '../lib/countdown.ts'
import { Button, Card, Input } from './ui.tsx'

export function BetPanel({ view }: { view: RoomView }) {
  const { send, me } = useApp()
  const [target, setTarget] = useState('')
  const [amount, setAmount] = useState('50')

  if (view.yourBet) {
    return (
      <Card title="Your bet">
        <p>
          {view.yourBet.amount} 🪙 on <b>{view.yourBet.targetName}</b>. Win {view.yourBet.amount * 2} 🪙 if they take the match.
        </p>
      </Card>
    )
  }
  if (!view.canBet) return null

  function submit(e: FormEvent) {
    e.preventDefault()
    void send('bet:place', { targetId: target, amount: Number(amount) })
  }
  return (
    <Card title="Bet on the winner">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-2">
          {view.betTargets.map((t) => (
            <Button key={t.id} className="truncate" variant={target === t.id ? 'primary' : 'plain'} onClick={() => setTarget(t.id)}>
              {t.name}
            </Button>
          ))}
        </div>
        <Input label={`Stake (you have ${me.coins})`} type="number" inputMode="numeric" min={1} max={me.coins} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} required />
        <Button type="submit" variant="primary" disabled={!target || me.coins < 1}>Place bet</Button>
        <p className="text-xs text-ivory/50">One bet per match. Right: 2× back, and they get a bonus. Wrong: stake lost.</p>
      </form>
    </Card>
  )
}

export function GiftPanel({ view }: { view: RoomView }) {
  const { send, me, toast } = useApp()
  const [open, setOpen] = useState(false)
  const [to, setTo] = useState('')
  const [amount, setAmount] = useState('50')
  const others = view.members.filter((m) => m.id !== view.youId)

  async function submit(e: FormEvent) {
    e.preventDefault()
    const ack = await send('gift:send', { to, amount: Number(amount) })
    if (ack.ok) {
      toast(`Sent ${amount} coins`)
      setTo('')
    }
  }

  return (
    <Card>
      <button type="button" className="flex min-h-11 w-full items-center justify-between" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span className="font-display text-lg text-gold">Gift coins</span>
        <span className="text-sm text-ivory/60">
          {me.coins} 🪙 · ID <span className="font-mono">{me.publicId}</span> {open ? '▲' : '▼'}
        </span>
      </button>
      {open && (
        <form onSubmit={submit} className="mt-3 flex flex-col gap-3">
          <Input label="To (username or player ID)" list="gift-names" value={to} onChange={(e) => setTo(e.target.value)} autoCapitalize="none" autoComplete="off" required />
          <datalist id="gift-names">
            {others.map((m) => (
              <option key={m.id} value={m.name} />
            ))}
          </datalist>
          <Input label="Coins" type="number" inputMode="numeric" min={1} max={me.coins} step={1} value={amount} onChange={(e) => setAmount(e.target.value)} required />
          <Button type="submit" variant="primary" disabled={!to || me.coins < 1}>Send gift</Button>
        </form>
      )}
    </Card>
  )
}

export function Intermission({ view, at }: { view: RoomView; at: number }) {
  const { send } = useApp()
  const seconds = Math.ceil(useCountdown(view.msLeft, at))
  return (
    <Card className="text-center">
      <p className="font-display text-xl text-gold">
        {view.table ? `Break before round ${view.roundNo + 1}` : 'Place your bets'}
      </p>
      <p className="text-ivory/70">Next deal in {seconds}s</p>
      {view.hostId === view.youId && (
        <Button variant="primary" className="mt-2 w-full" onClick={() => send('match:continue')}>Deal now</Button>
      )}
    </Card>
  )
}

export function Results({ view }: { view: RoomView }) {
  const { send } = useApp()
  const r = view.results!
  return (
    <div className="grid gap-3 lg:grid-cols-2 lg:items-start lg:gap-4">
      <Card className="animate-rise text-center lg:col-span-2">
        <p className="text-4xl">🏆</p>
        <p className="font-display text-3xl text-gold">{r.winnerName} wins</p>
        <p className="text-ivory/70">
          {r.shares.length > 1 ? r.shares.map((s) => `${s.name} +${s.amount}`).join(' · ') : `takes the pot of ${r.prize} 🪙`}
        </p>
      </Card>
      <Card title="Finishing positions" className={r.bets.length ? '' : 'lg:col-span-2'}>
        <ol className="space-y-1">
          {r.positions.map((p) => (
            <li key={p.name} className="flex gap-3">
              <b className="w-7 shrink-0 text-gold">{p.place}.</b>
              <span className="min-w-0">
                {p.name}
                <span className="block text-xs text-ivory/50">{p.detail}</span>
              </span>
            </li>
          ))}
        </ol>
      </Card>
      {r.bets.length > 0 && (
        <Card title="Bets">
          {r.bets.map((b) => (
            <p key={b.bettorName} className="text-sm">
              {b.bettorName} put {b.amount} on {b.targetName}:{' '}
              <b className={b.won ? 'text-emerald-300' : 'text-blood'}>{b.won ? `won ${b.amount * 2}` : 'lost'}</b>
            </p>
          ))}
        </Card>
      )}
      {view.hostId === view.youId ? (
        <Button variant="primary" className="lg:col-span-2" onClick={() => send('match:rematch')}>Back to lobby</Button>
      ) : (
        <p className="text-center text-sm text-ivory/60 lg:col-span-2">The host can reopen the lobby for another match.</p>
      )}
    </div>
  )
}
