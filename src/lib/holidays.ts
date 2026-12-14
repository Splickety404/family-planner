import { addDays, weekday } from './dates.ts'

const p = (n: number) => String(n).padStart(2, '0')
const on = (m: number, d: number) => (y: number) => `${y}-${p(m)}-${p(d)}`
const nth = (m: number, day: number, n: number) => (y: number) => { const first = `${y}-${p(m)}-01`; return addDays(first, ((day - weekday(first) + 7) % 7) + (n - 1) * 7) }
const lastMonday = (y: number) => { const end = `${y}-05-31`; return addDays(end, -((weekday(end) + 6) % 7)) }
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, g = Math.floor((8 * b + 13) / 25)
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451)
  return `${y}-${p(Math.floor((h + l - 7 * m + 114) / 31))}-${p(((h + l - 7 * m + 114) % 31) + 1)}`
}

export const HOLIDAYS: { id: string; name: string; date: (y: number) => string }[] = [
  { id: 'newyear', name: 'New Year’s Day', date: on(1, 1) },
  { id: 'mlk', name: 'Martin Luther King Jr. Day', date: nth(1, 1, 3) },
  { id: 'valentines', name: 'Valentine’s Day', date: on(2, 14) },
  { id: 'presidents', name: 'Presidents’ Day', date: nth(2, 1, 3) },
  { id: 'stpatricks', name: 'St. Patrick’s Day', date: on(3, 17) },
  { id: 'easter', name: 'Easter', date: easter },
  { id: 'mothers', name: 'Mother’s Day', date: nth(5, 0, 2) },
  { id: 'memorial', name: 'Memorial Day', date: lastMonday },
  { id: 'juneteenth', name: 'Juneteenth', date: on(6, 19) },
  { id: 'fathers', name: 'Father’s Day', date: nth(6, 0, 3) },
  { id: 'july4', name: 'Independence Day', date: on(7, 4) },
  { id: 'labor', name: 'Labor Day', date: nth(9, 1, 1) },
  { id: 'columbus', name: 'Columbus / Indigenous Peoples’ Day', date: nth(10, 1, 2) },
  { id: 'halloween', name: 'Halloween', date: on(10, 31) },
  { id: 'veterans', name: 'Veterans Day', date: on(11, 11) },
  { id: 'thanksgiving', name: 'Thanksgiving', date: nth(11, 4, 4) },
  { id: 'christmaseve', name: 'Christmas Eve', date: on(12, 24) },
  { id: 'christmas', name: 'Christmas Day', date: on(12, 25) },
  { id: 'newyearseve', name: 'New Year’s Eve', date: on(12, 31) },
]
export const holidaysOn = (d: string, shown: string[]) => HOLIDAYS.filter((h) => shown.includes(h.id) && h.date(+d.slice(0, 4)) === d).map((h) => h.name)
