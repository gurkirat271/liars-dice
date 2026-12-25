import { useState } from 'react'
import { Button } from './ui.tsx'

const STEPS = [
  ['Roll', 'Everyone has hidden dice. You only see your own.'],
  ['Bid', 'A bid says "at least Q dice show F" across the whole table. No wild numbers.'],
  ['Raise or call', 'Raise with a higher quantity, or the same quantity and a higher face. Or call "Liar!".'],
  ['Reveal', 'If the bid is true the caller loses a die, otherwise the bidder does. The loser starts next.'],
  ['Clock', '20 seconds a turn. Time out and you call Liar (or bid 1 × 2 if there is no bid).'],
  ['Match', '3-8 players, 200 coins each into the pot. Rounds knock players out until one takes it all.'],
  ['Tournament', 'Teams take turns, members rotate, 3 dice each. Winning team splits 10,000 coins.'],
  ['Betting', 'Watchers and knocked-out players: one bet per match, between rounds. Win 2× your stake.'],
]

export function HowToPlay() {
  const [open, setOpen] = useState(false)
  return (
    <>
      <button
        type="button"
        aria-label="How to play"
        onClick={() => setOpen(true)}
        className="fixed top-2 right-2 z-30 size-11 rounded-full border border-gold/60 bg-felt-900 font-display text-xl text-gold shadow-lg"
      >
        ?
      </button>
      {open && (
        <div className="fixed inset-0 z-40 grid place-items-center bg-black/80 p-3" onClick={() => setOpen(false)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="how-title"
            className="max-h-full w-full max-w-md overflow-y-auto md:max-w-2xl rounded-2xl border border-gold/40 bg-felt-900 p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 id="how-title" className="mb-2 font-display text-2xl text-gold">
              How to play
            </h2>
            <dl className="space-y-1.5 text-[13px] leading-snug md:grid md:grid-cols-2 md:gap-3 md:space-y-0 md:text-sm">
              {STEPS.map(([term, text]) => (
                <div key={term}>
                  <dt className="inline font-bold text-gold">{term}. </dt>
                  <dd className="inline text-ivory/90">{text}</dd>
                </div>
              ))}
            </dl>
            <Button variant="primary" className="mt-3 w-full" onClick={() => setOpen(false)}>
              Got it
            </Button>
          </div>
        </div>
      )}
    </>
  )
}
