import { Prisma, VatRate } from '@prisma/client';
import { calculateVatBreakdown } from '@/shared/utils/vat-calculator';
import { AppError } from '@/shared/errors/app-error';

export interface ScheduledOrderItemInput {
  productId: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  vatRate?: VatRate;
}

export function parseCalendarDateNoonUtc(val: string | Date): Date {
  const s = typeof val === 'string' ? val.trim() : val.toISOString();
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  return m ? new Date(`${m[1]}T12:00:00.000Z`) : new Date(s);
}

/**
 * Actualiza los ítems y metadatos de una reserva pendiente (SIN descontar currentStock):
 * ajusta únicamente reservedStock por diferencia de cantidades y recalcula totales y balanceDue.
 */
export async function applyScheduledOrderUpdate(
  tx: Prisma.TransactionClient,
  sale: {
    id: string;
    isScheduled: boolean;
    deliveryStatus: string;
    status: string;
    downPayment: Prisma.Decimal | number;
    scheduledDeliveryDate: Date | null;
    deliveryTimeSlot: string | null;
    deliveryNotes: string | null;
    items: Array<{
      productId: string;
      quantity: Prisma.Decimal | number;
    }>;
  },
  updates: {
    items?: ScheduledOrderItemInput[];
    scheduledDeliveryDate?: string | null;
    deliveryTimeSlot?: string | null;
    deliveryNotes?: string | null;
  }
) {
  if (!sale.isScheduled || sale.deliveryStatus === 'DELIVERED' || sale.status === 'CANCELLED') {
    throw new AppError(
      'Solo se pueden editar pedidos reservados que todavía están pendientes de entrega.',
      400,
      'RESERVATION_NOT_EDITABLE'
    );
  }

  let itemsUpdateData: Record<string, any> = {};
  let totalsUpdateData: Record<string, any> = {};

  if (Array.isArray(updates.items)) {
    if (updates.items.length === 0) {
      throw new AppError('La reserva debe tener al menos 1 producto.', 422, 'EMPTY_ITEMS');
    }

    const normalizedItems = updates.items.map((it) => {
      const qty = Number(it.quantity);
      const price = Number(it.unitPrice);
      const discount = Number(it.discount || 0);
      if (!it.productId || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(price) || price < 0) {
        throw new AppError('Hay ítems con cantidad o precio inválido.', 422, 'INVALID_ITEMS');
      }
      const subtotal = Math.round(qty * price - discount);
      const vatRate: VatRate =
        it.vatRate === 'IVA_5' || it.vatRate === 'EXEMPT' ? it.vatRate : 'IVA_10';
      return {
        productId: it.productId,
        quantity: qty,
        unitPrice: price,
        discount,
        vatRate,
        subtotal: Math.max(0, subtotal),
      };
    });

    const taxSummary = calculateVatBreakdown(
      normalizedItems.map((i) => ({ total: i.subtotal, vatRate: i.vatRate }))
    );

    const warehouse = await tx.warehouse.findFirst({ where: { isMain: true } });
    if (warehouse) {
      const oldQtyByProd = new Map<string, number>();
      for (const oldIt of sale.items) {
        oldQtyByProd.set(
          oldIt.productId,
          (oldQtyByProd.get(oldIt.productId) || 0) + Number(oldIt.quantity || 0)
        );
      }

      const newQtyByProd = new Map<string, number>();
      for (const newIt of normalizedItems) {
        newQtyByProd.set(newIt.productId, (newQtyByProd.get(newIt.productId) || 0) + newIt.quantity);
      }

      const allProductIds = Array.from(
        new Set([...Array.from(oldQtyByProd.keys()), ...Array.from(newQtyByProd.keys())])
      );

      if (allProductIds.length > 0) {
        const stockItems = await tx.stockItem.findMany({
          where: { warehouseId: warehouse.id, productId: { in: allProductIds } },
          include: { product: { select: { name: true, sku: true } } },
        });
        const stockMap = new Map(stockItems.map((si) => [si.productId, si]));

        for (const pid of allProductIds) {
          const delta = (newQtyByProd.get(pid) || 0) - (oldQtyByProd.get(pid) || 0);
          if (delta === 0) continue;
          const stockItem = stockMap.get(pid);
          if (!stockItem) continue;
          const physical = Number(stockItem.currentStock || 0);
          const reserved = Number(stockItem.reservedStock || 0);
          const available = Math.max(0, physical - reserved);
          if (delta > 0 && delta > available) {
            const label = stockItem.product?.name || stockItem.product?.sku || pid;
            throw new AppError(
              `Stock disponible insuficiente para ampliar la reserva de "${label}" (Físico: ${physical}, Reservado: ${reserved}, Disponible adicional: ${available}, Incremento: ${delta}).`,
              409,
              'INSUFFICIENT_AVAILABLE_STOCK'
            );
          }
          const nextReserved = Math.max(0, reserved + delta);
          await tx.stockItem.update({
            where: { id: stockItem.id },
            data: { reservedStock: nextReserved },
          });
        }
      }
    }

    await tx.saleItem.deleteMany({ where: { saleId: sale.id } });

    itemsUpdateData = {
      items: {
        create: normalizedItems.map((item) => ({
          productId: item.productId,
          quantity: item.quantity,
          unitPrice: item.unitPrice,
          discount: item.discount,
          vatRate: item.vatRate,
          subtotal: item.subtotal,
          vatAmount:
            item.vatRate === 'IVA_10'
              ? Math.round(item.subtotal / 11)
              : item.vatRate === 'IVA_5'
              ? Math.round(item.subtotal / 21)
              : 0,
        })),
      },
    };

    const downPaymentNum = Number(sale.downPayment || 0);
    totalsUpdateData = {
      subtotal: taxSummary.grandTotal,
      grandTotal: taxSummary.grandTotal,
      totalExempt: taxSummary.exempt,
      totalVat5: taxSummary.taxable5,
      totalVat10: taxSummary.taxable10,
      vat5Amount: taxSummary.vat5Amount,
      vat10Amount: taxSummary.vat10Amount,
      balanceDue: Math.max(0, taxSummary.grandTotal - downPaymentNum),
    };
  }

  return tx.sale.update({
    where: { id: sale.id },
    data: {
      ...itemsUpdateData,
      ...totalsUpdateData,
      ...(updates.scheduledDeliveryDate !== undefined
        ? {
            scheduledDeliveryDate: updates.scheduledDeliveryDate
              ? parseCalendarDateNoonUtc(updates.scheduledDeliveryDate)
              : null,
          }
        : {}),
      ...(updates.deliveryTimeSlot !== undefined
        ? { deliveryTimeSlot: updates.deliveryTimeSlot || null }
        : {}),
      ...(updates.deliveryNotes !== undefined
        ? { deliveryNotes: updates.deliveryNotes?.trim() || null }
        : {}),
    },
    include: {
      items: {
        include: {
          product: {
            select: { id: true, name: true, sku: true, unitOfMeasure: true, vatRate: true, salePrice: true },
          },
        },
      },
      driver: { select: { id: true, firstName: true, lastName: true, phone: true } },
      project: { select: { id: true, name: true, address: true, googleMapsUrl: true } },
      invoice: true,
    },
  });
}
