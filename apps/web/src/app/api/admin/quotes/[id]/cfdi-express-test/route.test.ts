// @vitest-environment node
import { beforeEach, afterEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { summarizeQuote, testConfig } from '@/lib/cfdi-express-test'
import { SuperadminAccessError } from '@/lib/superadmin'
import { POST } from './route'

const m = vi.hoisted(() => ({ session: vi.fn(), find: vi.fn(), reserve: vi.fn(),
  save: vi.fn(), previous: vi.fn(), config: vi.fn(), send: vi.fn() }))
vi.mock('@/lib/superadmin', () => ({
  SuperadminAccessError: class extends Error { constructor(public status: number) { super() } },
  requireSuperadmin: m.session,
}))
vi.mock('@/lib/integration-secrets', () => ({ IntegrationInputError: class extends Error {}, getIntegrationValues: m.config }))
vi.mock('@/lib/db', () => ({ db: { quote: {findUnique: m.find},
  cfdiTestRun: { createMany: m.reserve, update: m.save, findUnique: m.previous } } }))
const q = { id:'quote1', status:'Creada', updatedAt:'2026-12-30', items:[{qty:2,unitPrice:100,methodName:'PRIVATE'}],
  subtotal:200, iva:32, total:232, notes:'PRIVATE', customer:{rfc:'PRIVATE'} }
const response = { object:'invoice_preview', merchantId:'merchant1', receiver:{rfc:'XIA190128J61'},
  total:232, subtotal:200, currency:'MXN', livemode:false, html:'PRIVATE' }
const codes = [{product:'01010101',unit:'H87'}]
const post = (body: object, origin = 'https://cbc.test') => POST(new NextRequest('https://cbc.test/api/admin/quotes/quote1/cfdi-express-test',
  {method:'POST', headers:{origin,'Content-Type':'application/json'}, body:JSON.stringify(body)}), {params:{id:q.id}})
beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv('NEXTAUTH_URL','https://cbc.test')
  vi.stubGlobal('fetch',m.send)
  m.session.mockResolvedValue({id:'a'})
  m.find.mockResolvedValue(q)
  m.config.mockResolvedValue({CFDI_EXPRESS_TEST_KEY:'sk_test_mock',CFDI_EXPRESS_TEST_MERCHANT:'merchant1'})
  m.reserve.mockResolvedValue({count:1})
  m.send.mockImplementation(async (url:string) => Response.json(url.endsWith('/preview') ? response :
    {...response, object:'invoice',status:'stamped',id:'sandbox123'}))
})
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals() })
it('local review never calls a provider or loads keys',async()=>{
  const r=await post({action:'review'})
  expect(r.status).toBe(200)
  expect(await r.text()).not.toContain('PRIVATE')
  expect(m.send).not.toHaveBeenCalled()
  expect(m.config).not.toHaveBeenCalled()
})
it('blocks non-superadmins before reading data',async()=>{
  m.session.mockRejectedValue(new SuperadminAccessError(403))
  expect((await post({action:'review'})).status).toBe(403)
  expect(m.find).not.toHaveBeenCalled()
})
it('rejects foreign origins and amount overrides',async()=>{
  expect((await post({action:'preview'},'https://bad.test')).status).toBe(403)
  expect((await post({action:'preview',codes,total:100})).status).toBe(400)
  expect(m.send).not.toHaveBeenCalled()
})
it('accepts legacy quantities, extras, rush, discount and counts shipping once',()=>{
  const s=summarizeQuote({...q,items:[{quantity:2,unitPrice:100},{type:'shipping',qty:1,unitPrice:15}],
    extraItems:[{qty:3,unitPrice:5}],shippingFee:15,rushFee:10,discount:10,iva:36.8,total:266.8})
  expect(s.subtotal).toBe(230)
  expect(s.lines.map(l=>l.unitPrice)).toEqual([95,5,10,15])
})
it('refuses malformed and inconsistent quotes',()=>{
  for (const changes of [{total:233},{iva:0},{items:[{qty:2,unitPrice:100,lineTotal:100}]},{items:[]}])
    expect(()=>summarizeQuote({...q,...changes})).toThrow()
})
it('rejects production keys before making requests',async()=>{
  expect(()=>testConfig({CFDI_EXPRESS_TEST_KEY:'sk_live_fake',CFDI_EXPRESS_TEST_MERCHANT:'merchant1'})).toThrow()
  m.config.mockResolvedValue({})
  expect((await post({action:'preview',codes})).status).toBe(422)
  expect(m.send).not.toHaveBeenCalled()
})
it('sends anonymous lines to preview without HTML, tax duplication or customer fields',async()=>{
  const r=await post({action:'preview',codes})
  expect(r.status).toBe(200)
  expect(m.send.mock.calls[0][0]).toBe('https://api.cfdi.express/v1/invoices/preview')
  const wire=m.send.mock.calls[0][1].body
  expect(wire).not.toContain('PRIVATE')
  expect(JSON.parse(wire).pricesIncludeTax).toBe(false)
  expect(await r.text()).not.toContain('PRIVATE')
  expect(m.reserve).not.toHaveBeenCalled()
})
it('rejects a mismatched preview',async()=>{
  m.send.mockResolvedValueOnce(Response.json({...response,total:233}))
  expect((await post({action:'preview',codes})).status).toBe(422)
})
it('rejects a changed version and requires validated snapshot',async()=>{
  const {approval}=await (await post({action:'preview',codes})).json()
  m.find.mockResolvedValue({...q,updatedAt:'2026-12-31'})
  expect((await post({action:'issue',codes,approval})).status).toBe(409)
  expect(m.reserve).not.toHaveBeenCalled()
})
it('deduplicates concurrent requests and persists the test receipt',async()=>{
  const {approval}=await (await post({action:'preview',codes})).json()
  m.reserve.mockResolvedValueOnce({count:1}).mockResolvedValueOnce({count:0})
  const results=await Promise.all([1,2].map(()=>post({action:'issue',codes,approval})))
  expect(results.map(x=>x.status).sort()).toEqual([200,409])
  const sent=m.send.mock.calls.filter(c=>c[0].endsWith('/invoices'))
  expect(sent).toHaveLength(1)
  expect(sent[0][1].headers['Idempotency-Key']).toHaveLength(64)
  expect(m.save).toHaveBeenCalledTimes(1)
})
it('does not retry an uncertain result',async()=>{
  const {approval}=await (await post({action:'preview',codes})).json()
  m.send.mockResolvedValueOnce(Response.json(response)).mockRejectedValueOnce(new Error('PRIVATE'))
  const r=await post({action:'issue',codes,approval})
  expect(r.status).toBe(502)
  expect(await r.text()).not.toContain('PRIVATE')
  expect(m.save).not.toHaveBeenCalled()
  expect(m.send).toHaveBeenCalledTimes(3)
})

it('groups tax-inclusive charges once, rejecting inconsistent totals', () => {
  const kit = {...q, items:[{qty:3,unitPrice:100}], subtotal:300, rushFee:18, shippingFee:30, iva:48, total:348}
  const summary = summarizeQuote(kit, true)
  expect(summary.lines).toHaveLength(1)
  expect(summary.lines[0]).toMatchObject({quantity:3,unitPrice:100})
  expect(summary.subtotal).toBe(300)
  expect(() => summarizeQuote({...kit, total:347}, true)).toThrow()
})
it('resolves one active sandbox merchant from the saved test key', async () => {
  m.config.mockResolvedValue({CFDI_EXPRESS_TEST_KEY:'sk_test_mock'})
  const merchant = {id:'merchant1',livemode:false,status:'active',csd:{status:'active'}}
  m.send.mockResolvedValueOnce(Response.json({has_more:false,data:[merchant]}))
  expect((await post({action:'preview',codes})).status).toBe(200)
  m.send.mockResolvedValueOnce(Response.json({has_more:false,data:[merchant,merchant]}))
  expect((await post({action:'preview',codes})).status).toBe(422)
})
