import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { getSessionUser } from '@/lib/auth/session';
import { AppError } from '@/shared/errors/app-error';
import { applyScheduledOrderUpdate } from '@/modules/billing/utils/scheduled-order-items';

export const dynamic = 'force-dynamic';

export async function PATCH(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const body = await req.json();
    const sale = await prisma.sale.findUnique({
      where: { id: params.id },
      include: { items: true },
    });

    if (!sale) {
      return NextResponse.json(createErrorResponse('Reserva no encontrada.', 'NOT_FOUND'), { status: 404 });
    }

    const updated = await prisma.$transaction((tx) =>
      applyScheduledOrderUpdate(tx, sale, {
        items: body.items,
        scheduledDeliveryDate: body.scheduledDeliveryDate,
        deliveryTimeSlot: body.deliveryTimeSlot,
        deliveryNotes: body.deliveryNotes,
      })
    );

    return NextResponse.json(createSuccessResponse(updated));
  } catch (error: any) {
    const status = error instanceof AppError ? error.statusCode : 500;
    return NextResponse.json(
      createErrorResponse(error.message || 'No se pudo actualizar la reserva.', error.code || 'RESERVATION_UPDATE_ERROR'),
      { status }
    );
  }
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const body = await req.json().catch(() => ({}));
    const rawReason = String(body?.reason || '').trim();
    const sessionUser = await getSessionUser();

    const sale = await prisma.sale.findUnique({
      where: { id: params.id },
      include: { items: true, invoice: true },
    });

    if (!sale) {
      return NextResponse.json(createErrorResponse('Reserva no encontrada.', 'NOT_FOUND'), { status: 404 });
    }

    if (!sale.isScheduled) {
      return NextResponse.json(
        createErrorResponse('Este comprobante no es una reserva programada.', 'NOT_SCHEDULED'),
        { status: 400 }
      );
    }

    if (sale.deliveryStatus === 'DELIVERED') {
      return NextResponse.json(
        createErrorResponse(
          'Esta reserva ya fue despachada y entregada. Anulala desde Historial de Ventas.',
          'ALREADY_DELIVERED'
        ),
        { status: 400 }
      );
    }

    if (sale.status === 'CANCELLED') {
      return NextResponse.json(
        createErrorResponse('Esta reserva ya fue eliminada o anulada previamente.', 'ALREADY_CANCELLED'),
        { status: 400 }
      );
    }

    if (sale.invoice && sale.invoice.sifenStatus !== 'CANCELLED') {
      const isAdmin = sessionUser?.role === 'SUPER_ADMIN' || sessionUser?.role === 'ADMIN';
      if (!isAdmin) {
        return NextResponse.json(
          createErrorResponse('Solo Dirección puede anular una reserva con factura emitida.', 'FORBIDDEN'),
          { status: 403 }
        );
      }
    }

    const actorLabel = sessionUser ? `${sessionUser.name} (${sessionUser.role})` : 'Operador Mostrador';
    const cleanReason = rawReason || 'Reserva eliminada/cancelada antes del despacho';
    const cancelledAtStr = new Date().toLocaleString('es-PY', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const auditStamp = `[RESERVA ELIMINADA el ${cancelledAtStr} por ${actorLabel} | Motivo: ${cleanReason}]`;
    const nextNotes = [sale.deliveryNotes?.trim(), auditStamp].filter(Boolean).join(' — ');

    await prisma.$transaction(async (tx) => {
      const warehouse = await tx.warehouse.findFirst({ where: { isMain: true } });
      if (warehouse && sale.items.length > 0) {
        const productIds = sale.items.map((it) => it.productId);
        const stockItems = await tx.stockItem.findMany({
          where: { warehouseId: warehouse.id, productId: { in: productIds } },
        });
        const stockMap = new Map(stockItems.map((si) => [si.productId, si]));

        for (const item of sale.items) {
          const stockItem = stockMap.get(item.productId);
          if (!stockItem) continue;
          const prevReserved = Number(stockItem.reservedStock || 0);
          await tx.stockItem.update({
            where: { id: stockItem.id },
            data: { reservedStock: Math.max(0, prevReserved - Number(item.quantity || 0)) },
          });
        }
      }

      if (sale.invoice) {
        await tx.invoice.update({
          where: { id: sale.invoice.id },
          data: { sifenStatus: 'CANCELLED' },
        });
      }

      await tx.sale.update({
        where: { id: sale.id },
        data: {
          status: 'CANCELLED',
          balanceDue: 0,
          deliveryNotes: nextNotes,
        },
      });
    });

    return NextResponse.json(
      createSuccessResponse({
        deleted: true,
        saleNumber: sale.saleNumber,
      })
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message || 'No se pudo eliminar la reserva.', 'RESERVATION_DELETE_ERROR'),
      { status: 500 }
    );
  }
}
