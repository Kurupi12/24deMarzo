import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { verifyAndConsumeSupervisorOtp } from '@/lib/auth/otp-verifier';
import { getSessionUser } from '@/lib/auth/session';
import { AppError } from '@/shared/errors/app-error';
import {
  getSaleCashAmount,
  getSaleTransferAmount,
  getSaleCardAmount,
  hasMissingTransferReference,
} from '@/shared/utils/payment-breakdown';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const sessionUser = await getSessionUser();

    let register = await prisma.cashRegister.findFirst({
      where: { code: 'CAJA-01' },
    });

    if (!register) {
      register = await prisma.cashRegister.create({
        data: { code: 'CAJA-01', name: 'Caja Mostrador Central' },
      });
    }

    // 1. Buscar turno actualmente abierto
    const currentShift = await prisma.cashShift.findFirst({
      where: { cashRegisterId: register.id, isOpen: true },
      include: {
        sales: {
          where: {
            status: { notIn: ['QUOTATION', 'CANCELLED'] },
          },
          orderBy: { createdAt: 'desc' },
          select: {
            id: true,
            saleNumber: true,
            customerName: true,
            customerRuc: true,
            paymentMethod: true,
            paymentCondition: true,
            paymentReference: true,
            paymentBreakdown: true,
            grandTotal: true,
            isScheduled: true,
            downPayment: true,
            balanceDue: true,
            deliveryStatus: true,
            createdAt: true,
            status: true,
            invoice: {
              select: { invoiceNumber: true },
            },
          },
        },
        movements: {
          orderBy: { createdAt: 'desc' },
        },
        customerPayments: {
          orderBy: { createdAt: 'desc' },
        },
      },
      orderBy: { openedAt: 'desc' },
    });

    const currentShiftOwner = currentShift
      ? await prisma.user.findUnique({
          where: { id: currentShift.openedByUserId },
          select: { id: true, name: true, role: true },
        })
      : null;

    const isCurrentShiftOwnedBySession = Boolean(
      sessionUser && currentShift && currentShift.openedByUserId === sessionUser.id
    );

    // 2. Buscar último turno cerrado para la comprobación inicial a ciegas (Blind Count)
    const lastClosedShift = await prisma.cashShift.findFirst({
      where: { cashRegisterId: register.id, isOpen: false },
      orderBy: { closedAt: 'desc' },
      select: {
        id: true,
        openedAt: true,
        closedAt: true,
        closingBalance: true,
        expectedBalance: true,
        difference: true,
        closingNotes: true,
        totalSafeDeposits: true,
      },
    });

    // 3. Historial de turnos recientes
    const historyRaw = await prisma.cashShift.findMany({
      where: { cashRegisterId: register.id },
      take: 15,
      orderBy: { openedAt: 'desc' },
      include: {
        movements: true,
        customerPayments: {
          select: { amount: true, paymentMethod: true },
        },
        _count: { select: { sales: true } },
      },
    });

    const history = historyRaw.map((h) => {
      const cashPayments = (h.customerPayments || [])
        .filter((cp) => cp.paymentMethod === 'EFECTIVO')
        .reduce((sum, cp) => sum + Number(cp.amount), 0);
      return {
        ...h,
        totalCustomerPaymentsCash: cashPayments,
        totalCashCollected: Number(h.totalCashSales || 0) + cashPayments,
      };
    });

    // 4. Calcular métricas en vivo si hay turno abierto
    let metrics = null;
    if (currentShift) {
      // Solo ventas CONTADO en efectivo (o tramo efectivo de pago mixto) ingresan dinero a caja
      const cashSalesList = currentShift.sales.filter(
        (s) =>
          s.paymentCondition === 'CONTADO' &&
          s.status === 'COMPLETED' &&
          getSaleCashAmount(s) > 0
      );
      const cashSales = cashSalesList.reduce((sum, s) => sum + getSaleCashAmount(s), 0);
      const cashSalesCount = cashSalesList.length;

      // Cobros de cuentas corrientes o pagos a cuenta de clientes cobrados en efectivo (excluye anulados)
      const customerPaymentsCashList = (currentShift.customerPayments || []).filter(
        (cp) => cp.status !== 'CANCELLED' && cp.paymentMethod === 'EFECTIVO'
      );
      const customerPaymentsCash = customerPaymentsCashList.reduce((sum, cp) => sum + Number(cp.amount), 0);
      const customerPaymentsCashCount = customerPaymentsCashList.length;
      const totalCashCollected = cashSales + customerPaymentsCash;

      const incomes = currentShift.movements
        .filter((m) => m.type === 'INCOME_CHANGE')
        .reduce((sum, m) => sum + Number(m.amount), 0);

      const expenses = currentShift.movements
        .filter((m) => m.type === 'EXPENSE_OPERATION' || m.type === 'EXPENSE_ADVANCE')
        .reduce((sum, m) => sum + Number(m.amount), 0);

      const safeDeposits = currentShift.movements
        .filter((m) => m.type === 'SAFE_DEPOSIT')
        .reduce((sum, m) => sum + Number(m.amount), 0);

      const opening = Number(currentShift.openingBalance);
      const expectedCashInDrawer = opening + cashSales + customerPaymentsCash + incomes - expenses - safeDeposits;

      // Ventas del turno por Transferencia Bancaria y Tarjetas (informativo, no entra al cajón físico)
      const transferSalesList = currentShift.sales.filter(
        (s) => s.paymentCondition !== 'A_CUENTA' && getSaleTransferAmount(s) > 0
      );
      const transferSalesTotal = transferSalesList.reduce(
        (sum, s) => sum + getSaleTransferAmount(s),
        0
      );

      const cardSalesList = currentShift.sales.filter(
        (s) => s.paymentCondition !== 'A_CUENTA' && getSaleCardAmount(s) > 0
      );
      const cardSalesTotal = cardSalesList.reduce((sum, s) => sum + getSaleCardAmount(s), 0);

      const creditSalesList = currentShift.sales.filter(
        (s) => s.paymentCondition === 'A_CUENTA' || s.paymentCondition === 'CREDITO'
      );
      const creditSalesTotal = creditSalesList.reduce((sum, s) => sum + Number(s.grandTotal), 0);

      // Emparejar ventas en libreta de ESTE turno contra TODOS los cobros activos reales por RUC
      // (descontando primero pedidos históricos previos), para que "Libreta Pendiente" concilie
      // exactamente con Cuentas Corrientes incluso cuando existen saldos a favor previos.
      const creditRucs = Array.from(
        new Set(creditSalesList.map((cs) => (cs.customerRuc || '').trim()).filter(Boolean))
      );

      const accountPoolByRuc = new Map<string, number>();
      if (creditRucs.length > 0) {
        const [allCreditSalesForRucs, allActivePaymentsForRucs] = await Promise.all([
          prisma.sale.findMany({
            where: {
              customerRuc: { in: creditRucs },
              paymentCondition: { in: ['A_CUENTA', 'CREDITO'] },
              status: { notIn: ['QUOTATION', 'CANCELLED'] },
            },
            select: { id: true, customerRuc: true, grandTotal: true },
          }),
          prisma.customerPayment.findMany({
            where: {
              customerRuc: { in: creditRucs },
              status: { not: 'CANCELLED' },
            },
            select: { customerRuc: true, amount: true },
          }),
        ]);

        const shiftSaleIdSet = new Set(creditSalesList.map((cs) => cs.id));
        const paidByRuc = new Map<string, number>();
        for (const p of allActivePaymentsForRucs) {
          const k = (p.customerRuc || '').trim().toUpperCase();
          paidByRuc.set(k, (paidByRuc.get(k) || 0) + Number(p.amount || 0));
        }

        const otherOrdersTotalByRuc = new Map<string, number>();
        for (const os of allCreditSalesForRucs) {
          if (shiftSaleIdSet.has(os.id)) continue;
          const k = (os.customerRuc || '').trim().toUpperCase();
          otherOrdersTotalByRuc.set(k, (otherOrdersTotalByRuc.get(k) || 0) + Number(os.grandTotal || 0));
        }

        for (const ruc of creditRucs) {
          const k = ruc.toUpperCase();
          const totalPaidForRuc = paidByRuc.get(k) || 0;
          const otherOrdersTotal = otherOrdersTotalByRuc.get(k) || 0;
          accountPoolByRuc.set(k, Math.max(0, totalPaidForRuc - otherOrdersTotal));
        }
      }

      const creditSalesAsc = [...creditSalesList].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      let creditSalesPendingTotal = 0;
      let creditSalesPendingCount = 0;
      const settledCreditSaleIds: string[] = [];

      for (const cs of creditSalesAsc) {
        const key = (cs.customerRuc || '').trim().toUpperCase();
        const saleAmt = Number(cs.grandTotal || 0);
        const availablePaid = key ? accountPoolByRuc.get(key) || 0 : 0;

        if (availablePaid > 0 && saleAmt > 0) {
          const applied = Math.min(saleAmt, availablePaid);
          accountPoolByRuc.set(key, availablePaid - applied);
          const remainingForSale = Math.max(0, saleAmt - applied);
          if (remainingForSale <= 0) {
            settledCreditSaleIds.push(cs.id);
          } else {
            creditSalesPendingTotal += remainingForSale;
            creditSalesPendingCount += 1;
          }
        } else {
          creditSalesPendingTotal += saleAmt;
          creditSalesPendingCount += 1;
        }
      }

      const customerPaymentsTransferTotal = (currentShift.customerPayments || [])
        .filter((cp) => cp.status !== 'CANCELLED' && cp.paymentMethod === 'TRANSFERENCIA_BANCARIA')
        .reduce((sum, cp) => sum + Number(cp.amount), 0);

      metrics = {
        openingBalance: opening,
        cashSales,
        cashSalesCount,
        customerPaymentsCash,
        customerPaymentsCashCount,
        totalCashCollected,
        transferSalesTotal,
        transferSalesCount: transferSalesList.length,
        cardSalesTotal,
        cardSalesCount: cardSalesList.length,
        customerPaymentsTransferTotal,
        creditSalesTotal,
        creditSalesCount: creditSalesList.length,
        creditSalesPendingTotal,
        creditSalesPendingCount,
        settledCreditSaleIds,
        incomes,
        expenses,
        safeDeposits,
        expectedCashInDrawer,
        totalSafeAndDrawer: expectedCashInDrawer + safeDeposits,
      };
    }

    // 4.1 Transferencias SIPAP sin N° de comprobante (incluye días anteriores y ventas mixtas con transferencia)
    const pendingTransfersRaw = await prisma.sale.findMany({
      where: {
        paymentMethod: { in: ['TRANSFERENCIA_BANCARIA', 'MIXTO'] },
        paymentCondition: { not: 'A_CUENTA' },
        status: { notIn: ['QUOTATION', 'CANCELLED'] },
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        saleNumber: true,
        customerName: true,
        customerRuc: true,
        grandTotal: true,
        paymentCondition: true,
        paymentMethod: true,
        paymentReference: true,
        paymentBreakdown: true,
        deliveryStatus: true,
        cashShiftId: true,
        createdAt: true,
      },
      take: 150,
    });

    const pendingTransfers = pendingTransfersRaw
      .filter((t) => hasMissingTransferReference(t))
      .map((t) => ({
        ...t,
        grandTotal: getSaleTransferAmount(t),
      }));
    const pendingTransfersTotal = pendingTransfers.reduce((sum, t) => sum + t.grandTotal, 0);

    return NextResponse.json(
      createSuccessResponse({
        register,
        currentShift,
        currentShiftOwner: currentShiftOwner || (currentShift ? { id: currentShift.openedByUserId, name: 'Operador de Caja', role: null } : null),
        isCurrentShiftOwnedBySession,
        lastClosedShift,
        metrics,
        history,
        pendingTransfers,
        pendingTransfersTotal,
      })
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'CASH_SHIFT_ERROR'),
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { action, openingBalance, closingBalance, shiftId, notes, openingNotes, breakdown, code, reason } = body;

    const sessionUser = await getSessionUser();
    const admin = await prisma.user.findFirst({ select: { id: true, name: true } });
    const userId = sessionUser?.id || req.headers.get('x-user-id') || admin?.id || 'cajera-central';

    let register = await prisma.cashRegister.findFirst({ where: { code: 'CAJA-01' } });
    if (!register) {
      register = await prisma.cashRegister.create({
        data: { code: 'CAJA-01', name: 'Caja Mostrador Central' },
      });
    }

    // ACCIÓN 1: APERTURA DE CAJA CON COMPROBACIÓN A CIEGAS
    if (action === 'OPEN') {
      // Regla: No permitir más de un turno abierto a la vez
      const existingOpen = await prisma.cashShift.findFirst({
        where: { cashRegisterId: register.id, isOpen: true },
      });

      if (existingOpen) {
        return NextResponse.json(
          createErrorResponse('Ya existe un turno de caja abierto actualmente en esta terminal. Debe cerrar el turno previo antes de abrir uno nuevo.', 'SHIFT_ALREADY_OPEN'),
          { status: 400 }
        );
      }

      // Regla: Buscar el saldo con el que cerró el turno anterior
      const lastClosed = await prisma.cashShift.findFirst({
        where: { cashRegisterId: register.id, isOpen: false },
        orderBy: { closedAt: 'desc' },
      });

      const actualOpening = Number(openingBalance) || 0;
      const expectedOpening = lastClosed ? Number(lastClosed.closingBalance) : actualOpening;
      const openingDifference = actualOpening - expectedOpening;
      const cleanOpeningNotes = openingNotes ? String(openingNotes).trim() : '';

      if (openingDifference !== 0 && !cleanOpeningNotes) {
        return NextResponse.json(
          createErrorResponse(
            'Debe especificar el motivo de la diferencia inicial (sobrante o faltante) para registrar la apertura en auditoría.',
            'OPENING_NOTES_REQUIRED'
          ),
          { status: 422 }
        );
      }

      const newShift = await prisma.cashShift.create({
        data: {
          cashRegisterId: register.id,
          openedByUserId: userId,
          openingBalance: actualOpening,
          expectedOpeningBalance: expectedOpening,
          openingDifference,
          openingNotes: cleanOpeningNotes || null,
          cashCountBreakdown: breakdown || null,
          isOpen: true,
        },
      });

      return NextResponse.json(createSuccessResponse(newShift), { status: 201 });
    }

    // ACCIÓN 2: CIERRE INMUTABLE DE CAJA Y ARQUEO FINAL
    if (action === 'CLOSE' && shiftId) {
      const shift = await prisma.cashShift.findUnique({
        where: { id: shiftId },
        include: {
          sales: true,
          movements: true,
          customerPayments: true,
        },
      });

      if (!shift) {
        return NextResponse.json(createErrorResponse('Turno de caja no encontrado', 'NOT_FOUND'), { status: 404 });
      }

      if (!shift.isOpen) {
        return NextResponse.json(
          createErrorResponse('Este turno de caja ya fue cerrado previamente. Las cajas cerradas son inmutables.', 'SHIFT_ALREADY_CLOSED'),
          { status: 403 }
        );
      }

      // 1. Ventas CONTADO cobradas en efectivo de mostrador (incluye tramo en efectivo de pagos mixtos)
      const cashSalesTotal = shift.sales
        .filter((s) => s.paymentCondition === 'CONTADO' && s.status === 'COMPLETED')
        .reduce((sum, s) => sum + getSaleCashAmount(s), 0);

      // 1.1 Cobros de cuentas corrientes o pagos a cuenta cobrados en efectivo
      const customerPaymentsCashTotal = (shift.customerPayments || [])
        .filter((p) => p.paymentMethod === 'EFECTIVO')
        .reduce((sum, p) => sum + Number(p.amount), 0);

      // 2. Ingresos de sencillo
      const incomesTotal = shift.movements
        .filter((m) => m.type === 'INCOME_CHANGE')
        .reduce((sum, m) => sum + Number(m.amount), 0);

      // 3. Egresos operativos y adelantos
      const expensesTotal = shift.movements
        .filter((m) => m.type === 'EXPENSE_OPERATION' || m.type === 'EXPENSE_ADVANCE')
        .reduce((sum, m) => sum + Number(m.amount), 0);

      // 4. Extracciones de billetes grandes a sobres / caja fuerte
      const safeDepositsTotal = shift.movements
        .filter((m) => m.type === 'SAFE_DEPOSIT')
        .reduce((sum, m) => sum + Number(m.amount), 0);

      // 5. Saldo esperado en el cajón del mostrador
      const expectedInDrawer = Number(shift.openingBalance) + cashSalesTotal + customerPaymentsCashTotal + incomesTotal - expensesTotal - safeDepositsTotal;
      const actualDeclared = Number(closingBalance) || 0;
      const difference = actualDeclared - expectedInDrawer;

      // 6. Registrar en el acta de cierre las transferencias del turno que quedaron sin comprobante
      const unconfirmedTransfers = shift.sales.filter((s) => hasMissingTransferReference(s));
      const pendingAuditNote =
        unconfirmedTransfers.length > 0
          ? `[Transferencias sin comprobante al cierre (${unconfirmedTransfers.length}): ${unconfirmedTransfers
              .map((s) => `${s.saleNumber} ${s.customerName} (${getSaleTransferAmount(s).toLocaleString('es-PY')} Gs)`)
              .join(' | ')}]`
          : '';
      const combinedNotes = [shift.closingNotes?.trim(), notes?.trim(), pendingAuditNote].filter(Boolean).join(' — ') || null;

      const closedShift = await prisma.cashShift.update({
        where: { id: shiftId },
        data: {
          closedByUserId: userId,
          closedAt: new Date(),
          closingBalance: actualDeclared,
          expectedBalance: expectedInDrawer,
          difference,
          totalCashSales: cashSalesTotal,
          totalIncomes: incomesTotal,
          totalExpenses: expensesTotal,
          totalSafeDeposits: safeDepositsTotal,
          closingNotes: combinedNotes,
          cashCountBreakdown: breakdown || null,
          isOpen: false, // Turno cerrado e inmutable
        },
      });

      return NextResponse.json(
        createSuccessResponse({
          ...closedShift,
          totalCustomerPaymentsCash: customerPaymentsCashTotal,
          totalCashCollected: cashSalesTotal + customerPaymentsCashTotal,
        })
      );
    }

    // ACCIÓN 3: REAPERTURA / CORRECCIÓN AUDITADA DE ÚLTIMO CIERRE CON OTP DE ÚNICO USO (OSVALDO)
    if (action === 'REOPEN' && shiftId) {
      const cleanReason = String(reason || '').trim();
      if (!cleanReason) {
        return NextResponse.json(
          createErrorResponse('Debe indicar el motivo de la corrección o reapertura de caja.', 'VALIDATION_ERROR'),
          { status: 422 }
        );
      }

      const existingOpen = await prisma.cashShift.findFirst({
        where: { cashRegisterId: register.id, isOpen: true },
        select: { id: true },
      });
      if (existingOpen) {
        return NextResponse.json(
          createErrorResponse('Ya existe un turno de caja abierto actualmente. No se puede reabrir un cierre anterior mientras otro turno está abierto.', 'SHIFT_ALREADY_OPEN'),
          { status: 400 }
        );
      }

      const latestClosed = await prisma.cashShift.findFirst({
        where: { cashRegisterId: register.id, isOpen: false },
        orderBy: { closedAt: 'desc' },
        select: { id: true },
      });
      if (!latestClosed || latestClosed.id !== shiftId) {
        return NextResponse.json(
          createErrorResponse('Solo se puede corregir o reabrir el último cierre de caja registrado.', 'INVALID_REOPEN_TARGET'),
          { status: 400 }
        );
      }

      const targetShift = await prisma.cashShift.findUnique({
        where: { id: shiftId },
      });
      if (!targetShift || targetShift.isOpen) {
        return NextResponse.json(
          createErrorResponse('El cierre indicado no existe o ya se encuentra abierto.', 'NOT_FOUND'),
          { status: 404 }
        );
      }

      const auth = await verifyAndConsumeSupervisorOtp({
        code,
        usedById: sessionUser?.id || null,
        usageNote: `Reapertura de cierre accidental de caja (${cleanReason})`,
      });

      const prevTime = new Date(targetShift.closedAt || targetShift.updatedAt).toLocaleString('es-PY', {
        dateStyle: 'short',
        timeStyle: 'short',
      });
      const reopenAuditNote = `[Reapertura autorizada por ${auth.authorizedBy} (${
        auth.type === 'OTP_TOKEN' ? `OTP ${auth.cleanCode}` : 'PIN Directo'
      }) | Cierre accidental previo (${prevTime}): Declarado ${Number(
        targetShift.closingBalance || 0
      ).toLocaleString('es-PY')} Gs. | Motivo: ${cleanReason}]`;

      const nextNotes = [targetShift.closingNotes?.trim(), reopenAuditNote].filter(Boolean).join(' — ');

      const reopenedShift = await prisma.cashShift.update({
        where: { id: shiftId },
        data: {
          isOpen: true,
          closedAt: null,
          closingNotes: nextNotes,
        },
      });

      return NextResponse.json(createSuccessResponse(reopenedShift));
    }

    return NextResponse.json(createErrorResponse('Acción inválida', 'BAD_REQUEST'), { status: 400 });
  } catch (error: any) {
    if (error instanceof AppError) {
      return NextResponse.json(
        createErrorResponse(error.message, error.code || 'SHIFT_PROCESS_ERROR'),
        { status: error.statusCode }
      );
    }
    return NextResponse.json(
      createErrorResponse(error.message, 'SHIFT_PROCESS_ERROR'),
      { status: 500 }
    );
  }
}
