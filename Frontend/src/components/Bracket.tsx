import type { RoomView } from '../../../Backend/src/shared/protocol.ts'

export function Bracket({ view, onOpen }: { view: RoomView; onOpen: (tableId: string) => void }) {
  const rounds = view.bracket!
  const yourTeam = view.members.find((m) => m.id === view.youId)?.team
  const roundName = (i: number) => ['Final', 'Semis', 'Quarters'][rounds.length - 1 - i] ?? `Round ${i + 1}`

  return (
    <div className="overflow-x-auto pb-1">
      <div className="flex min-w-min gap-3">
        {rounds.map((matches, r) => (
          <div key={r} className="flex w-36 shrink-0 flex-col justify-around gap-2">
            <p className="text-center text-xs tracking-widest text-ivory/50 uppercase">{roundName(r)}</p>
            {matches.map((m) => {
              // Only this round's tables are on the server.
              const openable = view.phase !== 'finished' && r + 1 === view.roundNo
              return (
                <button
                  key={m.id}
                  type="button"
                  disabled={!openable}
                  onClick={() => onOpen(m.id)}
                  className={`rounded-xl border px-2 py-1.5 text-left text-sm disabled:cursor-default ${view.table?.id === m.id ? 'border-gold bg-gold/15' : 'border-ivory/15 bg-felt-900/80'}`}
                >
                  {m.teams.map((team, i) => (
                    <span key={i} className={`flex justify-between ${team !== null && m.winner === team ? 'font-bold text-gold' : m.winner !== null ? 'text-ivory/35 line-through' : ''}`}>
                      <span>
                        {team === null ? '—' : `Team ${team + 1}`}
                        {team !== null && team === yourTeam && ' •'}
                      </span>
                    </span>
                  ))}
                  {m.live && <span className="text-[10px] font-bold tracking-widest text-emerald-300 uppercase">● Live</span>}
                </button>
              )
            })}
          </div>
        ))}
      </div>
    </div>
  )
}
