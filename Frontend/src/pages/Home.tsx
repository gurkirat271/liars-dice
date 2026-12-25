import { useState, type FormEvent } from 'react'
import { TEAM_COUNTS } from '../../../Backend/src/game/bracket.ts'
import { ENTRY_FEE } from '../../../Backend/src/game/coins.ts'
import { Back, Button, Card, Input, Page } from '../components/ui.tsx'
import { useApp } from '../lib/app-context.ts'
import { navigate } from '../lib/router.ts'

export function Home() {
  const { me, logout } = useApp()
  return (
    <Page>
      <header className="pt-8 text-center lg:pt-20 lg:pb-6">
        <h1 className="font-display text-4xl text-gold lg:text-6xl">Liar's Table</h1>
      </header>
      <div className="grid gap-3 md:grid-cols-2 md:items-start lg:mx-auto lg:w-full lg:max-w-4xl lg:gap-6">
        <Card className="lg:p-6">
          <div className="flex items-end justify-between gap-2">
            <div className="min-w-0">
              <p className="truncate text-xl font-semibold">{me.username}</p>
              <p className="text-sm text-ivory/60">
                Player ID <span className="font-mono tracking-widest text-ivory">{me.publicId}</span>
              </p>
            </div>
            <p className="shrink-0 text-2xl font-bold text-gold">{me.coins} 🪙</p>
          </div>
        </Card>
        <div className="flex flex-col gap-3">
          {me.activeRoom && (
            <Button variant="danger" onClick={() => navigate(`/room/${me.activeRoom}`)}>
              Rejoin room {me.activeRoom}
            </Button>
          )}
          <Button variant="primary" className="min-h-16 text-lg" onClick={() => navigate('/create')}>
            Create a game
          </Button>
          <Button className="min-h-16 text-lg" onClick={() => navigate('/join')}>
            Join with a code
          </Button>
          <button type="button" className="min-h-11 text-sm text-ivory/60 underline" onClick={logout}>
            Log out
          </button>
        </div>
      </div>
    </Page>
  )
}

export function Create() {
  const { send, me } = useApp()
  const [kind, setKind] = useState<'normal' | 'tournament'>('normal')
  const [teams, setTeams] = useState(4)
  const [play, setPlay] = useState(true)
  const [busy, setBusy] = useState(false)

  async function create() {
    setBusy(true)
    const ack = await send('room:create', { kind, teams, as: play ? 'player' : 'watcher' })
    if (ack.ok) navigate(`/room/${ack.code}`)
    else setBusy(false)
  }

  const choice = (on: boolean) => (on ? 'primary' : 'plain')
  return (
    <Page width="narrow">
      <Back />
      <Card title="Create a game">
        <div className="flex flex-col gap-4">
          <div className="grid grid-cols-2 gap-2">
            <Button variant={choice(kind === 'normal')} onClick={() => setKind('normal')}>Normal</Button>
            <Button variant={choice(kind === 'tournament')} onClick={() => setKind('tournament')}>Tournament</Button>
          </div>
          {kind === 'normal' ? (
            <p className="text-sm text-ivory/70">3-8 players. Each pays {ENTRY_FEE} coins; the winner takes the pot.</p>
          ) : (
            <div>
              <p className="mb-2 text-sm text-ivory/70">Teams of 2-4. The winning team splits 10,000 coins.</p>
              <div className="grid grid-cols-5 gap-2">
                {TEAM_COUNTS.map((n) => (
                  <Button key={n} variant={choice(teams === n)} className="px-0" onClick={() => setTeams(n)}>
                    {n}
                  </Button>
                ))}
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant={choice(play)} onClick={() => setPlay(true)}>I'll play</Button>
            <Button variant={choice(!play)} onClick={() => setPlay(false)}>I'll watch</Button>
          </div>
          {play && kind === 'normal' && me.coins < ENTRY_FEE && (
            <p className="text-sm text-blood">You need {ENTRY_FEE} coins to play, so you will join as a watcher.</p>
          )}
          <Button variant="primary" disabled={busy} onClick={create}>Create room</Button>
        </div>
      </Card>
    </Page>
  )
}

export function Join({ initialCode }: { initialCode: string }) {
  const { send } = useApp()
  const [code, setCode] = useState(initialCode)

  async function join(as: 'player' | 'watcher') {
    const ack = await send('room:join', { code, as })
    if (ack.ok) navigate(`/room/${ack.code}`, true)
  }
  function submit(e: FormEvent) {
    e.preventDefault()
    void join('player')
  }

  return (
    <Page width="narrow">
      <Back />
      <Card title="Join a room">
        <form onSubmit={submit} className="flex flex-col gap-3">
          <Input label="Room code" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().trim())} autoCapitalize="characters" autoComplete="off" maxLength={5} required />
          <Button type="submit" variant="primary" disabled={code.length < 5}>Join to play</Button>
          <Button disabled={code.length < 5} onClick={() => join('watcher')}>Join to watch</Button>
        </form>
      </Card>
    </Page>
  )
}
