import { formatCurrencyPYG } from './currency';

export type SinglePaymentMethod =
  | 'EFECTIVO'
  | 'TRANSFERENCIA_BANCARIA'
  | 'TARJETA_CREDITO'
  | 'TARJETA_DEBITO'
  | 'CHEQUE'
  | 'BILLETERA_ELECTRONICA';

export interface PaymentSplitItem {
  method: SinglePaymentMethod;
  amount: number;
  reference?: string | null;
}

export const SINGLE_PAYMENT_METHODS: readonly SinglePaymentMethod[] = [
  'EFECTIVO',
  'TRANSFERENCIA_BANCARIA',
  'TARJETA_CREDITO',
  'TARJETA_DEBITO',
  'CHEQUE',
  'BILLETERA_ELECTRONICA',
] as const;

export const PAYMENT_METHOD_LABELS: Record<SinglePaymentMethod | 'MIXTO', string> = {
  EFECTIVO: 'Efectivo',
  TRANSFERENCIA_BANCARIA: 'Transferencia SIPAP',
  TARJETA_CREDITO: 'Tarjeta Crédito',
  TARJETA_DEBITO: 'Tarjeta Débito',
  CHEQUE: 'Cheque al Día',
  BILLETERA_ELECTRONICA: 'Billetera Electrónica',
  MIXTO: 'Pago Mixto',
};

const VALID_SINGLE_SET = new Set<string>(SINGLE_PAYMENT_METHODS);

export interface SaleLikePaymentInput {
  paymentMethod?: string | null;
  paymentCondition?: string | null;
  paymentReference?: string | null;
  paymentBreakdown?: unknown;
  status?: string | null;
  grandTotal?: number | string | { toString(): string } | null;
}

/**
 * Normaliza el desglose de pagos de una venta.
 * Para ventas legadas o de un solo método devuelve un único tramo equivalente al total.
 */
export function normalizePaymentBreakdown(sale: SaleLikePaymentInput): PaymentSplitItem[] {
  if (sale.paymentMethod === 'MIXTO' && Array.isArray(sale.paymentBreakdown)) {
    const valid = sale.paymentBreakdown
      .filter(
        (item: any) =>
          item &&
          typeof item.method === 'string' &&
          VALID_SINGLE_SET.has(item.method) &&
          Number(item.amount) > 0
      )
      .map((item: any) => ({
        method: item.method as SinglePaymentMethod,
        amount: Number(item.amount),
        reference: typeof item.reference === 'string' && item.reference.trim() ? item.reference.trim() : null,
      }));
    if (valid.length > 0) return valid;
  }

  const singleMethod = VALID_SINGLE_SET.has(String(sale.paymentMethod || ''))
    ? (sale.paymentMethod as SinglePaymentMethod)
    : 'EFECTIVO';

  return [
    {
      method: singleMethod,
      amount: Number(sale.grandTotal || 0),
      reference: sale.paymentReference?.trim() || null,
    },
  ];
}

export function getSaleMethodAmount(
  sale: SaleLikePaymentInput,
  targetMethods: SinglePaymentMethod | SinglePaymentMethod[]
): number {
  const targets = Array.isArray(targetMethods) ? new Set(targetMethods) : new Set([targetMethods]);
  return normalizePaymentBreakdown(sale)
    .filter((item) => targets.has(item.method))
    .reduce((sum, item) => sum + Number(item.amount || 0), 0);
}

export function getSaleCashAmount(sale: SaleLikePaymentInput): number {
  return getSaleMethodAmount(sale, 'EFECTIVO');
}

export function getSaleTransferAmount(sale: SaleLikePaymentInput): number {
  return getSaleMethodAmount(sale, 'TRANSFERENCIA_BANCARIA');
}

export function getSaleCardAmount(sale: SaleLikePaymentInput): number {
  return getSaleMethodAmount(sale, ['TARJETA_CREDITO', 'TARJETA_DEBITO']);
}

export function hasMissingTransferReference(sale: SaleLikePaymentInput): boolean {
  if (
    sale.paymentCondition === 'A_CUENTA' ||
    sale.status === 'QUOTATION' ||
    sale.status === 'CANCELLED'
  ) {
    return false;
  }

  if (sale.paymentMethod === 'TRANSFERENCIA_BANCARIA') {
    return !sale.paymentReference?.trim();
  }

  if (sale.paymentMethod === 'MIXTO') {
    const items = normalizePaymentBreakdown(sale);
    const transferItems = items.filter((i) => i.method === 'TRANSFERENCIA_BANCARIA' && i.amount > 0);
    if (transferItems.length === 0) return false;
    const saleRef = sale.paymentReference?.trim() || '';
    return transferItems.some((i) => !i.reference?.trim() && !saleRef);
  }

  return false;
}

export function formatPaymentBreakdownSummary(sale: SaleLikePaymentInput): string {
  const items = normalizePaymentBreakdown(sale);
  return items
    .map((item) => {
      const label = PAYMENT_METHOD_LABELS[item.method] || item.method.replace(/_/g, ' ');
      const refSuffix = item.reference ? ` (Ref: ${item.reference})` : '';
      return `${label}: ${formatCurrencyPYG(item.amount)}${refSuffix}`;
    })
    .join(' + ');
}
