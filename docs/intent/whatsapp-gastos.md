# Declaración de Intención: Bot Personal de Gastos por WhatsApp

- **Fecha:** 2026-11-27
- **Estado:** Confirmado por el usuario

## Intención Acordada

- **Resultado esperado (`Outcome`):** Un bot personal en WhatsApp conectado en tiempo real a Google Sheets (`Movimientos` + `Presupuesto`) y Google Drive (fotos organizadas por periodo), con captura híbrida (mensaje rápido de texto/foto con IA + menú interactivo con listas y botones), soporte de fotos opcionales, edición/eliminación desde el chat y alertas instantáneas de presupuesto y **Bolsillo Libre (Nu)**.
- **Usuario (`User`):** Uso exclusivamente personal del propietario (restringido por whitelist a su número de WhatsApp).
- **Por qué ahora (`Why now`):** Ya existe una matriz mensual de presupuesto en Excel (2025-2027), pero los gastos hormiga diarios no quedan registrados individualmente y consumen silenciosamente la liquidez entre cortes de nómina.
- **Criterios de éxito (`Success`):**
  1. Registrar en segundos cualquier gasto variable u hormiga con categoría, monto, descripción/foto opcional y medio de pago (`Nu Débito / Efectivo` por defecto vs. `TC Bogotá` / `TC Nu`).
  2. Aplicar automáticamente el corte contable desde el **día 28 inclusive** (`28 Nov - 27 Dic = Diciembre`, incluyendo cambio de año `28 Dic 2026 - 27 Ene 2027 = Enero 2027`), con opción de ajuste manual si adelantan el pago en fin de semana.
  3. Recibir en cada confirmación el acumulado de la categoría y el saldo restante de **Bolsillo Libre (Liquidez en Nu)** (con alertas al superar el 80% y el 100%), junto con botones `[✏️ Editar]` / `[🗑️ Eliminar]` y comando `últimos`.
  4. Mantener sincronizada la pestaña `Movimientos` con las pestañas de `Presupuesto` y almacenar las fotos en carpetas por periodo en Google Drive (`Gastos/YYYY-MM/`).
- **Restricción principal (`Constraint`):** **Costo $0 COP/mes** y respuesta inmediata sin *cold starts* lentos: **Node.js + TypeScript** en **Vercel Serverless**, **WhatsApp Cloud API** (número de prueba gratuito de Meta Developers), **Gemini Flash API** (capa gratuita) y **Google Sheets / Drive API**.
- **Fuera de alcance (`Out of scope`):**
  - Registrar manualmente mes a mes los gastos fijos o suscripciones invariables (permanecen precargados en el Sheet).
  - Construir una aplicación web o dashboard aparte fuera de Google Sheets.
  - Comprar SIM adicional o contratar bases de datos/servidores pagos.
  - Soporte multiusuario.
