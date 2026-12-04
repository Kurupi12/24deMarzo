export interface StatementCycleResult<TOrder = any, TPayment = any> {
  orders: TOrder[];
  payments: TPayment[];
  totalDelivered: number;
  totalPaid: number;
  previousCredit: number;
  currentBalance: number;
  isResetCycle: boolean;
}

type TimelineEvent<TOrder, TPayment> =
  | {
      kind: 'order';
      timestamp: number;
      amount: number;
      item: TOrder;
    }
  | {
      kind: 'payment';
      timestamp: number;
      amount: number;
      item: TPayment;
    };

/**
 * Extrae únicamente el ciclo activo del estado de cuenta ("borrón y cuenta nueva"):
 * - Cuando el cliente saldó toda su cuenta (saldo <= 0) y luego volvió a pedir,
 *   descarta del PDF todo el historial anterior ya cancelado.
 * - Si dentro del ciclo activo realizó pagos parciales (sin llegar a 0), los conserva
 *   para reflejar lo entregado, lo abonado y el saldo pendiente real.
 * - Si la cuenta está actualmente saldada (<= 0), muestra únicamente el último ciclo cerrado.
 */
export function extractActiveStatementCycle<
  TOrder extends { createdAt: string | Date; grandTotal?: number | string | null },
  TPayment extends { createdAt: string | Date; amount?: number | string | null },
>(orders: TOrder[] = [], payments: TPayment[] = []): StatementCycleResult<TOrder, TPayment> {
  const events: TimelineEvent<TOrder, TPayment>[] = [
    ...orders.map((ord) => ({
      kind: 'order' as const,
      timestamp: new Date(ord.createdAt).getTime(),
      amount: Number(ord.grandTotal || 0),
      item: ord,
    })),
    ...payments.map((pay) => ({
      kind: 'payment' as const,
      timestamp: new Date(pay.createdAt).getTime(),
      amount: Number(pay.amount || 0),
      item: pay,
    })),
  ];

  // Orden cronológico; ante empate exacto de timestamp, primero la orden y luego el pago
  events.sort((a, b) => {
    if (a.timestamp !== b.timestamp) return a.timestamp - b.timestamp;
    if (a.kind === b.kind) return 0;
    return a.kind === 'order' ? -1 : 1;
  });

  let runningBalance = 0;
  const zeroCheckpoints: Array<{ index: number; balanceAtCut: number }> = [];

  events.forEach((ev, idx) => {
    runningBalance += ev.kind === 'order' ? ev.amount : -ev.amount;
    if (runningBalance <= 0) {
      zeroCheckpoints.push({ index: idx, balanceAtCut: runningBalance });
    }
  });

  let cutStartIndex = 0;
  let previousCredit = 0;

  if (runningBalance > 0) {
    if (zeroCheckpoints.length > 0) {
      const lastZero = zeroCheckpoints[zeroCheckpoints.length - 1];
      cutStartIndex = lastZero.index + 1;
      previousCredit = Math.max(0, -lastZero.balanceAtCut);
    }
  } else if (zeroCheckpoints.length >= 2) {
    const prevZero = zeroCheckpoints[zeroCheckpoints.length - 2];
    cutStartIndex = prevZero.index + 1;
    previousCredit = Math.max(0, -prevZero.balanceAtCut);
  }

  const activeEvents = events.slice(cutStartIndex);
  const cycleOrders = activeEvents
    .filter((ev): ev is Extract<TimelineEvent<TOrder, TPayment>, { kind: 'order' }> => ev.kind === 'order')
    .map((ev) => ev.item);
  const cyclePayments = activeEvents
    .filter((ev): ev is Extract<TimelineEvent<TOrder, TPayment>, { kind: 'payment' }> => ev.kind === 'payment')
    .map((ev) => ev.item);

  const totalDelivered = cycleOrders.reduce((sum, o) => sum + Number(o.grandTotal || 0), 0);
  const totalPaid =
    cyclePayments.reduce((sum, p) => sum + Number(p.amount || 0), 0) + previousCredit;

  return {
    orders: cycleOrders,
    payments: cyclePayments,
    totalDelivered,
    totalPaid,
    previousCredit,
    currentBalance: totalDelivered - totalPaid,
    isResetCycle: cutStartIndex > 0,
  };
}
