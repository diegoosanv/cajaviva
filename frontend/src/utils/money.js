// Utilidades monetarias basadas exclusivamente en enteros (centavos) sin punto flotante

export function formatCentsMXN(cents) {
  const safe = Number.isInteger(cents) ? cents : Math.trunc(Number(cents) || 0);
  const negative = safe < 0;
  const abs = Math.abs(safe);
  const pesos = Math.trunc(abs / 100);
  const centavos = abs % 100;
  const pesosFormatted = pesos.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const centavosFormatted = String(centavos).padStart(2, '0');
  return `${negative ? '-' : ''}$${pesosFormatted}.${centavosFormatted}`;
}

export function formatCentsPlain(cents) {
  const safe = Math.max(0, Number.isInteger(cents) ? cents : Math.trunc(Number(cents) || 0));
  const pesos = Math.trunc(safe / 100);
  const centavos = safe % 100;
  const pesosFormatted = pesos.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${pesosFormatted}.${String(centavos).padStart(2, '0')}`;
}

export function parseInputToCents(rawText) {
  if (!rawText) return 0;
  const cleaned = String(rawText).replace(/[^0-9.]/g, '');
  if (!cleaned) return 0;

  const parts = cleaned.split('.');
  const wholePart = parts[0] || '0';
  const decimalPart = (parts[1] || '').slice(0, 2).padEnd(2, '0');

  const wholeInt = parseInt(wholePart, 10);
  const decInt = parseInt(decimalPart, 10);
  if (Number.isNaN(wholeInt) || Number.isNaN(decInt)) return 0;

  return wholeInt * 100 + decInt;
}

export function centsToInputString(cents) {
  if (!cents || cents <= 0) return '';
  const whole = Math.trunc(cents / 100);
  const frac = cents % 100;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

export function describeCentsInSpanish(cents) {
  const abs = Math.max(0, Math.trunc(Number(cents) || 0));
  const pesos = Math.trunc(abs / 100);
  const centavos = abs % 100;
  const unidadPesos = pesos === 1 ? 'peso' : 'pesos';
  const unidadCentavos = centavos === 1 ? 'centavo' : 'centavos';
  if (pesos === 0 && centavos > 0) {
    return `Pago confirmado por ${centavos} ${unidadCentavos}`;
  }
  if (centavos === 0) {
    return `Pago confirmado por ${pesos} ${unidadPesos}`;
  }
  return `Pago confirmado por ${pesos} ${unidadPesos} con ${centavos} ${unidadCentavos}`;
}

export function estimateSavedCommissionCents(amountCents) {
  // Comparativa frente a terminal tradicional promedio en Mexico: 3.6% + IVA = 4.176%
  if (!amountCents || amountCents <= 0) return 0;
  return Math.trunc((amountCents * 418 + 5000) / 10000);
}
