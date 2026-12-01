# Spec: Bot Personal de Control de Gastos por WhatsApp (`whatsapp-gastos`)

> Fuente de intención confirmada: [docs/intent/whatsapp-gastos.md](./docs/intent/whatsapp-gastos.md)

---

## 1. Objective

Construir un asistente personal en **WhatsApp** para registrar, consultar, editar y eliminar gastos variables y **gastos hormiga** en tiempo real sobre un **Google Sheet** en Google Drive, almacenando fotos opcionales de recibos/comprobantes en carpetas mensuales de Drive y devolviendo al instante el impacto real sobre el presupuesto del mes y sobre el **Bolsillo Libre (Liquidez en Nu)**.

### Reglas de Negocio Principales

1. **Ciclo Contable del Día 28 (`Periodo`):**
   - Por defecto, todo gasto ocurrido con `día >= 28` pertenece al mes contable siguiente:
     - Ejemplo normal: `2026-11-28` → Periodo `2026-12` (`Diciembre 2026`).
     - Ejemplo cambio de año: `2026-12-28` → Periodo `2027-01` (`Enero 2027`).
     - Ejemplo antes del corte: `2026-11-27` → Periodo `2026-11` (`Noviembre 2026`).
   - **Adelanto de nómina (Override):** Si el 28 cae fin de semana y pagan el viernes 26 o 27, el usuario puede enviar `iniciar mes` (o cambiar el periodo con un botón al registrar) para que los nuevos gastos caigan ya en el nuevo periodo contable.

2. **Catálogo de Categorías (Optimizado al límite nativo de 10 filas de listas en WhatsApp):**
   WhatsApp Cloud API permite máximo **10 opciones** en un menú desplegable (`list` message). Se estructuran en dos secciones conectadas a tu presupuesto:
   - **Sección 1 — Presupuesto Variable (Descuentan de su fila propia en el Sheet):**
     1. `Alimentación / Mercado`
     2. `Almuerzo Jueves`
     3. `Gasolina Moto`
     4. `Aseo`
     5. `Peluquería`
   - **Sección 2 — Gastos Hormiga / No Presupuestados (Descuentan de `Bolsillo Libre (Liquidez en Nu)`):**
     6. `Comida fuera / Cafés` *(almuerzos fuera, domicilios, snacks, cafés)*
     7. `Transporte extra` *(parqueaderos, Uber/Didi, imprevistos moto)*
     8. `Antojos / Salidas` *(ocio, compras pequeñas, salidas)*
     9. `Otros / Imprevistos` *(cualquier gasto variable extraordinario)*

3. **Medios de Pago y Liquidez vs. Tarjetas de Crédito:**
   - Opciones:
     - `Nu Débito / Efectivo` *(valor por defecto)* → Impacta directamente el gasto ejecutado del presupuesto / `Bolsillo Libre (Nu)` del periodo actual.
     - `TC Bogotá` → Registra el gasto en `Movimientos` pero **no resta liquidez inmediata de Nu**; se suma al acumulador informativo de compras nuevas con `TC Bogotá` para prever la próxima cuota.
     - `TC Nu` → Igual comportamiento informativo para proyectar la próxima cuota de `TC Nu`.

4. **Flujo Híbrido en WhatsApp:**
   - **Modo Rápido (IA con Gemini Flash):** El usuario envía texto libre (`"22k almuerzo afuera"` o `"cafe 6500 tc nu"`) o una **foto de factura/comprobante de Nequi/Nu** (con o sin caption). Gemini extrae `monto`, `categoria`, `descripcion` y `medioPago`. El bot guarda o presenta vista previa lista y devuelve botones de acción rápida (`[✏️ Editar]`, `[🗑️ Eliminar]`, `[💳 Medio Pago]`).
   - **Modo Guiado (Sin depender de IA):** Si el usuario escribe `nuevo`, `gasto` o `menu`, el bot abre la lista interactiva de categorías → pide monto → pide descripción/foto opcional (o botón `[Saltar]`) → confirma y guarda.
   - **Edición y Eliminación:**
     - Inmediata tras registrar mediante botones `[✏️ Editar]` y `[🗑️ Eliminar]` (embebiendo el `gastoId` en el payload del botón).
     - Histórica enviando `ultimos` (muestra lista interactiva con los últimos 8 gastos del periodo actual para editar monto/categoría/descripción/medio de pago o eliminar).
     - Al eliminar un gasto que tenía foto asociada, el bot marca/elimina la fila en `Movimientos` y elimina el archivo en Google Drive para no ocupar espacio basura.

5. **Feedback Anti-Gastos Hormiga en cada Registro:**
   Al guardar un gasto, el mensaje de confirmación incluye:
   - Resumen del gasto guardado (`ID`, Categoría, Monto en COP, Medio de Pago, Periodo, Descripción y si adjuntó foto).
   - **Estado de la categoría** (si es de Presupuesto Variable) y **Saldo restante de `Bolsillo Libre (Nu)`** en el periodo actual.
   - **Semáforo de alerta:**
     - 🟢 `< 80%` consumido.
     - 🟡 `>= 80% y <= 100%` consumido (*"⚠️ Ojo: ya consumiste el X% de tu Bolsillo Libre"*).
     - 🔴 `> 100%` consumido (*"🚨 Alerta: superaste tu Bolsillo Libre por $X"*).

---

## 2. Esquema de Google Sheets y Google Drive

### Pestañas del Google Sheet

1. **`Movimientos` (Base transaccional gestionada por el bot):**
   | Columna | Nombre | Ejemplo | Descripción |
   | :---: | :--- | :--- | :--- |
   | `A` | `ID` | `G-202612-0014` | Identificador único legible |
   | `B` | `Fecha_Hora_ISO` | `2026-11-28T13:15:00-05:00` | Timestamp exacto en hora Colombia (`America/Bogota`) |
   | `C` | `Fecha_Real` | `2026-11-28` | Fecha calendario real |
   | `D` | `Periodo` | `2026-12` | Mes contable asignado (`YYYY-MM`) |
   | `E` | `Tipo` | `HORMIGA` / `VARIABLE` | Clasificación automática según categoría |
   | `F` | `Categoria` | `Comida fuera / Cafés` | Una de las 9 categorías oficiales |
   | `G` | `Monto` | `22000` | Entero en pesos colombianos (COP, sin decimales) |
   | `H` | `Medio_Pago` | `Nu Débito / Efectivo` | `Nu Débito / Efectivo` \| `TC Bogotá` \| `TC Nu` |
   | `I` | `Descripcion` | `Almuerzo afuera corrientazo` | Texto descriptivo opcional |
   | `J` | `Foto_URL` | `https://drive.google.com/...` | Enlace clicable al recibo en Drive (vacío si no hay) |
   | `K` | `Drive_File_ID` | `1abcXYZ...` | ID interno en Drive para borrar foto si se elimina el gasto |
   | `L` | `Estado` | `ACTIVO` | `ACTIVO` \| `ELIMINADO` (borrado lógico o físico limpio) |

2. **`Presupuesto 2026` y `Presupuesto 2027`:**
   - Conserva tus ingresos, gastos fijos, suscripciones y topes variables que compartiste en tu CSV.
   - Añade sección **Ejecución en Tiempo Real (conectada vía `SUMIFS` a `Movimientos`)**:
     - Gastado por cada categoría variable en cada mes (`Periodo`).
     - Desglose de Gastos Hormiga (`Comida fuera / Cafés`, `Transporte extra`, `Antojos / Salidas`, `Otros / Imprevistos`).
     - **`Bolsillo Libre Inicial`** vs. **`Gastos Hormiga Ejecutados (Débito/Efectivo)`** = **`Bolsillo Libre Real Disponible`**.
     - Acumulador informativo de compras del mes con `TC Bogotá` y `TC Nu`.

3. **`_ConfigBot` (Pestaña auxiliar oculta, cero base de datos externa):**
   - Guarda estado conversacional ligero del usuario (`pasoActual`, `borradorGastoJson`), override opcional de periodo (`periodoForzado`) y últimos `message_id` procesados de WhatsApp para **idempotencia** (evitar registros duplicados si Meta reenvía un webhook).

### Estructura en Google Drive para Fotos
- Carpeta raíz compartida con la Service Account: `Control Gastos WhatsApp/`
  - Subcarpetas creadas automáticamente por periodo contable:
    - `2026-12/` → `G-202612-0014_comida-fuera.jpg`
    - `2027-01/` → `G-202701-0001_mercado.jpg`

---

## 3. Tech Stack

- **Runtime & Lenguaje:** Node.js `>=22.x` + TypeScript `^5.7` (`strict: true`, ESM).
- **Hosting Serverless ($0/mes, 0 cold-start sleep):** Vercel Serverless Functions (`@vercel/node`).
- **Mensajería:** WhatsApp Cloud API Oficial (`Graph API v21.0`, `fetch` nativo de Node 22 + verificación HMAC `X-Hub-Signature-256`).
- **IA Multimodal ($0/mes free tier):** `@google/genai` con modelo `gemini-2.5-flash` para parseo de texto libre y extracción OCR de fotos de facturas/comprobantes.
- **Google Workspace ($0/mes):** `googleapis` (Google Sheets API v4 + Google Drive API v3 autenticadas con Google Cloud Service Account vía variables de entorno).
- **Validación y Fechas:** `zod` para esquemas de entrada/salida y `Intl.DateTimeFormat` con zona horaria fija `America/Bogota`.
- **Testing & Calidad:** `vitest` para pruebas unitarias e integración + `eslint` / `prettier`.

---

## 4. Commands

```bash
# Desarrollo local del webhook
npm run dev

# Verificación estática de tipos TypeScript
npm run typecheck

# Ejecutar suite completa de pruebas
npm test

# Ejecutar pruebas con reporte de cobertura
npm run test:coverage

# Linter
npm run lint

# Build de producción
npm run build

# Script CLI para inicializar/migrar las pestañas y fórmulas de tu Google Sheet con tus datos 2026-2027
npm run setup:sheet
```

---

## 5. Project Structure

```text
api/
  webhook.ts                  → Entrypoint Serverless en Vercel (GET verificación Meta + POST mensajes)
src/
  config/
    env.ts                    → Validación con Zod de variables de entorno
    categories.ts             → Catálogo oficial de las 9 categorías y medios de pago
  domain/
    billing-period.ts         → Lógica pura del corte del día 28, cambio de año y override
    expense.ts                → Tipos, validaciones de montos COP (ej. "22k" -> 22000) y alertas >80%
  services/
    whatsapp.service.ts       → Envío de texto, botones interactivos, listas y descarga de media
    sheets.service.ts         → CRUD en 'Movimientos', consulta de saldos y estado en '_ConfigBot'
    drive.service.ts          → Creación de carpetas por periodo, subida y borrado de fotos
    gemini.service.ts         → Extracción estructurada desde texto libre o imagen de recibo
  flows/
    router.ts                 → Enrutador principal de mensajes entrantes y callbacks de botones
    quick-entry.flow.ts       → Registro rápido (texto/foto -> Gemini -> guardado + resumen)
    guided-entry.flow.ts      → Menú interactivo paso a paso sin IA
    edit-delete.flow.ts       → Edición de campos, comando 'ultimos' y eliminación con limpieza en Drive
scripts/
  setup-sheet.ts              → Crea pestañas 'Movimientos', 'Presupuesto 2026/2027' (con tus datos) y '_ConfigBot'
tests/
  domain/                     → Tests unitarios de corte día 28, parseo de montos y alertas
  flows/                      → Tests de integración del flujo de WhatsApp (mocks de Meta/Sheets/Drive/Gemini)
  security/                   → Tests de firma HMAC de Meta, whitelist de teléfono e idempotencia
docs/
  intent/whatsapp-gastos.md   → Declaración de intención acordada
  setup-credenciales.md       → Guía paso a paso ($0 COP) para Meta, Google Cloud, Gemini y Vercel
```

---

## 6. Code Style

TypeScript estricto, funciones de dominio puras y fáciles de probar, nombres descriptivos y formato de moneda colombiana claro (`$22.000`):

```typescript
export interface BillingPeriodInput {
  readonly now: Date;
  readonly cutoffDay?: number; // Default: 28 (inclusive)
  readonly forcedPeriod?: string | null; // Ej. "2026-12" si adelantaron nómina el viernes 26
}

/**
 * Calcula el periodo contable (YYYY-MM) en zona horaria America/Bogota.
 * Si el día en Colombia es >= 28, asigna el mes siguiente (incluyendo Dic -> Ene del año siguiente).
 */
export function resolveBillingPeriod({
  now,
  cutoffDay = 28,
  forcedPeriod = null,
}: BillingPeriodInput): string {
  if (forcedPeriod) return forcedPeriod;

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Bogota',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);

  const year = Number(parts.find((p) => p.type === 'year')?.value);
  const month = Number(parts.find((p) => p.type === 'month')?.value);
  const day = Number(parts.find((p) => p.type === 'day')?.value);

  if (day < cutoffDay) {
    return `${year}-${String(month).padStart(2, '0')}`;
  }

  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  return `${nextYear}-${String(nextMonth).padStart(2, '0')}`;
}
```

---

## 7. Testing Strategy

- **Framework:** `vitest` (ejecución rápida en memoria, sin costos ni llamadas reales a APIs en los tests).
- **Niveles de prueba:**
  1. **Unit Tests (`tests/domain/`):** Cobertura >= 95% en reglas críticas:
     - Corte exacto `27 Nov` (`2026-11`) vs `28 Nov` (`2026-12`) en hora `America/Bogota`.
     - Salto de año `28 Dic 2026` (`2027-01`).
     - Parseo de expresiones colombianas comunes (`"22k"`, `"22.000"`, `"$22,000"`, `"22 mil"` → `22000`).
     - Cálculo de semáforo de `Bolsillo Libre` y separación `Nu Débito` vs `TC Bogotá` / `TC Nu`.
  2. **Flow Integration Tests (`tests/flows/`):** Simulación completa de payloads de WhatsApp Cloud API:
     - Registro rápido con foto + texto → subida a Drive → fila en `Movimientos` → mensaje con saldo y botones.
     - Flujo guiado completo (`nuevo` → categoría → monto → descripción → guardado).
     - Edición de un gasto recién creado y eliminación verificando que se invoque `drive.deleteFile`.
  3. **Security & Reliability Tests (`tests/security/`):**
     - Rechazo (`401`) de webhooks sin firma válida `X-Hub-Signature-256`.
     - Ignorar silenciosamente mensajes de cualquier número distinto a `ALLOWED_WA_PHONE`.
     - Idempotencia ante reintentos de Meta con el mismo `wamid`.

---

## 8. Boundaries

- **Always do (Siempre):**
  - Verificar la firma criptográfica `X-Hub-Signature-256` de Meta y validar que el remitente coincida con `ALLOWED_WA_PHONE` antes de procesar cualquier mensaje o tocar Google Sheets.
  - Usar siempre zona horaria `America/Bogota` al registrar fechas y calcular el corte del día 28.
  - Ejecutar `npm run typecheck && npm test` antes de dar por completada cualquier tarea.
  - Responder `200 OK` rápido a Meta y manejar idempotencia por `message.id` para evitar gastos duplicados.
- **Ask first (Preguntar antes):**
  - Cambiar las columnas del Google Sheet o el listado de las 9 categorías / 3 medios de pago.
  - Agregar cualquier dependencia pesada o servicio externo que requiera tarjeta de crédito o tenga costo.
- **Never do (Nunca):**
  - Guardar credenciales, tokens de Meta, llaves privadas de Google o números de teléfono reales dentro del repositorio (usar únicamente `.env` ignorado en `.gitignore` y variables en Vercel).
  - Sobrescribir o borrar las filas fijas de presupuesto del usuario al editar o eliminar un movimiento.
  - Dejar archivos huérfanos en Google Drive cuando un gasto con foto sea eliminado desde el bot.

---

## 9. Success Criteria

1. Al ejecutar `npm run setup:sheet`, el Google Sheet queda creado/configurado con `Movimientos`, `Presupuesto 2026`, `Presupuesto 2027` (precargado con los datos compartidos por el usuario) y `_ConfigBot`, con fórmulas `SUMIFS` operativas.
2. Enviar `"almuerzo afuera 22k"` (con o sin foto) desde WhatsApp registra la fila en `Movimientos`, sube la foto (si existe) a `Gastos/YYYY-MM/` en Drive, asigna el periodo según la regla del día 28 y responde en `< 4s` con el saldo restante de `Bolsillo Libre (Nu)` y botones `[✏️ Editar]` / `[🗑️ Eliminar]`.
3. Enviar `nuevo` permite registrar un gasto completo usando solo listas desplegables y botones sin depender de IA.
4. Registrar un gasto con `TC Bogotá` o `TC Nu` queda reflejado en `Movimientos` y en el acumulador de tarjetas sin descontar la liquidez disponible en Nu del mes actual.
5. Tocar `[✏️ Editar]` o escribir `ultimos` permite cambiar categoría, monto, medio de pago o descripción en vivo en el Sheet; tocar `[🗑️ Eliminar]` borra el gasto y elimina su foto en Drive.
6. Al superar el 80% o el 100% del `Bolsillo Libre` o del tope de una categoría variable, el bot incluye la alerta preventiva en el mensaje de confirmación.

---

## 10. Assumptions & Open Questions

### Supuestos explícitos (corrígeme si alguno cambia):
1. **Moneda y formato:** Todos los valores son en **Pesos Colombianos (COP)** enteros, aceptando atajos al escribir como `22k`, `22 mil` o `22.000`.
2. **Foto y descripción opcionales:** Ningún gasto te obligará a mandar foto ni descripción (para que anotar un café de $4.000 tome 3 segundos), pero siempre podrás incluirlas.
3. **Uso de Google Drive:** Como Google Service Accounts nuevas no tienen cuota de almacenamiento propio aislada, crearás una carpeta en **tu propio Google Drive** (donde ya pagas *Google Drive + IA*) y la compartirás como "Editor" con el correo de la Service Account del bot (te daré el paso a paso exacto en 3 minutos).
4. **Las 9 categorías propuestas** (5 de tu presupuesto variable: *Alimentación / Mercado*, *Almuerzo Jueves*, *Gasolina Moto*, *Aseo*, *Peluquería* + 4 de gastos hormiga: *Comida fuera / Cafés*, *Transporte extra*, *Antojos / Salidas*, *Otros / Imprevistos*) cubren tu día a día y caben exactas en el límite de 10 filas de listas nativas de WhatsApp.
