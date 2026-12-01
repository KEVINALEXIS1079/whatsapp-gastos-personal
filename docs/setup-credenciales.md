# Guía Paso a Paso de Configuración ($0 COP / Mes)

Sigue estos 4 bloques en orden (toma unos 15–20 minutos en total y queda funcionando 24/7 gratis).

---

## Paso 1: Google Cloud + Tu Google Sheet y Carpeta de Recibos

1. **Crear el Google Sheet y la Carpeta en tu Drive personal:**
   - Entra a [Google Drive](https://drive.google.com/) y crea una carpeta llamada **`Control Gastos WhatsApp`**.
   - Abre la carpeta y copia el **ID** de la URL (`https://drive.google.com/drive/folders/ESTE_ES_EL_FOLDER_ID`) → ese será `GOOGLE_DRIVE_FOLDER_ID`.
   - Crea una **Hoja de cálculo de Google (Google Sheet)** en blanco llamada **`Finanzas Personales`**.
   - Copia el **ID** de la URL (`https://docs.google.com/spreadsheets/d/ESTE_ES_EL_SHEET_ID/edit`) → ese será `GOOGLE_SHEET_ID`.

2. **Crear la Cuenta de Servicio gratuita en Google Cloud:**
   - Entra a [Google Cloud Console](https://console.cloud.google.com/) y crea un proyecto gratuito (ej. `bot-gastos-wa`). *No necesitas activar facturación ni meter tarjeta para Sheets/Drive API.*
   - En el buscador superior habilita dos APIs:
     1. **Google Sheets API**
     2. **Google Drive API**
   - Ve a **IAM y administración → Cuentas de servicio → Crear cuenta de servicio** (ej. `bot-gastos`).
   - Entra a la cuenta creada → pestaña **Claves (Keys) → Agregar clave → Crear clave nueva → JSON**. Se descargará un archivo `.json`.
   - Del archivo `.json` copia:
     - `client_email` → `GOOGLE_SERVICE_ACCOUNT_EMAIL`
     - `private_key` → `GOOGLE_PRIVATE_KEY`

3. **Dar permiso al Bot sobre tu Sheet y tu Carpeta (¡Muy importante!):**
   - Copia el correo `client_email` de la cuenta de servicio.
   - En tu Google Drive, dale **Compartir** tanto al **Google Sheet** como a la carpeta **`Control Gastos WhatsApp`**, pega ese correo y dale rol **Editor**.

4. **Inicializar tus pestañas y presupuestos 2026–2027 automáticamente:**
   - Crea tu archivo `.env` local copiando `.env.example`, llena las variables de Google y ejecuta en tu terminal:
     ```bash
     npm run setup:sheet
     ```
   - Abre tu Google Sheet y verás creadas automáticamente `Movimientos`, `Presupuesto 2026` y `Presupuesto 2027` con todas tus cifras reales y fórmulas `SUMIFS` listas.

---

## Paso 2: API Key Gratuita de Gemini Flash

1. Entra a [Google AI Studio](https://aistudio.google.com/apikey) con tu cuenta de Google.
2. Haz clic en **Create API key** (capa gratuita sin costo).
3. Copia la clave en `GEMINI_API_KEY`.

---

## Paso 3: App y Número de Prueba Gratuito en Meta (WhatsApp)

1. Entra a [Meta for Developers](https://developers.facebook.com/apps/) → **Crear app** → elige **Otro** → tipo **Empresa (Business)**.
2. En el panel de la app, busca **WhatsApp** y haz clic en **Configurar**.
3. Ve a **WhatsApp → Configuración de la API (API Setup)**:
   - Ahí verás el **Número de prueba gratuito (`Test number`)** que te da Meta.
   - Copia el **Identificador de número de teléfono (`Phone number ID`)** → `WHATSAPP_PHONE_NUMBER_ID`.
   - En el campo **"Para" (`To`) → Administrar lista de números**, agrega **tu número personal de WhatsApp** (te llegará un código de verificación por WhatsApp). Ese mismo número sin `+` (ej. `573001234567`) va en `ALLOWED_WA_PHONE`.
4. Ve a **Configuración de la app → Información básica** y copia la **Clave secreta de la aplicación (`App Secret`)** → `WHATSAPP_APP_SECRET`.
5. **Generar Token Permanente (para que no caduque a las 24 horas):**
   - Entra a [Meta Business Settings](https://business.facebook.com/settings/) → **Usuarios → Usuarios del sistema**.
   - Crea un usuario del sistema (`Admin`), asígnale tu App con control total, haz clic en **Generar nuevo token**, selecciona vencimiento **Nunca (`Never`)** y marca los permisos `whatsapp_business_messaging` y `whatsapp_business_management`.
   - Copia ese token en `WHATSAPP_ACCESS_TOKEN`.

---

## Paso 4: Desplegar Gratis en Vercel y Conectar el Webhook

1. Sube este repositorio a un repositorio **privado** en tu GitHub (`.gitignore` ya protege tu `.env`).
2. Entra a [Vercel](https://vercel.com/) con tu cuenta de GitHub (Plan Hobby: **$0/mes**, sin tarjeta de crédito) → **Add New Project** → importa tu repositorio.
3. En **Environment Variables**, pega todas las variables de tu `.env` y haz clic en **Deploy**.
4. Vercel te dará tu URL pública (ej. `https://tu-proyecto-gastos.vercel.app`).
5. Regresa a **Meta Developers → WhatsApp → Configuración (Configuration)**:
   - En **URL de devolución de llamada (Callback URL)** pon:
     `https://TU-PROYECTO.vercel.app/api/webhook`
   - En **Token de verificación (Verify token)** pon exactamente el texto que pusiste en `WHATSAPP_VERIFY_TOKEN`.
   - Haz clic en **Verificar y guardar** y abajo activa la suscripción al campo **`messages`**.

---

## Comandos Rápidos desde tu WhatsApp

| Qué quieres hacer | Qué envías al chat |
| :--- | :--- |
| **Gasto rápido por texto** | `22k almuerzo afuera` o `mercado d1 120k tc bogota` |
| **Gasto con foto de recibo / Nequi** | Envía la foto sola o con un comentario corto |
| **Menú paso a paso (sin IA)** | `nuevo` |
| **Ver o corregir últimos gastos** | `ultimos` |
| **Ver saldo de Bolsillo Libre y resumen** | `resumen` |
| **Adelantar mes si pagan viernes 26/27** | `iniciar mes` |
| **Volver al corte automático del día 28** | `corte auto` |
| **Menú de ayuda con botones** | `hola` o `menu` |
