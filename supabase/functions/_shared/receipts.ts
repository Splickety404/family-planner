// Turns a receipt into what each item really cost. Shared by the app and the sorter. Amounts are whole cents.
/** `amount` is what was paid; `full` is the price with tax before gift cards and fees, which is what a refund usually is. */
export type Line = { name: string; code: string; amount: number; full?: number; item_id: string | null; returned?: 'started' | 'complete' }
export type RawLine = { name: string; code?: string; price: number; taxed?: boolean; returned?: Line['returned'] }
export type Raw = { store: string; ref: string; bought_on: string; total: number; tax: number; /** Taken off before tax, across everything. */ discount?: number; lines: RawLine[] }

/** Shares an amount out by weight, to the cent. */
export function spread(total: number, weights: number[]): number[] {
  const all = weights.reduce((s, w) => s + w, 0), exact = weights.map((w) => (all ? total * w / all : total / weights.length)), out = exact.map(Math.floor)
  const order = exact.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1])
  for (let left = total - out.reduce((s, x) => s + x, 0), i = 0; left > 0; left--, i++) out[order[i % order.length][1]]++
  return out
}

// Often sold without tax. Only decides which items share the tax, and only when the result is a believable rate.
const UNTAXED = /\b(mittens?|gloves?|hats?|beanie|balaclava|coats?|jackets?|overalls|pants|jeans|leggings|shirts?|tees?|dress(es)?|skirts?|sweaters?|sweatshirts?|hoodies?|pajamas?|socks?|shoes?|boots(?! ?& ?barkley)|sandals|slippers|underwear|bras?|onesies?|bodysuits?|swimsuits?|diapers?|snacks?|cereal|coffee|tea|groceries|formula)\b/i

/** Each line's share of the total: its price, tax on taxed items, then discounts, gift cards and fees across everything. */
export function finalize(r: Raw): Line[] {
  if (!r.lines.length) throw new Error('No items were found.')
  if (![r.total, r.tax, r.discount ?? 0, ...r.lines.map((l) => l.price)].every((n) => Number.isSafeInteger(n) && n >= 0)) throw new Error('Amounts must be whole cents, zero or more.')
  const off = spread(r.discount ?? 0, r.lines.map((l) => l.price)), price = r.lines.map((l, i) => l.price - off[i])
  let taxed = r.lines.map((l) => l.taxed ?? !UNTAXED.test(l.name))
  if (r.lines.some((l) => l.taxed === undefined)) {
    const rate = r.tax / Math.max(1, r.lines.reduce((s, _, i) => s + (taxed[i] ? price[i] : 0), 0))
    if (rate < 0.04 || rate > 0.12) taxed = taxed.map(() => true)
  } else if (!taxed.some(Boolean)) taxed = taxed.map(() => true)
  const tax = spread(r.tax, price.map((p, i) => (taxed[i] ? p : 0))), cost = price.map((p, i) => p + (taxed[i] ? tax[i] : 0))
  return spread(r.total, cost).map((amount, i) => ({ name: r.lines[i].name.slice(0, 200), code: r.lines[i].code ?? '', amount, full: cost[i], item_id: null, ...(r.lines[i].returned && { returned: r.lines[i].returned }) }))
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
const cents = (s: string) => Math.round(+s.replace(/[$,]/g, '') * 100)
const PRICE = /^\$[\d,]+\.\d{2}$/, NOTICE = /^(Delivered|Arriving|Shipped|Not yet shipped|Preparing|Out for delivery|Return |Refund|Replace|Cancel|Picked up)/

/** Reads the text of Amazon's printed order page. Null when anything doesn't add up, so a guess is never saved. */
export function readAmazon(lines: string[]): Raw | null {
  const text = lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l && !/^https?:|^\d+\/\d+\/\d+, /.test(l)), all = text.join('\n')
  const ref = /Order # ?(\d{3}-\d{7}-\d{7})/.exec(all)?.[1], day = /Order placed (\w+) (\d{1,2}), (\d{4})/.exec(all), end = text.findIndex((l) => l.startsWith('Grand Total'))
  const after = (label: RegExp) => { const i = text.findIndex((l) => label.test(l)); for (let j = i; i >= 0 && j < i + 4 && j < text.length; j++) { const m = /\$[\d,]+\.\d{2}/.exec(text[j]); if (m) return cents(m[0]) } return null }
  const subtotal = after(/^Item\(s\) Subtotal/), tax = after(/^Estimated tax/), total = after(/^Grand Total/)
  if (!ref || !day || !MONTHS.includes(day[1]) || end < 0 || subtotal === null || tax === null || total === null) return null
  // Delivery fees charged by some states follow taxable goods, so they are shared the same way as tax.
  const fee = text.slice(0, end).some((l) => /Delivery Fee$/.test(l)) ? after(/Delivery Fee$/) ?? 0 : 0
  const out: RawLine[] = []
  let name: string[] = [], selling = false, notice = false, returned: Line['returned']
  for (const l of text.slice(end + 1)) {
    if (/^Back to top|^Conditions of Use/.test(l)) break
    if (NOTICE.test(l) && !/^Return or replace/.test(l) && !selling) { name = []; notice = true; returned = /^Return started/.test(l) ? 'started' : /^(Return complete|Refunded)/.test(l) ? 'complete' : undefined }
    else if (l.startsWith('Sold by:')) selling = true
    else if (selling && PRICE.test(l)) { out.push({ name: name.join(' ').split(' | ')[0], price: cents(l), ...(returned && { returned }) }); name = []; selling = false; notice = false }
    else if (!selling && !PRICE.test(l) && !/^Refund Total/.test(l) && !(notice && !name.length && /[.?]$/.test(l))) name.push(l)
  }
  if (!out.length || out.some((l) => !l.name) || out.reduce((s, l) => s + l.price, 0) !== subtotal) return null
  return { store: 'Amazon', ref, bought_on: `${day[3]}-${String(MONTHS.indexOf(day[1]) + 1).padStart(2, '0')}-${day[2].padStart(2, '0')}`, total, tax: tax + fee, lines: out }
}
