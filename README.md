# CajaViva

**Punto de cobro instantaneo con escudo anti-estafas**
Impulsado por CoDi via el API de pey

CajaViva es una aplicacion web progresiva (PWA) disenada para comercios en Mexico que necesitan cobrar en segundos sin comisiones, frenar estafas de capturas de pantalla alteradas y evitar cobros duplicados cuando falla la senal movil.

## Funciones principales

- **Modo Caja Rapida:** Teclado tactil de baja latencia, boton dedicado de `$1.00 MXN - Prueba Jueces`, desglose previo de `$0.00` comision CoDi y llave unica `Idempotency-Key` en cada intento.
- **Escudo Anti-Estafas en Vivo:** Recepcion en `POST /webhooks/pey` validada criptograficamente con `Standard Webhooks` (`standardwebhooks`), transmision por Server-Sent Events (SSE) y confirmacion automatica por voz (`es-MX`).
- **Recibo Digital Verificable:** Cada venta liquidada genera un comprobante con mini-QR publico hacia `/verificar/{folio}` mostrando estado en tiempo real, Clave de Rastreo SPEI (`trackingKey`) y sello de webhook verificado.
- **Cobro Dividido (Split-Bill):** Division exacta en centavos enteros en partes iguales o personalizadas, creando cobros CoDi reales e independientes en `pey` con barra de progreso en vivo.
- **Tap-to-CoDi (Web NFC) y CoDi Push al Celular:** Escritura directa de la ruta `/pay/{id}` en stickers fisicos NFC (`NTAG215`) desde Chrome en Android y envio opcional de notificaciones push CoDi (`POST /codi/pn`) a numeros celulares de 10 digitos.
- **Monitor de Webhooks, Reconciliacion y Corte CSV:** Panel en tiempo real para auditar eventos recibidos (con cuentas CLABE y celulares enmascarados), boton de conciliacion directa contra `GET /transaction/codi/qr/{id}` y descarga de corte de caja en CSV.

## Requisitos locales

- Python 3.11 o superior (probado en Python 3.12)
- Node.js 20 o superior y npm

## Configuracion de variables de entorno

Copia `.env.example` a `.env` en la raiz del proyecto y completa tus llaves obtenidas en `https://portal.pey.mx`:

```bash
cp .env.example .env
```

Variables principales en `.env`:

- `PEY_API_KEY`: Llave productiva (`Bearer`) generada en el portal de `pey`.
- `PEY_WEBHOOK_SECRET`: Secreto de firma (`whsec_...`) asociado al webhook de tu API Key en `pey`.
- `PEY_BANK_ACCOUNT_ID`: Opcional; ULID de la cuenta bancaria CoDi activa si administras multiples cuentas en `pey`.
- `DATABASE_URL`: Por defecto `sqlite:///./cajaviva.db` (permisos `0600`) en local; en produccion usar `postgresql://...` (fuerza `sslmode=require` automaticamente).
- `PUBLIC_BASE_URL`: Dominio HTTPS publico de tu despliegue para enlaces de verificacion y etiquetas NFC.
- `ENVIRONMENT`, `FORCE_HTTPS`, `DATABASE_REQUIRE_SSL`: En produccion establecer `production`, `true` y `true` respectivamente.
- `SESSION_SECRET`: Cadena aleatoria de al menos 32 caracteres para firmar tokens CSRF y enlaces de verificacion con caducidad.
- `ADMIN_USERNAME` y `ADMIN_PASSWORD_HASH`: Credenciales para acceder al Monitor de Webhooks, corte CSV y bitacora de vigilancia. Genera el hash seguro PBKDF2-SHA256 con:
  ```bash
  cd backend && .venv/bin/python -m app.security
  ```

Para conocer a detalle para que sirve cada modulo, que son los webhooks y como funciona cada defensa de seguridad, revisa `guia_completa_cajaviva.txt`.

Por regla estricta del proyecto, CajaViva nunca genera codigos QR simulados: si `PEY_API_KEY` esta vacia, el servidor informa claramente que falta configurar la credencial.

## Ejecucion en desarrollo

### 1. Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 2. Frontend (Vite + React PWA)

En otra terminal:

```bash
cd frontend
npm install
npm run dev
```

Abre `http://localhost:5173` en el navegador. Vite redirige automaticamente `/api`, `/webhooks` y `/verify` hacia `http://127.0.0.1:8000`.

## Pruebas automatizadas

```bash
cd backend
PYTHONPATH=. .venv/bin/pytest -v
```

## Despliegue en produccion (unificado con HTTPS)

El proyecto incluye un `Dockerfile` multi-etapa que compila la PWA de `frontend/dist` y la sirve directamente desde FastAPI junto con la API y los webhooks:

1. Crea un proyecto con base de datos PostgreSQL persistente (por ejemplo en Railway o Fly.io).
2. Configura los secretos `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `DATABASE_URL` y `PUBLIC_BASE_URL=https://<tu-dominio>`.
3. En `https://portal.pey.mx`, abre la configuracion de tu API Key y registra la URL del webhook:
   `https://<tu-dominio>/webhooks/pey`
4. Realiza una prueba real con el boton `$1.00 MXN - Prueba Jueces`, confirma la pantalla verde con alerta de voz, verifica el recibo en `/verificar/{folio}` y revisa el evento firmado en la pestaña **Monitor Webhooks**.
