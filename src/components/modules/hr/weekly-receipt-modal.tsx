'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  Printer,
  FileText,
  FileDown,
  Loader2,
  Wallet,
  CheckCircle2,
  Landmark,
  AlertCircle,
  RotateCcw,
} from 'lucide-react';
import { WeeklyReceiptA4, SettlementEmployeeData } from './weekly-receipt-a4';
import { printElementById } from '@/shared/utils/print-html';
import { downloadElementAsPdf } from '@/shared/utils/pdf-export';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { useAuth } from '@/lib/auth/auth-context';
import { useCustomDialog } from '@/components/common/custom-dialog-provider';

interface WeeklyReceiptModalProps {
  settlement: SettlementEmployeeData | null;
  period: {
    startDate: string;
    endDate: string;
  };
  isOpen: boolean;
  onClose: () => void;
  onCashPayoutUpdated?: () => Promise<void> | void;
  isWeekClosed?: boolean;
}

export function WeeklyReceiptModal({
  settlement,
  period,
  isOpen,
  onClose,
  onCashPayoutUpdated,
  isWeekClosed = false,
}: WeeklyReceiptModalProps) {
  const { user } = useAuth();
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN';
  const { alert: customAlert, confirm: customConfirm } = useCustomDialog();

  const [exportingPdf, setExportingPdf] = useState(false);
  const [processingCash, setProcessingCash] = useState(false);
  const [localCashPayout, setLocalCashPayout] = useState<SettlementEmployeeData['cashPayout']>(null);
  const [markedNonCash, setMarkedNonCash] = useState(false);
  const [pendingAction, setPendingAction] = useState<'print' | 'pdf' | null>(null);

  const periodKey = `${period.startDate}_${period.endDate}`;
  const nonCashStorageKey = settlement ? `weekly_noncash_${periodKey}_${settlement.id}` : '';

  useEffect(() => {
    if (!isOpen || !settlement) return;
    setLocalCashPayout(settlement.cashPayout || null);
    setPendingAction(null);
    try {
      const saved = localStorage.getItem(`weekly_noncash_${periodKey}_${settlement.id}`);
      setMarkedNonCash(saved === '1');
    } catch {
      setMarkedNonCash(false);
    }
  }, [isOpen, settlement, periodKey]);

  if (!isOpen || !settlement) return null;

  const baseFileName = `Recibo_Semanal_${settlement.firstName}_${settlement.lastName}`;
  const netAmount = Math.round(Number(settlement.netPayable || 0));
  const activeCashPayout = localCashPayout ?? settlement.cashPayout ?? null;
  const needsCashDecision = !isWeekClosed && netAmount > 0 && !activeCashPayout && !markedNonCash;

  const executePrint = () => {
    printElementById('printable-weekly-receipt', {
      paperSize: 'A4',
      title: baseFileName,
      pageMargin: '0',
    });
  };

  const executeDownloadPdf = async () => {
    setExportingPdf(true);
    try {
      await downloadElementAsPdf('printable-weekly-receipt', {
        fileName: baseFileName,
        paperSize: 'A4',
      });
    } finally {
      setExportingPdf(false);
    }
  };

  const handleConfirmDeductFromCash = async (afterAction: 'print' | 'pdf' | null = null) => {
    if (processingCash || netAmount <= 0) return;
    setProcessingCash(true);
    try {
      const res = await fetch('/api/v1/hr/settlements/cash-payout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: settlement.id,
          startDate: period.startDate,
          endDate: period.endDate,
          amount: netAmount,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        await customAlert({
          title: 'No se pudo descontar de Caja',
          message:
            json.error?.message ||
            'Verificá que exista un turno de caja abierto en Control de Cajas antes de descontar efectivo.',
          variant: 'danger',
        });
        return;
      }

      setLocalCashPayout(json.data);
      setMarkedNonCash(false);
      setPendingAction(null);
      try {
        if (nonCashStorageKey) localStorage.removeItem(nonCashStorageKey);
      } catch {
        // Ignorar errores de almacenamiento local
      }

      if (onCashPayoutUpdated) {
        await onCashPayoutUpdated();
      }

      if (afterAction === 'print') {
        executePrint();
      } else if (afterAction === 'pdf') {
        await executeDownloadPdf();
      }
    } catch {
      await customAlert({
        title: 'Error de Red',
        message: 'No se pudo conectar con el servidor para registrar el egreso en Caja.',
        variant: 'danger',
      });
    } finally {
      setProcessingCash(false);
    }
  };

  const handleConfirmNonCash = async (afterAction: 'print' | 'pdf' | null = null) => {
    setMarkedNonCash(true);
    setPendingAction(null);
    try {
      if (nonCashStorageKey) localStorage.setItem(nonCashStorageKey, '1');
    } catch {
      // Ignorar errores de almacenamiento local
    }

    if (afterAction === 'print') {
      executePrint();
    } else if (afterAction === 'pdf') {
      await executeDownloadPdf();
    }
  };

  const handleRevertCashPayout = async () => {
    if (!activeCashPayout || processingCash) return;
    const ok = await customConfirm({
      title: 'Anular Descuento de Caja',
      message: `¿Querés anular el egreso de ${formatCurrencyPYG(activeCashPayout.amount)} de la Caja abierta para ${settlement.firstName} ${settlement.lastName}?`,
      confirmText: 'Sí, Anular Egreso',
      cancelText: 'Cancelar',
      variant: 'warning',
    });
    if (!ok) return;

    setProcessingCash(true);
    try {
      const res = await fetch(
        `/api/v1/hr/settlements/cash-payout?movementId=${encodeURIComponent(activeCashPayout.movementId)}`,
        { method: 'DELETE' }
      );
      const json = await res.json();
      if (!res.ok || !json.success) {
        await customAlert({
          title: 'No se pudo anular',
          message: json.error?.message || 'Error al revertir el movimiento de Caja.',
          variant: 'danger',
        });
        return;
      }
      setLocalCashPayout(null);
      if (onCashPayoutUpdated) {
        await onCashPayoutUpdated();
      }
    } finally {
      setProcessingCash(false);
    }
  };

  const handleRequestPrint = () => {
    if (needsCashDecision) {
      setPendingAction('print');
      return;
    }
    executePrint();
  };

  const handleRequestPdf = () => {
    if (needsCashDecision) {
      setPendingAction('pdf');
      return;
    }
    executeDownloadPdf();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
      <div className="relative w-full max-w-4xl bg-card border border-card-border rounded-xl shadow-2xl overflow-hidden my-auto animate-in fade-in zoom-in-95 duration-150">
        {/* Cabecera del Modal (No imprimible) */}
        <div className="p-4 border-b border-card-border bg-[#0b0e14] flex flex-wrap items-center justify-between gap-2 no-print">
          <div className="flex items-center gap-2">
            <FileText className="w-4 h-4 text-primary" />
            <div>
              <h3 className="text-sm font-semibold text-foreground">
                Recibo Semanal de Salarios & Vales — Original Único (Control Interno)
              </h3>
              <p className="text-[11px] text-muted-foreground font-mono">
                {settlement.firstName} {settlement.lastName} &bull; C.I.: {settlement.documentNumber}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={exportingPdf || processingCash}
              onClick={handleRequestPdf}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#0d121c] border border-sky-500/40 text-sky-300 hover:bg-[#172133] text-xs font-semibold shadow transition-colors disabled:opacity-50"
            >
              {exportingPdf ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <FileDown className="w-3.5 h-3.5" />}
              <span>Descargar PDF</span>
            </button>
            <button
              type="button"
              disabled={processingCash}
              onClick={handleRequestPrint}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-md transition-colors disabled:opacity-50"
            >
              <Printer className="w-3.5 h-3.5" />
              <span>Imprimir Recibo Único</span>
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

        {/* Control de Salida de Efectivo de Caja (No imprimible) */}
        <div className="px-4 py-2.5 border-b border-card-border bg-[#090d15] no-print">
          {netAmount <= 0 ? (
            <div className="text-[11px] font-mono text-muted-foreground flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 text-neutral-400 shrink-0" />
              <span>Neto a cobrar Gs. 0 — no genera salida de efectivo en Caja.</span>
            </div>
          ) : activeCashPayout ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-emerald-300 font-mono">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span>
                  <strong>Descontado del Efectivo de Caja:</strong>{' '}
                  {formatCurrencyPYG(activeCashPayout.amount)} (no volverá a descontar al reimprimir).
                </span>
              </div>
              {isAdmin && activeCashPayout.shiftIsOpen && !isWeekClosed && (
                <button
                  type="button"
                  disabled={processingCash}
                  onClick={handleRevertCashPayout}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-amber-500/35 bg-amber-500/10 hover:bg-amber-500/20 text-amber-300 text-[11px] font-mono transition-colors disabled:opacity-50"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Anular egreso de Caja</span>
                </button>
              )}
            </div>
          ) : isWeekClosed ? (
            <div className="text-[11px] font-mono text-emerald-300 flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                <strong>Semana Pagada y Finalizada:</strong> no se permiten nuevos egresos de Caja para evitar pagos duplicados (reabrí la semana solo si necesitás corregir).
              </span>
            </div>
          ) : markedNonCash ? (
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-sky-300 font-mono">
                <Landmark className="w-4 h-4 text-sky-400 shrink-0" />
                <span>
                  <strong>Pagado por Transferencia / Fuera de Caja:</strong> no descontó efectivo del cajón.
                </span>
              </div>
              <button
                type="button"
                disabled={processingCash}
                onClick={() => handleConfirmDeductFromCash(null)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-emerald-500/40 bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 text-[11px] font-mono font-semibold transition-colors disabled:opacity-50"
              >
                <Wallet className="w-3 h-3" />
                <span>Cambiar y descontar {formatCurrencyPYG(netAmount)} de Caja</span>
              </button>
            </div>
          ) : (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-200 font-mono">
                <Wallet className="w-4 h-4 text-amber-400 shrink-0" />
                <span>
                  ¿El saldo a cobrar (<strong className="text-foreground">{formatCurrencyPYG(netAmount)}</strong>) salió del efectivo de la Caja?
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={processingCash}
                  onClick={() => handleConfirmDeductFromCash(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold transition-colors disabled:opacity-50"
                >
                  {processingCash ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wallet className="w-3 h-3" />}
                  <span>Sí, salió de Caja</span>
                </button>
                <button
                  type="button"
                  disabled={processingCash}
                  onClick={() => handleConfirmNonCash(null)}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded bg-[#141c2b] border border-card-border hover:border-sky-400 text-sky-300 text-[11px] font-semibold transition-colors disabled:opacity-50"
                >
                  <Landmark className="w-3 h-3" />
                  <span>No salió de Caja (Transferencia)</span>
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Pregunta obligatoria al pulsar Imprimir / Descargar PDF si aún no eligió origen de fondos */}
        {pendingAction && needsCashDecision && (
          <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 no-print">
            <div className="w-full max-w-md bg-card border border-amber-500/40 rounded-xl shadow-2xl overflow-hidden text-xs">
              <div className="px-4 py-3 bg-amber-500/10 border-b border-amber-500/25 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-amber-400" />
                  <h4 className="text-sm font-bold text-foreground">Confirmar Origen del Pago</h4>
                </div>
                <button
                  type="button"
                  onClick={() => setPendingAction(null)}
                  className="text-muted-foreground hover:text-foreground"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-4 space-y-3">
                <p className="text-foreground leading-relaxed">
                  Antes de {pendingAction === 'print' ? 'imprimir el recibo' : 'descargar el PDF'} de{' '}
                  <strong>{settlement.firstName} {settlement.lastName}</strong>:
                </p>

                <div className="p-3 rounded-lg bg-[#0d121c] border border-card-border font-mono flex items-center justify-between">
                  <span className="text-muted-foreground">Saldo neto pagado:</span>
                  <strong className="text-sm text-emerald-400">{formatCurrencyPYG(netAmount)}</strong>
                </div>

                <p className="text-[11px] text-muted-foreground font-mono">
                  ¿Este dinero salió del efectivo de la Caja del día?
                </p>

                <div className="space-y-2 pt-1">
                  <button
                    type="button"
                    disabled={processingCash}
                    onClick={() => handleConfirmDeductFromCash(pendingAction)}
                    className="w-full py-2.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    {processingCash ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wallet className="w-4 h-4" />}
                    <span>
                      Sí, salió de la Caja (Descontar y {pendingAction === 'print' ? 'Imprimir' : 'Descargar PDF'})
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={processingCash}
                    onClick={() => handleConfirmNonCash(pendingAction)}
                    className="w-full py-2.5 px-3 rounded-lg bg-[#0d121c] border border-sky-500/40 hover:bg-sky-500/15 text-sky-300 font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-50"
                  >
                    <Landmark className="w-4 h-4" />
                    <span>
                      No salió de la Caja — Transferencia / Fuera de Caja ({pendingAction === 'print' ? 'Solo Imprimir' : 'Solo PDF'})
                    </span>
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Contenido Visualizador del Recibo A4 */}
        <div className="p-4 bg-[#06080d] overflow-auto max-h-[82vh]">
          <div className="w-fit mx-auto bg-white rounded-sm shadow-2xl overflow-hidden border border-neutral-300">
            <WeeklyReceiptA4 settlement={settlement} period={period} />
          </div>
        </div>
      </div>
    </div>
  );
}
