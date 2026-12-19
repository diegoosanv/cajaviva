# CajaViva

**Punto de cobro instantáneo (PWA) con escudo anti-estafas para comercios en México**  
*Impulsado por CoDi vía el API de `pey`*

[![Demo en YouTube](https://img.shields.io/badge/Demo_en_vivo-YouTube_(2:50)-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://youtu.be/1wHwG1gouMo)
![FastAPI](https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white)
![React](https://img.shields.io/badge/React_18-20232A?style=for-the-badge&logo=react&logoColor=61DAFB)
![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-0F172A?style=for-the-badge&logo=tailwindcss&logoColor=38BDF8)
![PostgreSQL](https://img.shields.io/badge/PostgreSQL-316192?style=for-the-badge&logo=postgresql&logoColor=white)
![Docker](https://img.shields.io/badge/Docker-2496ED?style=for-the-badge&logo=docker&logoColor=white)

CajaViva convierte cualquier computadora, tablet o celular en una terminal de cobro CoDi sin comisiones (~0% frente a ~4% en terminales tradicionales), diseñada para **eliminar fraudes con capturas de pantalla editadas** y **evitar cobros duplicados** cuando falla la señal en mostrador.

> **Validado en producción real:** probado con liquidaciones reales CoDi en vivo entre 3 bancos mexicanos (**Spin by OXXO**, **Banco Azteca** y **Scotiabank**), confirmación por webhook firmado (`Standard Webhooks`) en `< 60 ms` y verificación criptográfica de recibos.

---

## Vista previa

| Escritorio (Mostrador / Caja) | Celular (PWA a una mano) |
| :---: | :---: |
| ![CajaViva en escritorio](docs/preview-desktop.png) | <img src="docs/preview-mobile.png" alt="CajaViva en celular" width="230" /> |

**Video demo completo (2:50 con pago real en pantalla dividida):** https://youtu.be/1wHwG1gouMo

---

## Funcionalidades principales

- **Caja Rápida sin comisiones (`/caja`):** teclado táctil de baja latencia con recorrido automático de centavos (teclea `100` para `$1.00 MXN`), desglose previo de `$0.00` en comisión CoDi y QR oficial sobre tarjeta blanca pura de alto contraste.
- **Escudo Anti-Estafas en Tiempo Real:** recepción de webhooks en `POST /webhooks/pey` validada criptográficamente con **Standard Webhooks** (`standardwebhooks`), actualización instantánea vía **Server-Sent Events (SSE)** y firma sonora propia de confirmación sintetizada con **Web Audio API** (tríada ascendente en Mi Mayor + vibración táctil en móvil, sin depender de voz robótica TTS).
- **Recibo Digital Verificable (`/verificar/{folio}`):** cada pago liquidado genera un mini-QR con enlace firmado (`HMAC-SHA256` + marca de expiración) que consulta en vivo el servidor y muestra estado `LIQUIDADO EN FIRME`, Clave de Rastreo SPEI (`trackingKey`) y sello de webhook verificado. Cualquier enlace alterado o sin firma es rechazado con `HTTP 403` y registrado en bitácora.
- **Dividir Cuenta / Split-Bill (`/split`):** partición exacta en centavos (2 a 12 personas, partes iguales o montos personalizados), creando cobros CoDi reales e independientes con barra de progreso en vivo y timbre diferenciado para abonos parciales.
- **Múltiples canales de entrega:** QR en pantalla, **CoDi Push** directo al celular del cliente (`POST /codi/pn`), envío por WhatsApp, enlace público `/pay/{id}` y escritura en etiquetas **NFC (`NTAG215`)** mediante Web NFC en Chrome Android.
- **Movimientos, Ajustes y Panel `/admin`:** KPIs diarios con ahorro estimado en comisiones, prueba de timbre en `/ajustes`, y consola protegida `/admin` con **Monitor de Webhooks en vivo**, descarga de **Corte CSV** listo para Excel y **Bitácora de seguridad**.

---

## Arquitectura y seguridad financiera

```text
[PWA React + Tailwind]  ──(POST /api/orders + Idempotency-Key)──►  [FastAPI Backend] ──(POST /codi/qr, /codi/pn)──► [API pey / CoDi]
         ▲                                                                 │                                               │
         │                                                                 ▼                                               │
         └──────────────(SSE confirmación + Timbre Web Audio)─────── [PostgreSQL] ◄──(POST /webhooks/pey + Standard Webhooks)┘
```

| Defensa implementada | Cómo funciona |
| --- | --- |
| **Idempotencia atómica** | `Idempotency-Key` con restricción `UNIQUE` en base de datos antes de llamar a `pey`, evitando cobros duplicados ante doble toque o mala red. |
| **Webhooks firmados** | Validación criptográfica obligatoria con `Standard Webhooks` en `POST /webhooks/pey`, deduplicación por `webhook_id` y detección de pagos repetidos (`pago_duplicado_qr`). |
| **Recibos anti-alteración** | Enlaces `/verificar/{folio}?exp=...&sig=...` firmados con `HMAC-SHA256` y TTL configurable; intentos inválidos devuelven `403`/`410` y quedan en la bitácora de seguridad. |
| **Privacidad por defecto** | Enmascaramiento automático de cuentas CLABE (`**************XXXX`) y teléfonos antes de persistir o mostrar en `/admin`. |
| **Endurecimiento HTTP** | Sesiones admin con cookie `HttpOnly` + `SameSite`, protección CSRF en mutaciones, rate limiting por endpoint, HSTS, CSP estricta, `X-Frame-Options: DENY` y hashes `PBKDF2-SHA256`. |

---

## Ejecución local

### Requisitos
- Python 3.11+ (probado en Python 3.12)
- Node.js 20+ y npm

### 1. Configurar variables de entorno
Copia `.env.example` a `.env` en la raíz del proyecto (`.env` está excluido en `.gitignore`; **nunca subas llaves reales al repositorio**):

```bash
cp .env.example .env
```

Completa en `.env` tus credenciales obtenidas en `https://portal.pey.mx`:
- `PEY_API_KEY`: Llave productiva (`Bearer`) de `pey`.
- `PEY_WEBHOOK_SECRET`: Secreto `whsec_...` del webhook registrado en `pey`.
- `SESSION_SECRET`: Cadena aleatoria de al menos 32 caracteres.
- `ADMIN_USERNAME` y `ADMIN_PASSWORD_HASH`: Genera el hash `PBKDF2-SHA256` con:
  ```bash
  cd backend && .venv/bin/python -m app.security
  ```

> CajaViva nunca genera códigos QR simulados: si `PEY_API_KEY` está vacía, el backend informa explícitamente que falta configurar la credencial.

### 2. Iniciar Backend (FastAPI)

```bash
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --port 8000
```

### 3. Iniciar Frontend (Vite + React PWA)

En otra terminal:

```bash
cd frontend
npm install
npm run dev
```

Abre `http://localhost:5173`. Vite redirige automáticamente `/api`, `/webhooks` y `/verify` hacia `http://127.0.0.1:8000`.

---

## Pruebas automatizadas

Incluye suite de pruebas de integración con `pytest` cubriendo idempotencia, webhooks firmados/rechazados, verificación de recibos firmados/alterados, Split-Bill, manejo no fatal de CoDi Push, healthcheck y autenticación `/admin`:

```bash
cd backend
PYTHONPATH=. .venv/bin/pytest -v
```

---

## Despliegue en producción (Docker / Railway)

El `Dockerfile` multi-etapa compila `frontend/dist` con Node y sirve la PWA, la API y los webhooks desde un único contenedor FastAPI:

1. Provisiona el servicio con PostgreSQL persistente (por ejemplo, Railway usando `railway.json` o Fly.io).
2. Configura las variables productivas:
   - `ENVIRONMENT=production`, `FORCE_HTTPS=true`, `DATABASE_REQUIRE_SSL=true`, `TRUSTED_PROXY_HOPS=1`
   - `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `DATABASE_URL`
   - `PUBLIC_BASE_URL=https://<tu-dominio>` y `CORS_ORIGINS=https://<tu-dominio>`
   - `SESSION_SECRET` (32+ caracteres), `ADMIN_USERNAME`, `ADMIN_PASSWORD_HASH`
3. En `https://portal.pey.mx`, registra el webhook productivo:
   `https://<tu-dominio>/webhooks/pey`

---

## Créditos

Desarrollado por **Yoselin Castañeda y Diego Sánchez**, **Equipo** (`Error 404`) para el **Hackatón México 2026** — *Impulsado por CoDi vía el API de pey*.
