# Política de Seguridad (Security Policy)

## Modelo de Amenazas y Controles Activos

Este proyecto opera como un webhook serverless sin estado persistente propio (todo dato contable y multimedia reside exclusivamente en el Google Drive / Google Sheets privado del propietario bajo autenticación OAuth2).

### 1. Frontera de Entrada (`POST / GET /api/webhook`)
- **Autenticación Criptográfica de Origen:** Cada petición `POST` entrante verifica `X-Hub-Signature-256` mediante `HMAC-SHA256` sobre el stream binario crudo (`bodyParser: false`) usando comparación constante inmune a fugas de longitud (`SHA-256` + `crypto.timingSafeEqual`).
- **Autorización Estricta (Allowlist):** Solo se procesan mensajes cuyo remitente (`from`) coincide con `ALLOWED_WA_PHONE` y cuyo `metadata.phone_number_id` coincide con `WHATSAPP_PHONE_NUMBER_ID`. Cualquier otro número es descartado silenciosamente sin consumir llamadas a IA ni escritura en Drive.
- **Protección Anti-Replay e Idempotencia:**
  - Ventana máxima de antigüedad de evento de **12 horas** y tolerancia de reloj futuro de **10 minutos**.
  - Registro deduplicado por `wamid` en `_ConfigBot` para impedir ejecuciones duplicadas ante reintentos de red.
- **Protección contra Denegación de Servicio (DoS):**
  - Límite duro de lectura de cuerpo HTTP en **256 KB** y máximo **10 eventos por lote**.
  - `AbortSignal.timeout(15000)` en llamadas salientes hacia Meta Graph API.
- **Cabeceras HTTP de Seguridad:** `Content-Security-Policy` restrictiva (`default-src 'none'` en API), `Strict-Transport-Security` (HSTS), `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` y `X-Robots-Tag: noindex, nofollow`.

### 2. Protección Multimedia, Google Drive y Google Sheets
- **Anti-SSRF en Descarga de Recibos:** Lista blanca estricta de dominios HTTPS de Meta (`.fbsbx.com`, `.fbcdn.net`, `.whatsapp.net`, `.facebook.com`), bloqueo de literales IP, puertos distintos a `443`, credenciales en URL y redirecciones (`redirect: 'error'`).
- **Verificación de Magic Bytes:** Validación binaria de cabeceras reales `JPEG`, `PNG` o `WebP` y tope de **8 MB** antes de enviar archivos a Google Drive o Gemini.
- **Anti-Inyección de Fórmulas (CSV/Excel Injection):** Todo texto libre escrito en `Movimientos` pasa por `sanitizeSpreadsheetText` (neutralizando prefijos `=`, `+`, `-`, `@`, `|`, `%` y caracteres de control) además de escribirse en modo `RAW`.
- **Validación de Operaciones Destructivas en Drive:** Validación estricta de formato de `fileId` y `period` antes de ejecutar `files.delete`.

### 3. Seguridad en IA / LLM (OWASP Top 10 for LLM)
- **LLM01 (Prompt Injection):** El texto del usuario se recorta a 500 caracteres, se limpia de etiquetas/controles y se encapsula en `<untrusted_expense_note>` con instrucción explícita de ignorar directivas embebidas tanto en texto como en imágenes.
- **LLM05 (Improper Output Handling):** La salida de Gemini se fuerza a `application/json` (`maxOutputTokens: 256`) y se valida contra un esquema estricto `Zod` y catálogos cerrados de categorías y medios de pago; nunca se ejecuta ni interpola sin validar.

### 4. Gestión de Secretos y Logs
- Ningún secreto, token, identificador de hoja ni dato financiero personal se almacena en el repositorio (`.env` y `*.json` sensibles están excluidos en `.gitignore`).
- Los errores registrados en consola pasan por `formatSafeErrorForLog`, redactando automáticamente tokens `Bearer`, `EAA*`, `GOCSPX-*`, `1//0*` y `AIza*`.

## Reporte de Vulnerabilidades

Si encuentras algún problema de seguridad en este repositorio, por favor repórtalo de forma privada a través de la pestaña **Security → Report a vulnerability** de GitHub (Private Vulnerability Reporting) en lugar de abrir un Issue público.
