/**
 * Utilidad centralizada de fecha y hora en zona horaria de Paraguay (America/Asuncion).
 * Evita desplazamientos de día/hora en Vercel Serverless (UTC) cerca de medianoche.
 */

export const PARAGUAY_TZ = 'America/Asuncion';

export function formatParaguayDateTime(val?: Date | string | null): string {
  if (!val) return '';
  const d = typeof val === 'string' ? new Date(val) : val;
  if (isNaN(d.getTime())) return '';
  return d.toLocaleString('es-PY', {
    timeZone: PARAGUAY_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function formatParaguayDate(val?: Date | string | null): string {
  if (!val) return '';
  const d = typeof val === 'string' ? new Date(val) : val;
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-PY', {
    timeZone: PARAGUAY_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * Formatea una fecha calendario (como issueDate, scheduledDate, firstDeductionDate)
 * preservando exactamente el día YYYY-MM-DD sin desplazarla por zona horaria.
 */
export function formatCalendarDate(val?: Date | string | null): string {
  if (!val) return '';
  if (typeof val === 'string') {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(val.trim());
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
  }
  const d = typeof val === 'string' ? new Date(val) : val;
  if (isNaN(d.getTime())) return '';
  return d.toLocaleDateString('es-PY', {
    timeZone: 'UTC',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
}

/**
 * Convierte una fecha YYYY-MM-DD en Date anclado al mediodía UTC (12:00:00Z),
 * garantizando que represente el mismo día tanto en UTC como en America/Asuncion (UTC-3/-4).
 */
export function parseParaguayCalendarDate(val?: Date | string | null): Date {
  if (!val) return new Date();
  if (val instanceof Date) return val;
  const s = val.trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) {
    return new Date(`${m[1]}-${m[2]}-${m[3]}T12:00:00.000Z`);
  }
  return new Date(s);
}
