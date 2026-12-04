import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/auth/session';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';

export const dynamic = 'force-dynamic';

// Solo Dirección (SUPER_ADMIN / ADMIN) puede consultar o liquidar aguinaldos
const HR_AGUINALDO_ALLOWED_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
]);

function isLeapYear(y: number): boolean {
  return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;
}

export async function GET(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || !HR_AGUINALDO_ALLOWED_ROLES.has(sessionUser.role)) {
      return NextResponse.json(
        createErrorResponse('No autorizado para consultar liquidación de aguinaldos.', 'FORBIDDEN'),
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const currentYear = new Date().getFullYear();
    const year = Number(searchParams.get('year')) || currentYear;

    if (year < 2020 || year > currentYear + 1) {
      return NextResponse.json(
        createErrorResponse('Año de liquidación inválido.', 'INVALID_YEAR'),
        { status: 400 }
      );
    }

    const yearStart = new Date(Date.UTC(year, 0, 1, 0, 0, 0, 0));
    const yearEnd = new Date(Date.UTC(year, 11, 31, 23, 59, 59, 999));
    const totalDaysInYear = isLeapYear(year) ? 366 : 365;

    const employees = await prisma.employee.findMany({
      where: { status: 'ACTIVE' },
      include: {
        salaryStructure: true,
        leaveRequests: {
          where: {
            status: 'APPROVED',
            leaveType: 'UNPAID_PERMISSION',
            startDate: { lte: yearEnd },
            endDate: { gte: yearStart },
          },
        },
        aguinaldoPayments: {
          where: { year },
          include: {
            paidBy: { select: { id: true, name: true } },
          },
        },
      },
      orderBy: [{ jobTitle: 'asc' }, { lastName: 'asc' }, { firstName: 'asc' }],
    });

    const rows = employees.map((emp) => {
      const weeklySalary = Number(emp.salaryStructure?.weeklySalary || 0);
      const baseSalary = Number(emp.salaryStructure?.baseSalary || 0);
      const dailyRate =
        weeklySalary > 0
          ? Math.round(weeklySalary / 6)
          : Math.round(baseSalary / 30);
      const fullYearSalary =
        weeklySalary > 0 ? Math.round(weeklySalary * 52) : Math.round(baseSalary * 12);

      const hire = new Date(emp.hireDate);
      const effectiveStart = hire > yearStart ? hire : yearStart;
      const effectiveEnd =
        emp.terminationDate && new Date(emp.terminationDate) < yearEnd
          ? new Date(emp.terminationDate)
          : yearEnd;

      const msPerDay = 24 * 60 * 60 * 1000;
      const startDayUtc = Date.UTC(
        effectiveStart.getUTCFullYear(),
        effectiveStart.getUTCMonth(),
        effectiveStart.getUTCDate()
      );
      const endDayUtc = Date.UTC(
        effectiveEnd.getUTCFullYear(),
        effectiveEnd.getUTCMonth(),
        effectiveEnd.getUTCDate()
      );

      const daysWorkedInYear =
        endDayUtc >= startDayUtc
          ? Math.min(totalDaysInYear, Math.floor((endDayUtc - startDayUtc) / msPerDay) + 1)
          : 0;

      const workedRatio =
        daysWorkedInYear >= totalDaysInYear ? 1 : daysWorkedInYear / totalDaysInYear;
      const annualEarnedSuggested = Math.round(fullYearSalary * workedRatio);

      const absenceDaysSuggested = emp.leaveRequests.reduce(
        (sum, lr) => sum + Number(lr.totalDays || 0),
        0
      );
      const absenceDeductionSuggested = absenceDaysSuggested * dailyRate;
      const netEarnedSuggested = Math.max(0, annualEarnedSuggested - absenceDeductionSuggested);
      const aguinaldoSuggested = Math.round(netEarnedSuggested / 12);

      const paidRecord = emp.aguinaldoPayments[0] || null;

      return {
        employeeId: emp.id,
        code: emp.code,
        firstName: emp.firstName,
        lastName: emp.lastName,
        documentNumber: emp.documentNumber,
        jobTitle: emp.jobTitle,
        department: emp.department,
        hireDate: emp.hireDate,
        weeklySalary,
        baseSalary,
        dailyRate,
        periodStart: new Date(startDayUtc).toISOString().slice(0, 10),
        periodEnd: new Date(endDayUtc >= startDayUtc ? endDayUtc : startDayUtc)
          .toISOString()
          .slice(0, 10),
        daysWorkedInYear,
        annualEarnedSuggested,
        absenceDaysSuggested,
        absenceDeductionSuggested,
        netEarnedSuggested,
        aguinaldoSuggested,
        payment: paidRecord
          ? {
              id: paidRecord.id,
              receiptNumber: paidRecord.receiptNumber,
              year: paidRecord.year,
              periodStart: paidRecord.periodStart,
              periodEnd: paidRecord.periodEnd,
              annualEarned: Number(paidRecord.annualEarned),
              absenceDays: paidRecord.absenceDays,
              absenceDeduction: Number(paidRecord.absenceDeduction),
              netEarned: Number(paidRecord.netEarned),
              amount: Number(paidRecord.amount),
              paymentMethod: paidRecord.paymentMethod,
              paymentReference: paidRecord.paymentReference,
              notes: paidRecord.notes,
              paidAt: paidRecord.paidAt,
              paidBy: paidRecord.paidBy,
            }
          : null,
      };
    });

    const summary = {
      year,
      totalEmployees: rows.length,
      paidCount: rows.filter((r) => Boolean(r.payment)).length,
      pendingCount: rows.filter((r) => !r.payment).length,
      totalEstimated: rows.reduce(
        (sum, r) => sum + (r.payment ? r.payment.amount : r.aguinaldoSuggested),
        0
      ),
      totalPaid: rows.reduce((sum, r) => sum + (r.payment ? r.payment.amount : 0), 0),
    };

    return NextResponse.json(createSuccessResponse({ year, summary, employees: rows }));
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message || 'Error al cargar liquidación de aguinaldos.', 'AGUINALDO_FETCH_ERROR'),
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || !HR_AGUINALDO_ALLOWED_ROLES.has(sessionUser.role)) {
      return NextResponse.json(
        createErrorResponse('No autorizado para registrar pagos de aguinaldo.', 'FORBIDDEN'),
        { status: 403 }
      );
    }

    const body = await req.json();
    const {
      employeeId,
      year,
      periodStart,
      periodEnd,
      annualEarned,
      absenceDays = 0,
      absenceDeduction = 0,
      amount,
      paymentMethod = 'EFECTIVO',
      paymentReference,
      notes,
    } = body;

    const numYear = Number(year);
    const numAnnualEarned = Math.max(0, Number(annualEarned || 0));
    const numAbsenceDays = Math.max(0, Math.round(Number(absenceDays || 0)));
    const numAbsenceDeduction = Math.max(0, Number(absenceDeduction || 0));
    const numNetEarned = Math.max(0, numAnnualEarned - numAbsenceDeduction);
    const numAmount = Math.round(Number(amount || 0));

    if (!employeeId || !numYear || numAmount <= 0) {
      return NextResponse.json(
        createErrorResponse('Colaborador, año y monto válido de aguinaldo son obligatorios.', 'VALIDATION_ERROR'),
        { status: 422 }
      );
    }

    if (paymentMethod !== 'EFECTIVO' && paymentMethod !== 'TRANSFERENCIA_BANCARIA') {
      return NextResponse.json(
        createErrorResponse(
          'El medio de pago desde Administración debe ser Efectivo o Transferencia Bancaria.',
          'INVALID_PAYMENT_METHOD'
        ),
        { status: 422 }
      );
    }

    const employee = await prisma.employee.findUnique({
      where: { id: String(employeeId) },
      select: { id: true, firstName: true, lastName: true, code: true, documentNumber: true, jobTitle: true },
    });

    if (!employee) {
      return NextResponse.json(createErrorResponse('Funcionario no encontrado.', 'NOT_FOUND'), { status: 404 });
    }

    const existing = await prisma.aguinaldoPayment.findUnique({
      where: { employeeId_year: { employeeId: employee.id, year: numYear } },
    });

    if (existing) {
      return NextResponse.json(
        createErrorResponse(
          `El aguinaldo ${numYear} de ${employee.firstName} ${employee.lastName} ya fue pagado (${existing.receiptNumber}).`,
          'ALREADY_PAID'
        ),
        { status: 409 }
      );
    }

    const receiptPrefix = `AGU-${numYear}-`;
    const created = await prisma.$transaction(async (tx) => {
      const last = await tx.aguinaldoPayment.findFirst({
        where: { receiptNumber: { startsWith: receiptPrefix } },
        orderBy: { receiptNumber: 'desc' },
        select: { receiptNumber: true },
      });
      const lastSeq = last ? parseInt(last.receiptNumber.split('-').pop() || '0', 10) || 0 : 0;
      const receiptNumber = `${receiptPrefix}${String(lastSeq + 1).padStart(4, '0')}`;

      const startDt = periodStart ? new Date(`${periodStart}T00:00:00Z`) : new Date(Date.UTC(numYear, 0, 1));
      const endDt = periodEnd ? new Date(`${periodEnd}T23:59:59Z`) : new Date(Date.UTC(numYear, 11, 31));

      return tx.aguinaldoPayment.create({
        data: {
          receiptNumber,
          employeeId: employee.id,
          year: numYear,
          periodStart: startDt,
          periodEnd: endDt,
          annualEarned: numAnnualEarned,
          absenceDays: numAbsenceDays,
          absenceDeduction: numAbsenceDeduction,
          netEarned: numNetEarned,
          amount: numAmount,
          paymentMethod,
          paymentReference: paymentReference ? String(paymentReference).trim() || null : null,
          notes: notes ? String(notes).trim() || null : null,
          paidById: sessionUser.id,
        },
        include: {
          paidBy: { select: { id: true, name: true } },
          employee: {
            select: {
              id: true,
              code: true,
              firstName: true,
              lastName: true,
              documentNumber: true,
              jobTitle: true,
            },
          },
        },
      });
    });

    return NextResponse.json(createSuccessResponse(created), { status: 201 });
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message || 'No se pudo registrar el pago de aguinaldo.', 'AGUINALDO_CREATE_ERROR'),
      { status: 500 }
    );
  }
}
