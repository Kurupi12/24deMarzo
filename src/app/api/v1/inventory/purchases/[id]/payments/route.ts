import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/auth/session';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { recordCashOutflowOnOpenShift } from '@/modules/billing/utils/cash-movement-sync';
import { AppError } from '@/shared/errors/app-error';

export const dynamic = 'force-dynamic';

const VALID_METHODS = new Set([
  'TRANSFERENCIA_BANCARIA',
  'EFECTIVO_FUERA',
  'EFECTIVO_CAJA',
  'CHEQUE',
]);

export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        createErrorResponse('Sesión requerida para registrar pagos de compra.', 'UNAUTHORIZED'),
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const amount = Math.round(Number(body?.amount || 0));
    const paymentMethod = VALID_METHODS.has(body?.paymentMethod)
      ? String(body.paymentMethod)
      : 'TRANSFERENCIA_BANCARIA';
    const paymentReference =
      typeof body?.paymentReference === 'string' && body.paymentReference.trim()
        ? body.paymentReference.trim()
        : null;
    const notes =
      typeof body?.notes === 'string' && body.notes.trim() ? body.notes.trim() : null;

    if (!Number.isFinite(amount) || amount <= 0) {
      return NextResponse.json(
        createErrorResponse('El monto del pago debe ser mayor a 0.', 'INVALID_AMOUNT'),
        { status: 422 }
      );
    }

    const purchase = await prisma.purchase.findUnique({
      where: { id: params.id },
      include: { payments: true },
    });

    if (!purchase) {
      return NextResponse.json(
        createErrorResponse('Compra no encontrada.', 'NOT_FOUND'),
        { status: 404 }
      );
    }

    if (purchase.status === 'CANCELLED') {
      return NextResponse.json(
        createErrorResponse('No se pueden registrar pagos sobre una compra anulada.', 'PURCHASE_CANCELLED'),
        { status: 400 }
      );
    }

    const grandTotal = Math.round(Number(purchase.grandTotal || 0));
    const alreadyPaid = purchase.payments.reduce((s, p) => s + Math.round(Number(p.amount || 0)), 0);
    const remaining = Math.max(0, grandTotal - alreadyPaid);

    if (remaining <= 0) {
      return NextResponse.json(
        createErrorResponse('Esta compra ya se encuentra totalmente pagada.', 'ALREADY_PAID'),
        { status: 400 }
      );
    }

    if (amount > remaining) {
      return NextResponse.json(
        createErrorResponse(
          `El pago (${amount.toLocaleString('es-PY')} Gs.) supera el saldo pendiente (${remaining.toLocaleString('es-PY')} Gs.).`,
          'AMOUNT_EXCEEDS_BALANCE'
        ),
        { status: 422 }
      );
    }

    const isCashFromDrawer = paymentMethod === 'EFECTIVO_CAJA';

    const created = await prisma.$transaction(async (tx) => {
      let cashMovementId: string | null = null;
      if (isCashFromDrawer) {
        const cashMov = await recordCashOutflowOnOpenShift(tx, {
          amount,
          category: 'PAGO_COMPRA_CREDITO',
          description: `Pago compra a crédito ${purchase.purchaseNumber} (${purchase.supplierName})${paymentReference ? ` — Ref: ${paymentReference}` : ''}`,
          beneficiary: purchase.supplierName,
          receiptNo: purchase.purchaseNumber,
          type: 'EXPENSE_OPERATION',
        });
        cashMovementId = cashMov?.id || null;
      }

      return tx.purchasePayment.create({
        data: {
          purchaseId: purchase.id,
          amount,
          paymentMethod,
          paymentReference,
          cashMovementId,
          notes,
          userId: sessionUser.id,
          userName: sessionUser.name || sessionUser.email,
        },
      });
    });

    return NextResponse.json(createSuccessResponse(created), { status: 201 });
  } catch (error: any) {
    const status = error instanceof AppError ? error.statusCode : 500;
    return NextResponse.json(
      createErrorResponse(error.message || 'No se pudo registrar el pago.', error.code || 'PURCHASE_PAYMENT_ERROR'),
      { status }
    );
  }
}
