import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { getSessionUser } from '@/lib/auth/session';
import { recordCashOutflowOnOpenShift } from '@/modules/billing/utils/cash-movement-sync';
import { AppError } from '@/shared/errors/app-error';

export const dynamic = 'force-dynamic';

function isAdminRole(role?: string | null): boolean {
  return role === 'SUPER_ADMIN' || role === 'ADMIN';
}

function parsePurchaseAudit(notes: string | null) {
  const raw = notes || '';
  const userMatch = raw.match(/\[USER:([^\]]+)\]/);
  const cashMatch = raw.match(/\[CASH_MOV:([^\]]+)\]/);
  const termMatch = raw.match(/\[PLAZO:([^\]]+)\]/);
  const withoutInvoice = raw.includes('[SIN_FACTURA]');
  const cleanNotes = raw
    .replace(/\[CASH_MOV:[^\]]+\]/g, '')
    .replace(/\[USER:[^\]]+\]/g, '')
    .replace(/\[PLAZO:[^\]]+\]/g, '')
    .replace(/\[SIN_FACTURA\]/g, '')
    .replace(/\[FUERA_DE_CAJA\]/g, '')
    .replace(/\[CREDITO_PROVEEDOR\]/g, '')
    .replace(/Descontado de Caja(?:\s*\([^)]+\))?/gi, '')
    .replace(/Pagado fuera de caja(?:\s*\([^)]+\))?/gi, '')
    .replace(/Compra a crédito(?:\s*\([^)]+\))?(?:\s*\([^)]+\))?/gi, '')
    .replace(/^[\s—-]+|[\s—-]+$/g, '')
    .trim();

  return {
    recordedBy: userMatch?.[1]?.trim() || null,
    paidFromCashShift: Boolean(cashMatch?.[1]),
    creditLabel: termMatch?.[1]?.trim() || null,
    withoutInvoice,
    cleanNotes: cleanNotes || null,
  };
}

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        createErrorResponse('Sesión requerida para consultar compras', 'UNAUTHORIZED'),
        { status: 401 }
      );
    }

    const isAdmin = isAdminRole(sessionUser.role);
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search') || undefined;
    const page = Number(searchParams.get('page')) || 1;
    const limit = Number(searchParams.get('limit')) || 20;
    const skip = (page - 1) * limit;

    const andConditions: any[] = [];

    // Usuarios no-Dirección (ej. Fátima) solo ven sus propias compras descontadas de su caja
    if (!isAdmin) {
      andConditions.push({ userId: sessionUser.id });
      andConditions.push({ notes: { contains: '[CASH_MOV:' } });
    }

    if (search) {
      andConditions.push({
        OR: [
          { purchaseNumber: { contains: search, mode: 'insensitive' } },
          { invoiceNumber: { contains: search, mode: 'insensitive' } },
          { supplierName: { contains: search, mode: 'insensitive' } },
          { supplierRuc: { contains: search, mode: 'insensitive' } },
        ],
      });
    }

    const where: any = andConditions.length > 0 ? { AND: andConditions } : {};

    const [total, items] = await Promise.all([
      prisma.purchase.count({ where }),
      prisma.purchase.findMany({
        where,
        skip,
        take: limit,
        orderBy: { purchaseDate: 'desc' },
        include: {
          items: {
            include: {
              product: {
                select: { id: true, sku: true, name: true, unitOfMeasure: true },
              },
            },
          },
          user: {
            select: { id: true, name: true, email: true },
          },
          payments: {
            orderBy: { paidAt: 'desc' },
          },
        },
      }),
    ]);

    return NextResponse.json(
      createSuccessResponse(
        items.map((p) => {
          const audit = parsePurchaseAudit(p.notes);
          const isCredit =
            p.paymentCondition === 'CREDITO' ||
            p.paymentCondition === 'A_CUENTA' ||
            Boolean(audit.creditLabel);
          const daysMatch = audit.creditLabel ? /(\d+)/.exec(audit.creditLabel) : null;
          const creditDays = daysMatch ? parseInt(daysMatch[1], 10) : isCredit ? 30 : 0;
          const dueDate =
            isCredit && creditDays > 0
              ? new Date(new Date(p.purchaseDate).getTime() + creditDays * 24 * 60 * 60 * 1000)
              : null;
          const grandTotalNum = Math.round(Number(p.grandTotal || 0));
          const totalPaid = (p.payments || []).reduce((s, pay) => s + Math.round(Number(pay.amount || 0)), 0);
          const balanceDue = isCredit ? Math.max(0, grandTotalNum - totalPaid) : 0;
          const paymentStatus: 'PAID' | 'PARTIAL' | 'PENDING' = !isCredit
            ? 'PAID'
            : balanceDue <= 0
            ? 'PAID'
            : totalPaid > 0
            ? 'PARTIAL'
            : 'PENDING';

          return {
            ...p,
            ...audit,
            isCredit,
            creditDays,
            dueDate,
            totalPaid,
            balanceDue,
            paymentStatus,
          };
        }),
        {
          page,
          limit,
          total,
          timestamp: new Date().toISOString(),
        }
      )
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'PURCHASES_FETCH_ERROR'),
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser) {
      return NextResponse.json(
        createErrorResponse('Sesión requerida para registrar compras', 'UNAUTHORIZED'),
        { status: 401 }
      );
    }

    const isAdmin = isAdminRole(sessionUser.role);
    const body = await req.json();
    const {
      invoiceNumber,
      supplierRuc,
      supplierName,
      paymentCondition = 'CONTADO',
      deductFromCashShift = false,
      withoutInvoice = false,
      items,
      notes,
    } = body;

    const isMinorPurchase = Boolean(withoutInvoice);

    if (!items || !Array.isArray(items) || items.length === 0) {
      return NextResponse.json(
        createErrorResponse('Debe agregar al menos un producto o material.', 'VALIDATION_ERROR'),
        { status: 422 }
      );
    }

    if (!isMinorPurchase && (!invoiceNumber?.trim() || !supplierRuc?.trim() || !supplierName?.trim())) {
      return NextResponse.json(
        createErrorResponse('Factura, RUC y Razón Social son obligatorios (o marque Sin Factura / Boleta).', 'VALIDATION_ERROR'),
        { status: 422 }
      );
    }

    const rawCondition = String(paymentCondition || 'CONTADO').trim().toUpperCase();

    // Candado estricto para usuarios no-Dirección (ej. Fátima):
    // Solo puede cargar compras al CONTADO pagadas en efectivo desde su Caja del Día abierta.
    if (!isAdmin) {
      if (rawCondition !== 'CONTADO') {
        return NextResponse.json(
          createErrorResponse('Solo Dirección puede registrar compras a crédito.', 'FORBIDDEN'),
          { status: 403 }
        );
      }
      if (!deductFromCashShift) {
        return NextResponse.json(
          createErrorResponse('Solo Dirección puede cargar compras fuera de caja o por transferencia. Tu compra debe descontarse de tu Caja del Día.', 'FORBIDDEN'),
          { status: 403 }
        );
      }
    }

    // Calcular totales
    let grandTotal = 0;
    let vatAmount = 0;

    const validatedItems = items.map((item: any) => {
      const qty = Number(item.quantity);
      const unitCost = Number(item.unitCost);
      const subtotal = qty * unitCost;
      const vatRate = item.vatRate || 'IVA_10';
      const itemVat = vatRate === 'IVA_10' ? Math.round(subtotal / 11) : vatRate === 'IVA_5' ? Math.round(subtotal / 21) : 0;

      grandTotal += subtotal;
      vatAmount += itemVat;

      return {
        productId: item.productId,
        quantity: qty,
        unitCost,
        subtotal,
        vatRate,
      };
    });

    if (!isAdmin && grandTotal <= 0) {
      return NextResponse.json(
        createErrorResponse('El monto total de la compra en efectivo debe ser mayor a cero.', 'VALIDATION_ERROR'),
        { status: 422 }
      );
    }

    const resolvedActor = await prisma.user.findUnique({
      where: { id: sessionUser.id },
      select: { id: true, name: true },
    });

    const userId = resolvedActor?.id || sessionUser.id;
    const actorName = resolvedActor?.name || sessionUser.name || 'Operador';
    const actorTag = `[USER:${actorName}]`;

    // Generar correlativo de compra: COM-0001
    const lastPurchase = await prisma.purchase.findFirst({
      orderBy: { createdAt: 'desc' },
      select: { purchaseNumber: true },
    });
    let seq = 1;
    if (lastPurchase) {
      const match = lastPurchase.purchaseNumber.match(/\d+$/);
      if (match) seq = parseInt(match[0], 10) + 1;
    }
    const purchaseNumber = `COM-${seq.toString().padStart(5, '0')}`;

    const resolvedInvoiceNumber = String(invoiceNumber || '').trim() || `S/F-${purchaseNumber}`;
    const resolvedSupplierName = String(supplierName || '').trim() || 'Compra Menor en Efectivo';
    const rawRuc = String(supplierRuc || '').trim();
    const resolvedSupplierRuc = rawRuc || 'SIN-RUC';

    // Transacción atómica en Neon
    const result = await prisma.$transaction(
      async (tx) => {
        const mainWarehouse = await tx.warehouse.findFirst({ where: { isMain: true } });
        const warehouseId = mainWarehouse ? mainWarehouse.id : (await tx.warehouse.findFirst())?.id;

        if (!warehouseId) {
          throw new Error('No se encontró un depósito activo para ingresar mercadería.');
        }

        // Upsert o vincular proveedor en el maestro (sin sobreescribir el genérico SIN-RUC)
        const supplierRecord = await tx.supplier.upsert({
          where: { ruc: resolvedSupplierRuc },
          update: resolvedSupplierRuc === 'SIN-RUC' ? {} : { name: resolvedSupplierName },
          create: {
            ruc: resolvedSupplierRuc,
            name: resolvedSupplierRuc === 'SIN-RUC' ? 'Compras Menores / Sin RUC' : resolvedSupplierName,
          },
        });

        // 1. Normalizar condición al enum PaymentCondition ('CONTADO' | 'CREDITO' | 'A_CUENTA')
        const dbPaymentCondition: 'CONTADO' | 'CREDITO' | 'A_CUENTA' =
          rawCondition === 'CONTADO'
            ? 'CONTADO'
            : rawCondition === 'A_CUENTA'
            ? 'A_CUENTA'
            : 'CREDITO';
        const creditDaysMatch = rawCondition.match(/^CREDITO_(\d+)$/);
        const creditLabel = creditDaysMatch
          ? `Crédito ${creditDaysMatch[1]} días`
          : dbPaymentCondition === 'CREDITO'
          ? 'Crédito'
          : null;

        const isCashPurchase = dbPaymentCondition === 'CONTADO';
        let cashNote = isCashPurchase
          ? `${actorTag} [FUERA_DE_CAJA] Pagado fuera de caja (${actorName})`
          : `${actorTag} [CREDITO_PROVEEDOR]${creditLabel ? ` [PLAZO:${creditLabel}]` : ''} Compra a crédito (${actorName})`;

        if (isCashPurchase && deductFromCashShift && grandTotal > 0) {
          const mov = await recordCashOutflowOnOpenShift(tx, {
            type: 'EXPENSE_OPERATION',
            category: 'COMPRA_PROVEEDOR',
            amount: grandTotal,
            description: `Compra ${purchaseNumber} (${resolvedSupplierName}) - Comp. ${resolvedInvoiceNumber} [Por: ${actorName}]`,
            beneficiary: resolvedSupplierName,
            receiptNo: resolvedInvoiceNumber,
            expectedUserId: userId,
            enforceShiftOwner: true,
          });
          if (mov) {
            cashNote = `[CASH_MOV:${mov.id}] ${actorTag} Descontado de Caja (${actorName})`;
          }
        }

        const minorTag = isMinorPurchase ? '[SIN_FACTURA]' : null;
        const finalNotes =
          [notes ? notes.trim() : null, minorTag, cashNote].filter(Boolean).join(' — ') || null;

        // 2. Crear comprobante de compra
        const purchase = await tx.purchase.create({
          data: {
            purchaseNumber,
            invoiceNumber: resolvedInvoiceNumber,
            supplierId: supplierRecord.id,
            supplierRuc: resolvedSupplierRuc,
            supplierName: resolvedSupplierName,
            paymentCondition: dbPaymentCondition,
            subtotal: grandTotal - vatAmount,
            vatAmount,
            grandTotal,
            notes: finalNotes,
            userId,
            status: 'COMPLETED',
            items: {
              create: validatedItems.map((i) => ({
                productId: i.productId,
                quantity: i.quantity,
                unitCost: i.unitCost,
                subtotal: i.subtotal,
                vatRate: i.vatRate as any,
              })),
            },
          },
          include: {
            items: true,
          },
        });

        // 3. Incrementar stock en almacén, actualizar costo (PPP) y registrar Kardex
        const productIds = validatedItems.map((i) => i.productId);
        const [stockItems, currentProducts] = await Promise.all([
          tx.stockItem.findMany({
            where: {
              warehouseId,
              productId: { in: productIds },
            },
          }),
          tx.product.findMany({
            where: { id: { in: productIds } },
            select: { id: true, costPrice: true, name: true },
          }),
        ]);

        const stockMap = new Map(stockItems.map((si) => [si.productId, si]));
        const productMap = new Map(currentProducts.map((p) => [p.id, p]));

        for (const item of validatedItems) {
          const stockItem = stockMap.get(item.productId);
          const prevStock = Number(stockItem?.currentStock || 0);
          const newStock = prevStock + item.quantity;

          if (stockItem) {
            await tx.stockItem.update({
              where: { id: stockItem.id },
              data: { currentStock: newStock },
            });
          } else {
            await tx.stockItem.create({
              data: {
                productId: item.productId,
                warehouseId,
                currentStock: newStock,
                reservedStock: 0,
              },
            });
          }

          const currentProduct = productMap.get(item.productId);
          const prevCost = Number(currentProduct?.costPrice || 0);
          let weightedCost = item.unitCost;

          if (prevStock > 0 && prevCost > 0) {
            const totalPrevValue = prevStock * prevCost;
            const totalNewValue = item.quantity * item.unitCost;
            const totalUnits = prevStock + item.quantity;
            weightedCost = Math.round((totalPrevValue + totalNewValue) / totalUnits);
          }

          await tx.product.update({
            where: { id: item.productId },
            data: { costPrice: weightedCost },
          });

          await tx.stockMovement.create({
            data: {
              movementType: 'IN_PURCHASE',
              productId: item.productId,
              warehouseId,
              quantity: item.quantity,
              unitCost: item.unitCost,
              totalCost: item.subtotal,
              previousStock: prevStock,
              newStock,
              referenceType: isMinorPurchase ? 'COMPRA_CAJA_MENOR' : 'FACTURA_COMPRA',
              referenceId: purchase.invoiceNumber,
              notes: `Entrada compra a ${purchase.supplierName} (${purchase.purchaseNumber}) - Costo lote: Gs. ${item.unitCost.toLocaleString('es-PY')} | Nuevo PPP: Gs. ${weightedCost.toLocaleString('es-PY')}`,
              userId,
            },
          });
        }

        return purchase;
      },
      {
        maxWait: 10000,
        timeout: 30000,
      }
    );

    return NextResponse.json(createSuccessResponse(result), { status: 201 });
  } catch (error: any) {
    if (error instanceof AppError) {
      return NextResponse.json(
        createErrorResponse(error.message, error.code || 'PURCHASE_PROCESS_ERROR'),
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      createErrorResponse(error.message, 'PURCHASE_PROCESS_ERROR'),
      { status: 500 }
    );
  }
}
