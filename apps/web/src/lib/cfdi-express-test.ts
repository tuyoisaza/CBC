import 'server-only'
import { createHash } from 'node:crypto'
import { z } from 'zod'

export class DraftError extends Error {}
const check = (condition: unknown, message: string) => { if (!condition) throw new DraftError(message) }
const cents = (amount: number) => Math.round((amount + Number.EPSILON) * 100)
const amount = z.number().finite().nonnegative().max(99999999)
const row = z.object({
  qty: z.number().int().positive().optional(), quantity: z.number().int().positive().optional(),
  unitPrice: amount.positive(), subtotal: amount.optional(), lineTotal: amount.optional(),
  type: z.string().optional(),
})
const quoteShape = z.object({
  items: z.array(row), extraItems: z.array(row).default([]),
  discount: amount.default(0), shippingFee: amount.default(0), rushFee: amount.default(0),
  subtotal: amount, iva: amount, total: amount.positive(),
})
export const testInput = z.object({
  action: z.enum(['review', 'preview', 'issue']),
  approval: z.string().regex(/^[a-f0-9]{64}$/).optional(),
  codes: z.array(z.object({ product: z.string().regex(/^\d{8}$/), unit: z.string().regex(/^[A-Z0-9]{2,3}$/) }).strict()).max(100).optional(),
}).strict()

// Never pass customer names, RFCs, order IDs or free text from the CRM to the sandbox.
export function summarizeQuote(raw: unknown) {
  const parsed = quoteShape.safeParse(raw)
  if (!parsed.success) throw new DraftError('Hay renglones incompletos. Revisa cantidades y precios.')
  const q = parsed.data
  const lines: { description: string; quantity: number; unitPrice: number; ivaRate: number }[] = []
  let base = 0, shipping = 0, kitCount = 0
  for (const [group, rows] of [['Kit', q.items], ['Extra', q.extraItems]] as const) {
    for (const [idx, item] of rows.entries()) {
      const qty = item.qty ?? item.quantity
      if (!qty || (item.quantity && item.quantity !== qty)) throw new DraftError('Cantidad inválida o ambigua.')
      const cost = qty * item.unitPrice
      for (const saved of [item.lineTotal, item.subtotal]) {
        if (saved !== undefined) check(cents(cost) === cents(saved), 'El importe no coincide con el precio por cantidad.')
      }
      if (item.type === 'shipping') { shipping += cost; continue }
      if (group === 'Kit') { base += cost; kitCount++ }
      lines.push({ description: group + ' de prueba ' + (idx + 1), quantity: qty, unitPrice: item.unitPrice, ivaRate: 0.16 })
    }
  }
  check(lines.length && q.discount <= base, 'Revisa los productos y el descuento.')
  check(!shipping || !q.shippingFee || cents(shipping) === cents(q.shippingFee), 'Hay dos importes de envío distintos.')
  const shippingFee = q.shippingFee || shipping
  check([base, base + shipping].some(n => cents(n) === cents(q.subtotal)), 'El subtotal no coincide con los productos.')
  // Only quote-level volume discounts on kits are supported here.
  if (q.discount) for (const line of lines.slice(0, kitCount)) line.unitPrice *= 1 - q.discount / base
  if (q.rushFee) lines.push({ description: 'Urgencia de prueba', quantity: 1, unitPrice: q.rushFee, ivaRate: 0.16 })
  if (shippingFee) lines.push({ description: 'Envío de prueba', quantity: 1, unitPrice: shippingFee, ivaRate: 0.16 })
  check(lines.length <= 100 && lines.every(l => l.unitPrice > 0), 'Revisa el número y precio de los conceptos.')
  for (const l of lines) l.unitPrice = Number(l.unitPrice.toFixed(6))
  const net = lines.reduce((n,l) => n + l.quantity * l.unitPrice, 0)
  const subtotal = cents(net), iva = cents(net * 0.16)
  check(iva === cents(q.iva) && subtotal + iva === cents(q.total), 'No cuadran subtotal, IVA del 16 % y total. Revisa el redondeo o la tasa antes de continuar.')
  return { lines, subtotal: subtotal / 100, iva: iva / 100, total: cents(q.total) / 100 }
}

export function invoicePayload(summary: ReturnType<typeof summarizeQuote>, merchantId: string, codes: z.infer<typeof testInput>['codes']) {
  if (!codes || codes.length !== summary.lines.length) throw new DraftError('Confirma las claves de producto y unidad de cada concepto.')
  return {
    merchantId, metodoPago: 'PUE', formaPago: '03', usoCfdi: 'G03',
    receiver: { rfc: 'XIA190128J61', name: 'XENON INDUSTRIAL ARTICLES', zip: '01160', regimenFiscal: '601' },
    currency: 'MXN', pricesIncludeTax: false, lineDecimals: 6,
    items: summary.lines.map((l, i) => ({ ...l, productCode: codes[i].product, unitCode: codes[i].unit })),
  }
}
type Invoice = ReturnType<typeof invoicePayload>
export const digest = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex')
export function testConfig(config: Record<string, string | undefined>) {
  const key = config.CFDI_EXPRESS_TEST_KEY, merchant = config.CFDI_EXPRESS_TEST_MERCHANT
  if (!key || !/^sk_test_[a-zA-Z0-9_-]+$/.test(key) || !merchant || !/^[A-Za-z0-9_-]{1,100}$/.test(merchant))
    throw new DraftError('Configura la clave de prueba y el ID de emisor en Configuración → CFDI Express.')
  return { key, merchant }
}
export async function sendTest(body: Invoice, key: string, expected: { subtotal: number; total: number }, issuanceKey?: string) {
  testConfig({ CFDI_EXPRESS_TEST_KEY: key, CFDI_EXPRESS_TEST_MERCHANT: body.merchantId })
  const res = await fetch('https://api.cfdi.express/v1/invoices' + (issuanceKey ? '' : '/preview'), {
    method: 'POST', redirect: 'error', cache: 'no-store', signal: AbortSignal.timeout(26000),
    headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json',
      ...(issuanceKey ? { 'Idempotency-Key': issuanceKey } : {}) },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw new DraftError(res.status === 401 ? 'Revisa la clave de pruebas.' : 'CFDI Express no validó la operación. Revisa emisor y claves SAT.')
  const data = await res.json()
  check(data?.livemode === false && data.merchantId === body.merchantId && data.currency === 'MXN'
    && typeof data.total === 'number' && cents(data.total) === cents(expected.total)
    && typeof data.subtotal === 'number' && cents(data.subtotal) === cents(expected.subtotal),
    'No se pudo conciliar el entorno, el emisor o los importes. Revisa CFDI Express.')
  if (!issuanceKey) {
    check(data.object === 'invoice_preview' && data.receiver?.rfc === body.receiver.rfc, 'No se confirmó la vista previa.')
    return { status: 'preview' }
  }
  check(data.object === 'invoice' && typeof data.id === 'string' && /^[\w-]{1,128}$/.test(data.id)
    && ['stamping', 'stamped'].includes(data.status), 'Respuesta pendiente de conciliación.')
  return { status: String(data.status), id: String(data.id) }
}
