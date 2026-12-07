import { formatDistanceToNowStrict } from 'date-fns';

export function compact(n: number) {
  if (n < 1000) return String(n);
  if (n < 1_000_000) return `${(n / 1000).toFixed(n < 10_000 ? 1 : 0).replace(/\.0$/, '')}K`;
  return `${(n / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
}

/** "5m", "3h", "2d" — like the web's TimeAgo. */
export function timeAgo(date: string) {
  const d = new Date(date);
  const s = (Date.now() - d.getTime()) / 1000;
  if (s < 45) return 'now';
  const txt = formatDistanceToNowStrict(d);
  const [num, unit] = txt.split(' ');
  const u = unit.startsWith('minute') ? 'm' : unit.startsWith('hour') ? 'h' : unit.startsWith('day') ? 'd' : unit.startsWith('month') ? 'mo' : unit.startsWith('year') ? 'y' : 's';
  return `${num}${u}`;
}
