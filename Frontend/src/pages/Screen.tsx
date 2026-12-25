import { Bracket } from '../components/Bracket.tsx'
import { GameTable } from '../components/GameTable.tsx'
import { QrCode } from '../components/Invite.tsx'
import { Back, Card, Page } from '../components/ui.tsx'
import type { RoomView } from '../../../Backend/src/shared/protocol.ts'
import { useApp } from '../lib/app-context.ts'
import { useCountdown } from '../lib/countdown.ts'
import { joinLink } from '../lib/links.ts'
import { useRoom } from '../lib/use-room.ts'

function Countdown({ view, at }: { view: RoomView; at: number }) {
  const seconds = Math.ceil(useCountdown(view.msLeft, at))
  return <p className="text-center text-3xl text-gold">Bets and gifts open · next deal in {seconds}s</p>
}

/** Read-only view for a TV or projector. It never receives anyone's hidden dice. */
export function Screen({ code }: { code: string }) {
  const { send } = useApp()
  const { view, at, error } = useRoom(code, true)

  if (error) return <Page><Back /><Card>{error}</Card></Page>
  if (!view) return <p className="p-10 text-center">Loading…</p>

  const players = view.members.filter((m) => m.role === 'player')
  const join = (
    <Card className="text-center">
      <p className="text-xl text-ivory/70">Scan to join, or go to {location.host} and enter</p>
      <p className="font-mono text-6xl font-bold tracking-[0.3em] text-gold">{view.code}</p>
      <QrCode text={joinLink(view.code)} className="mt-3 max-w-sm" />
    </Card>
  )

  return (
    <Page width="screen">
      <Back to={`/room/${view.code}`} label="Exit big screen" />
      <h1 className="text-center font-display text-4xl text-gold">Liar's Table</h1>
      {view.phase === 'lobby' && (
        <div className="grid gap-4 md:grid-cols-2">
          {join}
          <Card title={`${players.length} playing · ${view.members.length - players.length} watching`}>
            <ul className="grid grid-cols-2 gap-1 text-xl">
              {view.members.map((m) => (
                <li key={m.id} className="truncate">
                  {m.name}
                  <span className="text-sm text-ivory/50">
                    {m.role === 'watcher' ? ' (watching)' : m.team !== null ? ` · Team ${m.team + 1}` : ''}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      )}
      {view.phase === 'intermission' && <Countdown view={view} at={at} />}
      {view.bracket && <Bracket view={view} onOpen={(tableId) => void send('table:watch', { tableId })} />}
      {view.phase === 'finished' && view.results && (
        <Card className="text-center">
          <p className="font-display text-5xl text-gold">🏆 {view.results.winnerName} wins</p>
          <ol className="mt-3 text-xl">
            {view.results.positions.slice(0, 8).map((p) => (
              <li key={p.name}>{p.place}. {p.name}</li>
            ))}
          </ol>
        </Card>
      )}
      {view.table && view.phase !== 'finished' && <GameTable view={view} at={at} big />}
    </Page>
  )
}
