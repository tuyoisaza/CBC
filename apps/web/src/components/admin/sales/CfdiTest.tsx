'use client'
import { useState } from 'react'
import type { summarizeQuote } from '@/lib/cfdi-express-test'

const money = (n: number) => n.toLocaleString('es-MX', { style: 'currency', currency: 'MXN' })
export function CfdiTest({ quoteId }: { quoteId: string }) {
  const [grouped, setGrouped] = useState(false)
  const [summary, setSummary] = useState<ReturnType<typeof summarizeQuote>>()
  const [codes, setCodes] = useState<{product: string; unit: string}[]>([])
  const [approval, setApproval] = useState('')
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState(false)
  const [notice, setNotice] = useState('')
  async function run(action: 'review' | 'preview' | 'issue') {
    if (busy || done) return
    setBusy(true)
    setNotice('')
    setApproval('')
    try {
      const res = await fetch('/api/admin/quotes/' + encodeURIComponent(quoteId) + '/cfdi-express-test', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, grouped, codes: action === 'review' ? undefined : codes, approval: approval || undefined }),
      })
      const data = await res.json()
      if (!res.ok) { setNotice(data.error || 'No se pudo validar.'); return }
      if (action === 'issue') {
        setDone(true)
        setNotice((data.status === 'stamped' ? 'Prueba timbrada' : 'Prueba en proceso. Consulta CFDI Express') + ' · ID: ' + data.id + ' · Sin validez fiscal.')
      } else {
        setSummary(data.summary)
        if (action === 'review') setCodes(data.summary.lines.map(() => ({ product: '', unit: '' })))
        if (action === 'preview') {
          setApproval(data.approval)
          setNotice('Importes validados por CFDI Express para ' + data.receiver + '. Revisa antes de confirmar.')
        }
      }
    } catch { setNotice(action === 'issue' ? 'Resultado incierto. Consulta CFDI Express antes de repetir.' : 'No se pudo consultar. Reintenta.') }
    finally { setBusy(false) }
  }
  return <details className="rounded-xl border p-4 my-3 text-sm">
    <summary className="font-semibold cursor-pointer">CFDI Express · Probar cotización</summary>
    <p className="my-3">Sin validez fiscal. Se simula pago total por transferencia (PUE · 03 · G03), no un anticipo. No se modifica el pedido.</p>
    <label className="my-3 flex items-center gap-2">
      <input type="checkbox" checked={grouped} disabled={busy || done} onChange={event => {
        setGrouped(event.target.checked); setApproval(''); setSummary(undefined); setCodes([]); setNotice('')
      }} />
      Agrupar urgencia y envío en el precio de cada kit (total con IVA incluido)
    </label>
    {!summary && <button type="button" className="underline" disabled={busy} onClick={() => run('review')}>Revisar importes en CBC</button>}
    {summary && <>
      <p>Solo se enviarán importes, cantidades, claves SAT y conceptos genéricos al entorno de prueba. Receptor de prueba: XENON INDUSTRIAL ARTICLES.</p>
      <fieldset disabled={busy || done}>
        {summary.lines.map((l,i) => <div key={i} className="my-3 flex flex-wrap items-end gap-3">
          <span className="flex-1">{l.description} · {l.quantity} × {l.unitPrice.toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 6 })} MXN sin IVA</span>
          {(['product','unit'] as const).map(field => <label key={field}>
            {field === 'product' ? 'Producto SAT' : 'Unidad SAT'}
            <input aria-label={(field === 'product' ? 'Producto ' : 'Unidad ') + l.description}
              className="block max-w-32 rounded border p-2" maxLength={field === 'product' ? 8 : 3}
              value={codes[i]?.[field] ?? ''} onChange={e => {
                const value = e.target.value.trim().toUpperCase()
                setApproval(''); setNotice('')
                setCodes(codes.map((c,j) => i === j ? { ...c, [field]: value } : c))
              }} />
          </label>)}
        </div>)}
        <p className="my-3">Subtotal neto {money(summary.subtotal)} · IVA {money(summary.iva)} · <strong>Total {money(summary.total)} MXN</strong></p>
        {!done && <button type="button" className="rounded-md bg-primary text-primary-foreground p-3 disabled:opacity-50"
          disabled={!codes.every(c => /^\d{8}$/.test(c.product) && /^[A-Z0-9]{2,3}$/.test(c.unit))}
          onClick={() => run(approval ? 'issue' : 'preview')}>
          {approval ? 'Confirmar y generar CFDI de prueba' : 'Validar con CFDI Express'}
        </button>}
      </fieldset>
    </>}
    <p role="status" className="mt-2">{busy ? 'Procesando…' : notice}</p>
  </details>
}
