import { PaymentMethod, Prisma, PrismaClient } from '@prisma/client';

type DbClient = PrismaClient | Prisma.TransactionClient;

export interface CreateCustomerPaymentInput {
  customerRuc: string;
  customerName: string;
  amount: number;
  paymentMethod?: PaymentMethod;
  paymentReference?: string | null;
  notes?: string | null;
  userId: string;
  cashShiftId?: string | null;
}

/**
 * Registra un cobro / cancelación de cuenta corriente (libreta) generando el recibo REC-XXXXXX correlativo.
 */
export async function createCustomerAccountPayment(
  db: DbClient,
  input: CreateCustomerPaymentInput
) {
  const existingReceipts = await db.customerPayment.findMany({
    where: { receiptNumber: { startsWith: 'REC-' } },
    select: { receiptNumber: true },
  });

  let maxNum = 0;
  for (const row of existingReceipts) {
    const match = /^REC-(\d+)$/.exec(row.receiptNumber);
    if (match) {
      const n = parseInt(match[1], 10);
      if (n > maxNum) maxNum = n;
    }
  }
  const receiptNumber = `REC-${(maxNum + 1).toString().padStart(6, '0')}`;

  return db.customerPayment.create({
    data: {
      receiptNumber,
      customerRuc: input.customerRuc.trim(),
      customerName: input.customerName.trim(),
      amount: Number(input.amount),
      paymentMethod: input.paymentMethod || 'EFECTIVO',
      paymentReference: input.paymentReference?.trim() || null,
      cashShiftId: input.cashShiftId ?? null,
      notes: input.notes?.trim() || null,
      userId: input.userId,
    },
  });
}
