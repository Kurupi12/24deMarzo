import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/auth/session';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { AppError } from '@/shared/errors/app-error';
import { recordCashOutflowOnOpenShift } from '@/modules/billing/utils/cash-movement-sync';

export const dynamic = 'force-dynamic';

const HR_ALLOWED_ROLES = new Set([
  'SUPER_ADMIN',
  'ADMIN',
  'GENERAL_MANAGER',
  'OPERATIONAL_ADMIN',
  'HR_MANAGER',
]);

function normalizePeriod(startParam: string, endParam: string) {
  const startStr = startParam.trim().slice(0, 10);
  const endStr = endParam.trim().slice(0, 10);
  return {
    startStr,
    endStr,
    periodKey: `${startStr}_${endStr}`,
  };
}

function formatPyDate(iso: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

export async function POST(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    if (!sessionUser || !HR_ALLOWED_ROLES.has(sessionUser.role)) {
      return NextResponse.json(
        createErrorResponse('No tenés permisos para registrar egresos salariales en Caja.', 'FORBIDDEN'),
        { status: 403 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const employeeId = typeof body.employeeId === 'string' ? body.employeeId.trim() : '';
    const startDate = typeof body.startDate === 'string' ? body.startDate.trim() : '';
    const endDate = typeof body.endDate === 'string' ? body.endDate.trim() : '';
    const numAmount = Math.round(Number(body.amount || 0));

    if (!employeeId || !startDate || !endDate || numAmount <= 0) {
      return NextResponse.json(
        createErrorResponse('Faltan datos válidos (colaborador, período y monto mayor a 0).', 'VALIDATION_ERROR'),
        { status: 422 }
      );
    }

    const employee = await prisma.employee.findUnique({
      where: { id: employeeId },
      select: { id: true, code: true, firstName: true, lastName: true },
    });

    if (!employee) {
      return NextResponse.json(
        createErrorResponse('Colaborador no encontrado.', 'NOT_FOUND'),
        { status: 404 }
      );
    }

    const { startStr, endStr, periodKey } = normalizePeriod(startDate, endDate);
    const receiptNo = `SAL-${periodKey}:${employee.code}`;
    const fullName = `${employee.firstName} ${employee.lastName}`.trim();

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.cashMovement.findFirst({
        where: {
          category: 'SALARIO_SEMANAL',
          receiptNo,
        },
        include: {
          shift: { select: { isOpen: true } },
        },
      });

      if (existing) {
        return { movement: existing, alreadyExists: true };
      }

      const created = await recordCashOutflowOnOpenShift(tx, {
        type: 'EXPENSE_OPERATION',
        category: 'SALARIO_SEMANAL',
        amount: numAmount,
        description: `Salario semanal (${formatPyDate(startStr)} al ${formatPyDate(endStr)}): ${fullName} [Por: ${sessionUser.name}]`,
        beneficiary: fullName,
        receiptNo,
        expectedUserId: sessionUser.id,
        enforceShiftOwner: false,
      });

      return {
        movement: created ? { ...created, shift: { isOpen: true } } : null,
        alreadyExists: false,
      };
    });

    if (!result.movement) {
      return NextResponse.json(
        createErrorResponse('No se pudo generar el movimiento en Caja.', 'CASH_PAYOUT_ERROR'),
        { status: 500 }
      );
    }

    return NextResponse.json(
      createSuccessResponse({
        movementId: result.movement.id,
        amount: Number(result.movement.amount),
        receiptNo: result.movement.receiptNo,
        createdAt: result.movement.createdAt,
        shiftIsOpen: result.movement.shift?.isOpen ?? true,
        alreadyExists: result.alreadyExists,
      }),
      { status: result.alreadyExists ? 200 : 201 }
    );
  } catch (error: any) {
    const status = error instanceof AppError ? error.statusCode : 500;
    return NextResponse.json(
      createErrorResponse(
        error.message || 'No se pudo registrar el egreso de salario en Caja.',
        error.code || 'CASH_PAYOUT_ERROR'
      ),
      { status }
    );
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const sessionUser = await getSessionUser();
    const isAdmin = sessionUser?.role === 'SUPER_ADMIN' || sessionUser?.role === 'ADMIN';
    if (!sessionUser || !isAdmin) {
      return NextResponse.json(
        createErrorResponse('Solo Dirección puede anular un egreso salarial descontado de Caja.', 'FORBIDDEN'),
        { status: 403 }
      );
    }

    const { searchParams } = new URL(req.url);
    const movementId = searchParams.get('movementId');
    if (!movementId) {
      return NextResponse.json(
        createErrorResponse('Falta el ID del movimiento a revertir.', 'VALIDATION_ERROR'),
        { status: 400 }
      );
    }

    const existing = await prisma.cashMovement.findUnique({
      where: { id: movementId },
      include: { shift: { select: { isOpen: true } } },
    });

    if (!existing || existing.category !== 'SALARIO_SEMANAL') {
      return NextResponse.json(
        createErrorResponse('Egreso salarial no encontrado en Caja.', 'NOT_FOUND'),
        { status: 404 }
      );
    }

    if (!existing.shift?.isOpen) {
      return NextResponse.json(
        createErrorResponse(
          'No se puede revertir porque el turno de caja donde se registró ya fue cerrado.',
          'SHIFT_CLOSED'
        ),
        { status: 400 }
      );
    }

    await prisma.cashMovement.delete({ where: { id: movementId } });

    return NextResponse.json(createSuccessResponse({ deleted: true, movementId }));
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message || 'No se pudo anular el egreso salarial.', 'CASH_PAYOUT_DELETE_ERROR'),
      { status: 500 }
    );
  }
}
