import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { resolveCustomerRuc, syncCustomerMaster } from '@/modules/billing/utils/customer-identity';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const query = searchParams.get('query')?.trim() || '';

    const where: any = query
      ? {
          isActive: true,
          OR: [
            { name: { contains: query, mode: 'insensitive' } },
            { ruc: { contains: query, mode: 'insensitive' } },
          ],
        }
      : { isActive: true };

    const customers = await prisma.customer.findMany({
      where,
      orderBy: query ? [{ name: 'asc' }] : [{ updatedAt: 'desc' }, { name: 'asc' }],
      take: 100,
    });

    return NextResponse.json(createSuccessResponse(customers));
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'CUSTOMERS_FETCH_ERROR'),
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { ruc, name, address, googleMapsUrl, phone, email } = body;

    if (!name || !String(name).trim()) {
      return NextResponse.json(
        createErrorResponse('El Nombre o Razón Social del cliente es obligatorio', 'VALIDATION_ERROR'),
        { status: 422 }
      );
    }

    const cleanName = String(name).trim();
    const resolvedRuc = await resolveCustomerRuc(prisma, {
      customerRuc: ruc,
      customerName: cleanName,
    });

    if (resolvedRuc === '44444401-7') {
      return NextResponse.json(
        createErrorResponse(
          'Consumidor Final no se registra como cliente individual en la agenda.',
          'VALIDATION_ERROR'
        ),
        { status: 422 }
      );
    }

    const customer = await syncCustomerMaster(prisma, {
      ruc: resolvedRuc,
      name: cleanName,
      address,
      googleMapsUrl,
      phone,
      email,
    });

    return NextResponse.json(createSuccessResponse(customer));
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'CUSTOMER_CREATE_ERROR'),
      { status: 500 }
    );
  }
}

