---
title: "07 - Manual de Operación y Comandos"
tags:
  - proyecto/whatsapp-gastos
  - manual
  - operacion
created: 2026-11-27
---

# 📖 07 - Manual de Operación y Mantenimiento

← Volver a [[00 - Índice Principal (MOC)]]

## 1. Comandos Disponibles en WhatsApp

| Acción deseada | Qué enviar al bot | Ejemplo |
| :--- | :--- | :--- |
| **Registro rápido en efectivo** | Monto + descripción | `22k almuerzo afuera` o `cafe 6.5k efectivo` |
| **Registro rápido con Tarjeta (Débito o Crédito)** | Monto + detalle + banco + tipo | `mercado 120k bogota credito`, `uber 18k glim debito`, `cena 45k rappi credito`, `cafe 8k lemon debito` |
| **Configurar cuánto tienes realmente libre hoy** | `libre` o `libre <monto>` (o botón `⚙️ Saldo libre`) | `libre 450k` (fija tu saldo libre disponible exacto y actualiza el Excel) |
| **Registro con foto de recibo** | Enviar foto con comentario | Foto + `18k almuerzo` |
| **Abrir menú guiado paso a paso** | `nuevo` o `gasto` | Despliega lista de las 9 categorías |
| **Ver últimos 8 gastos del mes** | `ultimos` | Permite abrir cualquiera para editar o borrar |
| **Ver resumen ejecutivo y saldo Nu** | `resumen` o `saldo` | Muestra Bolsillo Libre, variables y tarjetas |
| **Adelantar mes (pago en viernes 26/27)** | `iniciar mes` | Activa el siguiente periodo antes del día 28 |
| **Volver al corte automático (día 28)** | `corte auto` | Desactiva el adelanto manual |
| **Cancelar paso actual** | `cancelar` | Vuelve a estado limpio (`idle`) |
| **Menú principal con botones** | `hola` o `menu` | Envía botones rápidos |

---

## 2. Comandos Técnicos del Proyecto (Terminal)

```bash
# Ejecutar las 30 pruebas automatizadas
npm test

# Reporte de cobertura de código
npm run test:coverage

# Verificación estricta de tipos TypeScript
npm run typecheck

# Linter ESLint
npm run lint

# Compilar build local
npm run build

# Re-generar/asegurar pestañas en Google Sheets (idempotente, no borra movimientos)
npm run setup:sheet

# Re-autorizar token OAuth2 de Google Drive si algún día revocas accesos
npm run auth:google

# Desplegar cambios en producción en Vercel
npx vercel deploy --prod --yes
```

---

## 3. Cómo Pasar el Token de WhatsApp a Permanente (Sin Vencimiento)

El token rápido del botón *Generar token* de Meta dura 24 horas. Para dejar uno definitivo:

1. Entra a `https://business.facebook.com/settings/` → **Usuarios → Usuarios del sistema**.
2. Crea un usuario del sistema con rol **Administrador** (ej. `Bot Gastos`).
3. Haz clic en **Asignar activos → Apps → Tu App de Gastos** (activa *Control total*).
4. Haz clic en **Generar nuevo token**, elige tu app, selecciona caducidad **Nunca (`Never`)** y marca:
   - `whatsapp_business_messaging`
   - `whatsapp_business_management`
5. Actualiza la variable en Vercel y redespliega:
   ```bash
   npx vercel env rm WHATSAPP_ACCESS_TOKEN production --yes
   npx vercel env add WHATSAPP_ACCESS_TOKEN production
   npx vercel deploy --prod --yes
   ```
