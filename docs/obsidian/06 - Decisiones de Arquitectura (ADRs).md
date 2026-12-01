---
title: "06 - Decisiones de Arquitectura (ADRs)"
tags:
  - proyecto/whatsapp-gastos
  - adr
  - arquitectura
created: 2026-11-27
---

# 🏛️ 06 - Decisiones de Arquitectura (ADRs)

← Volver a [[00 - Índice Principal (MOC)]]

---

## ADR-001: WhatsApp Cloud API Oficial de Meta vs. Librerías No Oficiales

- **Estado:** Aceptado
- **Contexto:** Se requería interactuar desde WhatsApp con botones, listas de categorías y fotos sin pagar suscripciones mensuales.
- **Alternativas descartadas:**
  - *Baileys / whatsapp-web.js:* Requieren un servidor encendido 24/7 con RAM constante, pierden sesión con frecuencia y exponen el número personal a bloqueo por parte de Meta.
  - *Twilio WhatsApp:* Cobra por mensaje y su sandbox exige re-enviar palabras clave periódicamente.
- **Decisión:** Usar **WhatsApp Cloud API Oficial (Graph API v21.0)** con el número gratuito de prueba de Meta Developers (`$0/mes` para uso personal de 1 usuario) y soporte nativo de listas desplegables y botones de respuesta.

---

## ADR-002: Vercel Serverless (Node.js + TypeScript) vs. Render Free / Google Apps Script

- **Estado:** Aceptado
- **Contexto:** Meta exige que el webhook responda rápido en HTTPS; de lo contrario, marca fallo y reintenta el envío.
- **Alternativas descartadas:**
  - *Render Free Tier:* Hiberna el contenedor tras 15 minutos sin tráfico, provocando arranques en frío de 40–60 segundos que exceden el timeout de Meta.
  - *Google Apps Script puro:* Latencia más alta (2–4s) y no permite validar cabeceras HTTP crudas (`X-Hub-Signature-256`) porque Google oculta los headers de entrada en `doPost(e)`.
- **Decisión:** Desplegar como función Serverless en **Vercel Hobby (`$0/mes`)** en un proyecto dedicado con respuesta en milisegundos y validación criptográfica completa.

---

## ADR-003: Google Sheets Nativo (`Movimientos` + `SUMIFS`) vs. Archivo `.xlsx` Crudo

- **Estado:** Aceptado
- **Contexto:** El usuario llevaba una matriz presupuestal en Excel y necesitaba registrar gastos individuales, editarlos y eliminarlos sin perder la vista mensual.
- **Decisión:** Separar la capa transaccional (`Movimientos`, 1 fila por gasto) de la capa analítica (`Presupuesto 2026` y `Presupuesto 2027` alimentadas con `SUMIFS` filtrando `Estado = "ACTIVO"`), trabajando sobre Google Sheets nativo para evitar bloqueos y corrupción de archivo cuando el usuario lo abre en simultáneo desde PC o móvil.

---

## ADR-004: Persistencia de Sesión e Idempotencia en `_ConfigBot` vs. Redis/Postgres Externo

- **Estado:** Aceptado
- **Contexto:** Las funciones Serverless no guardan memoria entre peticiones, pero el flujo guiado (`nuevo`), la edición de campos y la deduplicación de `wamid` necesitan estado.
- **Alternativas descartadas:** Upstash Redis / Supabase Free (agregan cuentas adicionales, claves extra y pausas por inactividad en planes gratuitos).
- **Decisión:** Persistir sesión (con TTL de 30 min), `forced_period` y últimos 80 `wamid` en la pestaña oculta `_ConfigBot` del mismo Google Sheet, y codificar el ID del gasto directamente en los payloads de los botones (`edit:G-202612-0001`).

---

## ADR-005: Autenticación OAuth2 Personal para Cuota de Google Drive

- **Estado:** Aceptado (evolución tras prueba en vivo)
- **Contexto:** Google eliminó la cuota de almacenamiento propio en nuevas Cuentas de Servicio sobre cuentas `@gmail.com`, bloqueando la subida de imágenes nuevas.
- **Decisión:** Implementar autenticación dual en `google-auth.ts` priorizando un `refresh_token` OAuth2 de la cuenta Google del propietario para que los recibos fotográficos utilicen su propio almacenamiento contratado en Google Drive.
