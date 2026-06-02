# WhatsApp Gateway API 🚀

Sistema propio tipo Wassenger: conecta tu línea de WhatsApp y expone una API REST completa para enviar y recibir mensajes con webhooks.

---

## 📋 Índice

1. [Características](#características)
2. [Requisitos](#requisitos)
3. [Instalación en el VPS (RackNerd / Ubuntu 24.04)](#instalación-en-el-vps)
4. [Configuración](#configuración)
5. [Uso de la API](#uso-de-la-api)
6. [Formato del Webhook](#formato-del-webhook)
7. [Mantenimiento](#mantenimiento)
8. [Solución de problemas](#solución-de-problemas)

---

## ✨ Características

- 📱 **Vinculación por QR** — interfaz web en tu navegador
- 🔔 **Webhooks en tiempo real** — todos los tipos de mensaje (texto, imagen, video, audio, documentos, stickers, ubicación, contactos, reacciones)
- 📤 **API REST completa** — envía cualquier tipo de mensaje via HTTP
- 🔐 **Autenticación por API Key** — segura y simple
- 💾 **Persistencia SQLite** — historial de mensajes guardado localmente
- 📁 **Media descargada automáticamente** — accesible por URL pública
- 🔄 **Auto-reconexión** — se recupera solo de desconexiones
- 🟢 **PM2** — proceso vivo 24/7 con logs y auto-restart

---

## 🖥️ Requisitos

- VPS Ubuntu 22.04 / 24.04 (✅ RackNerd funciona perfecto)
- Mínimo 512 MB RAM (el tuyo tiene 4GB — excelente)
- Dominio apuntando al VPS (ej. `litoepic.com`)
- Node.js 20 LTS
- PM2
- Nginx + Certbot (para HTTPS)

---

## 🚀 Instalación en el VPS

### Paso 1 — Conectarse al VPS por SSH

Abre la **Terminal** de tu Mac y escribe:

```bash
ssh root@litoepic.com
```

Te pedirá la contraseña del VPS (la que te dio RackNerd). Escríbela y pulsa Enter.

---

### Paso 2 — Actualizar el sistema

```bash
apt update && apt upgrade -y
```

---

### Paso 3 — Instalar Node.js 20 LTS

```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
apt install -y nodejs
node -v    # Debe mostrar v20.x.x
npm -v     # Debe mostrar 10.x.x
```

---

### Paso 4 — Instalar PM2 y herramientas globales

```bash
npm install -g pm2 typescript ts-node
pm2 startup systemd -u root --hp /root   # Auto-start con el servidor
```

---

### Paso 5 — Subir el proyecto al VPS

**Opción A — Desde tu Mac, en una terminal nueva (no en el SSH):**

```bash
# En tu Mac, dentro del directorio del proyecto:
scp -r "/Users/leonnic/Documents/WhatsApp api/" root@litoepic.com:/opt/whatsapp-gateway
```

**Opción B — Clonar desde GitHub (si lo subiste a un repo):**

```bash
git clone https://github.com/TU_USUARIO/whatsapp-gateway.git /opt/whatsapp-gateway
```

---

### Paso 6 — Instalar dependencias en el VPS

```bash
cd /opt/whatsapp-gateway
npm install
```

---

### Paso 7 — Crear el archivo de configuración

```bash
cp .env.example .env
nano .env
```

Edita los valores importantes:

```env
PORT=3000
API_KEY=pon-aqui-una-clave-muy-larga-y-segura
WEBHOOK_URL=https://tu-sistema.com/webhook
BASE_URL=https://litoepic.com
SERVER_ID=litoepic-gateway
NODE_ENV=production
```

Guarda con `Ctrl+O`, Enter, `Ctrl+X`.

---

### Paso 8 — Compilar TypeScript

```bash
npm run build
```

---

### Paso 9 — Configurar Nginx como reverse proxy

```bash
apt install -y nginx
nano /etc/nginx/sites-available/whatsapp-gateway
```

Pega esto:

```nginx
server {
    listen 80;
    server_name litoepic.com www.litoepic.com;

    # Aumentar límite para media (imágenes, videos)
    client_max_body_size 50M;

    location / {
        proxy_pass         http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header   Upgrade $http_upgrade;
        proxy_set_header   Connection 'upgrade';
        proxy_set_header   Host $host;
        proxy_cache_bypass $http_upgrade;

        # Necesario para Server-Sent Events (QR en tiempo real)
        proxy_buffering    off;
        proxy_read_timeout 3600s;
    }
}
```

Activa el sitio:

```bash
ln -s /etc/nginx/sites-available/whatsapp-gateway /etc/nginx/sites-enabled/
nginx -t          # Verificar sintaxis
systemctl reload nginx
```

---

### Paso 10 — Instalar SSL (HTTPS gratuito con Let's Encrypt)

```bash
apt install -y certbot python3-certbot-nginx
certbot --nginx -d litoepic.com -d www.litoepic.com
```

Sigue las instrucciones en pantalla (ingresa tu email, acepta los términos).

---

### Paso 11 — Iniciar con PM2

```bash
cd /opt/whatsapp-gateway
pm2 start ecosystem.config.js
pm2 save              # Guarda la configuración para auto-start
pm2 logs whatsapp-gateway   # Ver logs en vivo (Ctrl+C para salir)
```

---

### Paso 12 — Vincular tu WhatsApp 📱

Abre en tu navegador:

```
https://litoepic.com/qr
```

Escanea el QR con tu celular desde **WhatsApp → Menú → Dispositivos vinculados**.

**¡Listo!** 🎉

---

## ⚙️ Configuración

### Variables de entorno (`.env`)

| Variable | Descripción | Ejemplo |
|---|---|---|
| `PORT` | Puerto del servidor | `3000` |
| `API_KEY` | Clave secreta para la API | `mi-clave-super-secreta` |
| `WEBHOOK_URL` | URL donde llegan los mensajes | `https://mi-app.com/webhook` |
| `BASE_URL` | URL pública del servidor | `https://litoepic.com` |
| `SERVER_ID` | Identificador del servidor | `litoepic-gateway` |
| `WEBHOOK_RETRIES` | Reintentos si el webhook falla | `3` |
| `LOG_LEVEL` | Nivel de logs | `info` |

### Cambiar la URL del webhook en caliente (sin reiniciar)

```bash
curl -X POST https://litoepic.com/api/webhook/config \
  -H "Authorization: Bearer TU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"webhook_url": "https://nueva-url.com/webhook"}'
```

---

## 📡 Uso de la API

### Autenticación

Todos los endpoints requieren el header:
```
Authorization: Bearer TU_API_KEY
```

---

### Enviar mensaje de texto

```bash
curl -X POST https://litoepic.com/api/send/text \
  -H "Authorization: Bearer TU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "521234567890",
    "text": "¡Hola! Bienvenido al restaurante 🍞"
  }'
```

**Respuesta:**
```json
{ "ok": true, "id": "MENSAJE_ID_GENERADO" }
```

---

### Enviar imagen

```bash
curl -X POST https://litoepic.com/api/send/image \
  -H "Authorization: Bearer TU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "521234567890",
    "url": "https://mi-servidor.com/menu.jpg",
    "caption": "¡Nuestro menú del día! 🥪"
  }'
```

---

### Enviar documento / PDF

```bash
curl -X POST https://litoepic.com/api/send/document \
  -H "Authorization: Bearer TU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "521234567890",
    "url": "https://mi-servidor.com/menu.pdf",
    "filename": "Menu_Restaurante.pdf",
    "mimetype": "application/pdf"
  }'
```

---

### Enviar ubicación

```bash
curl -X POST https://litoepic.com/api/send/location \
  -H "Authorization: Bearer TU_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "521234567890",
    "latitude": 19.4326,
    "longitude": -99.1332,
    "name": "Sandwich Express",
    "address": "Av. Principal 123, Col. Centro"
  }'
```

---

### Consultar estado de conexión

```bash
curl https://litoepic.com/api/status \
  -H "Authorization: Bearer TU_API_KEY"
```

---

### Ver historial de mensajes

```bash
# Últimos 50 mensajes
curl "https://litoepic.com/api/messages?limit=50" \
  -H "Authorization: Bearer TU_API_KEY"

# Filtrar por número
curl "https://litoepic.com/api/messages?chatId=521234567890@s.whatsapp.net&limit=20" \
  -H "Authorization: Bearer TU_API_KEY"
```

---

### Todos los endpoints disponibles

| Método | Ruta | Descripción |
|---|---|---|
| `GET` | `/health` | Estado del servidor (sin auth) |
| `GET` | `/qr` | Página web del QR |
| `GET` | `/api/status` | Estado de WhatsApp |
| `POST` | `/api/send/text` | Enviar texto |
| `POST` | `/api/send/image` | Enviar imagen |
| `POST` | `/api/send/video` | Enviar video |
| `POST` | `/api/send/audio` | Enviar audio/nota de voz |
| `POST` | `/api/send/document` | Enviar documento |
| `POST` | `/api/send/sticker` | Enviar sticker |
| `POST` | `/api/send/location` | Enviar ubicación |
| `POST` | `/api/send/contact` | Enviar contacto |
| `POST` | `/api/send/reaction` | Enviar reacción emoji |
| `POST` | `/api/action/mark-read` | Marcar como leído |
| `GET` | `/api/messages` | Historial de mensajes |
| `GET` | `/api/messages/:id` | Mensaje por ID |
| `GET` | `/api/webhook/config` | Ver URL del webhook |
| `POST` | `/api/webhook/config` | Cambiar URL del webhook |
| `POST` | `/api/logout` | Cerrar sesión WhatsApp |

---

## 📨 Formato del Webhook

Cuando recibes un mensaje, tu servidor recibe un `POST` con este JSON:

```json
{
  "event": "message.received",
  "timestamp": "2026-06-02T18:00:00.000Z",
  "server_id": "litoepic-gateway",
  "message": {
    "id": "ABCDEF1234567890",
    "from": {
      "jid": "521234567890@s.whatsapp.net",
      "phone": "521234567890",
      "pushName": "Juan Pérez",
      "isGroup": false
    },
    "chat": {
      "id": "521234567890@s.whatsapp.net",
      "isGroup": false
    },
    "type": "text",
    "timestamp": 1748890800,
    "text": "Hola, quiero hacer un pedido",
    "media": null,
    "quoted": null,
    "forwarded": false,
    "forwardedScore": 0,
    "mentionedJids": [],
    "reaction": null,
    "location": null,
    "contact": null,
    "raw": { }
  }
}
```

Para mensajes con imagen, el campo `media` incluye:
```json
"media": {
  "url": "https://litoepic.com/media/1748890800_abcd1234.jpg",
  "mimetype": "image/jpeg",
  "filename": "1748890800_abcd1234.jpg",
  "filesize": 204800,
  "caption": "Texto del pie de foto",
  "width": 1080,
  "height": 720,
  "duration": null
}
```

Tu servidor debe responder con **HTTP 200** para confirmar recepción. Si no, el gateway reintentará hasta 3 veces con backoff exponencial.

---

## 🔧 Mantenimiento

### Ver logs en vivo

```bash
pm2 logs whatsapp-gateway
```

### Reiniciar el servicio

```bash
pm2 restart whatsapp-gateway
```

### Ver el estado

```bash
pm2 status
```

### Actualizar el código (deploy)

```bash
cd /opt/whatsapp-gateway
# Sube los nuevos archivos con scp o git pull
npm install
npm run build
pm2 restart whatsapp-gateway
```

### Desconectar WhatsApp (mostrar nuevo QR)

```bash
curl -X POST https://litoepic.com/api/logout \
  -H "Authorization: Bearer TU_API_KEY"
```

---

## 🛠️ Solución de problemas

### El QR no aparece en el navegador
- Verifica que el proceso está corriendo: `pm2 status`
- Revisa los logs: `pm2 logs whatsapp-gateway`
- Asegúrate que Nginx esté corriendo: `systemctl status nginx`

### El webhook no llega
- Verifica la URL: `GET /api/webhook/config`
- Revisa si tu servidor devuelve HTTP 200
- Busca errores en los logs: `pm2 logs whatsapp-gateway`

### "WhatsApp is not connected" en la API
- Abre `https://litoepic.com/qr` y escanea el QR de nuevo
- Si el QR no aparece, reinicia: `pm2 restart whatsapp-gateway`

### Desconexiones frecuentes
- WhatsApp Business es más estable para uso 24/7
- Asegúrate de no abrir WhatsApp Web en el navegador simultáneamente con el gateway

---

## 📁 Estructura del proyecto

```
whatsapp-gateway/
├── src/
│   ├── index.ts              # Punto de entrada
│   ├── config.ts             # Configuración
│   ├── whatsapp/
│   │   ├── client.ts         # Conexión Baileys / QR
│   │   ├── handlers.ts       # Procesador de mensajes entrantes
│   │   └── sender.ts         # Funciones de envío
│   ├── api/
│   │   ├── router.ts         # Rutas REST
│   │   ├── middleware.ts     # Auth API Key
│   │   └── qr.ts            # SSE endpoint para QR
│   ├── db/
│   │   ├── database.ts       # SQLite init
│   │   └── queries.ts        # Consultas
│   └── webhook/
│       └── sender.ts         # Dispatcher de webhooks
├── public/
│   └── index.html            # Interfaz web del QR
├── session/                  # Datos de sesión WhatsApp (auto)
├── media/                    # Media recibida (auto)
├── data/                     # Base de datos SQLite (auto)
├── logs/                     # Logs de PM2 (auto)
├── .env                      # Configuración (¡no subir a git!)
├── .env.example              # Plantilla de configuración
├── ecosystem.config.js       # Config PM2
├── package.json
└── tsconfig.json
```

---

> 💡 **Tip**: Usa [webhook.site](https://webhook.site) para hacer pruebas — te da una URL temporal que muestra todos los webhooks que recibe en tiempo real.
