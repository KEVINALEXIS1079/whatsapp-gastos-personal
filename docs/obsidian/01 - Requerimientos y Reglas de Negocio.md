---
title: "01 - Requerimientos y Reglas de Negocio"
tags:
  - proyecto/whatsapp-gastos
  - requerimientos
  - reglas-negocio
created: 2026-11-27
---

# 📋 01 - Requerimientos y Reglas de Negocio

← Volver a [[00 - Índice Principal (MOC)]]

## 1. Problema a Resolver

El presupuesto mensual personal (2026–2027) contemplaba con precisión los **ingresos**, **gastos fijos**, **suscripciones** y **topes variables**, pero los **gastos hormiga** diarios ocurrían sin trazabilidad individual, consumiendo silenciosamente la fila de **`Bolsillo Libre (Liquidez en Nu)`** entre cortes de nómina.

---

## 2. Requerimientos Funcionales (RF)

| Código | Requerimiento | Prioridad | Estado |
| :---: | :--- | :---: | :---: |
| **RF-01** | **Registro rápido híbrido:** Permitir registrar gastos enviando texto corto (`"22k almuerzo afuera"`) o foto de recibo/comprobante con comentario opcional. | Alta | ✅ Cumplido |
| **RF-02** | **Menú interactivo guiado (`nuevo`):** Permitir registrar un gasto paso a paso con listas desplegables y botones nativos sin depender de IA. | Alta | ✅ Cumplido |
| **RF-03** | **Regla de corte salarial del día 28:** Todo gasto con fecha `día >= 28` en hora de Colombia (`America/Bogota`) se asigna automáticamente al periodo del mes siguiente (ej. `28 Nov → 2026-12`, `28 Dic 2026 → 2027-01`). | Crítica | ✅ Cumplido |
| **RF-04** | **Adelanto manual de corte (`iniciar mes`):** Permitir adelantar el inicio del nuevo periodo cuando el día 28 cae fin de semana y pagan viernes 26 o 27, y volver a modo automático (`corte auto`). | Media | ✅ Cumplido |
| **RF-05** | **Flujo de Medios de Pago (Efectivo vs. 5 Tarjetas Crédito/Débito):** Elegir entre `1. Efectivo` o `2. Tarjeta` → seleccionar entidad (`Nu`, `Glim`, `Banco de Bogotá`, `RappiCard`, `Lemon`) → elegir `Crédito` (acumula para próxima cuota sin restar liquidez) o `Débito` (descuenta del saldo libre). | Crítica | ✅ Cumplido |
| **RF-06** | **Almacenamiento de fotos en Google Drive:** Guardar fotos opcionales en subcarpetas por periodo (`YYYY-MM/`) usando la cuota de Drive del propietario y enlazar la URL en la fila del movimiento. | Alta | ✅ Cumplido |
| **RF-07** | **Edición en vivo desde WhatsApp:** Permitir editar Monto, Categoría, Descripción/Foto, Periodo o Medio de Pago mediante botones interactivos o el comando `ultimos`. | Alta | ✅ Cumplido |
| **RF-08** | **Eliminación limpia:** Al tocar `[🗑️ Eliminar]`, marcar el movimiento como `ELIMINADO` (excluyéndolo de los cálculos `SUMIFS`) y borrar físicamente su foto asociada en Google Drive. | Alta | ✅ Cumplido |
| **RF-09** | **Alertas instantáneas anti-gastos hormiga:** Mostrar en cada confirmación el saldo restante disponible con semáforo 🟢 (`<80%`), 🟡 (`80%–100%`) y 🔴 (`>100%`). | Alta | ✅ Cumplido |
| **RF-10** | **Configuración en vivo del Saldo Libre Real (`libre`):** Permitir indicar desde WhatsApp cuánto dinero se tiene realmente libre en el momento (ej. `libre 450k` o botón `⚙️ Saldo libre`), sincronizándolo en `_ConfigBot` y en la hoja `Presupuesto`. | Alta | ✅ Cumplido |
| **RF-11** | **Consulta ejecutiva (`resumen` y `ultimos`):** Consultar en cualquier momento el balance del periodo activo (separando Hormiga vs. Emergencias) y los últimos 8 movimientos activos. | Media | ✅ Cumplido |
| **RF-12** | **Colores por tipo, fórmulas Hormiga vs. Emergencia y Gráficos (`📊 Dashboard`):** Colorear automáticamente las filas en `Movimientos` por tipo (`HORMIGA`, `EMERGENCIA`, `VARIABLE`, `ELIMINADO`) y construir un `📊 Dashboard` con fórmulas y 3 gráficos nativos en Google Sheets. | Alta | ✅ Cumplido |

---

## 3. Requerimientos No Funcionales (RNF)

- **RNF-01 — Costo Operativo \$0 COP/mes:** Uso exclusivo de capas gratuitas perpetuas (Vercel Hobby Serverless, Meta Cloud API Test Number, Google Sheets/Drive API, Gemini Free Tier + parser determinístico local).
- **RNF-02 — Sin Cold Starts de Minutos:** Prohibido usar contenedores gratuitos que se duerman tras 15 min de inactividad (ej. Render Free, que tarda ~50s y provoca *timeouts* en Meta). Latencia objetivo `< 3s`.
- **RNF-03 — Seguridad por Diseño:** Verificación criptográfica `X-Hub-Signature-256` timing-safe sobre el *raw body*, lista blanca estricta de un único teléfono (`ALLOWED_WA_PHONE`), sanitización contra inyección de fórmulas en Sheets y bloqueo SSRF en descargas de media.
- **RNF-04 — Idempotencia ante Reintentos:** Si Meta reenvía el mismo `wamid` por micro-cortes de red, el bot ignora el duplicado y jamás duplica un gasto.
- **RNF-05 — Cero Base de Datos Externa:** El estado conversacional temporal y la ventana de `wamid` viven en la pestaña oculta `_ConfigBot` del mismo Google Sheet (con expiración automática de sesión de 30 minutos).

---

## 4. Catálogo Oficial de Categorías (Diseño ajustado al límite de Meta)

> [!info] Restricción de protocolo de WhatsApp Cloud API
> Los mensajes interactivos tipo `list` de WhatsApp admiten un máximo estricto de **10 filas totales** por mensaje (`title <= 24 chars`, `description <= 72 chars`). Diseñar **10 categorías exactas** permite mostrar todo el catálogo (Variables + Hormiga + Emergencias) en un único desplegable sin paginación.

### Sección 1: Presupuesto Variable (`VARIABLE` — 5 categorías)
1. **🛒 Alimentación / Mercado:** Supermercado, D1, Ara, plazas y despensa hogar.
2. **🍽️ Almuerzo Jueves:** Presupuesto asignado a los almuerzos de los jueves.
3. **⛽ Gasolina Moto:** Tanqueada regular de la moto.
4. **🧼 Aseo:** Productos de aseo personal y del hogar.
5. **💈 Peluquería:** Corte de cabello y barbería.

*(Nota de negocio: si una categoría variable pagada en débito/efectivo supera su tope mensual, el sobrecosto también descuenta automáticamente del `Bolsillo Libre`).*

### Sección 2: Gastos Hormiga (`HORMIGA` — 4 categorías contra `Bolsillo Libre`)
6. **🍔 Comida fuera / Cafés:** Almuerzos extra, domicilios, cafés, panadería y snacks.
7. **🛵 Transporte extra:** Parqueaderos, peajes, Uber/Didi o imprevistos de la moto.
8. **🎉 Antojos / Salidas:** Salidas, cine, mecato, regalos o compras pequeñas.
9. **📦 Otros / Imprevistos:** Compras puntuales, tecnología, ropa o gastos varios.

### Sección 3: Emergencias (`EMERGENCIA` — 1 categoría contra `Bolsillo Libre`)
10. **🚨 Emergencia / Salud:** Urgencias médicas, medicamentos, avería grave de moto u hogar.

---

Relacionado: [[02 - Arquitectura y Flujo de Datos]] · [[04 - Modelo de Datos Google Sheets y Drive]]
