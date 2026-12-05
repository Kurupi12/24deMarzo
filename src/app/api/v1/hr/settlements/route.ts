import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/auth/session';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';

export const dynamic = 'force-dynamic';

const HR_CLOSE_ALLOWED_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'GENERAL_MANAGER',
  'OPERATIONAL_ADMIN',
  'HR_MANAGER',
]);

function isAdminRole(role?: string | null): boolean {
  return role === 'SUPER_ADMIN' || role === 'ADMIN';
}

function resolvePeriodRange(startDateParam: string | null, endDateParam: string | null) {
  const now = new Date();
  const currentDay = now.getDay();
  const diffToMonday = currentDay === 0 ? -6 : 1 - currentDay;

  const defaultMonday = new Date(now);
  defaultMonday.setDate(now.getDate() + diffToMonday);
  defaultMonday.setHours(0, 0, 0, 0);

  const defaultSaturday = new Date(defaultMonday);
  defaultSaturday.setDate(defaultMonday.getDate() + 5);
  defaultSaturday.setHours(23, 59, 59, 999);

  const startDate = startDateParam ? new Date(`${startDateParam}T00:00:00Z`) : defaultMonday;
  const endDate = endDateParam ? new Date(`${endDateParam}T23:59:59.999Z`) : defaultSaturday;
  const startStr = startDate.toISOString().slice(0, 10);
  const endStr = endDate.toISOString().slice(0, 10);
  const periodKey = `${startStr}_${endStr}`;

  return { startDate, endDate, startStr, endStr, periodKey };
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const { startDate, endDate, startStr, endStr, periodKey } = resolvePeriodRange(
      searchParams.get('startDate'),
      searchParams.get('endDate')
    );

    const periodClose = await prisma.weeklySettlementClose.findUnique({
      where: { periodKey },
      include: {
        closedBy: {
          select: { id: true, name: true },
        },
      },
    });

    const isClosed = Boolean(periodClose);

    const [employees, salaryCashMoves] = await Promise.all([
      prisma.employee.findMany({
        where: { status: 'ACTIVE' },
        include: {
          salaryStructure: true,
          advancePayments: {
            where: {
              requestDate: {
                gte: startDate,
                lte: endDate,
              },
              status: 'APPROVED',
            },
            orderBy: { requestDate: 'asc' },
          },
          loans: isClosed
            ? {
                include: {
                  installments: {
                    where: {
                      settlementPeriod: periodKey,
                    },
                    orderBy: { installmentNumber: 'asc' },
                  },
                },
              }
            : {
                where: { status: 'ACTIVE' },
                include: {
                  installments: {
                    where: {
                      isDeducted: false,
                      isSkipped: false,
                    },
                    orderBy: { installmentNumber: 'asc' },
                  },
                },
              },
        },
        orderBy: [{ jobTitle: 'asc' }, { lastName: 'asc' }],
      }),
      prisma.cashMovement.findMany({
        where: {
          category: 'SALARIO_SEMANAL',
          receiptNo: { startsWith: `SAL-${periodKey}:` },
        },
        include: {
          shift: { select: { isOpen: true } },
        },
      }),
    ]);

    const cashMoveByEmpCode = new Map<string, (typeof salaryCashMoves)[number]>();
    for (const mov of salaryCashMoves) {
      const prefix = `SAL-${periodKey}:`;
      if (mov.receiptNo && mov.receiptNo.startsWith(prefix)) {
        const empCode = mov.receiptNo.slice(prefix.length);
        cashMoveByEmpCode.set(empCode, mov);
      }
    }

    const endDateExtended = new Date(endDate.getTime() + 2 * 24 * 60 * 60 * 1000);

    const settlements = employees.map((emp) => {
      const weeklySalary = Number(emp.salaryStructure?.weeklySalary || 0);

      // 1. Vales / Adelantos de la semana
      const advances = emp.advancePayments.map((adv) => ({
        id: adv.id,
        amount: Number(adv.amount),
        requestDate: adv.requestDate,
        reason: adv.reason || 'Vale / Anticipo semanal',
        notes: adv.notes || null,
      }));
      const totalAdvances = advances.reduce((sum, a) => sum + a.amount, 0);

      // 2. Cuotas de préstamos del período (si está cerrado, las efectivamente descontadas en este periodKey)
      const loanDeductions = emp.loans.flatMap((loan) => {
        const dueInstallment = isClosed
          ? loan.installments[0]
          : loan.installments.find((inst) => new Date(inst.scheduledDate) <= endDate);
        if (!dueInstallment) return [];

        const instAmount = Number(dueInstallment.amount);
        const remBalance = isClosed
          ? Number(loan.remainingBalance)
          : Math.max(0, Number(loan.remainingBalance) - instAmount);

        return [
          {
            loanId: loan.id,
            installmentId: dueInstallment.id,
            loanNumber: loan.loanNumber,
            installmentNumber: dueInstallment.installmentNumber,
            totalInstallments: loan.totalInstallments,
            amount: instAmount,
            originalBalance: Number(loan.remainingBalance),
            remainingBalance: remBalance,
            scheduledDate: dueInstallment.scheduledDate,
            isDeducted: dueInstallment.isDeducted,
          },
        ];
      });
      const totalLoans = loanDeductions.reduce((sum, l) => sum + l.amount, 0);

      // 3. Préstamos de financiación de sobregiros creados en este periodo
      const overdraftLoans = emp.loans.filter((loan) => {
        const isNonCash = !loan.disbursedFromCash;
        const hasReason = loan.reason?.toLowerCase().includes('sobregiro');
        const isRecent = new Date(loan.issueDate) >= startDate && new Date(loan.issueDate) <= endDateExtended;
        return (isNonCash || hasReason) && isRecent;
      });

      const financedOverdraftAmount = overdraftLoans.reduce((sum, l) => sum + Number(l.totalAmount), 0);
      const financedLoans = overdraftLoans.map((l) => ({
        loanId: l.id,
        loanNumber: l.loanNumber,
        amount: Number(l.totalAmount),
        totalInstallments: l.totalInstallments,
        installmentAmount: Number(l.installmentAmount),
        firstDeductionDate: l.firstDeductionDate,
      }));

      const rawTotalDeductions = totalAdvances + totalLoans;
      const rawOverdraft = Math.max(0, rawTotalDeductions - weeklySalary);
      const pendingOverdraftAmount = Math.max(0, rawOverdraft - financedOverdraftAmount);
      const isOverdrawn = pendingOverdraftAmount > 0;
      const hasFinancedOverdraft = financedOverdraftAmount > 0;

      const effectiveAdvances = Math.max(0, totalAdvances - financedOverdraftAmount);
      const totalDeductions = effectiveAdvances + totalLoans;
      const netPayable = Math.max(0, weeklySalary - totalDeductions);

      const cashMov = cashMoveByEmpCode.get(emp.code);

      return {
        id: emp.id,
        code: emp.code,
        firstName: emp.firstName,
        lastName: emp.lastName,
        documentNumber: emp.documentNumber,
        jobTitle: emp.jobTitle,
        phone: emp.phone,
        weeklySalary,
        advances,
        totalAdvances,
        loanDeductions,
        totalLoans,
        totalDeductions,
        rawTotalDeductions,
        netPayable,
        isOverdrawn,
        overdraftAmount: pendingOverdraftAmount,
        hasFinancedOverdraft,
        financedOverdraftAmount,
        financedLoans,
        cashPayout: cashMov
          ? {
              movementId: cashMov.id,
              amount: Number(cashMov.amount),
              receiptNo: cashMov.receiptNo,
              createdAt: cashMov.createdAt,
              shiftIsOpen: cashMov.shift?.isOpen ?? false,
            }
          : null,
      };
    });

    const totalWeeklySalary = settlements.reduce((sum, s) => sum + s.weeklySalary, 0);
    const totalAdvances = settlements.reduce((sum, s) => sum + s.totalAdvances, 0);
    const totalLoans = settlements.reduce((sum, s) => sum + s.totalLoans, 0);
    const totalNetPayable = settlements.reduce((sum, s) => sum + s.netPayable, 0);

    return NextResponse.json(
      createSuccessResponse({
        period: {
          startDate: startStr,
          endDate: endStr,
          periodKey,
        },
        closedPeriod: periodClose
          ? {
              id: periodClose.id,
              periodKey: periodClose.periodKey,
              closedAt: periodClose.closedAt,
              closedByName: periodClose.closedBy?.name || 'Dirección',
              closedInstallments: periodClose.closedInstallments,
              notes: periodClose.notes,
            }
          : null,
        summary: {
          totalEmployees: settlements.length,
          totalWeeklySalary,
          totalAdvances,
          totalLoans,
          totalDeductions: totalAdvances + totalLoans,
          totalNetPayable,
        },
        settlements,
      })
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'SETTLEMENTS_FETCH_ERROR'),
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || !HR_CLOSE_ALLOWED_ROLES.has(sessionUser.role)) {
      return NextResponse.json(
        createErrorResponse('No tenés permisos para cerrar liquidaciones semanales.', 'FORBIDDEN'),
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const startParam = typeof body.startDate === 'string' ? body.startDate.trim() : null;
    const endParam = typeof body.endDate === 'string' ? body.endDate.trim() : null;
    const notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : null;

    if (!startParam || !endParam) {
      return NextResponse.json(
        createErrorResponse('Debe especificar fecha desde y hasta para cerrar el período.', 'VALIDATION_ERROR'),
        { status: 400 }
      );
    }

    const { startDate, endDate, endStr, periodKey } = resolvePeriodRange(startParam, endParam);
    if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime()) || startDate > endDate) {
      return NextResponse.json(
        createErrorResponse('El rango de fechas del período semanal no es válido.', 'VALIDATION_ERROR'),
        { status: 400 }
      );
    }

    const result = await prisma.$transaction(
      async (tx) => {
        const existingClose = await tx.weeklySettlementClose.findUnique({
          where: { periodKey },
        });
        if (existingClose) {
          throw new Error('ALREADY_CLOSED');
        }

        const employees = await tx.employee.findMany({
          where: { status: 'ACTIVE' },
          include: {
            salaryStructure: true,
            advancePayments: {
              where: {
                requestDate: { gte: startDate, lte: endDate },
                status: 'APPROVED',
              },
            },
            loans: {
              where: { status: 'ACTIVE' },
              include: {
                installments: {
                  where: {
                    isDeducted: false,
                    isSkipped: false,
                  },
                  orderBy: { installmentNumber: 'asc' },
                },
              },
            },
          },
        });

        const endDateExtended = new Date(endDate.getTime() + 2 * 24 * 60 * 60 * 1000);
        let totalWeeklySalary = 0;
        let totalAdvances = 0;
        let totalLoans = 0;
        let totalNetPayable = 0;

        const installmentsToDeduct: Array<{
          installmentId: string;
          loanId: string;
          amount: number;
        }> = [];

        for (const emp of employees) {
          const weeklySalary = Number(emp.salaryStructure?.weeklySalary || 0);
          const empAdvances = emp.advancePayments.reduce((sum, a) => sum + Number(a.amount), 0);

          let empLoans = 0;
          for (const loan of emp.loans) {
            const dueInst = loan.installments.find((inst) => new Date(inst.scheduledDate) <= endDate);
            if (!dueInst) continue;

            const instAmount = Number(dueInst.amount);
            empLoans += instAmount;
            installmentsToDeduct.push({
              installmentId: dueInst.id,
              loanId: loan.id,
              amount: instAmount,
            });
          }

          const overdraftLoans = emp.loans.filter((loan) => {
            const isNonCash = !loan.disbursedFromCash;
            const hasReason = loan.reason?.toLowerCase().includes('sobregiro');
            const isRecent = new Date(loan.issueDate) >= startDate && new Date(loan.issueDate) <= endDateExtended;
            return (isNonCash || hasReason) && isRecent;
          });
          const financedOverdraftAmount = overdraftLoans.reduce((sum, l) => sum + Number(l.totalAmount), 0);
          const effectiveAdvances = Math.max(0, empAdvances - financedOverdraftAmount);
          const netPayable = Math.max(0, weeklySalary - (effectiveAdvances + empLoans));

          totalWeeklySalary += weeklySalary;
          totalAdvances += empAdvances;
          totalLoans += empLoans;
          totalNetPayable += netPayable;
        }

        const now = new Date();
        // 1. Marcar como COBRADA cada cuota vencida en esta semana y asignar settlementPeriod
        for (const item of installmentsToDeduct) {
          await tx.loanInstallment.update({
            where: { id: item.installmentId },
            data: {
              isDeducted: true,
              deductedDate: now,
              settlementPeriod: periodKey,
              notes: `Descontada en cierre semanal (${endStr})`,
            },
          });
        }

        // 2. Actualizar saldos y contador de cuotas pagadas por préstamo afectado
        const loanDeductionMap = new Map<string, number>();
        for (const item of installmentsToDeduct) {
          loanDeductionMap.set(item.loanId, (loanDeductionMap.get(item.loanId) || 0) + item.amount);
        }

        for (const [loanId, deductedSum] of Array.from(loanDeductionMap.entries())) {
          const loan = await tx.employeeLoan.findUnique({
            where: { id: loanId },
            select: {
              id: true,
              totalPaid: true,
              remainingBalance: true,
              totalInstallments: true,
              status: true,
            },
          });
          if (!loan) continue;

          const newPaid = Number(loan.totalPaid) + deductedSum;
          const newBalance = Math.max(0, Number(loan.remainingBalance) - deductedSum);
          const paidCount = await tx.loanInstallment.count({
            where: { loanId, isDeducted: true },
          });

          await tx.employeeLoan.update({
            where: { id: loanId },
            data: {
              totalPaid: newPaid,
              remainingBalance: newBalance,
              paidInstallments: paidCount,
              status: newBalance <= 0 || paidCount >= loan.totalInstallments ? 'PAID' : loan.status,
            },
          });
        }

        const closeRecord = await tx.weeklySettlementClose.create({
          data: {
            periodKey,
            startDate,
            endDate,
            totalEmployees: employees.length,
            totalWeeklySalary,
            totalAdvances,
            totalLoans,
            totalNetPayable,
            closedInstallments: installmentsToDeduct.length,
            closedById: sessionUser.id,
            notes,
          },
          include: {
            closedBy: {
              select: { id: true, name: true },
            },
          },
        });

        return closeRecord;
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return NextResponse.json(
      createSuccessResponse({
        id: result.id,
        periodKey: result.periodKey,
        closedAt: result.closedAt,
        closedByName: result.closedBy?.name || sessionUser.name,
        closedInstallments: result.closedInstallments,
      }),
      { status: 201 }
    );
  } catch (error: any) {
    if (error?.message === 'ALREADY_CLOSED') {
      return NextResponse.json(
        createErrorResponse('Esta semana ya fue confirmada y cerrada anteriormente.', 'ALREADY_CLOSED'),
        { status: 409 }
      );
    }
    return NextResponse.json(
      createErrorResponse(error.message || 'Error al cerrar la liquidación semanal', 'SETTLEMENT_CLOSE_ERROR'),
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || !isAdminRole(sessionUser.role)) {
      return NextResponse.json(
        createErrorResponse('Solo la Dirección puede reabrir una semana ya cerrada.', 'FORBIDDEN'),
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const periodKey = searchParams.get('periodKey')?.trim();
    if (!periodKey) {
      return NextResponse.json(
        createErrorResponse('Debe indicar el periodKey a reabrir.', 'VALIDATION_ERROR'),
        { status: 400 }
      );
    }

    await prisma.$transaction(
      async (tx) => {
        const closeRecord = await tx.weeklySettlementClose.findUnique({
          where: { periodKey },
        });
        if (!closeRecord) {
          throw new Error('NOT_FOUND');
        }

        const closedInsts = await tx.loanInstallment.findMany({
          where: { settlementPeriod: periodKey },
          select: { id: true, loanId: true, amount: true },
        });

        if (closedInsts.length > 0) {
          await tx.loanInstallment.updateMany({
            where: { settlementPeriod: periodKey },
            data: {
              isDeducted: false,
              deductedDate: null,
              settlementPeriod: null,
              notes: null,
            },
          });

          const loanRevertMap = new Map<string, number>();
          for (const item of closedInsts) {
            loanRevertMap.set(item.loanId, (loanRevertMap.get(item.loanId) || 0) + Number(item.amount));
          }

          for (const [loanId, revertedSum] of Array.from(loanRevertMap.entries())) {
            const loan = await tx.employeeLoan.findUnique({
              where: { id: loanId },
              select: {
                id: true,
                totalAmount: true,
                totalPaid: true,
                remainingBalance: true,
                status: true,
              },
            });
            if (!loan) continue;

            const newPaid = Math.max(0, Number(loan.totalPaid) - revertedSum);
            const newBalance = Math.min(Number(loan.totalAmount), Number(loan.remainingBalance) + revertedSum);
            const paidCount = await tx.loanInstallment.count({
              where: { loanId, isDeducted: true },
            });

            await tx.employeeLoan.update({
              where: { id: loanId },
              data: {
                totalPaid: newPaid,
                remainingBalance: newBalance,
                paidInstallments: paidCount,
                status: loan.status === 'PAID' && newBalance > 0 ? 'ACTIVE' : loan.status,
              },
            });
          }
        }

        await tx.weeklySettlementClose.delete({
          where: { periodKey },
        });
      },
      { maxWait: 10000, timeout: 30000 }
    );

    return NextResponse.json(createSuccessResponse({ periodKey, reopened: true }));
  } catch (error: any) {
    if (error?.message === 'NOT_FOUND') {
      return NextResponse.json(
        createErrorResponse('Cierre semanal no encontrado.', 'NOT_FOUND'),
        { status: 404 }
      );
    }
    return NextResponse.json(
      createErrorResponse(error.message || 'Error al reabrir la semana', 'SETTLEMENT_REOPEN_ERROR'),
      { status: 500 }
    );
  }
}
