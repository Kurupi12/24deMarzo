import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/auth/session';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';

export const dynamic = 'force-dynamic';

function isAdminRole(role?: string | null): boolean {
  return role === 'SUPER_ADMIN' || role === 'ADMIN';
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || !isAdminRole(sessionUser.role)) {
      return NextResponse.json(
        createErrorResponse('Solo la Dirección puede anular compras registradas.', 'FORBIDDEN'),
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const rawReason = typeof body?.reason === 'string' ? body.reason.trim() : '';
    const cleanReason = rawReason || 'Compra anulada por Dirección (error de carga o pago)';

    const purchase = await prisma.purchase.findUnique({
      where: { id: params.id },
      include: { items: true },
    });

    if (!purchase) {
      return NextResponse.json(
        createErrorResponse('Compra no encontrada', 'NOT_FOUND'),
        { status: 404 }
      );
    }

    if (purchase.status === 'CANCELLED') {
      return NextResponse.json(
        createErrorResponse('Esta compra ya fue anulada previamente.', 'ALREADY_CANCELLED'),
        { status: 400 }
      );
    }

    const cashMatch = (purchase.notes || '').match(/\[CASH_MOV:([^\]]+)\]/);
    const cashMovementId = cashMatch?.[1]?.trim() || null;

    const cancelledAtStr = new Date().toLocaleString('es-PY', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
    const actorLabel = `${sessionUser.name} (${sessionUser.role})`;
    const auditStamp = `[ANULADO el ${cancelledAtStr} por ${actorLabel} | Motivo: ${cleanReason}]`;

    const result = await prisma.$transaction(
      async (tx) => {
        const mainWarehouse = await tx.warehouse.findFirst({ where: { isMain: true } });
        const warehouseId = mainWarehouse ? mainWarehouse.id : (await tx.warehouse.findFirst())?.id;

        if (warehouseId && purchase.items.length > 0) {
          const productIds = purchase.items.map((it) => it.productId);
          const stockItems = await tx.stockItem.findMany({
            where: {
              warehouseId,
              productId: { in: productIds },
            },
          });
          const stockMap = new Map(stockItems.map((si) => [si.productId, si]));

          for (const item of purchase.items) {
            const stockItem = stockMap.get(item.productId);
            if (!stockItem) continue;

            const qty = Number(item.quantity);
            const prevStock = Number(stockItem.currentStock || 0);
            const newStock = Math.max(0, prevStock - qty);

            await tx.stockItem.update({
              where: { id: stockItem.id },
              data: { currentStock: newStock },
            });

            await tx.stockMovement.create({
              data: {
                movementType: 'ADJUSTMENT_NEGATIVE',
                productId: item.productId,
                warehouseId,
                quantity: qty,
                unitCost: Number(item.unitCost),
                totalCost: Number(item.subtotal),
                previousStock: prevStock,
                newStock,
                referenceType: 'ANULACION_COMPRA',
                referenceId: purchase.invoiceNumber,
                notes: `Reversión de stock por anulación de compra ${purchase.purchaseNumber} (${actorLabel}): ${cleanReason}`,
                userId: sessionUser.id,
              },
            });
          }
        }

        let cashReverted = false;
        let closedShiftNotice = false;
        if (cashMovementId) {
          const cashMov = await tx.cashMovement.findUnique({
            where: { id: cashMovementId },
            include: {
              shift: {
                select: { id: true, isOpen: true },
              },
            },
          });
          if (cashMov) {
            if (cashMov.shift?.isOpen) {
              await tx.cashMovement.delete({ where: { id: cashMov.id } });
              cashReverted = true;
            } else {
              closedShiftNotice = true;
            }
          }
        }

        const nextNotes = [
          purchase.notes?.trim(),
          auditStamp,
          closedShiftNotice ? '[AVISO: Egreso pertenecía a turno de caja ya cerrado]' : null,
        ]
          .filter(Boolean)
          .join(' — ');

        const updated = await tx.purchase.update({
          where: { id: purchase.id },
          data: {
            status: 'CANCELLED',
            notes: nextNotes,
          },
          include: {
            items: {
              include: {
                product: { select: { id: true, sku: true, name: true, unitOfMeasure: true } },
              },
            },
          },
        });

        return { updated, cashReverted, closedShiftNotice };
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return NextResponse.json(
      createSuccessResponse({
        cancelled: true,
        purchase: result.updated,
        cashReverted: result.cashReverted,
        closedShiftNotice: result.closedShiftNotice,
      })
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message || 'Error al anular compra', 'PURCHASE_CANCEL_ERROR'),
      { status: 500 }
    );
  }
}
