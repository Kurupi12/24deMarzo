import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { getSessionUser } from '@/lib/auth/session';
import { createCustomerAccountPayment } from '@/modules/billing/utils/customer-account-payment';
import { requireOpenCashShift } from '@/modules/billing/utils/cash-movement-sync';
import { AppError } from '@/shared/errors/app-error';
import {
  PAYMENT_METHOD_LABELS,
  SINGLE_PAYMENT_METHODS,
  SinglePaymentMethod,
} from '@/shared/utils/payment-breakdown';

export const dynamic = 'force-dynamic';

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const {
      customerRuc,
      customerName,
      amount,
      paymentMethod,
      paymentReference,
      notes,
      payments,
    } = body;

    const validSingleSet = new Set<string>(SINGLE_PAYMENT_METHODS);
    const isMixed = paymentMethod === 'MIXTO';

    let splitItems: Array<{
      method: SinglePaymentMethod;
      amount: number;
      reference: string | null;
    }> = [];

    if (isMixed) {
      const raw = Array.isArray(payments) ? payments : [];
      splitItems = raw
        .filter((p: any) => p && validSingleSet.has(p.method) && Number(p.amount) > 0)
        .map((p: any) => ({
          method: p.method as SinglePaymentMethod,
          amount: Math.round(Number(p.amount)),
          reference: typeof p.reference === 'string' && p.reference.trim() ? p.reference.trim() : null,
        }));

      if (splitItems.length < 2) {
        return NextResponse.json(
          createErrorResponse(
            'Un cobro mixto debe incluir al menos 2 medios de pago con montos mayores a 0.',
            'INVALID_PAYMENT_BREAKDOWN'
          ),
          { status: 422 }
        );
      }

      if (splitItems.some((s) => s.method === 'CHEQUE' && !s.reference)) {
        return NextResponse.json(
          createErrorResponse(
            'Para el tramo con cheque debés cargar el N° de cheque o banco emisor.',
            'CHEQUE_REFERENCE_REQUIRED'
          ),
          { status: 422 }
        );
      }

      if (splitItems.some((s) => s.method === 'TRANSFERENCIA_BANCARIA' && !s.reference)) {
        return NextResponse.json(
          createErrorResponse(
            'Para el tramo con transferencia SIPAP en Libreta debés cargar el N° de comprobante.',
            'TRANSFER_REFERENCE_REQUIRED'
          ),
          { status: 422 }
        );
      }
    } else if (paymentMethod === 'TRANSFERENCIA_BANCARIA' && !String(paymentReference || '').trim()) {
      return NextResponse.json(
        createErrorResponse(
          'Para registrar un cobro por Transferencia SIPAP en Libreta debés ingresar el N° de comprobante.',
          'TRANSFER_REFERENCE_REQUIRED'
        ),
        { status: 422 }
      );
    } else if (paymentMethod === 'CHEQUE' && !String(paymentReference || '').trim()) {
      return NextResponse.json(
        createErrorResponse(
          'Para registrar un cobro con Cheque al Día debés ingresar el N° de cheque o banco emisor.',
          'CHEQUE_REFERENCE_REQUIRED'
        ),
        { status: 422 }
      );
    }

    const numAmount = isMixed
      ? splitItems.reduce((sum, s) => sum + s.amount, 0)
      : Number(amount);

    if (!customerRuc || !numAmount || numAmount <= 0) {
      return NextResponse.json(
        createErrorResponse('RUC de cliente y monto válido son requeridos', 'INVALID_INPUT'),
        { status: 400 }
      );
    }

    const sessionUser = await getSessionUser();
    let userId = sessionUser?.id;
    if (!userId) {
      let user = await prisma.user.findFirst({ select: { id: true, name: true } });
      if (!user) {
        user = await prisma.user.create({
          data: {
            email: 'admin@deposito4demarzo.com.py',
            name: 'Administrador 4 de Marzo',
            passwordHash: 'dummy',
            role: 'SUPER_ADMIN',
          },
        });
      }
      userId = user.id;
    }

    const rucTrim = String(customerRuc).trim();

    const [ordersAgg, paymentsAgg] = await Promise.all([
      prisma.sale.aggregate({
        where: {
          customerRuc: rucTrim,
          paymentCondition: { in: ['A_CUENTA', 'CREDITO'] },
          status: { notIn: ['QUOTATION', 'CANCELLED'] },
        },
        _sum: { grandTotal: true },
      }),
      prisma.customerPayment.aggregate({
        where: { customerRuc: rucTrim },
        _sum: { amount: true },
      }),
    ]);

    const currentBalance =
      Number(ordersAgg._sum.grandTotal || 0) - Number(paymentsAgg._sum.amount || 0);

    if (currentBalance <= 0) {
      return NextResponse.json(
        createErrorResponse(
          'Esta cuenta ya no tiene saldo pendiente por cobrar. No se puede registrar otro pago para evitar saldos duplicados.',
          'NO_PENDING_BALANCE'
        ),
        { status: 409 }
      );
    }

    if (numAmount > currentBalance) {
      return NextResponse.json(
        createErrorResponse(
          `El monto ingresado (${numAmount.toLocaleString('es-PY')} Gs.) supera el saldo pendiente actual (${currentBalance.toLocaleString('es-PY')} Gs.). Verificá no estar duplicando un pago.`,
          'AMOUNT_EXCEEDS_BALANCE'
        ),
        { status: 422 }
      );
    }

    // Exigir turno de caja abierto para registrar cobros en libreta
    const openShift = await requireOpenCashShift(prisma);

    if (isMixed) {
      const createdSplits = await prisma.$transaction(async (tx) => {
        const list = [];
        for (let idx = 0; idx < splitItems.length; idx++) {
          const item = splitItems[idx];
          const label = PAYMENT_METHOD_LABELS[item.method] || item.method;
          const prefix = `Pago dividido (${idx + 1}/${splitItems.length}: ${label})`;
          const itemNote = notes?.trim() ? `${prefix} — ${notes.trim()}` : prefix;
          const rec = await createCustomerAccountPayment(tx, {
            customerRuc: rucTrim,
            customerName: customerName || 'Cliente',
            amount: item.amount,
            paymentMethod: item.method,
            paymentReference: item.reference,
            cashShiftId: openShift.id,
            notes: itemNote,
            userId,
          });
          list.push(rec);
        }
        return list;
      });

      const splitSummary = splitItems
        .map((s) => `${PAYMENT_METHOD_LABELS[s.method]}: ${s.amount.toLocaleString('es-PY')} Gs`)
        .join(' + ');

      return NextResponse.json(
        createSuccessResponse({
          ...createdSplits[0],
          amount: numAmount,
          paymentMethod: 'MIXTO',
          paymentReference:
            splitItems
              .map((s) => s.reference)
              .filter(Boolean)
              .join(', ') || null,
          notes: notes?.trim() ? `${notes.trim()} (${splitSummary})` : `Pago dividido (${splitSummary})`,
          splitPayments: createdSplits,
        }),
        { status: 201 }
      );
    }

    const payment = await createCustomerAccountPayment(prisma, {
      customerRuc: rucTrim,
      customerName: customerName || 'Cliente',
      amount: numAmount,
      paymentMethod: validSingleSet.has(String(paymentMethod)) ? paymentMethod : 'EFECTIVO',
      paymentReference,
      cashShiftId: openShift.id,
      notes,
      userId,
    });

    return NextResponse.json(createSuccessResponse(payment), { status: 201 });
  } catch (error: any) {
    if (error instanceof AppError) {
      return NextResponse.json(
        createErrorResponse(error.message, error.code || 'PAYMENT_PROCESS_ERROR'),
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      createErrorResponse(error.message, 'PAYMENT_PROCESS_ERROR'),
      { status: 500 }
    );
  }
}

