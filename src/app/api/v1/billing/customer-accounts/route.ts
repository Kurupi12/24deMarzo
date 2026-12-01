import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const ruc = searchParams.get('ruc');

    if (ruc) {
      // Detalle y estado de cuenta de un cliente específico
      const customer = await prisma.customer.findUnique({
        where: { ruc },
      });

      const orders = await prisma.sale.findMany({
        where: {
          customerRuc: ruc,
          paymentCondition: { in: ['A_CUENTA', 'CREDITO'] },
          status: { notIn: ['QUOTATION', 'CANCELLED'] },
        },
        include: {
          items: { include: { product: true } },
          invoice: true,
          project: true,
          driver: true,
        },
        orderBy: { createdAt: 'desc' },
      });

      const payments = await prisma.customerPayment.findMany({
        where: { customerRuc: ruc },
        orderBy: { createdAt: 'desc' },
      });

      const totalDelivered = orders.reduce((sum, o) => sum + Number(o.grandTotal), 0);
      const totalPaid = payments.reduce((sum, p) => sum + Number(p.amount), 0);
      const currentBalance = totalDelivered - totalPaid;

      // Asignación cronológica FIFO: los pagos cubren primero los pedidos más antiguos.
      // Así las órdenes ya 100% saldadas pasan a historial aunque el cliente saque nuevos pedidos luego.
      let remainingPool = totalPaid;
      const ordersChrono = [...orders].sort(
        (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
      );
      const pendingOrdersAsc: any[] = [];
      const settledOrdersAsc: any[] = [];

      for (const ord of ordersChrono) {
        const orderTotal = Number(ord.grandTotal || 0);
        const coveredAmount = Math.min(orderTotal, Math.max(0, remainingPool));
        remainingPool = Math.max(0, remainingPool - coveredAmount);
        const remainingAmount = Math.max(0, orderTotal - coveredAmount);

        const enriched = {
          ...ord,
          coveredAmount,
          remainingAmount,
          isSettled: remainingAmount <= 0,
        };

        if (remainingAmount <= 0) {
          settledOrdersAsc.push(enriched);
        } else {
          pendingOrdersAsc.push(enriched);
        }
      }

      const pendingOrders = [...pendingOrdersAsc].reverse();
      const settledOrders = [...settledOrdersAsc].reverse();

      return NextResponse.json(
        createSuccessResponse({
          customer: customer || { name: orders[0]?.customerName || 'Cliente', ruc },
          totalDelivered,
          totalPaid,
          currentBalance,
          orders,
          pendingOrders,
          settledOrders,
          payments,
        })
      );
    }

    // Listado general de cuentas corrientes con pedidos o pagos (excluyendo presupuestos y anuladas)
    const orders = await prisma.sale.findMany({
      where: {
        paymentCondition: { in: ['A_CUENTA', 'CREDITO'] },
        status: { notIn: ['QUOTATION', 'CANCELLED'] },
      },
      select: {
        customerRuc: true,
        customerName: true,
        customerAddress: true,
        grandTotal: true,
        createdAt: true,
      },
    });

    const payments = await prisma.customerPayment.findMany({
      select: {
        customerRuc: true,
        customerName: true,
        amount: true,
        createdAt: true,
      },
    });

    // Agrupar por RUC de cliente
    const accountsMap = new Map<
      string,
      {
        customerRuc: string;
        customerName: string;
        customerAddress: string | null;
        totalDelivered: number;
        totalPaid: number;
        currentBalance: number;
        ordersCount: number;
        paymentsCount: number;
        lastActivity: Date;
      }
    >();

    for (const o of orders) {
      const r = o.customerRuc;
      const existing = accountsMap.get(r) || {
        customerRuc: r,
        customerName: o.customerName,
        customerAddress: o.customerAddress,
        totalDelivered: 0,
        totalPaid: 0,
        currentBalance: 0,
        ordersCount: 0,
        paymentsCount: 0,
        lastActivity: o.createdAt,
      };

      existing.totalDelivered += Number(o.grandTotal);
      existing.ordersCount += 1;
      if (new Date(o.createdAt) > new Date(existing.lastActivity)) {
        existing.lastActivity = o.createdAt;
      }
      accountsMap.set(r, existing);
    }

    for (const p of payments) {
      const r = p.customerRuc;
      const existing = accountsMap.get(r) || {
        customerRuc: r,
        customerName: p.customerName,
        customerAddress: null,
        totalDelivered: 0,
        totalPaid: 0,
        currentBalance: 0,
        ordersCount: 0,
        paymentsCount: 0,
        lastActivity: p.createdAt,
      };

      existing.totalPaid += Number(p.amount);
      existing.paymentsCount += 1;
      if (new Date(p.createdAt) > new Date(existing.lastActivity)) {
        existing.lastActivity = p.createdAt;
      }
      accountsMap.set(r, existing);
    }

    // Listado general de pedidos anulados en libreta (para auditoría visible)
    const cancelledOrdersRaw = await prisma.sale.findMany({
      where: {
        paymentCondition: { in: ['A_CUENTA', 'CREDITO'] },
        status: 'CANCELLED',
      },
      include: {
        items: {
          include: {
            product: { select: { sku: true, name: true, unitOfMeasure: true } },
          },
        },
      },
      orderBy: { updatedAt: 'desc' },
      take: 100,
    });

    const cancelledOrders = cancelledOrdersRaw.map((o) => ({
      id: o.id,
      saleNumber: o.saleNumber,
      customerName: o.customerName,
      customerRuc: o.customerRuc,
      grandTotal: Number(o.grandTotal),
      createdAt: o.createdAt,
      cancelledAt: o.updatedAt,
      deliveryNotes: o.deliveryNotes || '',
      items: o.items.map((it) => ({
        name: it.product.name,
        sku: it.product.sku,
        unitOfMeasure: it.product.unitOfMeasure,
        quantity: Number(it.quantity),
      })),
    }));

    const accounts = Array.from(accountsMap.values()).map((acc) => ({
      ...acc,
      currentBalance: acc.totalDelivered - acc.totalPaid,
    }));

    return NextResponse.json(
      createSuccessResponse({
        accounts,
        cancelledOrders,
      })
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'CUSTOMER_ACCOUNTS_FETCH_ERROR'),
      { status: 500 }
    );
  }
}

