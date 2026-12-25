import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode } from 'react'
import { navigate } from '../lib/router.ts'

const variants = {
  primary: 'bg-gold text-felt-950 enabled:active:brightness-90',
  danger: 'bg-blood text-ivory enabled:active:brightness-90',
  plain: 'border border-ivory/20 bg-felt-700/60 text-ivory enabled:active:bg-felt-600',
}

export function Button({
  variant = 'plain',
  className = '',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: keyof typeof variants }) {
  return (
    <button
      type="button"
      className={`min-h-12 rounded-xl px-4 font-semibold transition disabled:opacity-40 ${variants[variant]} ${className}`}
      {...props}
    />
  )
}

export function Input({ label, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="block min-w-0 text-sm text-ivory/70">
      {label}
      <input
        className="mt-1 block min-h-12 w-full min-w-0 rounded-xl border border-ivory/20 bg-felt-950/70 px-3 text-base text-ivory"
        {...props}
      />
    </label>
  )
}

export function Card({ title, children, className = '' }: { title?: string; children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-ivory/10 bg-felt-900/80 p-4 shadow-lg ${className}`}>
      {title && <h2 className="mb-3 font-display text-lg text-gold">{title}</h2>}
      {children}
    </section>
  )
}

const widths = {
  /** Single forms: a wider input does not help anyone. */
  narrow: 'max-w-md md:max-w-xl',
  normal: 'max-w-md md:max-w-3xl lg:max-w-6xl',
  screen: 'max-w-6xl 2xl:max-w-screen-2xl',
}

export function Page({ children, width = 'normal' }: { children: ReactNode; width?: keyof typeof widths }) {
  return (
    <main className={`mx-auto flex w-full flex-col gap-3 px-3 pt-3 pb-24 md:px-6 lg:gap-4 ${widths[width]}`}>
      {children}
    </main>
  )
}

export function Back({ to = '/', label = 'Home' }: { to?: string; label?: string }) {
  return (
    <button type="button" className="min-h-11 self-start pr-3 text-sm text-ivory/70" onClick={() => navigate(to)}>
      ← {label}
    </button>
  )
}
