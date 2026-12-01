---
title: "02 - Arquitectura y Flujo de Datos"
tags:
  - proyecto/whatsapp-gastos
  - arquitectura
  - serverless
  - seguridad
created: 2026-11-27
---

# 🏗️ 02 - Arquitectura y Flujo de Datos

← Volver a [[00 - Índice Principal (MOC)]] · Ver diagramas editables en `docs/diagrams/arquitectura-whatsapp-gastos.drawio`

## 1. Vista General de Arquitectura

```mermaid
flowchart LR
    U["📱 WhatsApp Usuario"] <-->|"Mensajes, Fotos, Botones"| M["☁️ Meta Cloud API v21.0"]
    M -->|"POST /api/webhook (HMAC SHA-256)"| W["🛡️ Vercel Serverless: api/webhook.ts"]
    W --> R["🧭 MessageRouter"]
    R --> Q["⚡ Quick Entry Flow"]
    R --> G["📋 Guided Entry Flow"]
    R --> E["✏️ Edit / Delete Flow"]
    Q <-->|"JSON + Zod / Fallback Local"| AI["✨ Gemini 2.5 Flash"]
    Q & G & E <-->|"CRUD Movimientos + SUMIFS"| GS["📊 Google Sheets API v4"]
    Q & G & E <-->|"Upload / Delete YYYY-MM"| GD["📁 Google Drive API v3 (OAuth2)"]
    Q & G & E -->|"Tarjetas Interactivas"| M
```

---

## 2. Secuencia Completa de un Registro con Foto

```mermaid
sequenceDiagram
    actor A as Usuario (WhatsApp)
    participant Meta as Meta Cloud API
    participant V as Vercel (/api/webhook)
    participant AI as Gemini / Parser Local
    participant GS as Google Sheets
    participant GD as Google Drive

    A->>Meta: Envía foto de recibo + "22k almuerzo afuera"
    Meta->>V: POST /api/webhook (X-Hub-Signature-256)
    V->>V: Verifica firma HMAC + Whitelist + WAMID único
    V->>Meta: Descarga binario validando dominio Meta y tamaño <= 8MB
    V->>AI: Extrae { monto: 22000, categoria, medioPago, descripcion }
    V->>GS: Lee forced_period y calcula Periodo (Corte día 28 Bogota)
    V->>GS: Inserta fila ACTIVO en 'Movimientos' (G-202612-0001)
    V->>GD: Crea/reusa carpeta '2026-12/' y sube G-202612-0001_comida-fuera-cafes.jpg
    V->>GS: Actualiza Foto_URL y Drive_File_ID en la fila
    V->>GS: Calcula PeriodBudgetSnapshot (Bolsillo Libre restante)
    V->>Meta: Envía tarjeta con semáforo 🟢/🟡/🔴 + [✏️ Editar] [💳 Medio] [🗑️ Eliminar]
    Meta->>A: Muestra confirmación interactiva en el celular
```

---

## 3. Capas de Defensa y Seguridad Aplicadas

1. **Autenticidad de Origen (`Spoofing` / `Tampering`):**
   - `api/webhook.ts` desactiva el `bodyParser` automático de Vercel para leer los bytes exactos enviados por Meta y verificar `X-Hub-Signature-256` usando `crypto.timingSafeEqual`.
2. **Autorización Estricta (`Elevation of Privilege`):**
   - Cualquier evento cuyo `from` normalizado no coincida exactamente con `ALLOWED_WA_PHONE` es descartado silenciosamente antes de tocar Google Sheets, Drive o Gemini.
3. **Protección Anti-SSRF y Límites de Archivo (`Denial of Service` / `SSRF`):**
   - El webhook rechaza cuerpos JSON mayores a `256 KB` (`413`).
   - La descarga de imágenes valida que la URL firmada provenga exclusivamente de dominios HTTPS oficiales de Meta (`*.fbsbx.com`, `*.fbcdn.net`, `*.whatsapp.net`, `*.facebook.com`), prohíbe redirecciones (`redirect: 'error'`), exige MIME de imagen permitido y limita el tamaño a `8 MB`.
4. **Validación de Salida LLM (`OWASP LLM05`):**
   - La salida de Gemini nunca se ejecuta ni se concatena sin control: pasa por un esquema `zod` y se cruza contra el catálogo cerrado de categorías (`findCategoryByIdOrName`).
5. **Prevención de Inyección de Fórmulas en Hojas de Cálculo:**
   - Todo texto libre (`Descripcion`) que inicie por `=`, `+`, `-` o `@` se escapa con apóstrofo inicial (`'`) al guardarse en `USER_ENTERED`.

---

Relacionado: [[03 - Catálogo de Módulos y Código]] · [[06 - Decisiones de Arquitectura (ADRs)]]
