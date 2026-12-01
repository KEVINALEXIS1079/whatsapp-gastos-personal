---
title: "04 - Modelo de Datos Google Sheets y Drive"
tags:
  - proyecto/whatsapp-gastos
  - modelo-datos
  - google-sheets
  - google-drive
created: 2026-11-27
---

# 🗄️ 04 - Modelo de Datos en Google Sheets y Drive

← Volver a [[00 - Índice Principal (MOC)]]

## 1. Estructura del Libro `Finanzas Personales`

El archivo vive dentro de la carpeta `Control Gastos WhatsApp` en Google Drive y se compone de **5 pestañas**:

### A. Pestaña `📊 Dashboard` (Resumen Analítico y Gráficos en Vivo)

Primera pestaña visible al abrir el libro. Cuenta con un selector desplegable en `B2` (`TODOS` o cualquier periodo `2026-09`..`2027-12`) conectado a **3 tablas dinámicas con fórmulas `SUMIFS` y `COUNTIFS`** y **3 gráficos nativos**:
1. **Resumen por Tipo de Gasto (`HORMIGA` vs. `EMERGENCIA` vs. `VARIABLE`):** Separa Efectivo + Débito vs. Tarjeta Crédito, total general, número de movimientos y porcentaje, acompañado de un **gráfico de dona**.
2. **Totales por Categoría (10 categorías):** Desglosa cuánto se fue en cada categoría y alimenta un **gráfico de barras horizontales apiladas** (*Efectivo/Débito* vs. *Crédito*).
3. **Totales por Medio de Pago (11 medios):** Muestra gasto total y frecuencia de uso por medio (`Efectivo` y las 5 tarjetas Débito/Crédito), acompañado de un **gráfico de columnas**.

---

### B. Pestaña `Movimientos` (Tabla Transaccional con Colores Automáticos)

| Columna | Campo | Tipo / Formato | Descripción |
| :---: | :--- | :--- | :--- |
| `A` | `ID` | `G-YYYYMM-NNNN` | Identificador secuencial único por periodo (ej. `G-202612-0001`). |
| `B` | `Fecha_Hora_ISO` | ISO-8601 (`-05:00`) | Marca exacta de creación en hora de Colombia. |
| `C` | `Fecha_Real` | `YYYY-MM-DD` | Fecha calendario real en que ocurrió el gasto. |
| `D` | `Periodo` | `YYYY-MM` | Mes contable asignado tras aplicar la regla del día 28. |
| `E` | `Tipo` | `VARIABLE` \| `HORMIGA` \| `EMERGENCIA` | Derivado automáticamente de la categoría elegida. |
| `F` | `Categoria` | Catálogo (10 valores) | Nombre exacto de la categoría oficial. |
| `G` | `Monto` | Entero COP | Valor en pesos colombianos sin centavos (`$#,##0`). |
| `H` | `Medio_Pago` | Catálogo (11 valores) | `Efectivo` o `<Entidad> Débito` / `<Entidad> Crédito` (`Nu`, `Glim`, `Banco de Bogotá`, `RappiCard`, `Lemon`). |
| `I` | `Descripcion` | Texto sanitizado | Detalle opcional del gasto (ej. `"Almuerzo corrientazo"`). |
| `J` | `Foto_URL` | URL Drive | Enlace directo para abrir el recibo en Google Drive. |
| `K` | `Drive_File_ID` | ID interno Drive | Usado por el bot para borrar el archivo si se elimina el gasto. |
| `L` | `Estado` | `ACTIVO` \| `ELIMINADO` | Borrado lógico limpio que preserva trazabilidad histórica. |

#### Reglas de Color Automáticas (`A2:L2000`):
- 🟡 **`HORMIGA`:** Fila en ámbar suave (`#FEF3C7`) y etiqueta `HORMIGA` resaltada en ámbar intenso.
- 🔴 **`EMERGENCIA`:** Fila en rojo coral suave (`#FEE2E2`) y etiqueta `EMERGENCIA` en rojo intenso negrita.
- 🔵 **`VARIABLE`:** Fila en azul cielo suave (`#E0F2FE`) y etiqueta `VARIABLE` en azul intenso.
- 🟣 **`Crédito` (Columna `H`):** Etiqueta violeta (`#F3E8FF`) para distinguir de un vistazo las compras con tarjeta de crédito.
- ⚪ **`ELIMINADO` (Columna `L`):** Fila completa en gris tenue (`#F1F5F9`) con texto tachado.

---

### C. Pestañas `Presupuesto 2026` y `Presupuesto 2027`

Cada pestaña combina tu **presupuesto planificado** en la parte superior con un bloque automático **Control en Vivo WhatsApp** en la parte inferior conectado mediante fórmulas nativas `SUMIFS`:

```excel
=SUMIFS('Movimientos'!$G:$G, 'Movimientos'!$D:$D, "2026-12", 'Movimientos'!$F:$F, "Comida fuera / Cafés", 'Movimientos'!$H:$H, "<>*Crédito", 'Movimientos'!$L:$L, "ACTIVO")
```

#### Regla de Cálculo del `Bolsillo Libre Real Disponible (Nu)`:
1. Las compras pagadas con **`TC Bogotá`** o **`TC Nu`** se suman en sus propias filas informativas (*Acumulado Compras TC*), **sin restar** de tu liquidez débito del mes actual.
2. Todo gasto `HORMIGA` pagado con **`Nu Débito / Efectivo`** resta directamente del `Bolsillo Libre Inicial`.
3. En el cálculo en tiempo real del bot (`getPeriodBudgetSnapshot`), si además te excedes del tope de una categoría `VARIABLE` en débito/efectivo (por ejemplo, gastas \$430.000 en *Mercado* teniendo tope de \$400.000), esos \$30.000 de exceso también se descuentan del disponible real de tu `Bolsillo Libre`.

---

### C. Pestaña Oculta `_ConfigBot`

Evita contratar bases de datos externas (Redis/Postgres) guardando 3 celdas clave-valor:
- `B2` (`session`): JSON de la conversación activa en curso con marca `updatedAtIso` (expira sola a los **30 minutos** de inactividad para nunca bloquear al usuario).
- `B3` (`forced_period`): Periodo adelantado manualmente con `iniciar mes` (ej. `2026-12`).
- `B4` (`processed_wamids`): Arreglo acotado a los últimos **80 `wamid`** recibidos de Meta para garantizar idempotencia estricta.

---

## 2. Organización de Fotos en Google Drive

```text
📁 Control Gastos WhatsApp/
 ├── 📄 Finanzas Personales (Google Sheet)
 ├── 📁 2026-11/
 ├── 📁 2026-12/
 │    ├── 🖼️ G-202612-0001_comida-fuera-cafes.jpg
 │    └── 🖼️ G-202612-0002_alimentacion-mercado.png
 └── 📁 2027-01/
```

---

Relacionado: [[01 - Requerimientos y Reglas de Negocio]] · [[05 - Resolución de Problemas Reales]]
