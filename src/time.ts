export const MIN = 60_000;
export const HALF_HOUR = 30 * MIN;

export const floorHalfHour = (t: number) => Math.floor(t / HALF_HOUR) * HALF_HOUR;

/** "7:30p", the guide's clock style. */
export function clock(t: number): string {
  const d = new Date(t);
  const h = d.getHours() % 12 || 12;
  const m = d.getMinutes().toString().padStart(2, '0');
  return `${h}:${m}${d.getHours() < 12 ? 'a' : 'p'}`;
}

export function dayLabel(t: number): string {
  return new Date(t).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' });
}

/** "Tonight 8:00p", "Tomorrow 9:30p", "Sat 7:00p". */
export function airingLabel(t: number, now = Date.now()): string {
  if (t <= now) return 'On now';
  const d = new Date(t), n = new Date(now);
  const days = Math.round((new Date(d.toDateString()).getTime() - new Date(n.toDateString()).getTime()) / 86_400_000);
  const day = days <= 0 ? (d.getHours() >= 17 ? 'Tonight' : 'Today') : days === 1 ? 'Tomorrow' : d.toLocaleDateString(undefined, { weekday: 'short' });
  return `${day} ${clock(t)}`;
}
