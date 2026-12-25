import { useEffect, useRef, useState } from 'react'
import { isValidBid, minimumBid } from '../../../Backend/src/game/rules.ts'
import type { Bid, RoomView, TableView } from '../../../Backend/src/shared/protocol.ts'
import { useApp } from '../lib/app-context.ts'
import { useCountdown } from '../lib/countdown.ts'
import { Die } from './Die.tsx'
import { Button } from './ui.tsx'

const nameOf = (table: TableView, id: string) => table.seats.find((s) => s.id === id)?.name ?? '?'

function BidText({ bid, size = 'md' }: { bid: Pick<Bid, 'q' | 'f'>; size?: 'sm' | 'md' }) {
  return (
    <span className="inline-flex items-center gap-2 align-middle">
      <b>{bid.q} ×</b>
      <Die face={bid.f} size={size} />
    </span>
  )
}

function Seats({ view, table, big }: { view: RoomView; table: TableView; big: boolean }) {
  const revealed = table.reveal
  const seat = (s: TableView['seats'][number]) => {
    const active = table.stage === 'bidding' && table.turnId === s.id
    const lost = revealed?.loserId === s.id
    return (
      <li
        key={s.id}
        className={`min-w-0 rounded-xl border px-2 py-1.5 transition ${active ? 'border-gold bg-gold/15' : lost ? 'border-blood bg-blood/20' : 'border-ivory/10 bg-felt-900/70'} ${s.diceCount === 0 && !lost ? 'opacity-40' : ''}`}
      >
        <p className={`truncate font-semibold ${big ? 'text-2xl' : 'text-sm'}`}>
          {!s.online && <span title="offline">⚠ </span>}
          {s.name}
          {s.id === view.youId && <span className="text-ivory/50"> (you)</span>}
        </p>
        {revealed ? (
          <div className="flex min-h-6 flex-wrap gap-1 pt-1" key={table.handNo}>
            {(revealed.dice[s.id] ?? []).map((face, i) => (
              <Die
                key={i}
                face={face}
                size={big ? 'md' : 'xs'}
                highlight={face === revealed.bid.f}
                faded={face !== revealed.bid.f}
                className="animate-flip"
                delay={i * 70}
              />
            ))}
          </div>
        ) : (
          <p className={`text-ivory/60 ${big ? 'text-xl' : 'text-xs'}`}>
            {s.diceCount ? `${s.diceCount} ${s.diceCount === 1 ? 'die' : 'dice'}` : 'out'}
          </p>
        )}
      </li>
    )
  }

  // Three across on phones once the table is crowded, so the bid buttons stay in reach.
  // A watcher has no hand beside the seats, so they can spread wider.
  const spread = table.yourDice ? '' : '@2xl:grid-cols-4'
  const columns = big ? 'grid-cols-2 lg:grid-cols-4' : `${table.seats.length > 4 ? 'grid-cols-3' : 'grid-cols-2'} ${spread}`
  const grid = `grid gap-2 ${columns}`
  if (view.kind === 'normal') return <ul className={grid}>{table.seats.map(seat)}</ul>
  return (
    <div className="grid grid-cols-2 gap-2">
      {table.teams.map((team) => (
        <div key={team} className="min-w-0">
          <p className={`mb-1 text-center font-display ${table.winnerTeam === team ? 'text-gold' : 'text-ivory/70'}`}>
            Team {team + 1} {table.winnerTeam === team && '🏆'}
          </p>
          <ul className="grid gap-2">{table.seats.filter((s) => s.team === team).map(seat)}</ul>
        </div>
      ))}
    </div>
  )
}

function Centre({ table, at, big }: { table: TableView; at: number; big: boolean }) {
  const seconds = useCountdown(table.msLeft, at)
  const { reveal, bid } = table

  if (reveal) {
    return (
      <div key={`reveal-${table.handNo}`} className="animate-rise rounded-2xl border border-gold/40 bg-felt-950/60 p-3 text-center">
        <p className={`text-ivory/70 ${big ? 'text-2xl' : 'text-sm'}`}>
          {nameOf(table, reveal.callerId)} called Liar{reveal.timedOut && ' (time ran out)'} on <BidText bid={reveal.bid} size={big ? 'md' : 'sm'} />
        </p>
        <p className={`font-display ${big ? 'text-5xl' : 'text-2xl'} ${reveal.truthful ? 'text-emerald-300' : 'text-blood'}`}>
          {reveal.truthful ? 'The bid was true' : 'It was a lie!'}
        </p>
        <p className={big ? 'text-2xl' : 'text-sm'}>
          There {reveal.count === 1 ? 'was' : 'were'} <b>{reveal.count}</b>. <b>{nameOf(table, reveal.loserId)}</b> loses a die.
        </p>
      </div>
    )
  }

  return (
    <div className="rounded-2xl border border-ivory/10 bg-felt-950/60 p-3 text-center">
      {bid ? (
        <>
          <p key={`${bid.q}-${bid.f}`} className={`animate-rise ${big ? 'text-6xl' : 'text-3xl'}`}>
            <BidText bid={bid} />
          </p>
          <p className={`text-ivory/60 ${big ? 'text-2xl' : 'text-sm'}`}>
            bid by {nameOf(table, bid.by)} · {table.totalDice} dice on the table
          </p>
        </>
      ) : (
        <p className={`text-ivory/70 ${big ? 'text-3xl' : ''}`}>No bid yet · {table.totalDice} dice on the table</p>
      )}
      {table.stage === 'bidding' && (
        <>
          <p className={`mt-2 ${big ? 'text-2xl' : 'text-sm'}`}>
            {nameOf(table, table.turnId)}'s turn · <b className={seconds <= 5 ? 'text-blood' : 'text-gold'}>{Math.ceil(seconds)}s</b>
          </p>
          <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-ivory/10">
            <div
              className={`h-full transition-[width] duration-200 ease-linear ${seconds <= 5 ? 'bg-blood' : 'bg-gold'}`}
              style={{ width: `${Math.min(100, (seconds / (table.turnMs / 1000)) * 100)}%` }}
            />
          </div>
        </>
      )}
    </div>
  )
}

/** Keyed by turn, so every new turn starts from the smallest legal raise. */
function BidControls({ table }: { table: TableView }) {
  const { send } = useApp()
  const prev = table.bid
  const total = table.totalDice
  const first = prev ? minimumBid(prev, total) : { q: 1, f: 2 }
  const [pick, setPick] = useState(first ?? { q: total, f: 6 })
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  // Bring the buttons into view when your turn starts.
  useEffect(() => {
    // Braces matter: newer browsers return a promise here, which React would call as a cleanup.
    box.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
  }, [])

  /** Lowest quantity that is a raise with this face. */
  const lowest = (f: number) => (!prev ? 1 : f > prev.f ? prev.q : prev.q + 1)
  const valid = isValidBid(prev, pick.q, pick.f, total)

  async function act(event: string, payload: object) {
    setBusy(true)
    const ack = await send(event, { ...payload, seq: table.turnSeq })
    if (!ack.ok) setBusy(false)
  }

  return (
    <div ref={box} className="flex scroll-mb-4 flex-col gap-2">
      <div className="flex items-center justify-between gap-2">
        <Button className="w-16 text-2xl" aria-label="Fewer" disabled={pick.q <= lowest(pick.f)} onClick={() => setPick({ ...pick, q: pick.q - 1 })}>−</Button>
        <p className="text-2xl"><BidText bid={pick} /></p>
        <Button className="w-16 text-2xl" aria-label="More" disabled={pick.q >= total} onClick={() => setPick({ ...pick, q: pick.q + 1 })}>+</Button>
      </div>
      <div className="grid grid-cols-6 gap-1.5">
        {[1, 2, 3, 4, 5, 6].map((f) => (
          <button
            key={f}
            type="button"
            aria-label={`Face ${f}`}
            aria-pressed={pick.f === f}
            disabled={lowest(f) > total}
            onClick={() => setPick({ q: Math.max(pick.q, lowest(f)), f })}
            className={`grid min-h-12 place-items-center rounded-xl border disabled:opacity-30 ${pick.f === f ? 'border-gold bg-gold/25' : 'border-ivory/15'}`}
          >
            <Die face={f} size="sm" />
          </button>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant="danger" className="min-h-14 text-lg" disabled={busy || !prev} onClick={() => act('table:liar', {})}>Liar!</Button>
        <Button variant="primary" className="min-h-14 text-lg" disabled={busy || !valid} onClick={() => act('table:bid', pick)}>
          Bid {pick.q} × {pick.f}
        </Button>
      </div>
    </div>
  )
}

export function GameTable({ view, at, big = false }: { view: RoomView; at: number; big?: boolean }) {
  const table = view.table!
  const yourTurn = view.phase === 'playing' && table.stage === 'bidding' && table.turnId === view.youId
  const hand = table.yourDice

  return (
    <div className="@container">
      <div className={`flex flex-col gap-3 ${hand ? '@2xl:grid @2xl:grid-cols-2 @2xl:grid-rows-[auto_auto_1fr] @2xl:items-start @2xl:gap-x-4' : ''}`}>
        <Seats view={view} table={table} big={big} />
        <Centre table={table} at={at} big={big} />
        {hand && (
          <div className={`rounded-2xl border p-3 @2xl:col-start-2 @2xl:row-span-3 @2xl:row-start-1 @2xl:p-5 ${yourTurn ? 'border-gold bg-felt-800' : 'border-ivory/10 bg-felt-900/80'}`}>
            <p className="mb-2 text-center text-xs tracking-widest text-ivory/60 uppercase">
              {yourTurn ? 'Your turn' : hand.length ? 'Your dice' : 'You are out of dice'}
            </p>
            <div className="flex min-h-12 justify-center gap-2">
              {hand.map((face, i) => (
                <Die key={`${table.id}-${table.handNo}-${i}`} face={face} size="lg" className="animate-roll" delay={i * 80} />
              ))}
            </div>
            {yourTurn && (
              <div className="mt-3">
                <BidControls key={table.turnSeq} table={table} />
              </div>
            )}
          </div>
        )}
        {table.history.length > 1 && !table.reveal && (
          <p className="text-center text-xs text-ivory/50">
            Earlier: {table.history.slice(-5, -1).map((b) => `${nameOf(table, b.by)} ${b.q}×${b.f}`).join(' · ')}
          </p>
        )}
      </div>
    </div>
  )
}
