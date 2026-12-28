import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { AppError } from '@/shared/errors/app-error';
import { z } from 'zod';

export const dynamic = 'force-dynamic';

const CreateEmployeeSchema = z.object({
  firstName: z.string().min(2),
  lastName: z.string().min(2),
  documentNumber: z.string().min(5),
  jobTitle: z.string().min(2),
  department: z.string().default('Operaciones'),
  phone: z.string().optional().nullable(),
  weeklySalary: z.number().positive('El salario semanal debe ser mayor a 0'),
  birthDate: z.string().optional().nullable(),
  hireDate: z.string().optional().nullable(),
  biometricId: z.string().optional().nullable(),
});

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search');

    const where: any = {};
    if (search) {
      where.OR = [
        { firstName: { contains: search, mode: 'insensitive' } },
        { lastName: { contains: search, mode: 'insensitive' } },
        { documentNumber: { contains: search, mode: 'insensitive' } },
        { code: { contains: search, mode: 'insensitive' } },
      ];
    }

    const employees = await prisma.employee.findMany({
      where,
      include: {
        salaryStructure: true,
        advancePayments: {
          where: { status: { in: ['REQUESTED', 'APPROVED'] } },
        },
      },
      orderBy: { code: 'asc' },
    });

    return NextResponse.json(createSuccessResponse(employees));
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'EMPLOYEES_FETCH_ERROR'),
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const data = CreateEmployeeSchema.parse(body);

    const cleanDoc = data.documentNumber.replace(/\./g, '').trim();
    const customBiometricId = data.biometricId?.trim() || null;

    let employee = null;
    let lastError: any = null;

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        employee = await prisma.$transaction(async (tx) => {
          const existing = await tx.employee.findMany({
            select: { code: true, biometricId: true },
          });

          let maxEmpNum = 0;
          let maxBioNum = 0;
          for (const row of existing) {
            const empMatch = /^EMP-(\d+)$/i.exec(row.code || '');
            if (empMatch) {
              const n = parseInt(empMatch[1], 10);
              if (n > maxEmpNum) maxEmpNum = n;
            }
            const bioMatch = /^BIO-4M-(\d+)$/i.exec(row.biometricId || '');
            if (bioMatch) {
              const n = parseInt(bioMatch[1], 10);
              if (n > maxBioNum) maxBioNum = n;
            }
          }

          const nextEmpSeq = maxEmpNum + 1;
          const nextBioSeq = Math.max(maxBioNum, maxEmpNum) + 1;
          const code = `EMP-${nextEmpSeq.toString().padStart(3, '0')}`;
          const biometricId = customBiometricId || `BIO-4M-${nextBioSeq.toString().padStart(3, '0')}`;

          return tx.employee.create({
            data: {
              code,
              firstName: data.firstName.trim(),
              lastName: data.lastName.trim(),
              documentNumber: cleanDoc,
              jobTitle: data.jobTitle.trim(),
              department: data.department.trim(),
              phone: data.phone?.trim() || null,
              birthDate: data.birthDate ? new Date(data.birthDate) : new Date('1990-01-01'),
              hireDate: data.hireDate ? new Date(data.hireDate) : new Date(),
              biometricId,
              salaryStructure: {
                create: {
                  weeklySalary: data.weeklySalary,
                  baseSalary: data.weeklySalary * 4.3333,
                  currency: 'PYG',
                  ipsDeductionPercent: 9.0,
                  paymentFrequency: 'WEEKLY',
                },
              },
            },
            include: { salaryStructure: true },
          });
        });
        break;
      } catch (err: any) {
        lastError = err;
        const target = Array.isArray(err?.meta?.target) ? err.meta.target.join(',') : String(err?.meta?.target || '');
        const isCodeCollision = err?.code === 'P2002' && (target.includes('code') || target.includes('biometricId'));
        if (isCodeCollision && attempt < 2) {
          continue;
        }
        throw err;
      }
    }

    if (!employee) {
      throw lastError || new AppError('No se pudo generar un legajo único para el funcionario.', 409, 'EMPLOYEE_CODE_CONFLICT');
    }

    return NextResponse.json(createSuccessResponse(employee), { status: 201 });
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        createErrorResponse('Datos de empleado inválidos', 'VALIDATION_ERROR', error.errors),
        { status: 422 }
      );
    }
    if (error?.code === 'P2002') {
      const target = Array.isArray(error?.meta?.target) ? error.meta.target.join(',') : String(error?.meta?.target || '');
      let msg = 'Ya existe un funcionario con esos datos únicos. Verifique e intente nuevamente.';
      if (target.includes('documentNumber')) {
        msg = 'Ya existe un funcionario registrado con esa Cédula de Identidad.';
      } else if (target.includes('code')) {
        msg = 'No se pudo asignar un legajo único automáticamente por un conflicto concurrente. Intente guardar nuevamente.';
      } else if (target.includes('biometricId')) {
        msg = 'Ya existe un funcionario registrado con ese código biométrico.';
      }
      return NextResponse.json(createErrorResponse(msg, 'DUPLICATE_EMPLOYEE'), { status: 409 });
    }
    const statusCode = error instanceof AppError ? error.statusCode : 500;
    return NextResponse.json(
      createErrorResponse(error.message, error.code || 'EMPLOYEE_CREATE_ERROR'),
      { status: statusCode }
    );
  }
}

