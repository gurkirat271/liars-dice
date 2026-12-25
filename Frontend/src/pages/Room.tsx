import { Bracket } from '../components/Bracket.tsx'
import { GameTable } from '../components/GameTable.tsx'
import { Lobby } from '../components/Lobby.tsx'
import { BetPanel, GiftPanel, Intermission, Results } from '../components/Panels.tsx'
import { Back, Button, Card, Page } from '../components/ui.tsx'
import { useApp } from '../lib/app-context.ts'
import { navigate } from '../lib/router.ts'
import { useRoom } from '../lib/use-room.ts'

export function Room({ code }: { code: string }) {
  const { me, send } = useApp()
  const { view, at, error, connected } = useRoom(code)

  if (error) {
    return (
      <Page>
        <Back />
        <Card>{error}</Card>
      </Page>
    )
  }
  if (!view) return <p className="p-10 text-center text-ivory/60">Finding your seat…</p>

  const you = view.members.find((m) => m.id === view.youId)
  const seated = you?.role === 'player' && view.phase !== 'lobby' && view.phase !== 'finished'
  const splitBreak = view.phase === 'intermission' && !!(view.table || view.bracket)
  const watch = (tableId: string) => void send('table:watch', { tableId })

  return (
    <Page>
      {!connected && (
        <p className="rounded-xl bg-blood px-3 py-2 text-center text-sm" role="alert">Reconnecting… your seat is saved.</p>
      )}
      <header className="flex items-center justify-between gap-2 pr-12 text-sm">
        {seated ? (
          <Back label="Home" />
        ) : (
          <Button className="min-h-11 text-sm" onClick={() => send('room:leave').then((a) => a.ok && navigate('/'))}>Leave</Button>
        )}
        <p className="min-w-0 text-right text-ivory/70">
          <span className="font-mono">{view.code}</span>
          {view.phase !== 'lobby' && ` · Round ${view.roundNo}/${view.totalRounds} · Pot ${view.pot}`}
          <br />
          <b className="text-gold">{me.coins} 🪙</b>
          {you?.role === 'watcher' && ' · watching'}
          {you?.out && ' · knocked out'}
        </p>
      </header>

      {view.phase === 'lobby' && (
        <Lobby view={view}>
          <GiftPanel view={view} />
        </Lobby>
      )}

      {view.phase === 'finished' && (
        <>
          <Results view={view} />
          <GiftPanel view={view} />
          {view.bracket && <Bracket view={view} onOpen={watch} />}
        </>
      )}

      {(view.phase === 'playing' || view.phase === 'intermission') && (
        // On wide screens a break shows bets and gifts beside the last table.
        <div className={splitBreak ? 'grid gap-3 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] lg:items-start lg:gap-4' : 'flex flex-col gap-3'}>
          <div className={`flex min-w-0 flex-col gap-3 ${view.phase === 'intermission' && !splitBreak ? 'md:mx-auto md:w-full md:max-w-xl' : ''}`}>
            {view.phase === 'intermission' && <Intermission view={view} at={at} />}
            {(view.phase === 'intermission' || view.yourBet) && <BetPanel view={view} />}
            {view.phase === 'intermission' && <GiftPanel view={view} />}
          </div>
          <div className="flex min-w-0 flex-col gap-3">
            {view.bracket && view.phase !== 'playing' && <Bracket view={view} onOpen={watch} />}
            {view.table && (
              <>
                {view.myTableId && view.table.id !== view.myTableId && (
                  <Button variant={view.yourTurn ? 'danger' : 'plain'} onClick={() => watch(view.myTableId!)}>
                    {view.yourTurn ? 'Your turn! Back to my table' : 'Back to my table'}
                  </Button>
                )}
                <GameTable view={view} at={at} />
              </>
            )}
            {/* During play the bracket sits under the table, out of the way of the bid buttons. */}
            {view.bracket && view.phase === 'playing' && <Bracket view={view} onOpen={watch} />}
          </div>
        </div>
      )}
    </Page>
  )
}
