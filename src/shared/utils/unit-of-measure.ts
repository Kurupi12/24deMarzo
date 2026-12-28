/**
 * Utilidad compartida de unidades de medida SIFEN v150 / DNIT (Tabla 5).
 * Código 87 = METRO (m, longitud).
 * Código 110 = M3 (m³, metros cúbicos / volumen).
 */

export const SIFEN_UNIT_CODES: Record<string, number> = {
  UNIDAD: 77,
  CAJA: 78,
  PAQUETE: 80,
  KILOGRAMO: 83,
  GRAMO: 84,
  METRO: 87,
  LITRO: 88,
  M3: 110,
};

export function isCubicMeterUnit(unit?: string | null): boolean {
  return unit === 'M3';
}

export function formatUnitOfMeasure(unit?: string | null): string {
  if (!unit) return 'UNIDAD';
  if (unit === 'M3') return 'm³';
  if (unit === 'METRO') return 'METRO';
  return unit;
}

export function formatUnitShort(unit?: string | null): string {
  if (!unit) return 'UN';
  switch (unit) {
    case 'M3':
      return 'm³';
    case 'METRO':
      return 'm';
    case 'KILOGRAMO':
      return 'kg';
    case 'GRAMO':
      return 'g';
    case 'LITRO':
      return 'L';
    case 'CAJA':
      return 'CAJA';
    case 'PAQUETE':
      return 'PAQ';
    case 'UNIDAD':
      return 'UN';
    default:
      return unit;
  }
}

export function parseDecimalInput(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (!normalized || normalized === '.') return NaN;
  return parseFloat(normalized);
}
