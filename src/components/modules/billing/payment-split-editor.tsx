'use client';

import React from 'react';
import { Plus, Trash2, CheckCircle2, AlertCircle } from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import {
  PaymentSplitItem,
  PAYMENT_METHOD_LABELS,
  SINGLE_PAYMENT_METHODS,
  SinglePaymentMethod,
} from '@/shared/utils/payment-breakdown';

export interface PaymentSplitDraft {
  method: SinglePaymentMethod;
  amount: string;
  reference: string;
}

export function createDefaultPaymentSplits(): PaymentSplitDraft[] {
  return [
    { method: 'EFECTIVO', amount: '', reference: '' },
    { method: 'TRANSFERENCIA_BANCARIA', amount: '', reference: '' },
  ];
}

export function validateAndNormalizeSplits(
  splits: PaymentSplitDraft[],
  expectedTotal: number,
  options?: { requireTransferReference?: boolean }
): { ok: true; items: PaymentSplitItem[]; derivedReference: string | null } | { ok: false; title: string; message: string } {
  const active = splits
    .map((s) => ({
      method: s.method,
      amount: Math.round(Number(s.amount) || 0),
      reference: s.reference.trim() || null,
    }))
    .filter((s) => s.amount > 0);

  if (active.length < 2) {
    return {
      ok: false,
      title: 'Pago Mixto Incompleto',
      message: 'Cargá montos mayores a cero en al menos 2 medios de pago (ej. Efectivo + Transferencia o Tarjeta).',
    };
  }

  const assigned = active.reduce((sum, s) => sum + s.amount, 0);
  if (Math.abs(assigned - expectedTotal) > 1) {
    const diff = expectedTotal - assigned;
    return {
      ok: false,
      title: 'Los Montos No Coinciden',
      message:
        diff > 0
          ? `Faltan ${formatCurrencyPYG(diff)} para completar el total de ${formatCurrencyPYG(expectedTotal)}.`
          : `Los tramos exceden por ${formatCurrencyPYG(Math.abs(diff))} al total de ${formatCurrencyPYG(expectedTotal)}.`,
    };
  }

  if (active.some((s) => s.method === 'CHEQUE' && !s.reference)) {
    return {
      ok: false,
      title: 'N° de Cheque Requerido',
      message: 'Para el tramo pagado con Cheque al Día debés ingresar el N° de cheque o banco emisor.',
    };
  }

  if (
    options?.requireTransferReference &&
    active.some((s) => s.method === 'TRANSFERENCIA_BANCARIA' && !s.reference)
  ) {
    return {
      ok: false,
      title: 'N° de Comprobante SIPAP Requerido',
      message: 'Para el tramo por Transferencia SIPAP debés cargar el N° de comprobante antes de confirmar.',
    };
  }

  const refItem =
    active.find((s) => s.method === 'TRANSFERENCIA_BANCARIA' && s.reference) ||
    active.find((s) => s.reference);

  return {
    ok: true,
    items: active,
    derivedReference: refItem?.reference || null,
  };
}

interface PaymentSplitEditorProps {
  totalAmount: number;
  splits: PaymentSplitDraft[];
  onChange: (next: PaymentSplitDraft[]) => void;
  maxRows?: number;
  requireTransferReference?: boolean;
}

export function PaymentSplitEditor({
  totalAmount,
  splits,
  onChange,
  maxRows = 4,
  requireTransferReference = false,
}: PaymentSplitEditorProps) {
  const assignedTotal = splits.reduce((sum, s) => sum + Math.max(0, Math.round(Number(s.amount) || 0)), 0);
  const remaining = Math.round(totalAmount) - assignedTotal;
  const isBalanced = totalAmount > 0 && Math.abs(remaining) <= 1 && splits.filter((s) => Number(s.amount) > 0).length >= 2;

  const handleAmountChange = (index: number, rawVal: string) => {
    const next = splits.map((item, i) => (i === index ? { ...item, amount: rawVal } : item));

    // Conveniencia automática cuando hay exactamente 2 filas
    if (splits.length === 2 && totalAmount > 0) {
      const numeric = Math.round(Number(rawVal) || 0);
      const otherIdx = index === 0 ? 1 : 0;
      if (rawVal.trim() !== '' && numeric > 0 && numeric < totalAmount) {
        if (index === 0 || !splits[0].amount.trim()) {
          next[otherIdx] = { ...next[otherIdx], amount: String(Math.round(totalAmount - numeric)) };
        }
      }
    }

    onChange(next);
  };

  const handleCompleteRemainder = (index: number) => {
    const otherSum = splits.reduce(
      (sum, s, i) => (i === index ? sum : sum + Math.max(0, Math.round(Number(s.amount) || 0))),
      0
    );
    const fill = Math.max(0, Math.round(totalAmount) - otherSum);
    onChange(splits.map((s, i) => (i === index ? { ...s, amount: String(fill) } : s)));
  };

  const handleAddRow = () => {
    if (splits.length >= maxRows) return;
    const used = new Set(splits.map((s) => s.method));
    const fallbackOrder: SinglePaymentMethod[] = [
      'TARJETA_CREDITO',
      'TARJETA_DEBITO',
      'TRANSFERENCIA_BANCARIA',
      'EFECTIVO',
      'CHEQUE',
      'BILLETERA_ELECTRONICA',
    ];
    const nextMethod = fallbackOrder.find((m) => !used.has(m)) || 'TARJETA_CREDITO';
    onChange([...splits, { method: nextMethod, amount: remaining > 0 ? String(remaining) : '', reference: '' }]);
  };

  return (
    <div className="p-2.5 rounded-lg bg-indigo-500/10 border border-indigo-500/30 space-y-2 animate-in fade-in duration-150">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-mono font-bold text-indigo-300 uppercase">
          Desglose de Pago Dividido
        </span>
        {splits.length < maxRows && (
          <button
            type="button"
            onClick={handleAddRow}
            className="text-[10px] font-mono text-indigo-300 hover:text-white bg-indigo-500/20 hover:bg-indigo-500/35 border border-indigo-500/40 px-2 py-0.5 rounded flex items-center gap-1 transition-colors"
          >
            <Plus className="w-3 h-3" />
            <span>Agregar otro medio</span>
          </button>
        )}
      </div>

      <div className="space-y-2">
        {splits.map((row, idx) => {
          const needsRef = row.method !== 'EFECTIVO';
          const isCheque = row.method === 'CHEQUE';
          return (
            <div
              key={idx}
              className="p-2 rounded-md bg-[#0d121c] border border-card-border space-y-1.5"
            >
              <div className="grid grid-cols-12 gap-1.5 items-center">
                <div className="col-span-6">
                  <select
                    value={row.method}
                    onChange={(e) => {
                      const nextMethod = e.target.value as SinglePaymentMethod;
                      onChange(
                        splits.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                method: nextMethod,
                                reference: nextMethod === 'EFECTIVO' ? '' : item.reference,
                              }
                            : item
                        )
                      );
                    }}
                    className="w-full bg-card border border-card-border rounded px-2 py-1.5 text-[11px] text-foreground font-medium focus:outline-none focus:border-indigo-400"
                  >
                    {SINGLE_PAYMENT_METHODS.map((m) => (
                      <option key={m} value={m}>
                        {PAYMENT_METHOD_LABELS[m]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className={splits.length > 2 ? 'col-span-5' : 'col-span-6'}>
                  <div className="relative flex items-center">
                    <input
                      type="number"
                      min="0"
                      step="1"
                      value={row.amount}
                      onChange={(e) => handleAmountChange(idx, e.target.value)}
                      onFocus={(e) => e.target.select()}
                      placeholder="Monto Gs."
                      className="w-full bg-card border border-card-border rounded px-2 py-1.5 font-mono font-bold text-xs text-foreground focus:outline-none focus:border-indigo-400 [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                    />
                    {remaining > 0 && (
                      <button
                        type="button"
                        onClick={() => handleCompleteRemainder(idx)}
                        className="ml-1 shrink-0 text-[9px] font-mono px-1.5 py-1 rounded bg-indigo-500/20 hover:bg-indigo-500/35 text-indigo-300 border border-indigo-500/30"
                        title="Completar con el saldo restante"
                      >
                        Resto
                      </button>
                    )}
                  </div>
                </div>

                {splits.length > 2 && (
                  <div className="col-span-1 flex justify-end">
                    <button
                      type="button"
                      onClick={() => onChange(splits.filter((_, i) => i !== idx))}
                      className="p-1 rounded text-red-400 hover:bg-red-500/15 transition-colors"
                      title="Quitar medio de pago"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}
              </div>

              {needsRef && (
                <input
                  type="text"
                  value={row.reference}
                  onChange={(e) =>
                    onChange(
                      splits.map((item, i) => (i === idx ? { ...item, reference: e.target.value } : item))
                    )
                  }
                  placeholder={
                    isCheque
                      ? 'N° de Cheque / Banco Emisor * (Obligatorio)'
                      : row.method === 'TRANSFERENCIA_BANCARIA'
                      ? requireTransferReference
                        ? 'N° Comprobante SIPAP * (Obligatorio)'
                        : 'N° Comprobante SIPAP (opcional si transfiere al recibir)'
                      : 'N° Autorización / Comprobante (opcional)'
                  }
                  className={`w-full bg-card border rounded px-2 py-1 text-[10.5px] font-mono text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-indigo-400 ${
                    requireTransferReference &&
                    row.method === 'TRANSFERENCIA_BANCARIA' &&
                    !row.reference.trim()
                      ? 'border-blue-500/60'
                      : 'border-card-border'
                  }`}
                />
              )}
            </div>
          );
        })}
      </div>

      {/* Barra resumen de cuadre */}
      <div
        className={`px-2.5 py-1.5 rounded border text-[10.5px] font-mono flex flex-wrap items-center justify-between gap-2 ${
          isBalanced
            ? 'bg-emerald-500/15 border-emerald-500/35 text-emerald-300'
            : 'bg-amber-500/10 border-amber-500/35 text-amber-300'
        }`}
      >
        <span className="flex items-center gap-1 font-semibold">
          {isBalanced ? (
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
          ) : (
            <AlertCircle className="w-3.5 h-3.5 text-amber-400 shrink-0" />
          )}
          <span>Asignado: {formatCurrencyPYG(assignedTotal)}</span>
        </span>
        <span>
          {remaining === 0 && isBalanced ? (
            <strong>Cuadrado</strong>
          ) : remaining > 0 ? (
            <>Faltan: <strong>{formatCurrencyPYG(remaining)}</strong></>
          ) : remaining < 0 ? (
            <>Excede por: <strong>{formatCurrencyPYG(Math.abs(remaining))}</strong></>
          ) : (
            <>Cargá al menos 2 medios</>
          )}
        </span>
      </div>
    </div>
  );
}
