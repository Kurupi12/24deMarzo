import { NextRequest, NextResponse } from 'next/server';
import { BillingService } from '@/modules/billing/services/billing.service';
import { CreateSaleSchema } from '@/modules/billing/validators/sale.schema';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { AppError } from '@/shared/errors/app-error';
import { prisma } from '@/lib/prisma';
import { requireOpenCashShift } from '@/modules/billing/utils/cash-movement-sync';

export const dynamic = 'force-dynamic';

const billingService = new BillingService();

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const search = searchParams.get('search') || undefined;
    const status = searchParams.get('status') || undefined;
    const page = Number(searchParams.get('page')) || 1;
    const limit = Number(searchParams.get('limit')) || 20;

    const result = await billingService.listSales({ search, status, page, limit });

    // Calcular por FIFO qué pedidos A_CUENTA / CREDITO ya fueron pagados en Libreta y con qué método real
    let enrichedItems: any[] = result.items;
    const creditSalesInPage = result.items.filter(
      (s: any) =>
        (s.paymentCondition === 'A_CUENTA' || s.paymentCondition === 'CREDITO') &&
        s.status !== 'QUOTATION' &&
        s.status !== 'CANCELLED'
    );

    if (creditSalesInPage.length > 0) {
      const rucs = Array.from(
        new Set(creditSalesInPage.map((s: any) => s.customerRuc).filter(Boolean))
      ) as string[];

      const [allCreditOrders, allPayments] = await Promise.all([
        prisma.sale.findMany({
          where: {
            customerRuc: { in: rucs },
            paymentCondition: { in: ['A_CUENTA', 'CREDITO'] },
            status: { notIn: ['QUOTATION', 'CANCELLED'] },
          },
          orderBy: { createdAt: 'asc' },
          select: {
            id: true,
            customerRuc: true,
            grandTotal: true,
          },
        }),
        prisma.customerPayment.findMany({
          where: {
            customerRuc: { in: rucs },
            status: { not: 'CANCELLED' },
          },
          orderBy: { createdAt: 'asc' },
          select: {
            customerRuc: true,
            amount: true,
            paymentMethod: true,
            paymentReference: true,
            receiptNumber: true,
          },
        }),
      ]);

      const ordersByRuc = new Map<string, typeof allCreditOrders>();
      for (const ord of allCreditOrders) {
        const key = ord.customerRuc;
        const list = ordersByRuc.get(key) || [];
        list.push(ord);
        ordersByRuc.set(key, list);
      }

      const paymentsByRuc = new Map<string, typeof allPayments>();
      for (const pay of allPayments) {
        const key = pay.customerRuc;
        const list = paymentsByRuc.get(key) || [];
        list.push(pay);
        paymentsByRuc.set(key, list);
      }

      const settlementMetaBySaleId = new Map<
        string,
        {
          accountPaymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID';
          settledPaymentMethods: string[];
          settledPaymentReference: string | null;
          settledReceiptNumbers: string[];
        }
      >();

      for (const ruc of rucs) {
        const custOrders = ordersByRuc.get(ruc) || [];
        const custPayments = (paymentsByRuc.get(ruc) || []).map((p) => ({
          ...p,
          remaining: Number(p.amount || 0),
        }));

        let payIdx = 0;
        for (const ord of custOrders) {
          const ordTotal = Number(ord.grandTotal || 0);
          let covered = 0;
          const methods = new Set<string>();
          const refs = new Set<string>();
          const receipts = new Set<string>();

          while (covered < ordTotal && payIdx < custPayments.length) {
            const curPay = custPayments[payIdx];
            if (curPay.remaining <= 0) {
              payIdx += 1;
              continue;
            }
            const needed = ordTotal - covered;
            const take = Math.min(needed, curPay.remaining);
            covered += take;
            curPay.remaining -= take;

            if (curPay.paymentMethod) methods.add(curPay.paymentMethod);
            if (curPay.paymentReference?.trim()) refs.add(curPay.paymentReference.trim());
            if (curPay.receiptNumber) receipts.add(curPay.receiptNumber);

            if (curPay.remaining <= 0) {
              payIdx += 1;
            }
          }

          const accountPaymentStatus: 'PAID' | 'PARTIAL' | 'UNPAID' =
            covered >= ordTotal && ordTotal > 0 ? 'PAID' : covered > 0 ? 'PARTIAL' : 'UNPAID';

          settlementMetaBySaleId.set(ord.id, {
            accountPaymentStatus,
            settledPaymentMethods: Array.from(methods),
            settledPaymentReference: Array.from(refs).join(', ') || null,
            settledReceiptNumbers: Array.from(receipts),
          });
        }
      }

      enrichedItems = result.items.map((s: any) => {
        const meta = settlementMetaBySaleId.get(s.id);
        return meta ? { ...s, ...meta } : s;
      });
    }

    return NextResponse.json(
      createSuccessResponse(enrichedItems, {
        page: result.page,
        limit: result.limit,
        total: result.total,
        timestamp: new Date().toISOString(),
      })
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'BILLING_FETCH_ERROR'),
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const validatedDto = CreateSaleSchema.parse(body);

    // Obtener o asegurar un usuario de auditoría válido en Neon Postgres
    let user = await prisma.user.findFirst({ select: { id: true, name: true } });
    if (!user) {
      user = await prisma.user.create({
        data: {
          email: 'admin@deposito4demarzo.com.py',
          name: 'Administrador 4 de Marzo',
          passwordHash: 'dummy',
          role: 'SUPER_ADMIN',
        },
      });
    }

    const requestedUserId = req.headers.get('x-user-id');
    let userId = user.id;
    if (requestedUserId) {
      const exists = await prisma.user.findUnique({ where: { id: requestedUserId }, select: { id: true } });
      if (exists) userId = exists.id;
    }

    // Exigir caja abierta para ventas, facturas, reservas o entregas a cuenta.
    // Los Presupuestos NO tocan stock ni caja, por lo que sí pueden emitirse con caja cerrada.
    let cashShiftId: string | null = null;
    if (!validatedDto.isQuotation) {
      const openShift = await requireOpenCashShift(prisma);
      cashShiftId = validatedDto.cashShiftId || openShift.id;
    }

    const sale = await billingService.processSale({
      ...validatedDto,
      cashShiftId,
      userId,
    });

    return NextResponse.json(createSuccessResponse(sale), { status: 201 });
  } catch (error: any) {
    if (error.name === 'ZodError') {
      return NextResponse.json(
        createErrorResponse('Error de validación en la venta', 'VALIDATION_ERROR', error.errors),
        { status: 422 }
      );
    }
    const statusCode = error instanceof AppError ? error.statusCode : 500;
    return NextResponse.json(
      createErrorResponse(error.message, error.code || 'SALE_PROCESS_ERROR'),
      { status: statusCode }
    );
  }
}

