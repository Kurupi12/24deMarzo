import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/auth/session';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';

export const dynamic = 'force-dynamic';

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
          'Solo Dirección puede anular un recibo de aguinaldo emitido.',
          'FORBIDDEN'
        ),
        { status: 403 }
      );
    }

    const existing = await prisma.aguinaldoPayment.findUnique({
      where: { id: params.id },
      select: { id: true, receiptNumber: true, year: true },
    });

    if (!existing) {
      return NextResponse.json(
        createErrorResponse('Recibo de aguinaldo no encontrado.', 'NOT_FOUND'),
        { status: 404 }
      );
    }

    await prisma.aguinaldoPayment.delete({ where: { id: params.id } });

    return NextResponse.json(
      createSuccessResponse({
        deleted: true,
        receiptNumber: existing.receiptNumber,
        year: existing.year,
      })
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message || 'No se pudo anular el aguinaldo.', 'AGUINALDO_DELETE_ERROR'),
      { status: 500 }
    );
  }
}
