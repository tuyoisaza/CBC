import { afterEach, it, vi, expect } from 'vitest'
import { screen, render, fireEvent, cleanup } from '@testing-library/react'
import { CfdiTest } from '@/components/admin/sales/CfdiTest'
afterEach(() => { vi.unstubAllGlobals(); cleanup() })
it('requires review, line codes, preview and explicit confirmation', async () => {
  const summary = { lines:[{description:'Kit de prueba 1', quantity:1, unitPrice:100}], subtotal:100, iva:16, total:116 }
  const sender = vi.fn().mockResolvedValueOnce({ok:true,json:async()=>({summary})})
    .mockResolvedValueOnce({ok:true,json:async()=>({summary,approval:'proof',receiver:'Test'})})
    .mockResolvedValueOnce({ok:true,json:async()=>({summary,approval:'new',receiver:'Test'})})
    .mockResolvedValueOnce({ok:true,json:async()=>({status:'stamped',id:'test-id'})})
  vi.stubGlobal('fetch',sender)
  render(<CfdiTest quoteId="q" />)
  fireEvent.click(screen.getByText(/Probar cotización/))
  fireEvent.click(screen.getByText(/Revisar importes/))
  expect(await screen.findByText(/Validar con/)).toBeDisabled()
  fireEvent.change(screen.getByLabelText(/Producto Kit/),{target:{value:'01010101'}})
  fireEvent.change(screen.getByLabelText(/Unidad Kit/),{target:{value:'H87'}})
  fireEvent.click(screen.getByText(/Validar con/))
  expect(await screen.findByText(/Confirmar y generar/)).toBeEnabled()
  fireEvent.change(screen.getByLabelText(/Producto Kit/),{target:{value:'01010102'}})
  expect(screen.queryByText(/Confirmar y generar/)).toBeNull()
  fireEvent.click(screen.getByText(/Validar con/))
  fireEvent.click(await screen.findByText(/Confirmar y generar/))
  expect(await screen.findByText(/test-id/)).toBeTruthy()
  expect(sender.mock.calls.map(c=>JSON.parse(c[1].body).action)).toEqual(['review','preview','preview','issue'])
})
