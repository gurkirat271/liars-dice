import { useState, type FormEvent } from 'react'
import type { Me } from '../../../Backend/src/shared/protocol.ts'
import { Die } from '../components/Die.tsx'
import { Button, Card, Input, Page } from '../components/ui.tsx'
import { signIn } from '../lib/api.ts'
import { navigate, usePath } from '../lib/router.ts'

export function Auth({ mode, onSignedIn }: { mode: 'login' | 'signup'; onSignedIn: (me: Me) => void }) {
  const path = usePath()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const signup = mode === 'signup'
  // Someone who followed an invite link stays on it, so they land in the room after signing in.
  const invited = path.startsWith('/join/') || path.startsWith('/room/')
  const [switched, setSwitched] = useState(false)
  const creating = invited ? switched : signup

  async function submit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    try {
      const me = await signIn(creating ? 'signup' : 'login', username, password)
      if (!invited) navigate('/', true)
      onSignedIn(me)
    } catch (err) {
      setError((err as Error).message)
      setBusy(false)
    }
  }

  return (
    <Page>
      <div className="grid gap-3 lg:min-h-[75dvh] lg:grid-cols-2 lg:content-center lg:items-center lg:gap-12">
        <header className="pt-10 pb-4 text-center lg:p-0">
          <div className="mb-3 flex justify-center gap-2">
            {[5, 2, 6].map((face, i) => (
              <Die key={face} face={face} className="animate-roll" delay={i * 90} />
            ))}
          </div>
          <h1 className="font-display text-4xl text-gold lg:text-6xl">Liar's Table</h1>
          <p className="text-ivory/60">Bluff your colleagues. Play coins only.</p>
        </header>
        <Card title={creating ? 'Sign up' : 'Log in'} className="md:mx-auto md:w-full md:max-w-md lg:p-6">
          <form onSubmit={submit} className="flex flex-col gap-3">
            <Input label="Username" value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" autoCapitalize="none" maxLength={16} required />
            <Input label="Password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete={creating ? 'new-password' : 'current-password'} required />
            {error && <p className="text-sm text-blood" role="alert">{error}</p>}
            <Button type="submit" variant="primary" disabled={busy}>
              {creating ? 'Create account' : 'Log in'}
            </Button>
          </form>
          <button
            type="button"
            className="mt-3 min-h-11 w-full text-sm text-ivory/70 underline"
            onClick={() => {
              setError('')
              if (invited) setSwitched(!switched)
              else navigate(signup ? '/login' : '/signup')
            }}
          >
            {creating ? 'I already have an account' : 'New here? Sign up and get 1000 coins'}
          </button>
        </Card>
      </div>
    </Page>
  )
}
