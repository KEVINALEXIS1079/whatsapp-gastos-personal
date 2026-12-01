---
title: "05 - Resolución de Problemas Reales"
tags:
  - proyecto/whatsapp-gastos
  - troubleshooting
  - postmortem
  - ingenieria
created: 2026-11-27
---

# 🛠️ 05 - Resolución de Problemas Reales (Troubleshooting)

← Volver a [[00 - Índice Principal (MOC)]]

Esta nota documenta los problemas técnicos reales que surgieron durante la construcción, integración y despliegue en producción del proyecto, junto con su causa raíz y la solución definitiva implementada.

---

## Problema 1: `Service Accounts do not have storage quota` al subir fotos a Google Drive

> [!danger] Síntoma
> Al intentar crear un archivo o subir un recibo `.jpg` dentro de la carpeta compartida usando la Cuenta de Servicio (`bot-gastos@...iam.gserviceaccount.com`), Google Drive API v3 rechazó la petición con:
> `Service Accounts do not have storage quota. Leverage shared drives, or use OAuth delegation instead.`

- **Causa raíz:** En cuentas personales `@gmail.com` (fuera de unidades compartidas empresariales de Google Workspace), todo archivo nuevo creado por una *Service Account* consume la cuota de la propia Service Account, la cual Google fijó en **0 bytes**. Editar celdas de un Google Sheet ya creado por el usuario sí funciona, pero subir imágenes nuevas falla siempre.
- **Solución implementada:**
  1. Se construyó `src/config/google-auth.ts` con soporte dual (`oauth` personal con `GOOGLE_OAUTH_REFRESH_TOKEN` como prioridad, y `service_account` como respaldo).
  2. Se creó el asistente `scripts/auth-google.ts` (`npm run auth:google`) que levanta un servidor local en `http://localhost:4321/oauth2callback` y obtiene un `refresh_token` OAuth2 personal usando el propio almacenamiento de Google Drive del usuario.

---

## Problema 2: `Error 403: access_denied` en Google Auth Platform

> [!warning] Síntoma
> Al abrir la URL de autorización OAuth2, Google bloqueó el inicio de sesión mostrando: *"Acceso bloqueado: pagina_tiago no completó el proceso de verificación de Google (Error 403: access_denied)"*.

- **Causa raíz:** La pantalla de consentimiento OAuth del proyecto en Google Cloud estaba en estado **Prueba (`Testing`)** con **0 usuarios de prueba registrados**, bloqueando incluso al propio dueño si su correo no figuraba explícitamente en la lista de `Audience / Usuarios de prueba` o si la aplicación no estaba publicada.
- **Solución implementada:** Registrar el correo propietario (`tu-correo@gmail.com`) en **Google Auth Platform → Público → Usuarios de prueba** (y publicar la aplicación para evitar la caducidad de 7 días de los tokens en modo prueba).

---

## Problema 3: `402 Prepayment credits are depleted` en API Key antigua de Gemini

> [!warning] Síntoma
> Al probar la clave inicial contra Gemini, la API respondió `402: Your prepayment credits are depleted`.

- **Causa raíz:** Esa clave pertenecía a un proyecto con facturación prepago cuyos créditos estaban agotados, en lugar de un proyecto limpio acogido al **Free Tier** gratuito de Google AI Studio.
- **Solución implementada:**
  1. **Resiliencia en código:** `GeminiService` cuenta con un motor determinístico local (`extractExpenseDeterministically` en `src/services/gemini.service.ts`) que extrae montos (`22k`, `22.5k`, `$22.000`, `22 mil`), categorías por alias y medios de pago (`tc bogota`, `tc nu`) en `< 5ms` cuando Gemini lanza cualquier error HTTP. Así el registro por texto nunca se cae aunque la cuota de IA sea `0`.
  2. **Para OCR de fotos sin texto:** Basta generar una API key en un *proyecto nuevo* sin facturación prepago en Google AI Studio.

---

## Problema 4: Verificación HMAC `X-Hub-Signature-256` en Vercel Serverless

- **Causa raíz:** Si Vercel parsea automáticamente `req.body` a objeto JS y luego se hace `JSON.stringify(req.body)`, los espacios o escapes Unicode pueden diferir del payload original enviado por Meta, rompiendo el hash SHA-256 en producción.
- **Solución implementada:** En `api/webhook.ts` se exportó `export const config = { api: { bodyParser: false } }`, leyendo el stream binario exacto (`readRawStream`) y comparando el digest con `crypto.timingSafeEqual`.

---

## Problema 5: Fallo `No Output Directory named "public" found` al desplegar en Vercel

> [!warning] Síntoma
> En el primer `vercel deploy --prod`, Vercel subió las variables pero falló al finalizar el build buscando una carpeta `public/`.

- **Causa raíz:** Al existir un script `"build": "tsc -p tsconfig.build.json"` en `package.json` sin framework frontend detectado, Vercel asumió que el proyecto generaba estáticos en `public/`.
- **Solución implementada:** Se configuró `vercel.json` con `"buildCommand": "npm run typecheck"` y `"outputDirectory": "public"` acompañado de una página ligera de estado en `public/index.html`, mientras Vercel compila nativamente `api/webhook.ts`.

---

## Problema 6: Salto de línea oculto (`\r\n`) al subir variables de entorno en Windows

- **Causa raíz:** En PowerShell, hacer `"valor" | vercel env add KEY production` añade `\r\n` al final del secreto guardado en la nube, haciendo fallar comparaciones exactas como `WHATSAPP_VERIFY_TOKEN` o firmas HMAC.
- **Solución implementada:** Se subieron las variables desde Node.js usando `child_process.spawnSync(..., { input: exactValue })` sin saltos de línea finales, verificando en vivo `GET /api/webhook` con respuesta `200 META_TEST_OK`.

---

## Problema 7: Error Meta `(#131030) Recipient phone number not in allowed list`

- **Causa raíz:** Con el número gratuito de prueba de Meta (`+1 555-640-1694`), agregar el contacto en la agenda del celular no basta; Meta exige registrar y verificar por OTP cada número destinatario (máx. 5) dentro del panel **API Setup → Destinatario**.
- **Solución implementada:** Verificación del número personal (`+57 3XX XXX XXXX`) en la lista blanca de Meta y suscripción automática de la app y del WABA (`subscribed_apps`) vía Graph API.

---

## Problema 8: Desfase Horario UTC vs. Colombia en Noches de Corte (Día 27)

- **Causa raíz:** Los servidores de Vercel corren en hora `UTC`. Un gasto registrado el **27 de noviembre a las 8:00 PM en Colombia** (`2026-11-27T20:00:00-05:00`) equivale a `2026-11-28T01:00:00Z` en UTC: sin fijar zona horaria, el sistema creería que ya es día 28 y lo mandaría por error al mes de diciembre.
- **Solución implementada:** `getColombiaDateParts` fuerza `Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' })` en todo cálculo de fecha y corte, respaldado con pruebas unitarias específicas de medianoche UTC vs. Colombia (`tests/domain/domain.test.ts`).

---

## Problema 9: Conversión Automática de `"2026-11"` a Fecha Serial `46327` y Colisión de IDs en Google Sheets

> [!danger] Síntoma
> En las primeras pruebas en vivo desde WhatsApp, al registrar múltiples gastos el mismo día (`$27.000` y `$980.000`), la columna `Periodo` aparecía como `46327`, todos los gastos recibían el mismo `ID = G-202611-0001`, y al adjuntar una foto o cambiar el medio de pago del tercer gasto se sobrescribía la primera fila (`$27.000`).

- **Causa raíz:** Al escribir filas en `Movimientos` con `valueInputOption: 'USER_ENTERED'`, Google Sheets interpretaba la cadena `"2026-11"` como fecha (`1 de noviembre de 2026`), almacenándola internamente como número serial Excel (`46327`). Cuando `readRange` leía con `UNFORMATTED_VALUE`, recibía `"46327"` en vez de `"2026-11"`, por lo que el conteo de filas del periodo daba `0` y volvía a generar `G-202611-0001`. Luego `updateExpense("G-202611-0001")` hacía match con la primera fila.
- **Solución implementada:**
  1. Se separó `inputMode`: `Movimientos` y `_ConfigBot` ahora escriben estrictamente en modo **`RAW`** (nunca convierten textos `"YYYY-MM"` ni `"YYYY-MM-DD"` en fechas seriales), dejando `USER_ENTERED` únicamente para `Presupuesto 2026/2027` con prefijo explícito `'2026-11`.
  2. La generación de secuencia en `appendExpense` ahora calcula el máximo `NNNN` existente sobre el prefijo `G-YYYYMM-` en la columna `ID`, haciendo matemáticamente imposible cualquier colisión de IDs.
  3. Se añadió una prueba de regresión dedicada (`simulateUserEnteredDateCoercion`) en `tests/services/sheets.test.ts`.

---

Relacionado: [[06 - Decisiones de Arquitectura (ADRs)]] · [[07 - Manual de Operación y Comandos]]
