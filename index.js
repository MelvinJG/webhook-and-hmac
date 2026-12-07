// Importar Express
const express = require('express');
const app = express();

// Puerto de escucha
const PORT = process.env.PORT || 3000;

const crypto = require('node:crypto');

const SECRET = 'df17b15288e92f1564bd01f125c5e0061a5249388c02468671c21b50727cb835'; //process.env.WEBHOOK_SECRET;
const MAX_AGE_SECONDS = 300; // tolerancia de 5 minutos
const WEBHOOK_URL = 'https://webhook-and-hmac.onrender.com/webhook';

if (!SECRET) {
    console.error('Falta la variable de entorno WEBHOOK_SECRET');
    process.exit(1);
}

// Se necesita el cuerpo crudo; debe registrarse antes de express.json()
app.post('/webhook', express.raw({ type: 'application/json' }), (req, res) => {
    const body = req.body;
    console.log('🟢 Cuerpo crudo recibido:', body);
    console.log('🟢 Cuerpo legible recibido:', body.toString('utf8'));
    console.log('🟢 Headers recibidos:', req.headers);
    if (!Buffer.isBuffer(body)) {
        return res.sendStatus(400);
    }
    const timestamp = req.get('X-Webhook-Timestamp') || '';
    console.log('🟢 Timestamp recibido:', timestamp);
    const received = req.get('X-Webhook-Signature') || '';
    console.log('🟢 Firma recibida:', received);

    // 1. Rechazar mensajes viejos (anti-replay)
    const age = Math.abs(Date.now() / 1000 - Number(timestamp));
    if (!timestamp || !Number.isFinite(age) || age > MAX_AGE_SECONDS) {
        console.log('🔴 Mensaje rechazado por antigüedad o timestamp inválido, tiempo aceptable:', MAX_AGE_SECONDS);
        return res.sendStatus(401);
    }

    // 2. Recalcular la firma
    const expected =
        'sha256=' +
        crypto
            .createHmac('sha256', SECRET)
            .update(`POST.${WEBHOOK_URL}.${timestamp}.`)
            .update(body)
            .digest('hex');
    console.log('🟢 Firma esperada:', expected);

    // 3. Comparación en tiempo constante (las longitudes deben coincidir)
    const a = Buffer.from(expected);
    console.log('🟢 Buffer de la firma esperada:', a);
    const b = Buffer.from(received);
    console.log('🟢 Buffer de la firma recibida:', b);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        console.log('🔴 Firma no coincide');
        return res.sendStatus(401);
    }

    // 4. Ya es confiable: procesar el evento
    let event;
    try {
        event = JSON.parse(body.toString('utf8'));
    } catch {
        console.log('🔴 Error al parsear el cuerpo JSON');
        return res.sendStatus(400);
    }
    console.log('🟢 Evento recibido:', event);

    res.sendStatus(200);
});

// Middleware para parsear JSON en el resto de rutas
app.use(express.json());

// Endpoints de prueba sin validacion HMAC.
app.post('/webhook-timeout', (req, res) => {
    const timer = setTimeout(() => {
        res.status(504).json({ error: 'Timeout simulado despues de 10 segundos' });
    }, 10_000);

    res.on('close', () => clearTimeout(timer));
});

app.post('/webhook-err-http-400', (req, res) => {
    res.sendStatus(400);
});

app.post('/webhook-err-http-500', (req, res) => {
    res.status(500).json({ error: 'Error HTTP 500 simulado' });
});

// Ruta de ejemplo
app.post('/send-message', async (req, res) => {
    const body = JSON.stringify(req.body);
    console.log('✈️ Cuerpo del mensaje:', body);
    const ts = Math.floor(Date.now() / 1000).toString();
    console.log('✈️ Timestamp del mensaje:', ts);
    const sig = crypto.createHmac("sha256", SECRET).update(`POST.${WEBHOOK_URL}.${ts}.${body}`).digest("hex");
    console.log('✈️ Firma del mensaje:', sig);

    const response = await fetch(WEBHOOK_URL, {
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Webhook-Timestamp": ts,
            "X-Webhook-Signature": `sha256=${sig}`,
        },
        body,
    });
    console.log("✈️ Estado de la respuesta:",response.status);
    res.send('¡Mensaje enviado!');
});

// Ruta de ejemplo
app.post('/data-to-send-message', async (req, res) => {
    const body = JSON.stringify(req.body);
    console.log('🚀 Cuerpo del mensaje:', body);
    const ts = Math.floor(Date.now() / 1000).toString();
    console.log('🚀 Timestamp del mensaje:', ts);
    const sig = crypto.createHmac("sha256", SECRET).update(`POST.${WEBHOOK_URL}.${ts}.${body}`).digest("hex");
    console.log('🚀 Firma del mensaje:', sig);
    res.status(200).send({
        "message": "Mensaje preparado para enviar",
        method: "POST",
        headers: {
            "Content-Type": "application/json",
            "X-Webhook-Timestamp": ts,
            "X-Webhook-Signature": `sha256=${sig}`,
        },
        body,
    });
});

// Manejo de rutas no encontradas
app.use((req, res) => {
    res.status(404).json({ error: 'Ruta no encontrada' });
});

// Manejo de errores generales
app.use((err, req, res, next) => {
    console.error(err.stack);
    res.status(500).json({ error: 'Error interno del servidor' });
});

// Iniciar servidor
app.listen(PORT, () => {
    console.log(`Servidor escuchando en http://localhost:${PORT}`);
});
