import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { getSessionUser } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

/**
 * Permite completar o corregir el N° de comprobante / referencia de un recibo de Libreta
 * sin modificar su monto ni el saldo de la cuenta corriente.
 */
export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        createErrorResponse('Sesión expirada. Volvé a iniciar sesión.', 'UNAUTHORIZED'),
        { status: 401 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const cleanRef = typeof body?.paymentReference === 'string' ? body.paymentReference.trim() : '';

    const existing = await prisma.customerPayment.findUnique({
      where: { id: params.id },
    });

    if (!existing) {
      return NextResponse.json(
        createErrorResponse('Recibo de pago no encontrado.', 'NOT_FOUND'),
        { status: 404 }
      );
    }

    if (
      (existing.paymentMethod === 'TRANSFERENCIA_BANCARIA' || existing.paymentMethod === 'CHEQUE') &&
      !cleanRef
    ) {
      return NextResponse.json(
        createErrorResponse(
          'Ingresá un N° de comprobante / referencia válido.',
          'REFERENCE_REQUIRED'
        ),
        { status: 422 }
      );
    }

    const updated = await prisma.customerPayment.update({
      where: { id: params.id },
      data: {
        paymentReference: cleanRef || null,
      },
    });

    return NextResponse.json(createSuccessResponse(updated));
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(
        error.message || 'No se pudo actualizar el comprobante del recibo.',
        'PAYMENT_UPDATE_ERROR'
      ),
      { status: 500 }
    );
  }
}

/**
 * Permite a Dirección (SUPER_ADMIN / ADMIN) eliminar o anular un recibo de pago
 * duplicado o erróneo en Cuenta Corriente / Libreta para restablecer el saldo real.
 */
export async function DELETE(
  _req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = await getSessionUser();
    const isAdmin = sessionUser?.role === 'SUPER_ADMIN' || sessionUser?.role === 'ADMIN';

    if (!isAdmin) {
      return NextResponse.json(
        createErrorResponse(
          'Solo Dirección puede anular o eliminar recibos de pago registrados en libreta.',
          'FORBIDDEN'
        ),
        { status: 403 }
      );
    }

    const existing = await prisma.customerPayment.findUnique({
      where: { id: params.id },
    });

    if (!existing) {
      return NextResponse.json(
        createErrorResponse('Recibo de pago no encontrado.', 'NOT_FOUND'),
        { status: 404 }
      );
    }

    await prisma.customerPayment.delete({
      where: { id: params.id },
    });

    return NextResponse.json(
      createSuccessResponse({
        deleted: true,
        id: existing.id,
        receiptNumber: existing.receiptNumber,
        customerRuc: existing.customerRuc,
        amount: Number(existing.amount),
      })
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message || 'No se pudo anular el recibo.', 'PAYMENT_DELETE_ERROR'),
      { status: 500 }
    );
  }
}
