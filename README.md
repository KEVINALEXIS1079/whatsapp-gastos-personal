# 📱 Bot Personal de Control de Gastos por WhatsApp

Asistente financiero personal serverless (**Node.js 22 + TypeScript**) que permite registrar, consultar, editar y eliminar gastos variables y **gastos hormiga** desde **WhatsApp**, sincronizando todo en tiempo real con **Google Sheets** (`Movimientos` + `Presupuesto 2026/2027` vía `SUMIFS`) y almacenando los recibos fotográficos por periodo mensual en **Google Drive**.

---

## ✨ Características Principales

- **Captura Híbrida (Rápida + Guiada):**
  - Envía mensajes naturales como `"22k almuerzo afuera"`, `"95k medicamentos urgencia"` o `"mercado d1 120k tc bogota"` (con o sin foto del recibo).
  - O escribe `nuevo` para abrir el menú interactivo nativo de WhatsApp con **10 categorías** divididas entre *Presupuesto Variable* (5), *Gastos Hormiga* (4) y *Emergencias* (1).
- **Colores Automáticos, Fórmulas y Gráficos Nativos en Google Sheets (`📊 Dashboard`):**
  - Colorea automáticamente cada fila en `Movimientos` según el tipo de gasto (`HORMIGA` en ámbar, `EMERGENCIA` en rojo coral, `VARIABLE` en azul cielo, tarjetas `Crédito` en violeta y `ELIMINADO` en gris tachado).
  - Incluye una pestaña interactiva `📊 Dashboard` con selector desplegable de periodo (`TODOS` o `YYYY-MM`), tablas `SUMIFS`/`COUNTIFS` para comparar *Gastos Hormiga vs. Emergencias vs. Variables* y **3 gráficos nativos** (Dona por Tipo, Barras Apiladas por Categoría y Columnas por Medio de Pago).
- **Ciclo Contable Personalizado (Corte Día 28):**
  - Todo gasto ocurrido desde el **día 28 inclusive** en zona horaria `America/Bogota` se imputa automáticamente al mes siguiente (incluyendo `28 Dic 2026 → 2027-01`), con soporte de adelanto manual (`iniciar mes`) cuando la nómina se paga antes por fin de semana.
- **Flujo Completo de Medios de Pago (Efectivo vs. 5 Bancos):**
  - Elige `1️⃣ Efectivo` o `2️⃣ Tarjeta` → selecciona entidad (`Nu`, `Glim`, `Banco de Bogotá`, `RappiCard`, `Lemon`) → elige `💳 Crédito` (acumula proyección para próxima cuota sin restar liquidez) o `💵 Débito` (descuenta de tu disponible).
- **Configuración en Vivo del Saldo Libre Real (`⚙️ Saldo libre`):**
  - Toca `⚙️ Saldo libre` o envía `libre 450k` para fijar exactamente cuánto dinero tienes disponible hoy, actualizando al instante tanto el bot como tu Google Sheet.
- **Feedback Anti-Gastos Hormiga en Tiempo Real:**
  - Cada registro devuelve tu saldo restante de **Bolsillo Libre (Nu)** con semáforo de alertas (`🟢 <80%`, `🟡 80%-100%`, `🔴 >100%`) y botones inmediatos `[✏️ Editar]`, `[💳 Medio Pago]` y `[🗑️ Eliminar]`.
- **Gestión de Recibos en Google Drive:**
  - Organiza las fotos automáticamente en subcarpetas por periodo (`YYYY-MM/`) y elimina el archivo de Drive cuando borras un gasto desde el chat.
- **Seguridad y Resiliencia ([SECURITY.md](./SECURITY.md)):**
  - Verificación criptográfica `X-Hub-Signature-256` en tiempo constante (`SHA-256` + `timingSafeEqual`), whitelist estricta de teléfono y `phone_number_id`, ventana anti-replay de 12 h, idempotencia por `wamid`, protección anti-SSRF + verificación binaria de *magic bytes* en imágenes, defensa contra inyección de fórmulas CSV/Excel, aislamiento anti-*Prompt Injection* (OWASP LLM01/LLM05), cabeceras HSTS/CSP/`noindex`, redacción automática de secretos en logs y `0` vulnerabilidades en `npm audit`.

---

## 🗂️ Documentación Completa (Obsidian + Draw.io)

Toda la documentación de ingeniería está organizada como una bóveda lista para **Obsidian** en [`docs/obsidian/`](./docs/obsidian/):

- 🧭 **[00 - Índice Principal (MOC)](./docs/obsidian/00%20-%20%C3%8Dndice%20Principal%20(MOC).md)**
- 📋 **[01 - Requerimientos y Reglas de Negocio](./docs/obsidian/01%20-%20Requerimientos%20y%20Reglas%20de%20Negocio.md)**
- 🏗️ **[02 - Arquitectura y Flujo de Datos](./docs/obsidian/02%20-%20Arquitectura%20y%20Flujo%20de%20Datos.md)**
- 🧩 **[03 - Catálogo de Módulos y Código](./docs/obsidian/03%20-%20Cat%C3%A1logo%20de%20M%C3%B3dulos%20y%20C%C3%B3digo.md)**
- 🗄️ **[04 - Modelo de Datos Google Sheets y Drive](./docs/obsidian/04%20-%20Modelo%20de%20Datos%20Google%20Sheets%20y%20Drive.md)**
- 🛠️ **[05 - Resolución de Problemas Reales](./docs/obsidian/05%20-%20Resoluci%C3%B3n%20de%20Problemas%20Reales.md)**
- 🏛️ **[06 - Decisiones de Arquitectura (ADRs)](./docs/obsidian/06%20-%20Decisiones%20de%20Arquitectura%20(ADRs).md)**
- 📖 **[07 - Manual de Operación y Comandos](./docs/obsidian/07%20-%20Manual%20de%20Operaci%C3%B3n%20y%20Comandos.md)**
- 🎨 **Diagramas editables para [Draw.io](https://www.drawio.com/):** [`docs/diagrams/arquitectura-whatsapp-gastos.drawio`](./docs/diagrams/arquitectura-whatsapp-gastos.drawio) *(contiene 3 páginas: Arquitectura Cloud, Flujos de Estados y Modelo de Datos)*.

---

## 🚀 Inicio Rápido

```bash
# 1. Instalar dependencias
npm install

# 2. Configurar variables de entorno
cp .env.example .env

# 3. Autorizar Google Drive/Sheets personal y armar pestañas automáticamente
npm run auth:google
npm run setup:sheet

# 4. Ejecutar pruebas, tipos y linter
npm test
npm run typecheck
npm run lint

# 5. Iniciar servidor local de desarrollo
npm run dev
```

Consulta la guía detallada paso a paso de configuración gratuita en [`docs/setup-credenciales.md`](./docs/setup-credenciales.md).
