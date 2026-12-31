# CBC | CFDI Express en pruebas · 31 de diciembre de 2026

Objetivo: revisar una cotización guardada y, solo con confirmación separada del superadministrador, generar un CFDI **sin validez fiscal**. No reemplaza Facturapi. No genera pagos, movimientos de ventas ni comprobantes fiscales en CBC. No envía correos.

## Preparación en un entorno de prueba

1. Revisar la migración aditiva 20261231073000_cfdi_test_run en una base de pruebas y aplicarla allí antes de probar la emisión. Regenerar Prisma. No tocar la base real. La tabla CfdiTestRun es independiente: un intento por cotización y ningún cambio en pedidos o CFDI.
2. En /admin/configuration → CFDI Express · Pruebas, guardar la clave de pruebas y, si hay varios emisores, el ID del emisor de prueba con certificado vigente. Se usa el almacén cifrado de integraciones existente. La integración se configura exclusivamente en la página. No pegar claves en el repositorio, capturas, registros o chats. No se acepta una clave de producción. No se requiere MCP en el servidor.
3. En Ventas → Leads, abrir una cotización de ensayo, o abrir el pedido asociado. Como superadministrador, elegir “CFDI Express · Probar cotización” y “Revisar importes en CBC”. Para un solo tipo de kit, marca la opción de agrupar urgencia y envío antes de revisar si ambos cargos están incluidos en el total. El primer paso es local. Probar dos kits de $100 antes de impuestos: subtotal $200, IVA $32, total $232. Confirmar claves SAT por concepto en el orden de productos, extras, urgencia y envío.
4. “Validar con CFDI Express” consulta el preview sin timbrar. Solo salen precios, cantidades, etiquetas genéricas, claves, receptor de ejemplo oficial y configuración del emisor. No se envían datos del cliente, notas, ID del pedido ni texto de la cotización. El servidor rechaza importes o entorno que no coincidan. No se representa el HTML externo.
5. Solo “Confirmar y generar CFDI de prueba” puede generar en sandbox. Al cambiar claves se debe validar de nuevo. No usar el botón Facturapi. Tras emitir, guardar el ID; si queda en proceso, verificar en el panel TEST. Si se pierde la respuesta, conciliar primero: no hay reenvío automático, ni borrado de intentos inciertos. Para otra prueba usar una nueva cotización.
6. Desactivar la integración desde Configuración para detener llamadas. Conservar recibos de pruebas. Verificar como administrador no elevado que no hay botón y la API deniega el acceso.

## Alcance

Se simula exclusivamente una venta completa en MXN, IVA 16 %, PUE, transferencia 03, G03, precios sin impuesto. Los descuentos sobre kits se reflejan en el precio neto solo en la simulación. No interpreta pagos ni anticipos reales. No emitir si hay diferencias de redondeo: revisar la cotización. No admite tasas mixtas, cancelaciones, complementos, facturación real ni descarga de XML/PDF. Antes de producción: validación fiscal por concepto, autorización expresa, control de duplicados compartido con Facturapi, conciliación por ID y política de conservación.

Referencias: [Vista previa](https://cfdi.express/docs/api/vista-previa-factura) · [Facturas](https://cfdi.express/docs/api/timbrar-factura) · [MCP](https://cfdi.express/docs/api/mcp).

Verificación local: corepack pnpm --filter @cbc/web exec vitest run cfdi-express-test CfdiTest QuoteDetails integration-secrets configuration/route; corepack pnpm --filter @cbc/web typecheck. Pruebas con proveedor y base simulados. Pendiente integración con cuenta y base de pruebas.
