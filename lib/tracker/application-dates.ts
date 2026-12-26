import {getIstCalendarDateKey} from '@/lib/opportunities-data';

export function followDate(now = new Date()) {
  const day = new Date(getIstCalendarDateKey(now)+'T12:00:00Z');
  day.setUTCDate(day.getUTCDate()+4);
  return day.toISOString().slice(0,10);
}

export function trackerDay(value:string) {
  if (/^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value))) {
    return getIstCalendarDateKey(value);
  }
  return value;
}
