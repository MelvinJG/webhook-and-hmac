[[_TOC_]]

# Introducción

En este documento se describe el uso y el funcionamiento del microservicio _webhook-and-hmac_, un webhook de ejemplo que valida la autenticidad de los mensajes mediante firma **HMAC-SHA256**. Sirve como instrumento de apoyo para quien necesite entender, probar o replicar este mecanismo.

# Tipo de servicio
API REST (Node.js + Express 5)

## **Contrato del servicio:**
<font color="yellow">**SERVICIO SIN CONTRATO (EJEMPLO / PRUEBAS)**</font>

# Descripción
Exponer un receptor de webhooks que valida la firma HMAC y el timestamp (anti-replay) de cada petición, junto con endpoints auxiliares para generar firmas, enviar mensajes firmados y simular errores (400, 500 y timeout).

## Descripción/Funcionalidad del microservicio

### Mecanismo de firma HMAC

El emisor y el receptor comparten un secreto (`SECRET`). Para cada mensaje:

1. Se obtiene el timestamp actual en segundos (Unix epoch): `ts`.
2. Se calcula la firma sobre la cadena `"POST.{webhook-url}.{ts}.{cuerpo}"`, donde `webhook-url` es fija: `https://webhook-and-hmac.onrender.com/webhook`:

```
firma = HMAC_SHA256(SECRET, "POST.{webhook-url}.{ts}.{cuerpo}")  → hexadecimal
```

3. Se envían los headers:

| Header | Descripción | Ejemplo |
|---|---|---|
| `Content-Type` | Debe ser `application/json` | `application/json` |
| `X-Webhook-Timestamp` | Timestamp Unix en segundos | `1795804392` |
| `X-Webhook-Signature` | Firma con prefijo `sha256=` | `sha256=c3473af7...ca50` |

> El `cuerpo` usado para firmar debe ser **exactamente** el mismo texto (byte a byte) que se envía en la petición. Cualquier cambio de espacios o del orden de las llaves invalida la firma.

### Validaciones del receptor (`POST /webhook`)

1. Verifica que el cuerpo llegue como buffer crudo (si no, responde **400**).
2. **Anti-replay:** rechaza (**401**) si falta el timestamp o si la diferencia con la hora del servidor es mayor a **300 segundos (5 minutos)**.
3. Recalcula la firma esperada con el secreto y el cuerpo crudo.
4. Compara la firma recibida con la esperada en **tiempo constante** (`crypto.timingSafeEqual`). Si no coincide, responde **401**.
5. Parsea el JSON (si es inválido responde **400**) y procesa el evento (en este ejemplo solo lo imprime en consola).
6. Responde **200 OK**.

## Endpoints

| Método | Ruta | Valida HMAC | Propósito |
|---|---|---|---|
| POST | `/webhook` | Sí | Receptor real del webhook |
| POST | `/send-message` | No (genera la firma) | Firma y envía un mensaje a `/webhook` |
| POST | `/data-to-send-message` | No (genera la firma) | Devuelve headers y cuerpo firmados, sin enviarlos |
| POST | `/webhook-timeout` | No | Simula un timeout (504 tras 10 s) |
| POST | `/webhook-err-http-400` | No | Simula un error 400 |
| POST | `/webhook-err-http-500` | No | Simula un error 500 |
| * | cualquier otra | No | 404 |

### 1. `POST /webhook`

Recibe y valida un evento firmado.

**Headers requeridos:** `Content-Type: application/json`, `X-Webhook-Timestamp`, `X-Webhook-Signature`.

**Ejemplo:**
```bash
curl -X POST http://localhost:3000/webhook \
  -H "Content-Type: application/json" \
  -H "X-Webhook-Timestamp: 1795804392" \
  -H "X-Webhook-Signature: sha256=c3473af781da01568fcb9c79c6dc2fec358a3ffa56d1f44c95b1eacc9c73ca50" \
  -d '{"a":1}'
```

**Respuestas:**

| Código | Causa |
|---|---|
| 200 | Firma y timestamp válidos |
| 400 | Cuerpo no recibido como buffer o JSON inválido |
| 401 | Timestamp ausente/expirado (> 5 min) o firma incorrecta |

> ⚠️ **Limitación conocida:** en la versión actual, `app.use(express.json())` está registrado globalmente **antes** de la ruta `/webhook`, por lo que el cuerpo ya llega parseado y la validación responde **400** para peticiones `application/json`. Para que funcione correctamente, el middleware `express.json()` debe registrarse después de `/webhook` o excluirse para esa ruta, de modo que `express.raw()` reciba el cuerpo crudo.

### 2. `POST /data-to-send-message`

Genera la firma para el cuerpo recibido y **devuelve** lo necesario para hacer la llamada manualmente (útil para probar `/webhook` desde Postman/curl).

**Ejemplo:**
```bash
curl -X POST http://localhost:3000/data-to-send-message \
  -H "Content-Type: application/json" \
  -d '{"a":1}'
```

**Respuesta 200:**
```json
{
  "message": "Mensaje preparado para enviar",
  "method": "POST",
  "headers": {
    "Content-Type": "application/json",
    "X-Webhook-Timestamp": "1795804392",
    "X-Webhook-Signature": "sha256=c3473af781da01568fcb9c79c6dc2fec358a3ffa56d1f44c95b1eacc9c73ca50"
  },
  "body": "{\"a\":1}"
}
```
Use el valor de `body` tal cual como cuerpo de la petición a `/webhook`, y reenvíe los headers antes de que pasen 5 minutos.

### 3. `POST /send-message`

Firma el cuerpo recibido y lo envía al webhook desplegado en `https://webhook-and-hmac.onrender.com/webhook`.

**Ejemplo:**
```bash
curl -X POST http://localhost:3000/send-message \
  -H "Content-Type: application/json" \
  -d '{"evento":"pedido.creado","id":123}'
```

**Respuesta 200:** texto `¡Mensaje enviado!` (el estado devuelto por el webhook solo se registra en los logs del servidor, no se refleja en la respuesta).

### 4. `POST /webhook-timeout`

Endpoint sin validación para probar el manejo de timeouts del cliente. No responde de inmediato: tras **10 segundos** devuelve:

```json
{ "error": "Timeout simulado despues de 10 segundos" }
```
Código **504**. Si el cliente cierra la conexión antes, el temporizador se cancela.

### 5. `POST /webhook-err-http-400`
Responde siempre **400 Bad Request** (cuerpo `Bad Request`).

### 6. `POST /webhook-err-http-500`
Responde siempre **500**:
```json
{ "error": "Error HTTP 500 simulado" }
```

### Otras respuestas

| Situación | Respuesta |
|---|---|
| Ruta inexistente | 404 `{ "error": "Ruta no encontrada" }` |
| Error no controlado | 500 `{ "error": "Error interno del servidor" }` |

## Configuración

| Parámetro | Descripción | Valor por defecto |
|---|---|---|
| `PORT` | Puerto de escucha | `3000` |
| `SECRET` | Secreto compartido para HMAC | Definido en código (ver nota) |
| `MAX_AGE_SECONDS` | Tolerancia del timestamp | `300` |

> 🔒 **Seguridad:** el secreto está escrito directamente en `index.js` (la lectura de `WEBHOOK_SECRET` está comentada). Es aceptable solo para este ejemplo; en un entorno real debe leerse de una variable de entorno o un gestor de secretos y **rotarse el actual**, ya que quedó expuesto en el repositorio.

## Ejecución local

```bash
npm install
npm start        # node index.js
npm run dev      # nodemon index.js
```
El servicio queda disponible en `http://localhost:3000`.

# Pruebas

Flujo recomendado para probar el webhook:

1. Obtener los datos firmados:
```bash
curl -X POST http://localhost:3000/data-to-send-message \
  -H "Content-Type: application/json" -d '{"a":1}'
```
2. Enviar a `/webhook` el `body` y los headers `X-Webhook-Timestamp` y `X-Webhook-Signature` recibidos (ver ejemplo del endpoint 1).
3. Casos negativos a validar:
   - Modificar el cuerpo o la firma → **401**.
   - Esperar más de 5 minutos con el mismo timestamp → **401**.
   - Omitir `X-Webhook-Timestamp` → **401**.
4. Probar la resiliencia del cliente con `/webhook-timeout`, `/webhook-err-http-400` y `/webhook-err-http-500`.

## Ejemplo de generación de firma (Node.js)

```js
const crypto = require('node:crypto');
const body = JSON.stringify({ a: 1 });
const ts = Math.floor(Date.now() / 1000).toString();
const url = 'https://webhook-and-hmac.onrender.com/webhook';
const sig = crypto.createHmac('sha256', SECRET).update(`POST.${url}.${ts}.${body}`).digest('hex');
// Headers: X-Webhook-Timestamp: ts | X-Webhook-Signature: `sha256=${sig}`
```

# ChangeLog
|Fecha|Usuario|Descripción|
|---|---|---|
|27/11/2026|Melvin Joj Pro|Documentación inicial del servicio|
