import { NextRequest, NextResponse } from 'next/server';
import { prisma } from '@/lib/prisma';
import { createSuccessResponse, createErrorResponse } from '@/shared/types/api-response';
import { generateSifenCdc } from '@/shared/utils/cdc-generator';
import { validateParaguayRuc } from '@/shared/utils/ruc-validator';
import { syncCustomerMaster } from '@/modules/billing/utils/customer-identity';

export const dynamic = 'force-dynamic';

/**
 * Emite una Factura Electrónica SIFEN posterior sobre una venta ya confirmada/procesada
 * que originalmente salió solo con acuse de recibo o ticket interno (sin factura).
 * NO modifica stock ni registra movimientos nuevos en caja/cuentas corrientes.
 */
export async function POST(
  req: NextRequest,
  { params }: { params: { id: string } }
) {
  try {
    const saleId = params.id;
    const body = await req.json().catch(() => ({}));

    const existingSale = await prisma.sale.findUnique({
      where: { id: saleId },
      include: { invoice: true },
    });

    if (!existingSale) {
      return NextResponse.json(createErrorResponse('Venta no encontrada.', 'NOT_FOUND'), { status: 404 });
    }

    if (existingSale.status === 'QUOTATION') {
      return NextResponse.json(
        createErrorResponse(
          'Un presupuesto no puede facturarse directamente. Pasalo a venta y confirmalo primero.',
          'QUOTATION_NOT_BILLABLE'
        ),
        { status: 400 }
      );
    }

    if (existingSale.status === 'CANCELLED') {
      return NextResponse.json(
        createErrorResponse('No se puede emitir factura sobre una venta anulada.', 'SALE_CANCELLED'),
        { status: 400 }
      );
    }

    if (existingSale.invoice && existingSale.invoice.sifenStatus !== 'CANCELLED') {
      return NextResponse.json(
        createErrorResponse(
          `Esta venta ya tiene la Factura Electrónica ${existingSale.invoice.invoiceNumber} emitida. No se permite emitir dos veces.`,
          'ALREADY_INVOICED'
        ),
        { status: 409 }
      );
    }

    const rawRuc =
      body.customerRuc !== undefined ? String(body.customerRuc).trim() : existingSale.customerRuc.trim();
    const finalRuc = rawRuc || '44444401-7';

    const rawName =
      body.customerName !== undefined ? String(body.customerName).trim() : existingSale.customerName.trim();
    const finalName =
      finalRuc === '44444401-7' && !rawName ? 'Sin Nombre (Consumidor Final)' : rawName;

    const finalAddress =
      body.customerAddress !== undefined
        ? String(body.customerAddress).trim() || null
        : existingSale.customerAddress;

    if (finalRuc.startsWith('OC-')) {
      return NextResponse.json(
        createErrorResponse(
          'Esta venta tiene un código interno ocasional (OC-). Ingresá el RUC o C.I. con Dígito Verificador del cliente (o Consumidor Final 44444401-7) para emitir la Factura Electrónica.',
          'OCCASIONAL_RUC_INVALID_FOR_SIFEN'
        ),
        { status: 422 }
      );
    }

    if (finalRuc !== '44444401-7') {
      if (!validateParaguayRuc(finalRuc).isValid) {
        return NextResponse.json(
          createErrorResponse(
            'El RUC / C.I. con Dígito Verificador no es válido (formato esperado: XXXXXX-DV).',
            'INVALID_RUC'
          ),
          { status: 422 }
        );
      }

      const lowerName = finalName.toLowerCase();
      if (!finalName || lowerName === 'sin nombre (consumidor final)' || lowerName === 'consumidor final') {
        return NextResponse.json(
          createErrorResponse(
            'Ingresá el Nombre o Razón Social oficial del cliente para emitir su factura.',
            'CUSTOMER_NAME_REQUIRED'
          ),
          { status: 422 }
        );
      }
    }

    const updatedSale = await prisma.$transaction(async (tx) => {
      const invoiceInTx = await tx.invoice.findUnique({ where: { saleId: existingSale.id } });
      if (invoiceInTx && invoiceInTx.sifenStatus !== 'CANCELLED') {
        return null;
      }

      const lastInvoice = await tx.invoice.findFirst({
        where: { invoiceNumber: { startsWith: '001-001-' } },
        orderBy: { invoiceNumber: 'desc' },
        select: { invoiceNumber: true },
      });

      const lastSeqStr = lastInvoice?.invoiceNumber.split('-').pop() || '0';
      const lastSeq = parseInt(lastSeqStr.replace(/\D/g, ''), 10) || 0;
      const saleSeq = parseInt(existingSale.saleNumber.replace(/\D/g, ''), 10) || 1;
      const nextSeq = Math.max(lastSeq + 1, saleSeq);

      const invoiceNumber = `001-001-${nextSeq.toString().padStart(7, '0')}`;
      const issueDate = new Date();
      const cdc = generateSifenCdc({ secuencia: nextSeq, issueDate });
      const qrCodeUrl = `https://sifen.set.gov.py/consultas/qr?nVersion=150&IdGESIFEN=${cdc}`;

      if (invoiceInTx) {
        await tx.invoice.update({
          where: { id: invoiceInTx.id },
          data: {
            invoiceNumber,
            dteType: 'FACTURA_ELECTRONICA',
            cdc,
            sifenStatus: 'APPROVED',
            qrCodeUrl,
            issueDate,
          },
        });
      } else {
        await tx.invoice.create({
          data: {
            saleId: existingSale.id,
            invoiceNumber,
            dteType: 'FACTURA_ELECTRONICA',
            cdc,
            sifenStatus: 'APPROVED',
            qrCodeUrl,
            issueDate,
          },
        });
      }

      await tx.sale.update({
        where: { id: existingSale.id },
        data: {
          customerRuc: finalRuc,
          customerName: finalName,
          customerAddress: finalAddress,
        },
      });

      if (finalRuc !== '44444401-7') {
        await syncCustomerMaster(tx, {
          ruc: finalRuc,
          name: finalName,
          address: finalAddress,
        });
      }

      return tx.sale.findUnique({
        where: { id: existingSale.id },
        include: {
          items: { include: { product: true } },
          invoice: true,
          project: true,
          driver: true,
          secondaryDriver: true,
        },
      });
    });

    if (!updatedSale) {
      return NextResponse.json(
        createErrorResponse(
          'Esta venta ya cuenta con una Factura Electrónica emitida.',
          'ALREADY_INVOICED'
        ),
        { status: 409 }
      );
    }

    return NextResponse.json(createSuccessResponse(updatedSale));
  } catch (error: any) {
    return NextResponse.json(
      createErrorResponse(error.message || 'No se pudo emitir la factura posterior', 'DEFERRED_INVOICE_ERROR'),
      { status: 500 }
    );
  }
}
