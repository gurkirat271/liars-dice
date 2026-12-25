import { useCallback, useEffect, useMemo, useState } from 'react'
import { io } from 'socket.io-client'
import type { Ack, Me } from '../../Backend/src/shared/protocol.ts'
import { HowToPlay } from './components/HowToPlay.tsx'
import { clearToken, fetchMe, getToken, signOut } from './lib/api.ts'
import { Ctx, type AppContext } from './lib/app-context.ts'
import { navigate, usePath } from './lib/router.ts'
import { Auth } from './pages/Auth.tsx'
import { Create, Home, Join } from './pages/Home.tsx'
import { Room } from './pages/Room.tsx'
import { Screen } from './pages/Screen.tsx'

export default function App() {
  const path = usePath()
  const [me, setMe] = useState<Me | null>(null)
  const [loading, setLoading] = useState(() => !!getToken())
  const [offline, setOffline] = useState(false)
  const [message, setMessage] = useState('')

  const toast = useCallback((text: string) => setMessage(text), [])
  useEffect(() => {
    if (!message) return
    const t = setTimeout(() => setMessage(''), 3500)
    return () => clearTimeout(t)
  }, [message])

  const load = useCallback(() => {
    if (!getToken()) return
    fetchMe()
      .then((user) => {
        setMe(user)
        setOffline(false)
      })
      .catch((e) => {
        if (e.status === 401) {
          clearToken()
          setMe(null)
        } else setOffline(true)
      })
      .finally(() => setLoading(false))
  }, [])

  // Refresh coins and the "rejoin" link whenever the player returns to Home.
  useEffect(() => {
    if (path === '/') load()
  }, [path, load])
  useEffect(load, [load])

  const userId = me?.id
  const socket = useMemo(
    () => (userId ? io({ autoConnect: false, auth: (cb) => cb({ token: getToken() }) }) : null),
    [userId],
  )
  useEffect(() => {
    if (!socket) return
    const s = socket
    const onCoins = (coins: number) => setMe((m) => m && { ...m, coins })
    const onError = (e: Error) => {
      if (e.message !== 'UNAUTHORIZED') return
      clearToken()
      setMe(null)
    }
    s.on('coins', onCoins)
    s.on('toast', toast)
    s.on('connect_error', onError)
    s.connect()
    return () => {
      s.off('coins', onCoins)
      s.off('toast', toast)
      s.off('connect_error', onError)
      s.disconnect()
    }
  }, [socket, toast])

  const context = useMemo<AppContext | null>(() => {
    if (!me || !socket) return null
    return {
      me,
      socket,
      toast,
      async send(event, payload = {}) {
        let ack: Ack
        try {
          // Never queue a command: a gift or bet replayed after reconnecting could happen twice.
          if (!socket.connected) throw new Error('offline')
          ack = await socket.timeout(8000).emitWithAck(event, payload)
        } catch {
          ack = { ok: false, error: 'No reply from the server. Check your connection.' }
        }
        if (!ack.ok) toast(ack.error)
        return ack
      },
      logout() {
        void signOut().then(() => {
          setMe(null)
          navigate('/', true)
        })
      },
    }
  }, [me, socket, toast])

  const [, page, code = ''] = path.split('/')
  const room = code.toUpperCase()

  let content
  if (loading || (me && !context)) content = <p className="p-10 text-center text-ivory/60">Shuffling…</p>
  else if (!context) {
    content = offline ? (
      <p className="p-10 text-center">
        Can't reach the server.{' '}
        <button className="underline" onClick={load}>
          Try again
        </button>
      </p>
    ) : (
      <Auth mode={page === 'signup' ? 'signup' : 'login'} onSignedIn={setMe} />
    )
  } else {
    content = (
      <Ctx value={context}>
        {page === 'room' && room ? (
          <Room key={room} code={room} />
        ) : page === 'screen' && room ? (
          <Screen key={room} code={room} />
        ) : page === 'join' ? (
          <Join key={room} initialCode={room} />
        ) : page === 'create' ? (
          <Create />
        ) : (
          <Home />
        )}
      </Ctx>
    )
  }

  return (
    <>
      {content}
      <HowToPlay />
      {message && (
        <div
          role="status"
          className="fixed inset-x-3 top-3 z-50 mx-auto max-w-sm animate-rise rounded-xl border border-gold/50 bg-felt-900 px-4 py-3 text-center text-sm shadow-xl"
        >
          {message}
        </div>
      )}
    </>
  )
}
