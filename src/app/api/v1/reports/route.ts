import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { getSessionUser } from '@/lib/auth/session';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { isContainerServiceSku } from '@/shared/constants/service-items';

export const dynamic = 'force-dynamic';

function getAsuncionDateKey(d: Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Asuncion',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(d);
}

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const type = searchParams.get('type') || 'sales_by_project';
    const segmentParam = searchParams.get('segment') || 'all';
    const segment: 'all' | 'materials' | 'containers' =
      segmentParam === 'materials' || segmentParam === 'containers' ? segmentParam : 'all';
    const startDateParam = searchParams.get('startDate');
    const endDateParam = searchParams.get('endDate');
    const customerRuc = searchParams.get('customerRuc') || undefined;
    const driverId = searchParams.get('driverId') || undefined;

    const dateFilter: any = {};
    if (startDateParam) {
      dateFilter.gte = /^\d{4}-\d{2}-\d{2}$/.test(startDateParam)
        ? new Date(`${startDateParam}T00:00:00.000-03:00`)
        : new Date(startDateParam);
    }
    if (endDateParam) {
      dateFilter.lte = /^\d{4}-\d{2}-\d{2}$/.test(endDateParam)
        ? new Date(`${endDateParam}T23:59:59.999-03:00`)
        : new Date(endDateParam);
    }

    if (type === 'sales_by_project') {
      // 1. Reporte: Ventas por Cliente y por Obra
      const where: any = { status: 'COMPLETED' };
      if (startDateParam || endDateParam) where.createdAt = dateFilter;
      if (customerRuc) where.customerRuc = customerRuc;

      const sales = await prisma.sale.findMany({
        where,
        include: {
          project: true,
          driver: { select: { id: true, firstName: true, lastName: true } },
          invoice: { select: { invoiceNumber: true, sifenStatus: true, cdc: true } },
          items: {
            include: {
              product: { select: { sku: true, name: true, unitOfMeasure: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      // Agrupación analítica por cliente y obra con separación exacta por ítem (Materiales vs Contenedores)
      const groupedClients: Record<string, {
        customerName: string;
        customerRuc: string;
        totalAmount: number;
        salesCount: number;
        projects: Record<string, {
          projectName: string;
          projectAddress: string;
          totalAmount: number;
          salesCount: number;
          sales: any[];
        }>;
      }> = {};

      let totalAll = 0;
      let totalMaterials = 0;
      let totalContainers = 0;
      let includedSalesCount = 0;

      for (const sale of sales) {
        const rawGrandTotal = Number(sale.grandTotal || 0);
        const allItemsSum = sale.items.reduce((acc, it) => acc + Number(it.subtotal || 0), 0);

        const containerItems = sale.items.filter((it) => isContainerServiceSku(it.product.sku));
        const materialItems = sale.items.filter((it) => !isContainerServiceSku(it.product.sku));

        const rawContainerSum = containerItems.reduce((acc, it) => acc + Number(it.subtotal || 0), 0);
        const rawMaterialSum = materialItems.reduce((acc, it) => acc + Number(it.subtotal || 0), 0);

        const scaleFactor = allItemsSum > 0 ? rawGrandTotal / allItemsSum : 1;
        const saleContainersAmount = Math.round(rawContainerSum * scaleFactor);
        const saleMaterialsAmount =
          containerItems.length === 0
            ? rawGrandTotal
            : materialItems.length === 0
            ? 0
            : Math.max(0, rawGrandTotal - saleContainersAmount);

        totalAll += rawGrandTotal;
        totalMaterials += saleMaterialsAmount;
        totalContainers += saleContainersAmount;

        const activeItems =
          segment === 'containers'
            ? containerItems
            : segment === 'materials'
            ? materialItems
            : sale.items;

        if (activeItems.length === 0) {
          continue;
        }

        const saleTotal =
          segment === 'containers'
            ? saleContainersAmount
            : segment === 'materials'
            ? saleMaterialsAmount
            : rawGrandTotal;

        includedSalesCount += 1;

        if (!groupedClients[sale.customerRuc]) {
          groupedClients[sale.customerRuc] = {
            customerName: sale.customerName,
            customerRuc: sale.customerRuc,
            totalAmount: 0,
            salesCount: 0,
            projects: {},
          };
        }

        const clientGroup = groupedClients[sale.customerRuc];
        const projKey = sale.project ? sale.project.id : 'SIN_OBRA';
        const projName = sale.project ? sale.project.name : 'Venta General / Mostrador (Sin Obra Asignada)';
        const projAddress = sale.project ? sale.project.address : (sale.customerAddress || 'Retiro en Local');

        if (!clientGroup.projects[projKey]) {
          clientGroup.projects[projKey] = {
            projectName: projName,
            projectAddress: projAddress,
            totalAmount: 0,
            salesCount: 0,
            sales: [],
          };
        }

        clientGroup.totalAmount += saleTotal;
        clientGroup.salesCount += 1;

        clientGroup.projects[projKey].totalAmount += saleTotal;
        clientGroup.projects[projKey].salesCount += 1;
        clientGroup.projects[projKey].sales.push({
          id: sale.id,
          saleNumber: sale.saleNumber,
          invoiceNumber: sale.invoice?.invoiceNumber || '-',
          createdAt: sale.createdAt,
          paymentCondition: sale.paymentCondition,
          grandTotal: saleTotal,
          deliveryStatus: sale.deliveryStatus,
          driverName: sale.driver ? `${sale.driver.firstName} ${sale.driver.lastName}` : 'Mostrador / Propio',
          vehiclePlate: sale.vehiclePlate || '-',
          itemsCount: activeItems.length,
          items: activeItems.map((it) => ({
            name: it.product.name,
            sku: it.product.sku,
            unitOfMeasure: it.product.unitOfMeasure,
            quantity: Number(it.quantity),
            unitPrice: Number(it.unitPrice),
            subtotal: Number(it.subtotal),
            isContainerService: isContainerServiceSku(it.product.sku),
          })),
        });
      }

      const clientsList = Object.values(groupedClients).map((c) => ({
        ...c,
        projects: Object.values(c.projects),
      }));

      return NextResponse.json(
        createSuccessResponse({
          reportType: 'sales_by_project',
          segment,
          totalSales: includedSalesCount,
          grandTotalAmount: clientsList.reduce((acc, c) => acc + c.totalAmount, 0),
          summaryBySegment: {
            totalAll,
            totalMaterials,
            totalContainers,
          },
          clients: clientsList,
        })
      );
    }

    if (type === 'deliveries_by_driver') {
      // 2. Reporte: Trazabilidad de Despachos por Chofer / Ayudantes
      const where: any = { status: { notIn: ['QUOTATION', 'CANCELLED'] } };
      if (startDateParam || endDateParam) where.createdAt = dateFilter;
      if (driverId) where.driverId = driverId;

      const [sales, employees] = await Promise.all([
        prisma.sale.findMany({
          where,
          include: {
            driver: true,
            secondaryDriver: true,
            project: true,
            invoice: { select: { invoiceNumber: true } },
            items: {
              include: {
                product: { select: { sku: true, name: true, unitOfMeasure: true } },
              },
            },
          },
          orderBy: { createdAt: 'desc' },
        }),
        prisma.employee.findMany({
          where: { status: 'ACTIVE' },
          select: { id: true, firstName: true, lastName: true, code: true, jobTitle: true },
        }),
      ]);

      const empMap = new Map(employees.map((e) => [e.id, `${e.firstName} ${e.lastName}`]));

      const deliveries = sales.map((s) => ({
        id: s.id,
        saleNumber: s.saleNumber,
        invoiceNumber: s.invoice?.invoiceNumber || '-',
        date: s.createdAt,
        customerName: s.customerName,
        customerRuc: s.customerRuc,
        projectName: s.project?.name || 'Entrega en Obra / Dirección Cliente',
        destinationAddress: s.project?.address || s.customerAddress || 'No especificada',
        driverName: s.driver ? `${s.driver.firstName} ${s.driver.lastName}` : 'Sin Chofer Asignado',
        driverCode: s.driver?.code || '-',
        helpers: (s.helperIds || []).map((hId) => empMap.get(hId) || hId),
        vehiclePlate: s.vehiclePlate || 'Furgón 4M',
        secondaryDriverName: s.secondaryDriver ? `${s.secondaryDriver.firstName} ${s.secondaryDriver.lastName}` : null,
        secondaryVehiclePlate: s.secondaryVehiclePlate || null,
        secondaryHelpers: (s.secondaryHelperIds || []).map((hId) => empMap.get(hId) || hId),
        deliveryStatus: s.deliveryStatus,
        deliveryNotes: s.deliveryNotes || '',
        grandTotal: Number(s.grandTotal),
        items: s.items.map((it) => ({
          name: it.product.name,
          sku: it.product.sku,
          unitOfMeasure: it.product.unitOfMeasure,
          quantity: Number(it.quantity),
          subtotal: Number(it.subtotal),
        })),
      }));

      return NextResponse.json(
        createSuccessResponse({
          reportType: 'deliveries_by_driver',
          totalDeliveries: deliveries.length,
          deliveries,
        })
      );
    }

    if (type === 'kardex_valuation') {
      // 3. Reporte: Kardex y Valorización de Inventario
      const products = await prisma.product.findMany({
        where: { isActive: true },
        include: {
          stockItems: true,
        },
        orderBy: { name: 'asc' },
      });

      let totalStockCount = 0;
      let totalCostValuation = 0;
      let totalSaleValuation = 0;

      const rows = products.map((p) => {
        const stock = p.stockItems.reduce((acc, it) => acc + Number(it.currentStock), 0);
        const costPrice = Number(p.costPrice);
        const salePrice = Number(p.salePrice);
        const totalCost = stock * costPrice;
        const totalSale = stock * salePrice;
        const margin = salePrice > 0 ? ((salePrice - costPrice) / salePrice) * 100 : 0;

        totalStockCount += stock;
        totalCostValuation += totalCost;
        totalSaleValuation += totalSale;

        return {
          id: p.id,
          sku: p.sku,
          barcode: p.barcode || '-',
          name: p.name,
          unitOfMeasure: p.unitOfMeasure,
          currentStock: stock,
          minStockAlert: Number(p.minStockAlert),
          costPrice,
          salePrice,
          totalCostValuation: totalCost,
          totalSaleValuation: totalSale,
          estimatedProfit: totalSale - totalCost,
          marginPercent: Math.round(margin * 10) / 10,
        };
      });

      return NextResponse.json(
        createSuccessResponse({
          reportType: 'kardex_valuation',
          totalSkus: rows.length,
          totalUnits: totalStockCount,
          totalCostValuation,
          totalSaleValuation,
          projectedProfit: totalSaleValuation - totalCostValuation,
          items: rows,
        })
      );
    }

    if (type === 'price_list') {
      // 4. Reporte: Lista Oficial de Precios
      const products = await prisma.product.findMany({
        where: { isActive: true },
        include: { stockItems: true },
        orderBy: { name: 'asc' },
      });

      const list = products.map((p) => {
        const stock = p.stockItems.reduce((acc, it) => acc + Number(it.currentStock), 0);
        return {
          id: p.id,
          sku: p.sku,
          barcode: p.barcode || '-',
          name: p.name,
          unitOfMeasure: p.unitOfMeasure,
          vatRate: p.vatRate,
          salePrice: Number(p.salePrice),
          costPrice: Number(p.costPrice),
          currentStock: stock,
          isAvailable: stock > 0,
        };
      });

      return NextResponse.json(
        createSuccessResponse({
          reportType: 'price_list',
          totalProducts: list.length,
          products: list,
        })
      );
    }

    if (type === 'profit_by_date') {
      // 5. Reporte confidencial de Dirección: Ventas, Costo y Utilidad por Fecha / Rango
      const sessionUser = await getSessionUser();
      const isAdmin = sessionUser?.role === 'SUPER_ADMIN' || sessionUser?.role === 'ADMIN';
      if (!sessionUser || !isAdmin) {
        return NextResponse.json(
          createErrorResponse('Solo Dirección puede consultar el reporte de utilidades.', 'FORBIDDEN'),
          { status: 403 }
        );
      }

      const todayKey = getAsuncionDateKey(new Date());
      const effectiveStart = startDateParam || todayKey;
      const effectiveEnd = endDateParam || startDateParam || todayKey;

      const profitDateFilter = {
        gte: /^\d{4}-\d{2}-\d{2}$/.test(effectiveStart)
          ? new Date(`${effectiveStart}T00:00:00.000-03:00`)
          : new Date(effectiveStart),
        lte: /^\d{4}-\d{2}-\d{2}$/.test(effectiveEnd)
          ? new Date(`${effectiveEnd}T23:59:59.999-03:00`)
          : new Date(effectiveEnd),
      };

      const sales = await prisma.sale.findMany({
        where: {
          status: 'COMPLETED',
          createdAt: profitDateFilter,
          NOT: {
            deliveryNotes: {
              startsWith: 'Facturación consolidada de Cuenta Corriente / Libreta',
            },
          },
        },
        include: {
          invoice: { select: { invoiceNumber: true } },
          items: {
            include: {
              product: { select: { sku: true, name: true, unitOfMeasure: true, costPrice: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      const dayMap = new Map<
        string,
        { date: string; salesCount: number; revenue: number; cost: number; profit: number }
      >();

      let totalRevenue = 0;
      let totalCost = 0;
      let itemsWithoutCostCount = 0;

      const salesRows = sales.map((s) => {
        const revenue = Number(s.grandTotal || 0);
        let cost = 0;
        let hasMissingCost = false;

        const itemDetails = s.items.map((it) => {
          const qty = Number(it.quantity || 0);
          const unitCost = Number(it.product?.costPrice || 0);
          const itemRevenue = Number(it.subtotal || 0);
          const itemCost = Math.round(qty * unitCost);
          if (unitCost <= 0 && itemRevenue > 0) {
            hasMissingCost = true;
            itemsWithoutCostCount += 1;
          }
          cost += itemCost;
          return {
            sku: it.product?.sku || '',
            name: it.product?.name || 'Producto',
            unitOfMeasure: it.product?.unitOfMeasure || '',
            quantity: qty,
            unitPrice: Number(it.unitPrice || 0),
            unitCost,
            subtotal: itemRevenue,
            costSubtotal: itemCost,
            profit: itemRevenue - itemCost,
          };
        });

        const profit = revenue - cost;
        const marginPercent = revenue > 0 ? Math.round((profit / revenue) * 1000) / 10 : 0;

        totalRevenue += revenue;
        totalCost += cost;

        const dayKey = getAsuncionDateKey(new Date(s.createdAt));
        const dayEntry = dayMap.get(dayKey) || {
          date: dayKey,
          salesCount: 0,
          revenue: 0,
          cost: 0,
          profit: 0,
        };
        dayEntry.salesCount += 1;
        dayEntry.revenue += revenue;
        dayEntry.cost += cost;
        dayEntry.profit += profit;
        dayMap.set(dayKey, dayEntry);

        return {
          id: s.id,
          saleNumber: s.saleNumber,
          invoiceNumber: s.invoice?.invoiceNumber || '-',
          createdAt: s.createdAt,
          dateKey: dayKey,
          customerName: s.customerName,
          customerRuc: s.customerRuc,
          paymentCondition: s.paymentCondition,
          revenue,
          cost,
          profit,
          marginPercent,
          hasMissingCost,
          items: itemDetails,
        };
      });

      const days = Array.from(dayMap.values())
        .sort((a, b) => b.date.localeCompare(a.date))
        .map((d) => ({
          ...d,
          marginPercent: d.revenue > 0 ? Math.round((d.profit / d.revenue) * 1000) / 10 : 0,
        }));

      const totalProfit = totalRevenue - totalCost;
      const marginPercent =
        totalRevenue > 0 ? Math.round((totalProfit / totalRevenue) * 1000) / 10 : 0;

      return NextResponse.json(
        createSuccessResponse({
          reportType: 'profit_by_date',
          startDate: effectiveStart,
          endDate: effectiveEnd,
          totalSales: salesRows.length,
          totalRevenue,
          totalCost,
          totalProfit,
          marginPercent,
          itemsWithoutCostCount,
          days,
          sales: salesRows,
        })
      );
    }

    return NextResponse.json(
      createErrorResponse('Tipo de reporte desconocido', 'INVALID_REPORT_TYPE'),
      { status: 400 }
    );
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message, 'REPORTS_FETCH_ERROR'),
      { status: 500 }
    );
  }
}

