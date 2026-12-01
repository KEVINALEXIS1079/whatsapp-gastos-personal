# Implementation Plan: Bot Personal de Gastos por WhatsApp (`whatsapp-gastos`)

> Basado en la especificación aprobada: [SPEC.md](../SPEC.md)
> Lista detallada de tareas ejecutable: [tasks/todo.md](./todo.md)

---

## Overview

Construiremos un webhook serverless en **Node.js + TypeScript** desplegable gratis en **Vercel**, conectado a **WhatsApp Cloud API**, **Gemini Flash**, **Google Sheets API** y **Google Drive API**. El sistema permitirá registrar gastos variables y gastos hormiga por texto libre, foto de recibo o menú interactivo, aplicando la regla de corte del día 28 inclusive, diferenciando pagos con liquidez (`Nu Débito / Efectivo`) frente a tarjetas de crédito (`TC Bogotá`, `TC Nu`), permitiendo editar/eliminar registros desde el chat y alertando en tiempo real cuánto saldo queda en `Bolsillo Libre (Nu)`.

---

## Dependency Graph

```text
Task 1: Fundación TypeScript + Reglas de Dominio (Corte 28, Categorías, Montos COP, Alertas >80%)
  │
  ├── Task 2: Servicio Google Sheets + Script `setup:sheet` (Datos 2026/2027 + Fórmulas SUMIFS + _ConfigBot)
  │     │
  │     └── Task 3: Servicio Google Drive (Carpetas por periodo YYYY-MM + Subida y borrado de fotos)
  │
  └── Task 4: Webhook WhatsApp Seguro (HMAC X-Hub-Signature-256 + Whitelist + Idempotencia + Cliente Botones/Listas)
        │
        ├── Task 5: Slice Vertical — Registro Rápido con Gemini Flash + Foto + Alerta Bolsillo Libre
        │
        ├── Task 6: Slice Vertical — Menú Guiado sin IA + Override de Corte Mensual (`iniciar mes`)
        │
        └── Task 7: Slice Vertical — Edición, Eliminación (con Drive cleanup), `ultimos` y Guía Costo $0
```

---

## Architecture Decisions

1. **Estado conversacional e idempotencia en `_ConfigBot` (Cero DB externa):**
   En lugar de añadir Redis o Postgres (que suman cuentas, latencia o límites de expiración en planes gratuitos), el estado de pasos guiados, el override de corte mensual y los últimos `wamid` procesados se almacenan en una hoja auxiliar oculta `_ConfigBot` dentro del mismo Google Sheet. Para un único usuario, la latencia es ~150-250ms y el costo es $0 perpetuo.
2. **Respuesta rápida y prevención de reintentos de Meta:**
   Meta reintenta el webhook si no recibe `200 OK` rápido o si falla la red. Se implementa registro inmediato de `message.id` (`wamid`) para garantizar idempotencia estricta (nunca duplicar un gasto por reintento).
3. **Payloads compactos en botones interactivos:**
   Los botones `[✏️ Editar]`, `[🗑️ Eliminar]` y `[💳 Medio Pago]` codifican el ID del gasto directamente en su `button.id` (ej. `del:G-202612-0014`), permitiendo editar o borrar gastos anteriores incluso si ya pasaron otros mensajes en el chat.
4. **Precarga fiel del presupuesto 2026-2027:**
   El script `npm run setup:sheet` generará automáticamente las pestañas `Presupuesto 2026` y `Presupuesto 2027` con los valores exactos compartidos por el usuario y conectará las filas ejecutadas mediante `SUMIFS` contra `Movimientos` filtrando por `Estado = "ACTIVO"` y `Medio_Pago`.

---

## Task List Index

### Phase 1: Fundación, Dominio y Almacenamiento Google
- [x] **Task 1:** Inicializar proyecto TypeScript/Vitest e implementar dominio financiero puro (corte día 28, montos COP y alertas)
- [x] **Task 2:** Implementar servicio Google Sheets y script `setup:sheet` con presupuesto 2026-2027 y fórmulas `SUMIFS`
- [x] **Checkpoint 1:** Fundación y modelo de Google Sheets verificados

### Phase 2: Infraestructura WhatsApp, Drive y Registro Rápido con IA
- [x] **Task 3:** Implementar servicio Google Drive para fotos organizadas por periodo (`YYYY-MM`) y borrado limpio
- [x] **Task 4:** Construir cliente WhatsApp Cloud API y Webhook Vercel con seguridad HMAC, whitelist e idempotencia
- [x] **Task 5:** Implementar flujo de Registro Rápido con Gemini Flash (texto/foto) y feedback de `Bolsillo Libre (Nu)`
- [x] **Checkpoint 2:** Flujo principal extremo a extremo verificado

### Phase 3: Flujo Guiado, Edición/Eliminación y Empaquetado de Despliegue
- [x] **Task 6:** Implementar flujo de Menú Guiado paso a paso sin IA y comando `iniciar mes` (adelanto de nómina)
- [x] **Task 7:** Implementar edición, eliminación con limpieza en Drive, comando `ultimos` y guía de despliegue costo $0
- [x] **Checkpoint 3:** Proyecto completo, auditado y listo para producción

---

## Parallelization Opportunities

- **Secuenciales obligatorias:** Task 1 debe completarse primero porque define la configuración TypeScript/Vitest y los tipos de dominio compartidos.
- **Paralelizables tras Task 1:** Task 2 (Sheets), Task 3 (Drive) y Task 4 (WhatsApp/Seguridad) tocan adaptadores independientes sobre contratos claros.
- **Paralelizables tras Tasks 2-4:** Tasks 5, 6 y 7 son flujos verticales sobre el `router.ts` que comparten los servicios ya probados.

---

## Risks and Mitigations

| Riesgo | Impacto | Mitigación |
| :--- | :---: | :--- |
| Meta reenvía el mismo webhook si hay micro-corte de red | Alto (gasto duplicado) | Guardar últimos `wamid` en `_ConfigBot` e ignorar duplicados antes de insertar en `Movimientos`. |
| Google Service Account sin cuota propia de almacenamiento en Drive | Alto (error `storageQuotaExceeded` al subir foto) | Subir siempre dentro de una carpeta creada en el Google Drive personal del usuario y compartida con la Service Account; documentado paso a paso en `docs/setup-credenciales.md`. |
| Expiración del token temporal de 24h en Meta Developers | Medio (bot deja de responder al día siguiente) | Documentar en la guía la creación de un **System User Token permanente** en Meta Business Settings desde el día 1. |
| Gemini interpreta mal una foto borrosa o texto ambiguo | Bajo-Medio | Validar salida con `zod`; si falta el monto, pedir solo el monto; e incluir siempre botones `[✏️ Editar]` y `[🗑️ Eliminar]` en la confirmación para corregir en 1 toque. |
| Desfase horario UTC en Vercel vs hora local Colombia (noche del 27 Nov) | Alto (cae en mes equivocado entre 7pm y 12am COL) | Forzar `timeZone: 'America/Bogota'` en toda resolución de fecha y periodo contable, cubierto con tests unitarios de borde horario. |

---

## Open Questions

- Ninguna bloqueante para iniciar implementación; las credenciales reales (`.env`) solo se necesitarán al final cuando ejecutemos `npm run setup:sheet` y despleguemos en Vercel.
