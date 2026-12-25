import { TEAM_MAX, TEAM_MIN } from '../../../Backend/src/game/bracket.ts'
import { ENTRY_FEE } from '../../../Backend/src/game/coins.ts'
import { MAX_PLAYERS, MIN_PLAYERS } from '../../../Backend/src/game/match.ts'
import type { ReactNode } from 'react'
import type { MemberView, RoomView } from '../../../Backend/src/shared/protocol.ts'
import { useApp } from '../lib/app-context.ts'
import { Invite } from './Invite.tsx'
import { Button, Card } from './ui.tsx'

export function Lobby({ view, children }: { view: RoomView; children: ReactNode }) {
  const { send } = useApp()
  const you = view.members.find((m) => m.id === view.youId)!
  const isHost = view.hostId === view.youId
  const players = view.members.filter((m) => m.role === 'player')
  const watchers = view.members.filter((m) => m.role === 'watcher')
  const teams = Array.from({ length: view.teamCount }, (_, t) => players.filter((m) => m.team === t))

  const problem =
    view.kind === 'normal'
      ? players.length < MIN_PLAYERS && `Need at least ${MIN_PLAYERS} players`
      : teams.some((t) => t.length < TEAM_MIN) && `Every team needs ${TEAM_MIN}-${TEAM_MAX} players`

  const row = (m: MemberView) => (
    <li key={m.id} className="flex min-h-11 items-center gap-2">
      <span className={`size-2 shrink-0 rounded-full ${m.online ? 'bg-emerald-400' : 'bg-ivory/20'}`} title={m.online ? 'online' : 'offline'} />
      <span className="min-w-0 flex-1 truncate">
        {m.name}
        {m.id === view.youId && <span className="text-ivory/50"> (you)</span>}
        {m.isHost && <span className="ml-1 text-xs text-gold">HOST</span>}
      </span>
      <span className="font-mono text-xs text-ivory/40">{m.publicId}</span>
      {isHost && m.id !== view.youId && (
        <button type="button" aria-label={`Remove ${m.name}`} className="size-11 shrink-0 text-ivory/50" onClick={() => send('lobby:kick', { userId: m.id })}>
          ✕
        </button>
      )}
    </li>
  )

  return (
    <div className="grid gap-3 lg:grid-cols-2 lg:grid-rows-[auto_1fr] lg:items-start lg:gap-x-4">
      <div className="flex flex-col gap-3">
        <Card>
          <Invite code={view.code} />
        </Card>

        <div className="grid grid-cols-2 gap-2">
          <Button variant={you.role === 'player' ? 'primary' : 'plain'} onClick={() => send('lobby:role', { role: 'player' })}>
            Play{view.kind === 'normal' && ` (${ENTRY_FEE} 🪙)`}
          </Button>
          <Button variant={you.role === 'watcher' ? 'primary' : 'plain'} onClick={() => send('lobby:role', { role: 'watcher' })}>
            Watch
          </Button>
        </div>
      </div>

      <div className="flex min-w-0 flex-col gap-3 lg:col-start-2 lg:row-span-2 lg:row-start-1">

        {view.kind === 'normal' ? (
          <Card title={`Players ${players.length}/${MAX_PLAYERS}`}>
            <ul>{players.map(row)}</ul>
            {players.length > 0 && <p className="mt-2 text-sm text-ivory/60">Pot: {players.length * ENTRY_FEE} 🪙</p>}
          </Card>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {teams.map((members, t) => (
              <Card key={t}>
                <div className="flex items-center justify-between gap-2">
                  <h2 className="font-display text-lg text-gold">
                    Team {t + 1} <span className="text-sm text-ivory/50">{members.length}/{TEAM_MAX}</span>
                  </h2>
                  {you.role === 'player' && you.team !== t && (
                    <Button className="min-h-11" disabled={members.length >= TEAM_MAX} onClick={() => send('lobby:team', { team: t })}>
                      Move here
                    </Button>
                  )}
                </div>
                <ul>{members.map(row)}</ul>
              </Card>
            ))}
          </div>
        )}

        {watchers.length > 0 && (
          <Card title={`Watchers ${watchers.length}`}>
            <ul>{watchers.map(row)}</ul>
          </Card>
        )}
      </div>

      <div className="flex flex-col gap-3">

        {isHost ? (
          <>
            <Button variant="primary" className="min-h-16 text-lg" disabled={!!problem} onClick={() => send('match:start')}>
              Start match
            </Button>
            {problem && <p className="text-center text-sm text-ivory/60">{problem}</p>}
          </>
        ) : (
          <p className="text-center text-ivory/60">Waiting for the host to start…</p>
        )}
        {children}
      </div>
    </div>
  )
}
