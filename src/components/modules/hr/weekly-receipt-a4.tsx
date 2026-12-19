'use client';

import React from 'react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { numberToWordsPYG } from '@/shared/utils/number-to-words';

export interface SettlementEmployeeData {
  id: string;
  code: string;
  firstName: string;
  lastName: string;
  documentNumber: string;
  jobTitle: string;
  phone?: string | null;
  weeklySalary: number;
  advances: Array<{
    id: string;
    amount: number;
    requestDate: string | Date;
    reason: string;
    notes?: string | null;
  }>;
  totalAdvances: number;
  loanDeductions?: Array<{
    loanId: string;
    installmentId: string;
    loanNumber: string;
    installmentNumber: number;
    totalInstallments: number;
    amount: number;
    originalBalance: number;
    remainingBalance: number;
    scheduledDate: string | Date;
  }>;
  totalLoans?: number;
  totalDeductions?: number;
  netPayable: number;
  isOverdrawn?: boolean;
  overdraftAmount?: number;
  hasFinancedOverdraft?: boolean;
  financedOverdraftAmount?: number;
  financedLoans?: Array<{
    loanId: string;
    loanNumber: string;
    amount: number;
    totalInstallments: number;
    installmentAmount: number;
    firstDeductionDate?: string | Date;
  }>;
  cashPayout?: {
    movementId: string;
    amount: number;
    receiptNo: string | null;
    createdAt: string | Date;
    shiftIsOpen: boolean;
  } | null;
}

interface WeeklyReceiptA4Props {
  settlement: SettlementEmployeeData;
  period: {
    startDate: string;
    endDate: string;
  };
}

export function WeeklyReceiptA4({ settlement, period }: WeeklyReceiptA4Props) {
  if (!settlement) return null;

  const totalInWords = numberToWordsPYG(settlement.netPayable);

  // Formato de fechas para el periodo
  const formatDateStr = (dStr: string) => {
    if (!dStr) return '';
    const parts = dStr.split('-');
    if (parts.length === 3) {
      return `${parts[2]}/${parts[1]}/${parts[0]}`;
    }
    const d = new Date(dStr);
    return d.toLocaleDateString('es-PY', { day: '2-digit', month: '2-digit', year: 'numeric' });
  };

  const periodLabel = `Semana del ${formatDateStr(period.startDate)} al ${formatDateStr(period.endDate)}`;
  const emissionDate = new Date().toLocaleDateString('es-PY', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });

  const renderSingleReceipt = (copyType: 'ORIGINAL' | 'DUPLICADO') => {
    const isOriginal = copyType === 'ORIGINAL';

    return (
      <div className="relative border border-black py-3 pr-3 pl-6 bg-white text-black font-sans text-[10px] leading-snug flex flex-col justify-between h-[135mm] max-h-[135mm] box-border overflow-hidden">
        {/* Banda lateral para archivo */}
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
          Original - Control Interno Administración Depósito
        </div>

        {/* ================= BLOQUE 1: CABECERA ================= */}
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

          <div className="text-right flex flex-col items-end min-w-[210px]">
            <div
              data-pdf-badge
              className="inline-flex items-center justify-center text-center text-[7.5px] font-mono font-bold tracking-widest leading-normal px-2.5 py-1.5 border border-black uppercase bg-neutral-100"
            >
              ORIGINAL (CONTROL INTERNO)
            </div>
            <div className="text-xs font-black uppercase tracking-wider text-black mt-1">
              RECIBO DE SALARIO SEMANAL
            </div>
            <div className="text-[8.5px] font-bold text-neutral-800 font-mono">
              {periodLabel}
            </div>
            <div className="text-[8px] font-mono text-neutral-600 mt-0.5">
              Fecha de Emisión: {emissionDate}
            </div>
          </div>
        </div>

        {/* ================= BLOQUE 2: DATOS DEL FUNCIONARIO ================= */}
        <div className="border-b border-black text-[9px] grid grid-cols-12 py-1.5 gap-y-1">
          <div className="col-span-7">
            <span className="font-bold">Funcionario: </span>
            <span className="font-semibold uppercase">{settlement.lastName}, {settlement.firstName}</span>
          </div>
          <div className="col-span-5 text-right">
            <span className="font-bold">Cédula de Identidad N°: </span>
            <span className="font-mono font-bold">{settlement.documentNumber || 'S/D'}</span>
          </div>

          <div className="col-span-7">
            <span className="font-bold">Cargo / Función: </span>
            <span className="font-medium">{settlement.jobTitle || 'Operativo de Depósito'}</span>
          </div>
          <div className="col-span-5 text-right">
            <span className="font-bold">Legajo / Código: </span>
            <span className="font-mono font-bold">{settlement.code}</span>
          </div>
        </div>

        {/* ================= BLOQUE 3: CUADRO DE HABERES Y DESCUENTOS POR VALES ================= */}
        <div className="flex-1 py-1.5 flex flex-col justify-between">
          <div className="border border-black">
            <div data-pdf-row className="bg-neutral-100 border-b border-black grid grid-cols-12 text-[8px] font-bold font-mono py-1.5 px-2 leading-normal uppercase">
              <div className="col-span-6">Concepto / Detalle</div>
              <div className="col-span-2 text-center">Fecha Vale</div>
              <div className="col-span-2 text-right">Haberes (+)</div>
              <div className="col-span-2 text-right">Vales / Deduc. (-)</div>
            </div>

            {/* Fila: Salario Semanal Base */}
            <div data-pdf-row className="grid grid-cols-12 text-[8.5px] font-mono py-1.5 px-2 leading-normal border-b border-neutral-300 items-center">
              <div className="col-span-6 font-semibold">Salario Semanal Convenido</div>
              <div className="col-span-2 text-center text-neutral-500">—</div>
              <div className="col-span-2 text-right font-bold text-black">
                {formatCurrencyPYG(settlement.weeklySalary)}
              </div>
              <div className="col-span-2 text-right text-neutral-400">0</div>
            </div>

            {/* Filas: Vales / Adelantos Retirados en la Semana */}
            {settlement.advances.length === 0 ? (
              <div className="py-2 text-center text-[8px] font-mono text-neutral-500 italic border-b border-neutral-300">
                (Sin adelantos ni vales registrados en la semana)
              </div>
            ) : (
              settlement.advances.map((adv, idx) => {
                const advDate = new Date(adv.requestDate);
                const dFmt = advDate.toLocaleDateString('es-PY', {
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                });
                return (
                  <div
                    key={adv.id || idx}
                    data-pdf-row
                    className="grid grid-cols-12 text-[8px] font-mono py-1.5 px-2 leading-normal border-b border-neutral-200 items-center"
                  >
                    <div className="col-span-6 text-neutral-800">
                      &bull; Vale en Efectivo: <span className="font-sans italic">{adv.reason}</span>
                    </div>
                    <div className="col-span-2 text-center font-bold text-neutral-700">
                      {dFmt}
                    </div>
                    <div className="col-span-2 text-right text-neutral-400">0</div>
                    <div className="col-span-2 text-right font-bold text-red-700">
                      -{formatCurrencyPYG(adv.amount)}
                    </div>
                  </div>
                );
              })
            )}

            {/* Filas: Cuotas de Préstamo al Personal */}
            {settlement.loanDeductions && settlement.loanDeductions.length > 0 && (
              settlement.loanDeductions.map((loan, idx) => (
                <div
                  key={loan.installmentId || idx}
                  data-pdf-row
                  className="grid grid-cols-12 text-[8px] font-mono py-1.5 px-2 leading-normal border-b border-neutral-200 items-center bg-amber-50/40"
                >
                  <div className="col-span-6 text-neutral-800">
                    &bull; <strong>Préstamo {loan.loanNumber}:</strong> Cuota {loan.installmentNumber} de {loan.totalInstallments} (Saldo rest: {formatCurrencyPYG(loan.remainingBalance)})
                  </div>
                  <div className="col-span-2 text-center font-bold text-amber-800">
                    Cuota {loan.installmentNumber}/{loan.totalInstallments}
                  </div>
                  <div className="col-span-2 text-right text-neutral-400">0</div>
                  <div className="col-span-2 text-right font-bold text-red-700">
                    -{formatCurrencyPYG(loan.amount)}
                  </div>
                </div>
              ))
            )}

            {/* Fila: Refinanciación de Sobregiro a Cuotas en este período */}
            {settlement.hasFinancedOverdraft && settlement.financedOverdraftAmount && settlement.financedOverdraftAmount > 0 && (
              <div data-pdf-row className="grid grid-cols-12 text-[8px] font-mono py-1.5 px-2 leading-normal border-b border-neutral-200 items-center bg-purple-50/50">
                <div className="col-span-6 text-purple-900">
                  &bull; <strong>Refinanciación de Sobregiro a Cuotas:</strong>{' '}
                  {settlement.financedLoans && settlement.financedLoans.length > 0
                    ? settlement.financedLoans
                      .map((fl: any) => {
                        const startStr = fl.firstDeductionDate
                          ? new Date(fl.firstDeductionDate).toLocaleDateString('es-PY', {
                            day: '2-digit',
                            month: '2-digit',
                            year: 'numeric',
                            timeZone: 'UTC',
                          })
                          : null;
                        return `${fl.loanNumber ? `(${fl.loanNumber}) ` : ''}${startStr ? `A amortizar desde el ${startStr}` : 'A amortizar desde la prox. semana'
                          }`;
                      })
                      .join(' / ')
                    : 'A amortizar desde la prox. semana'}
                </div>
                <div className="col-span-2 text-center font-bold text-purple-800">
                  Refinanciado
                </div>
                <div className="col-span-2 text-right font-bold text-purple-700">
                  +{formatCurrencyPYG(settlement.financedOverdraftAmount)}
                </div>
                <div className="col-span-2 text-right text-neutral-400">0</div>
              </div>
            )}

            {/* Fila de Totales de Haberes y Vales / Deducciones */}
            <div data-pdf-row className="bg-neutral-50 grid grid-cols-12 text-[8.5px] font-mono font-bold py-1.5 px-2 leading-normal border-t border-black items-center">
              <div className="col-span-8 text-right uppercase">Subtotales / Total Deducciones:</div>
              <div className="col-span-2 text-right text-black">
                {formatCurrencyPYG(settlement.weeklySalary + (settlement.hasFinancedOverdraft ? (settlement.financedOverdraftAmount || 0) : 0))}
              </div>
              <div className="col-span-2 text-right text-red-700">
                -{formatCurrencyPYG((settlement.totalAdvances || 0) + (settlement.totalLoans || 0))}
              </div>
            </div>
          </div>

          {/* ================= BLOQUE 4: TOTAL NETO A COBRAR ================= */}
          <div className="mt-1.5 p-2 bg-neutral-100 border border-black flex items-center justify-between">
            <div className="text-[8px] font-mono">
              <span className="font-bold text-black">SON GUARANÍES: </span>
              <span className="font-extrabold text-neutral-900 uppercase">{totalInWords} GUARANÍES.-</span>
            </div>
            <div className="text-right">
              <span className="text-[8px] font-mono font-bold block uppercase text-neutral-700">LÍQUIDO A COBRAR:</span>
              <span className="text-sm font-black font-mono text-black">
                {formatCurrencyPYG(settlement.netPayable)}
              </span>
            </div>
          </div>
        </div>

        {/* ================= BLOQUE 5: CLÁUSULA DE CONFORMIDAD Y FIRMAS ================= */}
        <div className="border-t border-black pt-1 mt-1 text-[7.5px] text-neutral-800 leading-tight">
          <p className="italic text-justify">
            Recibí de <strong>DOME E.A.S. (Depósito 4 de Marzo)</strong> la cantidad neta indicada de <strong>{formatCurrencyPYG(settlement.netPayable)}</strong> en concepto de pago de mis haberes de la semana correspondiente, manifestando mi expresa conformidad con los descuentos de adelantos y vales precedentemente detallados, no teniendo reclamo alguno que formular.
          </p>

          <div className="grid grid-cols-2 gap-8 pt-6 pb-1 text-center font-mono text-[8px]">
            <div>
              <div className="border-t border-black pt-0.5">
                <span className="font-bold block uppercase">Firma del Funcionario</span>
                <span className="text-[7.5px] text-neutral-700 font-sans">
                  Aclaración: {settlement.firstName} {settlement.lastName} &bull; C.I.: {settlement.documentNumber}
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
    );
  };

  return (
    <div
      id="printable-weekly-receipt"
      className="w-[210mm] max-w-[210mm] min-h-[155mm] mx-auto bg-white p-0 box-border flex flex-col justify-between overflow-hidden select-none"
    >
      <style dangerouslySetInnerHTML={{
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
          #printable-weekly-receipt {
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
      `}} />

      {/* Impresión Única: 1 Recibo Original (Control Interno) en la parte superior de la A4 */}
      <div className="w-full h-[148.5mm] max-h-[148.5mm] box-border px-[8mm] pt-[6mm] pb-[4mm] flex flex-col justify-between relative">
        {renderSingleReceipt('ORIGINAL')}
      </div>
    </div>
  );
}

