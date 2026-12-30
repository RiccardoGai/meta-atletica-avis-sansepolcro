/**
 * Dates are stored in UTC and shown in Italian time.
 * "Local" values are what a datetime-local field holds (2026-10-25T18:30); "days" are 2026-10-25.
 */
const romeFormat = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
})
const DAY_MS = 24 * 60 * 60 * 1000

export function toRomeLocal(date: string | Date): string {
  return romeFormat.format(new Date(date)).replace(' ', 'T')
}

/** Null when the text is not a date or the hour is skipped by the clock change. An hour that happens twice is the first. */
export function romeToUtc(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return null
  const asUtc = Date.parse(`${local}:00Z`)
  if (Number.isNaN(asUtc)) return null
  // Rome is two hours ahead of UTC in summer and one in winter: the right one converts back to the same text.
  for (const offset of [2, 1]) {
    const date = new Date(asUtc - offset * 60 * 60 * 1000)
    if (toRomeLocal(date) === local) return date.toISOString()
  }
  return null
}

/** Same Italian hour on another day. */
export function moveToDay(date: string, day: string): string | null {
  return romeToUtc(`${day}T${toRomeLocal(date).slice(11)}`)
}

export function isDay(value: string | undefined): value is string {
  return value !== undefined && /^\d{4}-\d{2}-\d{2}$/.test(value) && romeToUtc(`${value}T12:00`) !== null
}

export function today(): string {
  return toRomeLocal(new Date()).slice(0, 10)
}

export function addDays(day: string, days: number): string {
  return new Date(Date.parse(day) + days * DAY_MS).toISOString().slice(0, 10)
}

/** First day of the month, some months away. */
export function addMonths(day: string, months: number): string {
  const date = new Date(day)
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1)).toISOString().slice(0, 10)
}

export function weekGrid(day: string): string[] {
  const monday = addDays(day, -((new Date(day).getUTCDay() + 6) % 7))
  return Array.from({ length: 7 }, (_, index) => addDays(monday, index))
}

/** The whole weeks that contain the month. */
export function monthGrid(day: string): string[] {
  const nextMonth = addMonths(day, 1)
  const days: string[] = []
  for (let monday = weekGrid(addMonths(day, 0))[0]; monday < nextMonth; monday = addDays(monday, 7)) {
    days.push(...weekGrid(monday))
  }
  return days
}

/** Writes a day in Italian, e.g. { weekday: 'long', day: 'numeric' }. */
export function formatDay(day: string, options: Intl.DateTimeFormatOptions): string {
  return new Intl.DateTimeFormat('it-IT', { ...options, timeZone: 'UTC' }).format(new Date(day))
}

export function formatDateTime(date: string): string {
  const local = toRomeLocal(date)
  const day = formatDay(local.slice(0, 10), { weekday: 'short', day: 'numeric', month: 'long', year: 'numeric' })
  return `${day}, ore ${local.slice(11)}`
}
