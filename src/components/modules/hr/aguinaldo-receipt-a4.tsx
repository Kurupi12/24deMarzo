'use client';

import React, { useState, useEffect } from 'react';
import { X, Printer, FileDown, Loader2, FileText } from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { numberToWordsPYG } from '@/shared/utils/number-to-words';
import { printElementById } from '@/shared/utils/print-html';
import { downloadElementAsPdf } from '@/shared/utils/pdf-export';

export interface AguinaldoReceiptData {
  receiptNumber: string;
  year: number;
  periodStart: string | Date;
  periodEnd: string | Date;
  annualEarned: number;
  absenceDays: number;
  absenceDeduction: number;
  netEarned: number;
  amount: number;
  paymentMethod: string;
  paymentReference?: string | null;
  paidAt: string | Date;
  employee: {
    code: string;
    firstName: string;
    lastName: string;
    documentNumber: string;
    jobTitle: string;
  };
}

export function AguinaldoReceiptA4({ data }: { data: AguinaldoReceiptData }) {
  const formatDate = (val: string | Date) => {
    const iso = typeof val === 'string' ? val.slice(0, 10) : new Date(val).toISOString().slice(0, 10);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    if (m) return `${m[3]}/${m[2]}/${m[1]}`;
    const d = new Date(val);
    if (isNaN(d.getTime())) return String(val || '');
    const dd = String(d.getUTCDate()).padStart(2, '0');
    const mm = String(d.getUTCMonth() + 1).padStart(2, '0');
    const yyyy = d.getUTCFullYear();
    return `${dd}/${mm}/${yyyy}`;
  };

  const emissionDt = new Date(data.paidAt || new Date());
  const emissionDate = isNaN(emissionDt.getTime())
    ? formatDate(new Date())
    : `${String(emissionDt.getDate()).padStart(2, '0')}/${String(emissionDt.getMonth() + 1).padStart(2, '0')}/${emissionDt.getFullYear()}`;

  const totalInWords = numberToWordsPYG(data.amount);
  const paymentMethodLabel =
    data.paymentMethod === 'TRANSFERENCIA_BANCARIA'
      ? `Transferencia Bancaria${data.paymentReference ? ` (Ref: ${data.paymentReference})` : ''}`
      : 'Efectivo (Administración)';

  return (
    <div
      id="printable-aguinaldo-receipt"
      className="w-[210mm] max-w-[210mm] min-h-[148.5mm] mx-auto bg-white p-0 box-border flex flex-col justify-between overflow-hidden select-none"
    >
      <style
        dangerouslySetInnerHTML={{
          __html: `
        @media print {
          @page {
            size: A4 portrait;
            margin: 0 !important;
          }
          html, body {
            margin: 0 !important;
            padding: 0 !important;
            width: 210mm !important;
            height: 297mm !important;
            max-height: 297mm !important;
            overflow: hidden !important;
            background: #ffffff !important;
          }
          #printable-aguinaldo-receipt {
            width: 210mm !important;
            height: 297mm !important;
            max-height: 297mm !important;
            margin: 0 !important;
            padding: 0 !important;
            page-break-inside: avoid !important;
            break-inside: avoid !important;
            page-break-after: avoid !important;
            break-after: avoid !important;
            overflow: hidden !important;
          }
        }
      `,
        }}
      />

      <div className="w-full h-[148.5mm] max-h-[148.5mm] box-border px-[8mm] pt-[6mm] pb-[4mm] flex flex-col justify-between relative">
        <div className="relative border border-black py-3 pr-3 pl-6 bg-white text-black font-sans text-[10px] leading-snug flex flex-col justify-between h-[135mm] max-h-[135mm] box-border overflow-hidden">
          <div
            data-pdf-side-label
            className="absolute text-[7px] font-mono tracking-widest text-neutral-500 uppercase select-none pointer-events-none whitespace-nowrap"
            style={{
              left: '9px',
              top: '50%',
              transform: 'translate(-50%, -50%) rotate(-90deg)',
              transformOrigin: 'center center',
            }}
          >
            Original - Comprobante Legal de Aguinaldo
          </div>

          {/* CABECERA */}
          <div className="border-b border-black pb-2 flex items-start justify-between gap-3">
            <div className="flex-1">
              <h1 className="text-sm font-extrabold tracking-wider uppercase font-serif text-black leading-none">
                Depósito 4 de Marzo
              </h1>
              <p className="text-[8.5px] font-extrabold text-black tracking-wide uppercase mt-0.5">
                DOME E.A.S.
              </p>
              <p className="text-[8px] font-semibold text-neutral-800 tracking-tight mt-0.5">
                MATERIALES DE CONSTRUCCIÓN &bull; ALQUILER DE CONTENEDORES
              </p>
              <p className="text-[7.5px] text-neutral-700 mt-0.5">
                Avda. Defensores del Chaco casi 1ro de Mayo &bull; Tel: 0972 465511 &bull; RUC: 80134022-5
              </p>
            </div>

            <div className="text-right flex flex-col items-end min-w-[220px]">
              <div
                data-pdf-badge
                className="inline-flex items-center justify-center text-center text-[7.5px] font-mono font-bold tracking-widest leading-normal px-2.5 py-1.5 border border-black uppercase bg-neutral-100"
              >
                {data.receiptNumber}
              </div>
              <div className="text-xs font-black uppercase tracking-wider text-black mt-1">
                RECIBO DE AGUINALDO LEGAL &bull; AÑO {data.year}
              </div>
              <div className="text-[8.5px] font-bold text-neutral-800 font-mono">
                Período Liquidado: {formatDate(data.periodStart)} al {formatDate(data.periodEnd)}
              </div>
              <div className="text-[8px] font-mono text-neutral-600 mt-0.5">
                Fecha de Emisión: {emissionDate}
              </div>
            </div>
          </div>

          {/* DATOS DEL FUNCIONARIO */}
          <div className="border-b border-black text-[9px] grid grid-cols-12 py-1.5 gap-y-1">
            <div className="col-span-7">
              <span className="font-bold">Funcionario: </span>
              <span className="font-semibold uppercase">
                {data.employee.lastName}, {data.employee.firstName}
              </span>
            </div>
            <div className="col-span-5 text-right">
              <span className="font-bold">Cédula de Identidad N°: </span>
              <span className="font-mono font-bold">{data.employee.documentNumber || 'S/D'}</span>
            </div>

            <div className="col-span-7">
              <span className="font-bold">Cargo / Función: </span>
              <span className="font-medium">{data.employee.jobTitle || 'Operativo de Depósito'}</span>
            </div>
            <div className="col-span-5 text-right">
              <span className="font-bold">Legajo / Código: </span>
              <span className="font-mono font-bold">{data.employee.code}</span>
            </div>
          </div>

          {/* CUADRO DE LIQUIDACIÓN LEGAL DE AGUINALDO */}
          <div className="flex-1 py-1.5 flex flex-col justify-between">
            <div className="border border-black">
              <div data-pdf-row className="bg-neutral-100 border-b border-black grid grid-cols-12 text-[8px] font-bold font-mono py-1.5 px-2 leading-normal uppercase">
                <div className="col-span-7">Concepto de Liquidación Anual ({data.year})</div>
                <div className="col-span-2 text-center">Referencia</div>
                <div className="col-span-3 text-right">Importe (Gs.)</div>
              </div>

              <div data-pdf-row className="grid grid-cols-12 text-[8.5px] font-mono py-1.5 px-2 leading-normal border-b border-neutral-300 items-center">
                <div className="col-span-7 font-semibold">
                  Total de Remuneraciones Percibidas en el Período Trabajado
                </div>
                <div className="col-span-2 text-center text-neutral-600">Año {data.year}</div>
                <div className="col-span-3 text-right font-bold text-black">
                  {formatCurrencyPYG(data.annualEarned)}
                </div>
              </div>

              {(data.absenceDays > 0 || data.absenceDeduction > 0) && (
                <div data-pdf-row className="grid grid-cols-12 text-[8.5px] font-mono py-1.5 px-2 leading-normal border-b border-neutral-300 items-center">
                  <div className="col-span-7 text-neutral-800">
                    Descuento por Ausencias no Computables en el Año
                  </div>
                  <div className="col-span-2 text-center font-bold text-neutral-700">
                    {data.absenceDays} día(s)
                  </div>
                  <div className="col-span-3 text-right font-bold text-red-700">
                    -{formatCurrencyPYG(data.absenceDeduction)}
                  </div>
                </div>
              )}

              <div data-pdf-row className="grid grid-cols-12 text-[8.5px] font-mono py-1.5 px-2 leading-normal border-b border-neutral-300 items-center bg-neutral-50">
                <div className="col-span-7 font-semibold">
                  Base Neta Computable (Total Percibido menos Ausencias)
                </div>
                <div className="col-span-2 text-center text-neutral-600">Base &divide; 12</div>
                <div className="col-span-3 text-right font-bold text-black">
                  {formatCurrencyPYG(data.netEarned)}
                </div>
              </div>

              <div data-pdf-row className="grid grid-cols-12 text-[8.5px] font-mono py-1.5 px-2 leading-normal border-b border-neutral-300 items-center">
                <div className="col-span-7 font-semibold">
                  Aguinaldo Legal Anual (1/12 Parte del Total Computable)
                </div>
                <div className="col-span-2 text-center font-bold text-neutral-700">Art. 243 CLT</div>
                <div className="col-span-3 text-right font-black text-black">
                  {formatCurrencyPYG(data.amount)}
                </div>
              </div>

              <div data-pdf-row className="bg-neutral-50 grid grid-cols-12 text-[8px] font-mono py-1.5 px-2 leading-normal items-center">
                <div className="col-span-4 font-bold uppercase text-neutral-700">Forma de Pago:</div>
                <div className="col-span-8 text-right font-semibold text-black">
                  {paymentMethodLabel}
                </div>
              </div>
            </div>

            {/* TOTAL NETO EN LETRAS Y NÚMEROS */}
            <div className="mt-1.5 p-2 bg-neutral-100 border border-black flex items-center justify-between gap-3">
              <div className="text-[8px] font-mono">
                <span className="font-bold text-black">SON GUARANÍES: </span>
                <span className="font-extrabold text-neutral-900 uppercase">{totalInWords} GUARANÍES.-</span>
              </div>
              <div className="text-right shrink-0">
                <span className="text-[8px] font-mono font-bold block uppercase text-neutral-700">
                  AGUINALDO NETO ABONADO:
                </span>
                <span className="text-sm font-black font-mono text-black">
                  {formatCurrencyPYG(data.amount)}
                </span>
              </div>
            </div>
          </div>

          {/* CLÁUSULA DE CONFORMIDAD Y FIRMAS */}
          <div className="border-t border-black pt-1 mt-1 text-[7.5px] text-neutral-800 leading-tight">
            <p className="italic text-justify">
              Recibí de <strong>DOME E.A.S. (Depósito 4 de Marzo)</strong> la cantidad neta indicada de{' '}
              <strong>{formatCurrencyPYG(data.amount)}</strong> en concepto de pago íntegro de mi{' '}
              <strong>Aguinaldo Legal correspondiente al año {data.year}</strong>, conforme a la liquidación
              precedente, manifestando mi expresa conformidad y no teniendo reclamo alguno que formular por este
              concepto.
            </p>

            <div className="grid grid-cols-2 gap-8 pt-6 pb-1 text-center font-mono text-[8px]">
              <div>
                <div className="border-t border-black pt-0.5">
                  <span className="font-bold block uppercase">Firma del Funcionario</span>
                  <span className="text-[7.5px] text-neutral-700 font-sans">
                    Aclaración: {data.employee.firstName} {data.employee.lastName} &bull; C.I.:{' '}
                    {data.employee.documentNumber}
                  </span>
                </div>
              </div>

              <div>
                <div className="border-t border-black pt-0.5">
                  <span className="font-bold block uppercase">DOME E.A.S.</span>
                  <span className="text-[7.5px] text-neutral-700 font-sans">
                    Depósito 4 de Marzo &bull; Administración / Pagaduría
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

export function AguinaldoReceiptModal({
  data,
  isOpen,
  onClose,
}: {
  data: AguinaldoReceiptData | null;
  isOpen: boolean;
  onClose: () => void;
}) {
  const [exportingPdf, setExportingPdf] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen]);

  if (!isOpen || !data) return null;

  const baseFileName = `Recibo_Aguinaldo_${data.year}_${data.employee.firstName}_${data.employee.lastName}`;

  const handlePrint = () => {
    printElementById('printable-aguinaldo-receipt', {
      paperSize: 'A4',
      title: baseFileName,
      pageMargin: '0',
    });
  };

  const handleDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      await downloadElementAsPdf('printable-aguinaldo-receipt', {
        fileName: baseFileName,
        paperSize: 'A4',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto overscroll-contain">
      <div className="relative w-full max-w-4xl bg-card border border-card-border rounded-xl shadow-2xl overflow-hidden my-auto max-h-[94vh] flex flex-col">
        <div className="p-4 border-b border-card-border bg-[#0b0e14] flex flex-wrap items-center justify-between gap-2 no-print shrink-0">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-primary" />
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Recibo Legal de Aguinaldo {data.year} &bull; {data.receiptNumber}
              </h3>
              <p className="text-[11px] text-muted-foreground font-mono">
                {data.employee.firstName} {data.employee.lastName} &bull; C.I.: {data.employee.documentNumber}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportingPdf}
              onClick={handleDownloadPdf}
              className="px-3 py-1.5 bg-[#0d121c] hover:bg-[#172133] text-sky-300 border border-sky-500/40 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
              <span>Descargar PDF</span>
            </button>

            <button
              type="button"
              onClick={handlePrint}
              className="px-3.5 py-1.5 bg-primary hover:bg-primary-hover text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow transition-colors"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir Recibo A4</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              className="p-1.5 rounded-lg border border-card-border text-muted-foreground hover:text-foreground"
              title="Cerrar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="p-4 overflow-y-auto overscroll-contain flex-1 bg-[#06080d]">
          <div className="w-full overflow-x-auto pb-2">
            <div className="w-fit mx-auto bg-white rounded-sm shadow-2xl overflow-hidden border border-neutral-300">
              <AguinaldoReceiptA4 data={data} />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
