'use client';

import React, { useState } from 'react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { numberToWordsPYG } from '@/shared/utils/number-to-words';
import { downloadElementAsPdf, openWhatsAppShareWindow } from '@/shared/utils/pdf-export';
import { printElementById } from '@/shared/utils/print-html';
import { FileDown, MessageCircle, Printer, X, Loader2, CheckCircle2, Receipt } from 'lucide-react';

export interface LibretaPaymentReceiptItem {
  id: string;
  receiptNumber: string;
  customerName: string;
  customerRuc: string;
  amount: number | string;
  paymentMethod: string;
  paymentReference?: string | null;
  notes?: string | null;
  createdAt: string;
}

export function PaymentReceiptA4({
  payment,
  customerAddress,
  remainingBalanceAfter,
}: {
  payment: LibretaPaymentReceiptItem;
  customerAddress?: string | null;
  remainingBalanceAfter?: number | null;
}) {
  if (!payment) return null;

  const amountNum = Number(payment.amount || 0);
  const amountInWords = numberToWordsPYG(amountNum);
  const dateFormatted = new Date(payment.createdAt || Date.now()).toLocaleDateString('es-PY', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  const methodLabel = String(payment.paymentMethod || 'EFECTIVO').replace(/_/g, ' ');
  const conceptText =
    payment.notes?.trim() || 'Pago / Abono aplicado a Cuenta Corriente (Libreta de Materiales)';

  const renderSingleCopy = (copyType: 'ORIGINAL' | 'DUPLICADO') => {
    const isOriginal = copyType === 'ORIGINAL';
    return (
      <div className="relative border border-black py-4 pr-4 pl-7 bg-white text-black font-sans text-[10.5px] leading-snug flex flex-col justify-between h-[132mm] max-h-[132mm] box-border overflow-hidden">
        <div
          data-pdf-side-label
          className="absolute text-[7px] font-mono tracking-widest text-neutral-500 uppercase select-none pointer-events-none whitespace-nowrap"
          style={{
            left: '10px',
            top: '50%',
            transform: 'translate(-50%, -50%) rotate(-90deg)',
            transformOrigin: 'center center',
          }}
        >
          {isOriginal ? 'Original - Cliente' : 'Duplicado - Control Caja'}
        </div>

        {/* Cabecera */}
        <div className="border-b-2 border-black pb-2.5 flex items-start justify-between gap-4">
          <div className="flex-1">
            <h1 className="text-base font-extrabold tracking-wider uppercase font-serif text-black leading-none">
              Depósito 4 de Marzo
            </h1>
            <p className="text-[8.5px] font-semibold text-neutral-800 tracking-tight mt-1">
              MATERIALES DE CONSTRUCCIÓN &bull; ALQUILER DE CONTENEDORES
            </p>
            <p className="text-[8px] text-neutral-700 mt-0.5">
              Avda. Defensores del Chaco casi 1ro de Mayo &bull; Tel: 0972 465511 &bull; RUC: 80134022-5
            </p>
          </div>

          <div className="text-right flex flex-col items-end min-w-[205px]">
            <div
              data-pdf-badge
              className="inline-flex items-center justify-center text-center text-[7.5px] font-mono font-bold tracking-widest leading-normal px-2.5 py-1.5 border border-black uppercase bg-neutral-100"
            >
              {isOriginal ? 'ORIGINAL (CLIENTE)' : 'DUPLICADO (DEPÓSITO)'}
            </div>
            <div className="text-xs font-black uppercase tracking-wider text-black mt-1">
              RECIBO DE DINERO
            </div>
            <div className="text-sm font-bold text-black font-mono">
              N° {payment.receiptNumber}
            </div>
            <div className="text-[8px] font-mono text-neutral-700">
              Fecha: {dateFormatted}
            </div>
          </div>
        </div>

        {/* Cuerpo del Recibo */}
        <div className="space-y-2.5 my-auto py-2">
          <div className="grid grid-cols-12 gap-2 border border-black p-2.5 bg-neutral-50">
            <div className="col-span-8">
              <span className="text-[9px] uppercase font-bold text-neutral-600 block">
                Recibimos de:
              </span>
              <span className="text-xs font-bold uppercase text-black">
                {payment.customerName}
              </span>
              {customerAddress && (
                <span className="text-[9px] text-neutral-700 block mt-0.5">
                  Dir.: {customerAddress}
                </span>
              )}
            </div>
            <div className="col-span-4 text-right border-l border-neutral-300 pl-2">
              <span className="text-[9px] uppercase font-bold text-neutral-600 block">
                RUC / C.I.:
              </span>
              <span className="text-xs font-mono font-bold text-black">
                {payment.customerRuc}
              </span>
            </div>
          </div>

          <div className="border border-black p-2.5 space-y-1.5">
            <div className="flex items-center justify-between border-b border-neutral-300 pb-1.5">
              <span className="font-bold uppercase text-[9.5px] text-neutral-700">
                La suma de:
              </span>
              <div
                data-pdf-badge
                className="inline-flex items-center justify-center text-base font-black font-mono leading-normal text-black bg-neutral-100 px-3 py-1 border border-black"
              >
                {formatCurrencyPYG(amountNum)}
              </div>
            </div>
            <p className="text-[10px] font-semibold uppercase text-black pt-0.5">
              Son Guaraníes: {amountInWords}
            </p>
          </div>

          <div className="grid grid-cols-12 gap-2 border border-black p-2.5 text-[9.5px]">
            <div className="col-span-7">
              <span className="font-bold text-neutral-700 block text-[8.5px] uppercase">
                En concepto de:
              </span>
              <span className="font-medium text-black">{conceptText}</span>
            </div>
            <div className="col-span-5 border-l border-neutral-300 pl-2">
              <span className="font-bold text-neutral-700 block text-[8.5px] uppercase">
                Medio de Pago:
              </span>
              <span className="font-mono font-bold text-black">{methodLabel}</span>
              {payment.paymentReference && (
                <span className="block font-mono text-[9px] text-neutral-800 mt-0.5">
                  Ref. / Comprobante: <strong>{payment.paymentReference}</strong>
                </span>
              )}
              {typeof remainingBalanceAfter === 'number' && (
                <span className="block font-mono text-[9px] text-neutral-700 mt-0.5">
                  Saldo restante tras pago:{' '}
                  <strong>{formatCurrencyPYG(Math.max(0, remainingBalanceAfter))}</strong>
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Firmas */}
        <div className="grid grid-cols-2 gap-8 pt-4 border-t border-neutral-300 text-[9px] text-center">
          <div>
            <div className="border-t border-black pt-1 mx-4 font-semibold uppercase">
              Firma y Aclaración — Depósito 4 de Marzo
            </div>
          </div>
          <div>
            <div className="border-t border-black pt-1 mx-4 font-semibold uppercase">
              Conforme — {payment.customerName}
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div
      id="printable-payment-receipt-a4"
      className="bg-white text-black w-[210mm] max-w-[210mm] min-h-[296mm] mx-auto p-[8mm] box-border flex flex-col justify-between"
    >
      {renderSingleCopy('ORIGINAL')}

      <div className="my-2 border-t-2 border-dashed border-neutral-400 relative flex items-center justify-center">
        <span className="bg-white px-3 text-[8px] font-mono text-neutral-500 uppercase tracking-widest">
          Cortar aquí &bull; Recibo Oficial de Pago en Cuenta
        </span>
      </div>

      {renderSingleCopy('DUPLICADO')}
    </div>
  );
}

export function PaymentReceiptModal({
  payment,
  customerAddress,
  customerPhone,
  remainingBalanceAfter,
  justCreated,
  isOpen,
  onClose,
}: {
  payment: LibretaPaymentReceiptItem | null;
  customerAddress?: string | null;
  customerPhone?: string | null;
  remainingBalanceAfter?: number | null;
  justCreated?: boolean;
  isOpen: boolean;
  onClose: () => void;
}) {
  const [exportingPdf, setExportingPdf] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  if (!isOpen || !payment) return null;

  const fileName = `Recibo_${payment.receiptNumber}_${payment.customerName || payment.customerRuc}`;

  const handleDownloadPdf = async (alsoWhatsApp = false) => {
    setExportingPdf(true);
    setNotice(null);
    try {
      const savedFile = await downloadElementAsPdf('printable-payment-receipt-a4', {
        fileName,
        paperSize: 'A4',
        lightMode: false,
      });

      if (alsoWhatsApp) {
        const msg = [
          `Depósito 4 de Marzo`,
          `Recibo de Dinero N° ${payment.receiptNumber}`,
          `Cliente: ${payment.customerName}`,
          `Monto recibido: ${formatCurrencyPYG(Number(payment.amount || 0))}`,
          `Medio: ${String(payment.paymentMethod || 'EFECTIVO').replace(/_/g, ' ')}`,
          `Adjunto el recibo en PDF.`,
        ].join('\n');
        openWhatsAppShareWindow(msg, customerPhone);
        setNotice(`PDF descargado (${savedFile}). Se abrió WhatsApp para adjuntarlo.`);
      } else {
        setNotice(`Recibo descargado en PDF: ${savedFile}`);
      }
    } catch (err: any) {
      setNotice(err?.message || 'No se pudo generar el PDF.');
    } finally {
      setExportingPdf(false);
    }
  };

  const handlePrint = () => {
    printElementById('printable-payment-receipt-a4', {
      paperSize: 'A4',
      title: fileName,
      pageMargin: '0',
    });
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-card border border-card-border rounded-xl shadow-2xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150">
        <div className="p-4 border-b border-card-border bg-[#0b0e14] flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2">
            <Receipt className="w-4 h-4 text-emerald-400" />
            <div>
              <h3 className="text-sm font-semibold text-foreground flex items-center gap-2">
                <span>Recibo de Dinero &bull; {payment.receiptNumber}</span>
                {justCreated && (
                  <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3" />
                    <span>Pago Registrado en Caja</span>
                  </span>
                )}
              </h3>
              <p className="text-[11px] text-muted-foreground font-mono">
                {payment.customerName} &bull; {formatCurrencyPYG(Number(payment.amount || 0))}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => handleDownloadPdf(false)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0d121c] border border-sky-500/40 text-sky-300 hover:bg-[#172133] text-xs font-semibold shadow transition-colors disabled:opacity-50"
            >
              {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
              <span>Descargar PDF</span>
            </button>

            <button
              type="button"
              disabled={exportingPdf}
              onClick={() => handleDownloadPdf(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700/25 border border-emerald-500/40 text-emerald-300 hover:bg-emerald-700/40 text-xs font-semibold shadow transition-colors disabled:opacity-50"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>WhatsApp</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-md transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir Recibo A4</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-md text-muted-foreground hover:text-foreground hover:bg-muted/20"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {notice && (
          <div className="px-4 py-2 bg-emerald-500/10 border-b border-emerald-500/25 text-xs font-mono text-emerald-300 no-print">
            {notice}
          </div>
        )}

        <div className="p-4 bg-[#06080d] overflow-auto max-h-[82vh]">
          <div className="w-fit mx-auto bg-white rounded-sm shadow-2xl overflow-hidden border border-neutral-300">
            <PaymentReceiptA4
              payment={payment}
              customerAddress={customerAddress}
              remainingBalanceAfter={remainingBalanceAfter}
            />
          </div>
        </div>
      </div>
    </div>
  );
}
