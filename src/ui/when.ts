// A time as a player would say it. In the first load: the profiles say it too.

const clock = (d: Date): string => d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' });

/** "today at 14:05", "3 Jan at 14:05". */
export function when(at: number, now = Date.now()): string {
  const d = new Date(at);
  if (d.toDateString() === new Date(now).toDateString()) return `today at ${clock(d)}`;
  const year = d.getFullYear() === new Date(now).getFullYear() ? {} : { year: 'numeric' } as const;
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...year })} at ${clock(d)}`;
}
