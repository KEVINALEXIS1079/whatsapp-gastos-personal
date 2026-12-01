---
title: "00 - Índice Principal (MOC)"
tags:
  - proyecto/whatsapp-gastos
  - moc
  - documentacion
created: 2026-11-27
status: producción
---

# 🧭 Bot Personal de Gastos por WhatsApp — Mapa de Contenido (MOC)

> [!success] Estado del Proyecto: En Producción (24/7 Serverless — Costo \$0 COP/mes)
> Sistema personal de control financiero y detección de **gastos hormiga** operado desde WhatsApp y sincronizado en vivo con **Google Sheets** (`Finanzas Personales`) y **Google Drive** (`Control Gastos WhatsApp`).

---

## 📚 Índice de la Documentación (Bóveda Obsidian)

1. **[[01 - Requerimientos y Reglas de Negocio]]**
   - Alcance funcional y no funcional, regla del corte salarial del **día 28 inclusive**, catálogo de **9 categorías**, separación de liquidez Nu frente a tarjetas de crédito y semáforo de alertas.
2. **[[02 - Arquitectura y Flujo de Datos]]**
   - Diseño Serverless en Vercel, seguridad criptográfica HMAC + Whitelist + Anti-SSRF, diagramas Mermaid y guía para abrir el diagrama interactivo en **Draw.io**.
3. **[[03 - Catálogo de Módulos y Código]]**
   - Desglose técnico archivo por archivo (`api/`, `src/config/`, `src/domain/`, `src/services/`, `src/flows/`, `scripts/`, `tests/`), contratos e interfaces.
4. **[[04 - Modelo de Datos Google Sheets y Drive]]**
   - Diccionario de columnas `A..L` de `Movimientos`, arquitectura de fórmulas `SUMIFS` en `Presupuesto 2026` y `Presupuesto 2027`, pestaña oculta `_ConfigBot` y estructura de recibos en Drive.
5. **[[05 - Resolución de Problemas Reales]]**
   - Bitácora de ingeniería con los **8 problemas técnicos reales** encontrados durante la integración con Google Cloud, Meta, Gemini, Brave y Vercel, su causa raíz y la solución aplicada.
6. **[[06 - Decisiones de Arquitectura (ADRs)]]**
   - Registro formal de decisiones (`ADR-001` a `ADR-005`): por qué elegimos cada pieza y qué alternativas descartamos.
7. **[[07 - Manual de Operación y Comandos]]**
   - Tabla de comandos en WhatsApp, rotación a token permanente de Meta, actualización de variables en Vercel y comandos de desarrollo/pruebas.

---

## 🎨 Diagramas para Draw.io (`diagrams.net`)

El archivo fuente multipágina se encuentra en:
- `docs/diagrams/arquitectura-whatsapp-gastos.drawio`

> [!tip] Cómo abrirlo en https://www.drawio.com/
> 1. Entra a **https://www.drawio.com/** → haz clic en **Start Now**.
> 2. Selecciona **Abrir diagrama existente (`Open Existing Diagram`)** → elige el archivo `docs/diagrams/arquitectura-whatsapp-gastos.drawio`.
> 3. En la barra inferior de Draw.io verás **3 pestañas editables**:
>    - **Pestaña 1:** `1. Arquitectura Cloud General`
>    - **Pestaña 2:** `2. Flujos Conversacionales y Estados`
>    - **Pestaña 3:** `3. Modelo de Datos y Corte Día 28`
> *(Si instalas el plugin comunitario **Diagrams.net / Draw.io** en Obsidian, también puedes abrirlo y editarlo directamente dentro de Obsidian).*
