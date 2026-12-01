---
title: "03 - Catálogo de Módulos y Código"
tags:
  - proyecto/whatsapp-gastos
  - modulos
  - codigo
  - typescript
created: 2026-11-27
---

# 🧩 03 - Catálogo de Módulos y Código

← Volver a [[00 - Índice Principal (MOC)]]

## Mapa del Repositorio

```text
Proyectods/
├── api/
│   └── webhook.ts                 # Entrypoint Serverless en Vercel
├── public/
│   └── index.html                 # Página estática ligera de estado de salud
├── src/
│   ├── config/
│   │   ├── categories.ts          # Catálogo de 9 categorías y 3 medios de pago
│   │   ├── env.ts                 # Validación Zod de entorno y credenciales
│   │   └── google-auth.ts         # Factoría unificada OAuth2 Personal / Service Account
│   ├── domain/
│   │   ├── billing-period.ts      # Lógica pura del corte día 28 en America/Bogota
│   │   └── expense.ts             # Parser COP ("22k"), alertas >80% y formato de tarjetas
│   ├── services/
│   │   ├── whatsapp.service.ts    # Cliente Graph API v21 (botones, listas, media segura)
│   │   ├── gemini.service.ts      # Extractor multimodal Gemini + fallback determinístico
│   │   ├── sheets.service.ts      # CRUD Movimientos, presupuestos 2026/2027 y _ConfigBot
│   │   └── drive.service.ts       # Gestión de carpetas YYYY-MM, subida y borrado en Drive
│   └── flows/
│       ├── router.ts              # Enrutador conversacional central
│       ├── quick-entry.flow.ts    # Flujo rápido (texto libre / foto / monto faltante)
│       ├── guided-entry.flow.ts   # Flujo paso a paso ('nuevo') + corte ('iniciar mes')
│       └── edit-delete.flow.ts    # Edición, cambio medio pago, borrado, 'ultimos', 'resumen'
├── scripts/
│   ├── auth-google.ts             # Asistente local OAuth2 para obtener refresh_token
│   ├── setup-sheet.ts             # Inicializador idempotente del libro de Google Sheets
│   └── dev-server.ts              # Servidor HTTP local para pruebas en puerto 3000
└── tests/                         # 30 pruebas automatizadas (Vitest)
```

---

## Detalle por Capa y Módulo

### 1. Frontera HTTP (`api/webhook.ts`)
- **Responsabilidad:** Recibir el *challenge* `GET` de verificación de Meta y procesar los eventos `POST` verificando la firma criptográfica sobre el stream crudo.
- **Diseño:** Separa `handleWebhookHttpRequest` (función pura inyectable probada en `tests/security/webhook.test.ts`) del *handler* específico de Vercel.

### 2. Configuración (`src/config/`)
- **`categories.ts`:** Fuente única de verdad de las 5 categorías `VARIABLE`, las 4 categorías `HORMIGA` y los 3 medios de pago (`Nu Débito / Efectivo`, `TC Bogotá`, `TC Nu`), incluyendo alias sin tildes para búsqueda tolerante.
- **`env.ts` & `google-auth.ts`:** Valida variables al arranque y abstrae la autenticación con Google priorizando **OAuth2 Personal** (`GOOGLE_OAUTH_REFRESH_TOKEN`) para disponer de cuota de almacenamiento real en Google Drive personal.

### 3. Dominio Financiero Puro (`src/domain/`)
- **`billing-period.ts`:** Calcula fechas exclusivamente en `America/Bogota` (`UTC-05:00`), aplica `día >= 28 → mes siguiente`, resuelve el cambio de año (`28 Dic 2026 → 2027-01`) e ignora automáticamente un `forcedPeriod` antiguo cuando el calendario natural ya lo alcanzó.
- **`expense.ts`:** Convierte expresiones cotidianas (`"22k"`, `"22.5k"`, `"22 mil"`, `"$1.254.000"`) a enteros COP, genera IDs legibles (`G-202612-0001`), evalúa el semáforo (`OK`, `WARN_80`, `EXCEEDED_100`) y arma los mensajes de WhatsApp.

### 4. Servicios / Adaptadores (`src/services/`)
Todos los servicios aplican el patrón **Gateway + Fake en Memoria**, permitiendo correr los 30 tests en `< 400ms` sin llamadas reales a internet:
- **`SheetsService`:** Gestiona `Movimientos`, construye las matrices `Presupuesto 2026` y `Presupuesto 2027` con fórmulas `SUMIFS`, calcula `PeriodBudgetSnapshot` y persiste sesión/idempotencia en `_ConfigBot`.
- **`DriveService`:** Cachea y reutiliza subcarpetas por periodo (`2026-12`), sube recibos con nombre semántico (`G-202612-0001_comida-fuera-cafes.jpg`) y elimina archivos ignorando `404` de forma segura.
- **`WhatsAppService`:** Encapsula Graph API truncando defensivamente textos a los límites exactos de Meta (`20` chars en botones, `24` en títulos de fila, `72` en descripciones).
- **`GeminiService`:** Extrae JSON estructurado desde texto o foto de factura; si la API falla o no tiene créditos, cae transparentemente en `extractExpenseDeterministically`.

### 5. Flujos Conversacionales (`src/flows/`)
- **`router.ts`:** Prioriza cancelaciones globales (`cancelar`), callbacks stateless de botones/listas (`edit:ID`, `del:ID`, `pm:ID`, `pick_exp:ID`), comandos explícitos (`nuevo`, `ultimos`, `resumen`, `iniciar mes`), sesiones activas multipaso y finalmente entrada rápida híbrida.
- **`quick-entry.flow.ts`:** Si una foto o texto no trae monto legible, guarda el borrador (incluido el `mediaId` de la imagen) en `awaiting_missing_amount` y pide solo el valor numérico.
- **`guided-entry.flow.ts`:** Implementa los 4 pasos guiados (`guided_category → guided_amount → guided_details → guided_payment`) y el ajuste de corte salarial.
- **`edit-delete.flow.ts`:** Permite corregir cualquier campo de un gasto sin duplicar filas y ejecuta el borrado coordinado entre Google Sheets y Google Drive.

---

Relacionado: [[04 - Modelo de Datos Google Sheets y Drive]] · [[05 - Resolución de Problemas Reales]]
