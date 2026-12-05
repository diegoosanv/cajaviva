// Cliente HTTP sin llaves ni secretos en navegador; usa cookies HttpOnly + X-CSRF-Token en memoria

let csrfTokenMemory = '';

export function setCsrfToken(token) {
  csrfTokenMemory = token || '';
}

export function newIdempotencyKey() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `cv-${Date.now()}-${Math.random().toString(36).slice(2, 11)}`;
}

export function buildApiUrl(path) {
  return path;
}

async function rawFetchJson(path, options = {}) {
  const controller = new AbortController();
  const timeoutMs = options.timeoutMs || 15000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const method = (options.method || 'GET').toUpperCase();
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method);

    if (isMutation && !csrfTokenMemory && path !== '/api/auth/session') {
      const sessResp = await fetch('/api/auth/session', {
        credentials: 'same-origin',
        headers: { Accept: 'application/json' }
      });
      if (sessResp.ok) {
        const sessData = await sessResp.json();
        csrfTokenMemory = sessData?.csrf_token || '';
      }
    }

    const headers = {
      Accept: 'application/json',
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...(isMutation && csrfTokenMemory ? { 'X-CSRF-Token': csrfTokenMemory } : {}),
      ...(options.headers || {})
    };

    const response = await fetch(buildApiUrl(path), {
      ...options,
      method,
      credentials: 'same-origin',
      signal: controller.signal,
      headers
    });

    const text = await response.text();
    let payload = null;
    if (text) {
      try {
        payload = JSON.parse(text);
      } catch {
        payload = null;
      }
    }

    if (payload && typeof payload.csrf_token === 'string' && payload.csrf_token) {
      csrfTokenMemory = payload.csrf_token;
    }

    if (!response.ok) {
      let detail = `Error del servidor (HTTP ${response.status}).`;
      if (payload && typeof payload.detail === 'string') {
        detail = payload.detail;
      } else if (payload && Array.isArray(payload.detail) && payload.detail.length > 0) {
        detail = payload.detail.map((item) => item.msg || JSON.stringify(item)).join(' ');
      }
      const err = new Error(detail);
      err.status = response.status;
      throw err;
    }

    return payload;
  } catch (err) {
    if (err.name === 'AbortError') {
      throw new Error(
        'La red tardo demasiado en responder. Tu llave de idempotencia protege contra cobros duplicados; intenta de nuevo.'
      );
    }
    if (err instanceof TypeError) {
      throw new Error('Sin conexion con el servidor de CajaViva. Revisa tus datos o red Wi-Fi.');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

async function requestJson(path, options = {}) {
  try {
    return await rawFetchJson(path, options);
  } catch (err) {
    const method = (options.method || 'GET').toUpperCase();
    if (err.status === 403 && ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method) && !options._retriedCsrf) {
      csrfTokenMemory = '';
      return rawFetchJson(path, { ...options, _retriedCsrf: true });
    }
    throw err;
  }
}

export const api = {
  getHealth: () => requestJson('/api/health', { timeoutMs: 6000 }),

  getSession: () => requestJson('/api/auth/session', { timeoutMs: 6000 }),

  login: (username, password) =>
    requestJson('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ username, password })
    }),

  logout: () =>
    requestJson('/api/auth/logout', {
      method: 'POST'
    }),

  changePassword: (currentPassword, newPassword) =>
    requestJson('/api/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({
        current_password: currentPassword,
        new_password: newPassword
      })
    }),

  getSecurityEvents: (limit = 80) =>
    requestJson(`/api/admin/security-events?limit=${limit}`, { timeoutMs: 8000 }),

  getKpis: () => requestJson('/api/kpis', { timeoutMs: 8000 }),

  createOrder: (body, idempotencyKey) =>
    requestJson('/api/orders', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: JSON.stringify({ ...body, idempotency_key: idempotencyKey })
    }),

  listOrders: (status = 'ALL', limit = 50) => {
    const query =
      status && status !== 'ALL' && status !== 'TODOS'
        ? `?status=${encodeURIComponent(status)}&limit=${limit}`
        : `?limit=${limit}`;
    return requestJson(`/api/orders${query}`);
  },

  getOrder: (orderId) => requestJson(`/api/orders/${orderId}`, { timeoutMs: 8000 }),

  reconcileOrder: (orderId) =>
    requestJson(`/api/orders/${orderId}/reconcile`, {
      method: 'POST',
      timeoutMs: 14000
    }),

  sendPaymentPush: (paymentId, phoneNumber) =>
    requestJson(`/api/payments/${paymentId}/push`, {
      method: 'POST',
      body: JSON.stringify({ phone_number: phoneNumber })
    }),

  getPublicPayment: (paymentId) => requestJson(`/api/pay/${paymentId}`, { timeoutMs: 8000 }),

  verifyFolio: (folio, exp = null, sig = null) => {
    const params = new URLSearchParams();
    if (exp) params.set('exp', String(exp));
    if (sig) params.set('sig', String(sig));
    const qs = params.toString() ? `?${params.toString()}` : '';
    return requestJson(`/api/verify/${encodeURIComponent(folio)}${qs}`, { timeoutMs: 8000 });
  },

  getWebhookLogs: (limit = 50) => requestJson(`/api/webhooks/logs?limit=${limit}`, { timeoutMs: 8000 }),

  getCsvExportUrl: (status = 'ALL') => {
    const query =
      status && status !== 'ALL' && status !== 'TODOS'
        ? `?status=${encodeURIComponent(status)}`
        : '';
    return buildApiUrl(`/api/orders/export.csv${query}`);
  }
};
