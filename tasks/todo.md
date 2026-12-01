# Task Breakdown: Bot Personal de Gastos por WhatsApp

> Plan técnico asociado: [tasks/plan.md](./plan.md)
> Especificación fuente: [SPEC.md](../SPEC.md)

---

## Task 1: Inicializar proyecto TypeScript/Vitest e implementar dominio financiero puro

**Description:** Configurar el proyecto Node.js 22 + TypeScript estricto + Vitest + ESLint y construir toda la lógica pura de negocio sin dependencias externas: catálogo de las 9 categorías y 3 medios de pago, cálculo del periodo contable con corte el día 28 inclusive en hora `America/Bogota` (incluyendo cambio de año Dic → Ene y override manual), parseo de montos colombianos (`22k`, `22.000`, `22 mil`) y cálculo de alertas (>80% y >100%) sobre categorías y `Bolsillo Libre (Nu)`.

**Acceptance criteria:**
- [x] `resolveBillingPeriod` asigna `2026-11` el `2026-11-27 23:59 COL`, `2026-12` el `2026-11-28 00:01 COL`, `2027-01` el `2026-12-28` y respeta `forcedPeriod` si existe.
- [x] `parseCopAmount` convierte formatos como `"22k"`, `"22.5k"`, `"$22.000"`, `"22 mil"` y `"22000"` a enteros COP válidos y rechaza valores `<= 0` o inválidos.
- [x] El catálogo exporta exactamente las 9 categorías divididas en `VARIABLE` (5) y `HORMIGA` (4) y calcula correctamente el semáforo de alerta (`OK`, `WARN_80`, `EXCEEDED_100`) diferenciando `Nu Débito / Efectivo` de tarjetas de crédito.

**Verification:**
- [x] Tests pass: `npx vitest run tests/domain`
- [x] Build/Types succeed: `npm run typecheck`
- [x] Manual check: Revisar cobertura de casos borde horarios UTC vs `America/Bogota`.

**Dependencies:** None

**Files likely touched:**
- `package.json`
- `tsconfig.json`
- `src/config/categories.ts`
- `src/domain/billing-period.ts`
- `src/domain/expense.ts`
- `tests/domain/domain.test.ts`

**Estimated scope:** Medium (5 files + config)

---

## Task 2: Implementar servicio Google Sheets y script `setup:sheet` con presupuesto 2026-2027

**Description:** Crear la validación de variables de entorno, el adaptador `SheetsService` (insertar movimiento, actualizar campos, marcar eliminado, listar últimos movimientos del periodo, leer resumen de presupuesto/Bolsillo Libre y leer/escribir estado e idempotencia en `_ConfigBot`) y el comando `npm run setup:sheet` que crea las pestañas `Movimientos`, `Presupuesto 2026`, `Presupuesto 2027` (con los datos reales compartidos por el usuario) y `_ConfigBot` con fórmulas `SUMIFS`.

**Acceptance criteria:**
- [x] `SheetsService` soporta crear, obtener por ID, listar últimos `N` activos, editar y marcar como `ELIMINADO` un gasto en `Movimientos`, además de calcular el saldo restante de la categoría y de `Bolsillo Libre (Nu)`.
- [x] `SheetsService` gestiona en `_ConfigBot` la sesión conversacional actual, el `periodoForzado` opcional y la lista acotada de últimos `wamid` procesados.
- [x] `scripts/setup-sheet.ts` genera de forma idempotente las pestañas con encabezados, datos de presupuesto 2026/2027 y fórmulas `SUMIFS` sin sobrescribir movimientos existentes si se vuelve a correr.

**Verification:**
- [x] Tests pass: `npx vitest run tests/services/sheets.test.ts`
- [x] Build/Types succeed: `npm run typecheck`
- [x] Manual check: Inspeccionar estructura de filas y fórmulas `SUMIFS` generadas por el builder del Sheet.

**Dependencies:** Task 1

**Files likely touched:**
- `src/config/env.ts`
- `src/services/sheets.service.ts`
- `scripts/setup-sheet.ts`
- `tests/services/sheets.test.ts`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: After Tasks 1-2 (Fundación y Modelo Google Sheets)
- [x] Todos los tests unitarios de dominio y servicio de Sheets pasan (`npm test`)
- [x] Compilación TypeScript estricta sin errores (`npm run typecheck`)
- [x] El generador de pestañas cubre todas las categorías y cifras 2026-2027 del usuario

---

## Task 3: Implementar servicio Google Drive para fotos por periodo y borrado limpio

**Description:** Construir `DriveService` para gestionar los recibos fotográficos dentro de la carpeta raíz compartida del usuario: crear o reutilizar subcarpetas por periodo contable (`YYYY-MM`), subir el buffer de imagen descargado de WhatsApp con nombre legible (`G-202612-0014_comida-fuera.jpg`), devolver `{ fileId, webViewLink }` y eliminar el archivo de Drive cuando el usuario borre el gasto.

**Acceptance criteria:**
- [x] Busca primero si ya existe la subcarpeta del periodo (`2026-12`) antes de crearla para evitar carpetas duplicadas.
- [x] Sube imágenes (`image/jpeg`, `image/png`, `image/webp`) y retorna tanto `fileId` como `webViewLink`.
- [x] `deleteReceipt(fileId)` elimina el archivo en Drive y maneja de forma segura el caso en que el archivo ya no exista (`404`) sin romper el flujo de borrado del gasto.

**Verification:**
- [x] Tests pass: `npx vitest run tests/services/drive.test.ts`
- [x] Build/Types succeed: `npm run typecheck`
- [x] Manual check: Verificar que no se creen subcarpetas repetidas ante llamadas concurrentes/sucesivas.

**Dependencies:** Task 1

**Files likely touched:**
- `src/services/drive.service.ts`
- `tests/services/drive.test.ts`

**Estimated scope:** Small (2 files)

---

## Task 4: Construir cliente WhatsApp Cloud API y Webhook Vercel con seguridad

**Description:** Implementar `WhatsAppService` (envío de mensajes de texto, tarjetas con botones de respuesta rápida hasta 3 botones, listas desplegables interactivas de hasta 10 filas y descarga autenticada de imágenes por `mediaId`) junto con el endpoint serverless `api/webhook.ts` que resuelve el challenge `GET` de Meta, verifica la firma HMAC `X-Hub-Signature-256` sobre el raw body, filtra por `ALLOWED_WA_PHONE` y garantiza idempotencia por `wamid`.

**Acceptance criteria:**
- [x] `GET /api/webhook` valida `hub.verify_token` y responde el `hub.challenge` (`200`) o `403` si no coincide.
- [x] `POST /api/webhook` rechaza con `401` firmas `X-Hub-Signature-256` inválidas o ausentes, ignora remitentes fuera de `ALLOWED_WA_PHONE` e ignora `wamid` repetidos.
- [x] `WhatsAppService` construye payloads válidos de Graph API para botones interactivos, listas con secciones (`Presupuesto Variable` + `Gastos Hormiga`) y descarga binarios de media de Meta.

**Verification:**
- [x] Tests pass: `npx vitest run tests/security/webhook.test.ts`
- [x] Build/Types succeed: `npm run typecheck`
- [x] Manual check: Verificar cálculo HMAC SHA-256 timing-safe (`crypto.timingSafeEqual`).

**Dependencies:** Task 1, Task 2

**Files likely touched:**
- `src/services/whatsapp.service.ts`
- `src/flows/router.ts`
- `api/webhook.ts`
- `tests/security/webhook.test.ts`

**Estimated scope:** Medium (4 files)

---

## Task 5: Implementar Registro Rápido con Gemini Flash, Foto y Feedback de Bolsillo Libre

**Description:** Crear `GeminiService` (extracción estructurada con `zod` desde texto corto como `"22k almuerzo afuera"` o desde imagen de recibo/comprobante Nequi/Nu + caption opcional) e implementar `quick-entry.flow.ts` para guardar el movimiento, subir la foto opcional a Drive, consultar el presupuesto actualizado y responder con la tarjeta de confirmación que incluye acumulado de categoría, saldo restante de `Bolsillo Libre (Nu)`, semáforo de alerta y botones `[✏️ Editar]`, `[🗑️ Eliminar]` y `[💳 Medio Pago]`.

**Acceptance criteria:**
- [x] Enviar texto libre con monto (ej. `"cafe y pan 8500"` o `"mercado d1 120k tc bogota"`) extrae categoría, monto, medio de pago y descripción, guarda en `Movimientos` y responde con saldo actualizado y botones de acción.
- [x] Enviar una foto de recibo/comprobante (con o sin texto) descarga la media de WhatsApp, extrae los datos con Gemini multimodal, sube la foto a Drive (`YYYY-MM`) y registra `Foto_URL` + `Drive_File_ID` en la fila.
- [x] Si Gemini no logra identificar un monto válido en el mensaje o foto, el bot guarda el borrador en `_ConfigBot` y pide únicamente el monto faltante sin perder la foto ni la categoría detectada.

**Verification:**
- [x] Tests pass: `npx vitest run tests/flows/quick-entry.test.ts`
- [x] Build/Types succeed: `npm run typecheck`
- [x] Manual check: Revisar el formato legible del mensaje de confirmación en WhatsApp (alertas 🟢/🟡/🔴 y COP formateado).

**Dependencies:** Task 2, Task 3, Task 4

**Files likely touched:**
- `src/services/gemini.service.ts`
- `src/flows/quick-entry.flow.ts`
- `src/flows/router.ts`
- `tests/flows/quick-entry.test.ts`

**Estimated scope:** Medium (4 files)

---

## Checkpoint: After Tasks 3-5 (Flujo Principal End-to-End)
- [x] Suite de pruebas de dominio, seguridad, servicios y registro rápido en verde (`npm test`)
- [x] Un gasto con texto o foto recorre todo el pipeline (Webhook → Gemini → Drive → Sheets → Confirmación con Bolsillo Libre)
- [x] Sin errores de tipos ni lint (`npm run typecheck && npm run lint`)

---

## Task 6: Implementar Menú Guiado sin IA y comando de adelanto de corte (`iniciar mes`)

**Description:** Construir `guided-entry.flow.ts` para que al enviar `nuevo`, `gasto` o `menu`, el usuario pueda registrar un gasto paso a paso mediante lista interactiva de las 9 categorías → ingreso de monto → envío opcional de foto/descripción (o botón `[Saltar]`) → selección de medio de pago. Incluir también el comando `iniciar mes` / `corte` para adelantar o restablecer manualmente el periodo contable cuando el 28 caiga en fin de semana y paguen un viernes 26 o 27.

**Acceptance criteria:**
- [x] El comando `nuevo` despliega la lista interactiva de WhatsApp con las 2 secciones y 9 categorías y guía hasta guardar el gasto sin invocar Gemini.
- [x] El usuario puede cancelar cualquier flujo en curso enviando `cancelar` o tocando `[✖️ Cancelar]`.
- [x] El comando `iniciar mes` permite activar con confirmación de botón el próximo periodo contable antes del día 28 (y `corte auto` vuelve al cálculo automático).

**Verification:**
- [x] Tests pass: `npx vitest run tests/flows/guided-entry.test.ts`
- [x] Build/Types succeed: `npm run typecheck`
- [x] Manual check: Confirmar que la lista interactiva cumple estrictamente los límites de títulos/descripciones de Meta Graph API (24 chars en row title, 72 en description, 20 en button title).

**Dependencies:** Task 4, Task 5

**Files likely touched:**
- `src/flows/guided-entry.flow.ts`
- `src/flows/router.ts`
- `tests/flows/guided-entry.test.ts`

**Estimated scope:** Medium (3 files)

---

## Task 7: Implementar Edición, Eliminación con limpieza en Drive, `ultimos` y Guía Costo $0

**Description:** Completar `edit-delete.flow.ts` para manejar los botones `[✏️ Editar]`, `[🗑️ Eliminar]` y `[💳 Medio Pago]` sobre cualquier gasto (recién creado o seleccionado desde el comando `ultimos` / `resumen`), asegurando que al eliminar un gasto con foto se borre también su archivo en Drive y se recalcule el saldo disponible. Añadir configuración final de despliegue (`vercel.json`, `.env.example`, `.gitignore`) y `docs/setup-credenciales.md` con el paso a paso exacto de costo $0.

**Acceptance criteria:**
- [x] Tocar `[💳 Medio Pago]` permite alternar en 1 toque entre `Nu Débito / Efectivo`, `TC Bogotá` y `TC Nu`, actualizando la fila en `Movimientos` y enviando el nuevo saldo recalculado.
- [x] Tocar `[✏️ Editar]` permite elegir qué campo corregir (Monto, Categoría, Descripción o Periodo) y actualiza la fila existente sin duplicarla; tocar `[🗑️ Eliminar]` marca/elimina el registro, borra la foto en Drive si tenía `Drive_File_ID` y devuelve el nuevo saldo.
- [x] Enviar `ultimos` muestra una lista interactiva con los últimos movimientos activos del periodo para inspeccionar, editar o borrar cualquiera, y enviar `resumen` muestra el estado actual del presupuesto y `Bolsillo Libre (Nu)`.
- [x] Existen `.env.example`, `vercel.json` y `docs/setup-credenciales.md` claros y completos.

**Verification:**
- [x] Tests pass: `npm run test:coverage`
- [x] Build succeeds: `npm run build && npm run typecheck && npm run lint`
- [x] Manual check: Revisar que ningún secreto esté versionado y que todos los límites de caracteres de WhatsApp Interactive Messages se cumplan.

**Dependencies:** Task 3, Task 5, Task 6

**Files likely touched:**
- `src/flows/edit-delete.flow.ts`
- `src/flows/router.ts`
- `tests/flows/edit-delete.test.ts`
- `docs/setup-credenciales.md`
- `vercel.json`

**Estimated scope:** Medium (5 files)

---

## Checkpoint: Complete (Listo para Producción)
- [x] Todos los tests unitarios, de flujos y de seguridad pasan (`npm test`)
- [x] Cobertura alta en dominio y flujos, `npm run build` y `npm run lint` sin advertencias
- [x] Todos los criterios de éxito de `SPEC.md` verificados
- [x] Revisión final de código y seguridad completada
