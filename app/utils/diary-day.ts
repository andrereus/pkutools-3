import { format, isValid, parseISO } from 'date-fns'

// A tool that saved to another day than today opens the diary on that day with
// ?date=yyyy-MM-dd.

const today = () => format(new Date(), 'yyyy-MM-dd')

/** The day a ?date= value names, or today when it names none. */
export const dayFromQuery = (value: unknown): string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && isValid(parseISO(value))
    ? value
    : today()

/** The query that opens the diary on the day. Today needs none. */
export const dayQuery = (day: string): { date?: string } => (day !== today() ? { date: day } : {})
