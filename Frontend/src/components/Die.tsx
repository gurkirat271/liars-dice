const PIPS: Record<number, number[]> = {
  1: [4],
  2: [2, 6],
  3: [2, 4, 6],
  4: [0, 2, 6, 8],
  5: [0, 2, 4, 6, 8],
  6: [0, 2, 3, 5, 6, 8],
}

const sizes = { xs: 'size-5 rounded p-[2px]', sm: 'size-7 rounded-md p-[3px]', md: 'size-12 rounded-xl p-1.5', lg: 'size-14 rounded-xl p-2' }

export function Die({
  face,
  size = 'md',
  highlight = false,
  faded = false,
  className = '',
  delay = 0,
}: {
  face: number
  size?: keyof typeof sizes
  highlight?: boolean
  faded?: boolean
  className?: string
  delay?: number
}) {
  return (
    <span
      role="img"
      aria-label={`die showing ${face}`}
      style={{ animationDelay: `${delay}ms` }}
      className={`grid shrink-0 grid-cols-3 grid-rows-3 shadow-md ${sizes[size]} ${highlight ? 'bg-gold ring-2 ring-ivory' : 'bg-ivory'} ${faded ? 'opacity-40' : ''} ${className}`}
    >
      {Array.from({ length: 9 }, (_, i) => (
        <span key={i} className={`m-auto size-[70%] rounded-full ${PIPS[face].includes(i) ? 'bg-felt-950' : ''}`} />
      ))}
    </span>
  )
}
