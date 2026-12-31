import type { NextRequest } from 'next/server'
import { db } from '@/lib/db'
import { requireSuperadmin } from '@/lib/superadmin'
import { getIntegrationValues } from '@/lib/integration-secrets'
import { configurationResponse as json, configurationError, readConfigurationBody } from '@/lib/configuration-http'
import { digest, DraftError, invoicePayload, sendTest, summarizeQuote, resolveTestConfig, testInput } from '@/lib/cfdi-express-test'

export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const actor = await requireSuperadmin()
    const input = testInput.safeParse(await readConfigurationBody(req))
    if (!input.success) return json({ error: 'Revisa las claves de producto y unidad.' }, 400)
    const quote = await db.quote.findUnique({
      where: { id: params.id },
      select: { id: true, updatedAt: true, status: true, items: true, extraItems: true, discount: true,
        shippingFee: true, rushFee: true, subtotal: true, iva: true, total: true },
    })
    if (!quote || /cancel|rechaz|reject/i.test(quote.status)) return json({ error: 'Cotización no disponible.' }, 404)
    const summary = summarizeQuote(quote, input.data.grouped)
    if (input.data.action === 'review') return json({ summary })
    const { key, merchant } = await resolveTestConfig(await getIntegrationValues(['CFDI_EXPRESS_TEST_KEY', 'CFDI_EXPRESS_TEST_MERCHANT']))
    const payload = invoicePayload(summary, merchant, input.data.codes)
    const approval = digest([quote.id, quote.updatedAt, actor.id, payload])
    const issue = input.data.action === 'issue'
    if (issue && input.data.approval !== approval) return json({ error: 'La cotización cambió. Vuelve a validarla.' }, 409)
    // Repeat the non-billable preview before issuance, never trust browser amounts.
    await sendTest(payload, key, summary)
    if (!issue) return json({ summary, approval, receiver: payload.receiver.name })
    const keyId = digest(['cbc-sandbox-v1', quote.id])
    // Persistent uniqueness is independent of the provider's idempotency window.
    const reserved = await db.cfdiTestRun.createMany({
      data: [{ quoteId: quote.id, actorId: actor.id, fingerprint: approval }], skipDuplicates: true,
    })
    if (reserved.count !== 1) {
      const previous = await db.cfdiTestRun.findUnique({ where: { quoteId: quote.id } })
      if (previous?.providerId && previous.fingerprint === approval)
        return json({ id: previous.providerId, status: previous.status })
      return json({ error: 'Ya hay un intento. Revísalo en CFDI Express antes de repetir.' }, 409)
    }
    try {
      const receipt = await sendTest(payload, key, summary, keyId)
      if (!receipt.id) throw new Error('Missing receipt')
      await db.cfdiTestRun.update({ where: { quoteId: quote.id }, data: { providerId: receipt.id, status: receipt.status } })
      return json(receipt)
    } catch {
      return json({ error: 'Resultado sin confirmar. Revisa CFDI Express en modo de prueba. No se reenviará esta cotización.' }, 502)
    }
  } catch (error) {
    if (error instanceof DraftError) return json({ error: error.message }, 422)
    return configurationError(error)
  }
}
