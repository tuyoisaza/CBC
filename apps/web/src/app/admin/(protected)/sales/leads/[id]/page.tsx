import { db } from '@/lib/db'
import { notFound } from 'next/navigation'
import Link from 'next/link'
import {
  ArrowLeft, Building2, User, Phone, Mail,
  FileText, Plus, ExternalLink
} from 'lucide-react'
import { LeadStatusSelect } from '@/components/admin/sales/LeadStatusSelect'
import { LeadArchiveButton } from '@/components/admin/sales/LeadArchiveButton'
import { CreateOrderPaymentButton } from '@/components/admin/sales/CreateOrderPaymentButton'
import { getPaymentConfig } from '@/lib/payment-config'
import { OrderRevenueClassification } from '@/components/admin/sales/OrderRevenueClassification'
import { QuoteEmailButton } from '@/components/admin/sales/QuoteEmailButton'
import { CfdiTest } from '@/components/admin/sales/CfdiTest'
import { requireSuperadmin } from '@/lib/superadmin'
import { QuoteDetails } from '@/components/admin/sales/QuoteDetails'

export const metadata = { title: 'Lead' }

export default async function LeadDetailPage({
  params,
}: {
  params: { id: string }
}) {
  const lead = await db.lead.findUnique({
    where: { id: params.id },
    include: {
      customer: true,
      quotes: { orderBy: { createdAt: 'desc' }, include: { shippingZone: true, order: { include: { payments: { where: { type: 'deposit' }, orderBy: { createdAt: 'asc' }, take: 1 } } } } },
      messages: { orderBy: { createdAt: 'desc' }, take: 10 },
    },
  })

  if (!lead) notFound()
  const canTestCfdi = await requireSuperadmin().then(() => true, () => false)
  const paymentConfig = await getPaymentConfig()

  const { customer } = lead

  return (
    <div className="space-y-6 max-w-6xl">
      {/* Back + header */}
      <div className="flex items-center gap-4">
        <Link href="/admin/sales/leads" className="text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="h-5 w-5" />
        </Link>
        <div className="flex-1">
          <h1 className="text-2xl font-bold text-foreground">{customer.companyName}</h1>
          <p className="text-sm text-muted-foreground">{customer.contactName}</p>
        </div>
        <LeadStatusSelect leadId={lead.id} currentStatus={lead.status} />
        <LeadArchiveButton leadId={lead.id} archived={lead.archivedAt !== null} />
      </div>

      {lead.archivedAt && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-800 dark:border-amber-900/50 dark:bg-amber-900/20 dark:text-amber-300">
          Este lead está archivado y no aparece en el pipeline. Archivar no cambia los ingresos. Clasifica sus pedidos como prueba o venta no concretada para excluirlos. Usa “Restaurar” para devolverlo al Kanban.
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: details */}
        <div className="lg:col-span-2 space-y-4">
          {/* Quotes */}
          <section id="cotizaciones" className="rounded-xl border border-border bg-card p-5 scroll-mt-6">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">
              Cotizaciones de este lead
            </h2>
            <Link href={`/admin/sales/leads/${lead.id}/quotes/new`} className="mb-4 inline-flex items-center gap-2 rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"><Plus className="h-4 w-4" /> Crear cotización para este lead</Link>
            <p className="mb-4 text-sm text-muted-foreground">1. Crea la cotización. 2. Revisa productos e importes. 3. Envíala al correo del cliente con el botón de la cotización.</p>
            {lead.quotes.length === 0 ? (
              <p className="text-sm text-muted-foreground">Aún no hay cotizaciones. Usa “Crear cotización para este lead” para preparar la propuesta del cliente.</p>
            ) : (
              <div className="space-y-6">
                {lead.quotes.map((q) => (
                  <div
                    key={q.id}
                    className="rounded-lg border border-border p-3"
                  >
                    <div>
                      <p className="text-xs font-medium text-foreground">{q.quoteCode}</p>
                      <p className="text-xs text-muted-foreground mt-0.5">
                        ${q.total.toLocaleString('es-MX')} MXN
                      </p>
                    </div>
                    <span className={`text-xs rounded-full px-2 py-0.5 font-medium ${
                      q.status === 'accepted' ? 'bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400' :
                      q.status === 'sent'     ? 'bg-blue-100 text-blue-700 dark:bg-blue-900/30 dark:text-blue-400' :
                      q.status === 'rejected' ? 'bg-red-100 text-red-700 dark:bg-red-900/30 dark:text-red-400' :
                      'bg-muted text-muted-foreground'
                    }`}>
                      {q.status === 'draft' ? 'Borrador' :
                       q.status === 'sent'  ? 'Enviada' :
                       q.status === 'accepted' ? 'Aceptada' :
                       q.status === 'rejected' ? 'Rechazada' : q.status}
                    </span>
                    <QuoteDetails quote={q} />
                    {canTestCfdi && <CfdiTest quoteId={q.id} />}
                    <QuoteEmailButton quoteId={q.id} email={customer.email} sentAt={q.sentAt?.toISOString() ?? null} />
                    {q.order && <Link href={`/admin/sales/orders/${q.order.id}`} className="mt-2 block text-xs text-primary hover:underline">Ver pedido</Link>}
                    {q.order && <div className="mt-3"><OrderRevenueClassification orderId={q.order.id} reason={q.order.revenueExclusionReason} /></div>}
                    {(!q.order || q.order.channel === 'b2b') && !['Cancelada', 'rejected', 'cancelled'].includes(q.status) && (!q.order || q.order.status === 'pending_payment' || q.order.payments.length === 0 || q.order.payments[0]?.status === 'pending') && q.order?.status !== 'cancelled' && (
                      <CreateOrderPaymentButton
                        quoteId={q.id}
                        defaultProvider={paymentConfig.b2bProvider}
                        existingProvider={q.order?.payments[0]?.provider === 'stripe' || q.order?.payments[0]?.provider === 'mercadopago' ? q.order.payments[0].provider : undefined}
                      />
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>

          {/* Contact card */}
          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">
              Contacto
            </h2>
            <div className="space-y-3">
              {[
                { icon: Building2, label: customer.companyName },
                { icon: User,      label: customer.contactName },
                { icon: Phone,     label: customer.whatsapp, href: `https://wa.me/${customer.whatsapp?.replace(/\D/g,'')}` },
                { icon: Mail,      label: customer.email },
              ].map(({ icon: Icon, label, href }) => (
                label ? (
                  <div key={label} className="flex items-center gap-3 text-sm">
                    <Icon className="h-4 w-4 text-muted-foreground shrink-0" />
                    {href ? (
                      <a href={href} target="_blank" rel="noopener noreferrer"
                        className="text-primary hover:underline flex items-center gap-1">
                        {label} <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="text-foreground">{label}</span>
                    )}
                  </div>
                ) : null
              ))}
            </div>
          </div>

          {/* Order intent */}
          {(lead.boxType || lead.quantity !== null || lead.occasion || lead.message) && (
          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">
              Intención de pedido
            </h2>
            <div className="grid grid-cols-3 gap-4 text-sm">
              <div>
                <p className="text-muted-foreground text-xs uppercase tracking-wider mb-1">Tipo</p>
                <p className="font-semibold text-foreground capitalize">{lead.boxType ?? '—'}</p>
              </div>
              <div>
                <p className="text-muted-foreground text-xs uppercase tracking-wider mb-1">Cajas</p>
                <p className="font-semibold text-foreground">{lead.quantity ?? '—'}</p>
              </div>
              <div>
                <p className="text-muted-foreground text-xs uppercase tracking-wider mb-1">Ocasión</p>
                <p className="font-semibold text-foreground capitalize">{lead.occasion?.replace(/-/g,' ') ?? '—'}</p>
              </div>
            </div>
            {lead.message && (
              <div className="mt-4 p-3 bg-muted/40 rounded-lg text-sm text-muted-foreground">
                {lead.message}
              </div>
            )}
          </div>
          )}

          {/* SAT fiscal data */}
          {customer.rfc && (
            <div className="rounded-xl border border-border bg-card p-5">
              <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">
                Datos fiscales (CFDI)
              </h2>
              <div className="grid grid-cols-2 gap-4 text-sm">
                {[
                  { label: 'RFC', value: customer.rfc },
                  { label: 'Razón social', value: customer.razonSocial },
                  { label: 'CP Fiscal', value: customer.codigoPostalFiscal },
                  { label: 'Régimen', value: customer.regimenFiscal },
                  { label: 'Uso CFDI', value: customer.usoCfdi },
                  { label: 'Email facturación', value: customer.emailFacturacion },
                ].map(({ label, value }) => value ? (
                  <div key={label}>
                    <p className="text-xs text-muted-foreground mb-0.5">{label}</p>
                    <p className="font-medium text-foreground">{value}</p>
                  </div>
                ) : null)}
              </div>
            </div>
          )}
        </div>

        {/* Right: actions */}
        <div className="space-y-4">
          {/* Actions */}
          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="text-sm font-semibold text-muted-foreground uppercase tracking-wider mb-4">
              Acciones
            </h2>
            <div className="space-y-2">
              <a href="#cotizaciones" className="flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"><FileText className="h-4 w-4" /> Ver cotizaciones guardadas</a>
              <Link
                href={`/admin/sales/leads/${lead.id}/quotes/new`}
                className="flex items-center gap-2 w-full rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
              >
                <Plus className="h-4 w-4" /> Crear cotización para este lead
              </Link>
              {customer.whatsapp && (
                <a
                  href={`https://wa.me/${customer.whatsapp.replace(/\D/g,'')}?text=Hola%20${encodeURIComponent(customer.contactName)}%2C%20te%20escribo%20de%20Coffee%20Bunn%20Caf%C3%A9.`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center gap-2 w-full rounded-lg border border-border px-4 py-2.5 text-sm font-medium text-foreground hover:bg-muted transition-colors"
                >
                  <Phone className="h-4 w-4 text-[#25D366]" /> WhatsApp
                </a>
              )}
            </div>
          </div>


        </div>
      </div>
    </div>
  )
}
