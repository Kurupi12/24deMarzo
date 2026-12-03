'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Gift,
  Calendar,
  Search,
  CheckCircle2,
  Printer,
  Trash2,
  Banknote,
  Landmark,
  X,
  Loader2,
  AlertCircle,
  ShieldCheck,
} from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { useAuth } from '@/lib/auth/auth-context';
import { useCustomDialog } from '@/components/common/custom-dialog-provider';
import { DateInputPY } from '@/components/common/date-input-py';
import { AguinaldoReceiptModal, AguinaldoReceiptData } from './aguinaldo-receipt-a4';

function formatIsoDMY(val: string | Date): string {
  const iso = typeof val === 'string' ? val.slice(0, 10) : new Date(val).toISOString().slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return String(val || '');
  return `${m[3]}/${m[2]}/${m[1]}`;
}

interface AguinaldoEmployeeRow {
  employeeId: string;
  code: string;
  firstName: string;
  lastName: string;
  documentNumber: string;
  jobTitle: string;
  department: string;
  hireDate: string;
  weeklySalary: number;
  baseSalary: number;
  dailyRate: number;
  periodStart: string;
  periodEnd: string;
  daysWorkedInYear: number;
  annualEarnedSuggested: number;
  absenceDaysSuggested: number;
  absenceDeductionSuggested: number;
  netEarnedSuggested: number;
  aguinaldoSuggested: number;
  payment: {
    id: string;
    receiptNumber: string;
    year: number;
    periodStart: string;
    periodEnd: string;
    annualEarned: number;
    absenceDays: number;
    absenceDeduction: number;
    netEarned: number;
    amount: number;
    paymentMethod: 'EFECTIVO' | 'TRANSFERENCIA_BANCARIA';
    paymentReference?: string | null;
    notes?: string | null;
    paidAt: string;
    paidBy?: { id: string; name: string } | null;
  } | null;
}

export function AguinaldoPanel() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN';
  const { alert: customAlert, confirm: customConfirm } = useCustomDialog();

  const currentYear = new Date().getFullYear();
  const [year, setYear] = useState<number>(currentYear);
  const [rows, setRows] = useState<AguinaldoEmployeeRow[]>([]);
  const [summary, setSummary] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');

  // Modal de liquidación y pago individual
  const [payTarget, setPayTarget] = useState<AguinaldoEmployeeRow | null>(null);
  const [periodStart, setPeriodStart] = useState('');
  const [periodEnd, setPeriodEnd] = useState('');
  const [annualEarnedInput, setAnnualEarnedInput] = useState<string>('');
  const [absenceDaysInput, setAbsenceDaysInput] = useState<string>('0');
  const [absenceDeductionInput, setAbsenceDeductionInput] = useState<string>('0');
  const [finalAmountInput, setFinalAmountInput] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<'EFECTIVO' | 'TRANSFERENCIA_BANCARIA'>('EFECTIVO');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Visor de recibo A4
  const [receiptData, setReceiptData] = useState<AguinaldoReceiptData | null>(null);

  const fetchAguinaldo = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/v1/hr/aguinaldo?year=${year}`);
      const json = await res.json();
      if (json.success && json.data) {
        setRows(json.data.employees || []);
        setSummary(json.data.summary || null);
      } else {
        setErrorMsg(json.error?.message || 'No se pudo cargar la liquidación de aguinaldos.');
      }
    } catch {
      setErrorMsg('Error de conexión al consultar los aguinaldos.');
    } finally {
      setLoading(false);
    }
  }, [year]);

  useEffect(() => {
    fetchAguinaldo();
  }, [fetchAguinaldo]);

  useEffect(() => {
    if (!payTarget) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [payTarget]);

  const openPayModal = (row: AguinaldoEmployeeRow) => {
    setPayTarget(row);
    setPeriodStart(row.periodStart);
    setPeriodEnd(row.periodEnd);
    setAnnualEarnedInput(String(row.annualEarnedSuggested));
    setAbsenceDaysInput(String(row.absenceDaysSuggested));
    setAbsenceDeductionInput(String(row.absenceDeductionSuggested));
    setFinalAmountInput(String(row.aguinaldoSuggested));
    setPaymentMethod('EFECTIVO');
    setPaymentReference('');
    setNotes('');
  };

  const recalculateFromInputs = (
    nextAnnualStr: string,
    nextDaysStr: string,
    nextDeductionStr?: string
  ) => {
    if (!payTarget) return;
    const annual = Math.max(0, Number(nextAnnualStr) || 0);
    const days = Math.max(0, Math.round(Number(nextDaysStr) || 0));
    const deduction =
      nextDeductionStr !== undefined
        ? Math.max(0, Number(nextDeductionStr) || 0)
        : days * (payTarget.dailyRate || 0);

    if (nextDeductionStr === undefined) {
      setAbsenceDeductionInput(String(deduction));
    }
    const netEarned = Math.max(0, annual - deduction);
    setFinalAmountInput(String(Math.round(netEarned / 12)));
  };

  const recalculateForPeriod = (nextStartIso: string, nextEndIso: string) => {
    if (!payTarget) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(nextStartIso) || !/^\d{4}-\d{2}-\d{2}$/.test(nextEndIso)) return;
    const s = new Date(`${nextStartIso}T00:00:00Z`);
    const e = new Date(`${nextEndIso}T00:00:00Z`);
    if (isNaN(s.getTime()) || isNaN(e.getTime()) || e < s) return;

    const totalDaysInYear = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0 ? 366 : 365;
    const daysWorked = Math.min(totalDaysInYear, Math.floor((e.getTime() - s.getTime()) / 86400000) + 1);
    const fullYearSalary =
      payTarget.weeklySalary > 0
        ? Math.round(payTarget.weeklySalary * 52)
        : Math.round(payTarget.baseSalary * 12);
    const ratio = daysWorked >= totalDaysInYear ? 1 : daysWorked / totalDaysInYear;
    const nextAnnualStr = String(Math.round(fullYearSalary * ratio));
    setAnnualEarnedInput(nextAnnualStr);
    recalculateFromInputs(nextAnnualStr, absenceDaysInput, absenceDeductionInput);
  };

  const openReceiptForRow = (row: AguinaldoEmployeeRow) => {
    if (!row.payment) return;
    setReceiptData({
      ...row.payment,
      employee: {
        code: row.code,
        firstName: row.firstName,
        lastName: row.lastName,
        documentNumber: row.documentNumber,
        jobTitle: row.jobTitle,
      },
    });
  };

  const handleConfirmPay = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payTarget || submitting) return;

    const amountNum = Math.round(Number(finalAmountInput) || 0);
    if (amountNum <= 0) {
      await customAlert({
        title: 'Monto Inválido',
        message: 'El monto del aguinaldo a pagar debe ser mayor a cero.',
        variant: 'warning',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch('/api/v1/hr/aguinaldo', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: payTarget.employeeId,
          year,
          periodStart,
          periodEnd,
          annualEarned: Number(annualEarnedInput) || 0,
          absenceDays: Number(absenceDaysInput) || 0,
          absenceDeduction: Number(absenceDeductionInput) || 0,
          amount: amountNum,
          paymentMethod,
          paymentReference: paymentMethod === 'TRANSFERENCIA_BANCARIA' ? paymentReference.trim() || null : null,
          notes: notes.trim() || null,
        }),
      });
      const json = await res.json();
      if (json.success && json.data) {
        const created = json.data;
        const targetEmp = payTarget;
        setPayTarget(null);
        await fetchAguinaldo();
        setReceiptData({
          receiptNumber: created.receiptNumber,
          year: created.year,
          periodStart: created.periodStart,
          periodEnd: created.periodEnd,
          annualEarned: Number(created.annualEarned),
          absenceDays: created.absenceDays,
          absenceDeduction: Number(created.absenceDeduction),
          netEarned: Number(created.netEarned),
          amount: Number(created.amount),
          paymentMethod: created.paymentMethod,
          paymentReference: created.paymentReference,
          paidAt: created.paidAt,
          employee: created.employee || {
            code: targetEmp.code,
            firstName: targetEmp.firstName,
            lastName: targetEmp.lastName,
            documentNumber: targetEmp.documentNumber,
            jobTitle: targetEmp.jobTitle,
          },
        });
      } else {
        await customAlert({
          title: 'No se pudo registrar el pago',
          message: json.error?.message || 'Error al liquidar el aguinaldo.',
          variant: 'danger',
        });
      }
    } catch {
      await customAlert({
        title: 'Error de Red',
        message: 'No se pudo conectar con el servidor.',
        variant: 'danger',
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeletePayment = async (row: AguinaldoEmployeeRow) => {
    if (!row.payment || !isAdmin) return;
    const ok = await customConfirm({
      title: `Anular Recibo ${row.payment.receiptNumber}`,
      message: `¿Confirmás anular el pago de aguinaldo ${year} de ${row.firstName} ${row.lastName} (${formatCurrencyPYG(row.payment.amount)}) para volver a liquidarlo?`,
      confirmText: 'Sí, Anular',
      cancelText: 'Cancelar',
      variant: 'danger',
    });
    if (!ok) return;

    try {
      const res = await fetch(`/api/v1/hr/aguinaldo/${row.payment.id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        await fetchAguinaldo();
      } else {
        await customAlert({
          title: 'Error al Anular',
          message: json.error?.message || 'No se pudo anular el recibo de aguinaldo.',
          variant: 'danger',
        });
      }
    } catch {
      await customAlert({
        title: 'Error de Red',
        message: 'No se pudo conectar con el servidor.',
        variant: 'danger',
      });
    }
  };

  const filteredRows = rows.filter((r) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      r.firstName.toLowerCase().includes(q) ||
      r.lastName.toLowerCase().includes(q) ||
      r.documentNumber.toLowerCase().includes(q) ||
      r.code.toLowerCase().includes(q) ||
      r.jobTitle.toLowerCase().includes(q)
    );
  });

  const yearOptions = [currentYear - 1, currentYear, currentYear + 1];

  return (
    <div className="space-y-4">
      {/* Cabecera & Controles */}
      <div className="bg-card border border-card-border rounded-xl p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-foreground flex items-center gap-2">
            <Gift className="w-4 h-4 text-emerald-400" />
            <span>Liquidación de Aguinaldo Legal Anual ({year})</span>
          </h3>
          <p className="text-xs text-muted-foreground mt-0.5">
            Cálculo base (Total ganado en el año &minus; Ausencias) &divide; 12. Se abona desde Administración en Efectivo o Transferencia Bancaria sin alterar la caja diaria del mostrador.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 bg-[#0d121c] border border-card-border rounded-lg px-2.5 py-1.5 text-xs font-mono">
            <Calendar className="w-3.5 h-3.5 text-primary" />
            <span className="text-muted-foreground">Año:</span>
            <select
              value={year}
              onChange={(e) => setYear(Number(e.target.value))}
              className="bg-transparent text-foreground font-bold focus:outline-none"
            >
              {yearOptions.map((y) => (
                <option key={y} value={y} className="bg-card text-foreground">
                  {y}
                </option>
              ))}
            </select>
          </div>

          <div className="relative">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Buscar funcionario o C.I..."
              className="bg-[#0d121c] border border-card-border rounded-lg pl-8 pr-3 py-1.5 text-xs text-foreground focus:outline-none focus:border-primary w-52"
            />
          </div>
        </div>
      </div>

      {/* KPIs */}
      {summary && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="p-3.5 rounded-xl bg-card border border-card-border">
            <span className="text-[10px] font-mono uppercase text-muted-foreground block">
              Funcionarios Activos
            </span>
            <p className="text-lg font-bold font-mono text-foreground mt-0.5">{summary.totalEmployees}</p>
            <span className="text-[10px] text-muted-foreground font-mono">Nómina año {year}</span>
          </div>

          <div className="p-3.5 rounded-xl bg-card border border-card-border">
            <span className="text-[10px] font-mono uppercase text-emerald-400 block">
              Aguinaldos Pagados
            </span>
            <p className="text-lg font-bold font-mono text-emerald-400 mt-0.5">
              {summary.paidCount} / {summary.totalEmployees}
            </p>
            <span className="text-[10px] text-muted-foreground font-mono">
              Pendientes: {summary.pendingCount}
            </span>
          </div>

          <div className="p-3.5 rounded-xl bg-card border border-card-border">
            <span className="text-[10px] font-mono uppercase text-primary block">
              Total Proyectado {year}
            </span>
            <p className="text-lg font-bold font-mono text-primary mt-0.5">
              {formatCurrencyPYG(summary.totalEstimated || 0)}
            </p>
            <span className="text-[10px] text-muted-foreground font-mono">Calculado &divide; 12</span>
          </div>

          <div className="p-3.5 rounded-xl bg-card border border-card-border">
            <span className="text-[10px] font-mono uppercase text-emerald-300 block">
              Total Ya Abonado
            </span>
            <p className="text-lg font-bold font-mono text-emerald-400 mt-0.5">
              {formatCurrencyPYG(summary.totalPaid || 0)}
            </p>
            <span className="text-[10px] text-muted-foreground font-mono">Administración (DOME E.A.S.)</span>
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="p-3 rounded-lg bg-danger/10 border border-danger/30 text-danger text-xs flex items-center gap-2">
          <AlertCircle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Tabla de Colaboradores */}
      <div className="bg-card border border-card-border rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0d121c] border-b border-card-border text-[10px] font-mono uppercase text-muted-foreground">
              <tr>
                <th className="py-2.5 px-3">Funcionario / Cargo</th>
                <th className="py-2.5 px-3">Período en {year}</th>
                <th className="py-2.5 px-3 text-right">Ganado Año</th>
                <th className="py-2.5 px-3 text-center">Ausencias</th>
                <th className="py-2.5 px-3 text-right">Aguinaldo (&divide;12)</th>
                <th className="py-2.5 px-3 text-center">Estado / Pago</th>
                <th className="py-2.5 px-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-card-border font-mono text-[11px]">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground">
                    Calculando liquidaciones anuales...
                  </td>
                </tr>
              ) : filteredRows.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-10 text-center text-muted-foreground font-sans">
                    No se encontraron funcionarios activos.
                  </td>
                </tr>
              ) : (
                filteredRows.map((row) => {
                  const paid = row.payment;
                  const earnedDisplay = paid ? paid.annualEarned : row.annualEarnedSuggested;
                  const absDaysDisplay = paid ? paid.absenceDays : row.absenceDaysSuggested;
                  const aguinaldoDisplay = paid ? paid.amount : row.aguinaldoSuggested;
                  const startFmt = formatIsoDMY(paid ? paid.periodStart : row.periodStart);
                  const endFmt = formatIsoDMY(paid ? paid.periodEnd : row.periodEnd);

                  return (
                    <tr key={row.employeeId} className="hover:bg-muted/15 transition-colors">
                      <td className="py-2.5 px-3 font-sans">
                        <div className="font-semibold text-foreground">
                          {row.lastName}, {row.firstName}
                        </div>
                        <div className="text-[10px] text-muted-foreground font-mono">
                          {row.code} &bull; C.I.: {row.documentNumber} &bull; {row.jobTitle}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-[10.5px] text-muted-foreground whitespace-nowrap">
                        <div>
                          {startFmt} &rarr; {endFmt}
                        </div>
                        <span className="text-[9.5px] text-sky-300/80">
                          {row.daysWorkedInYear} días en {year}
                        </span>
                      </td>

                      <td className="py-2.5 px-3 text-right text-foreground font-semibold whitespace-nowrap">
                        {formatCurrencyPYG(earnedDisplay)}
                      </td>

                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {absDaysDisplay > 0 ? (
                          <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px]">
                            {absDaysDisplay} día(s)
                          </span>
                        ) : (
                          <span className="text-muted-foreground text-[10px]">0 días</span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-right font-bold text-emerald-400 whitespace-nowrap text-xs">
                        {formatCurrencyPYG(aguinaldoDisplay)}
                      </td>

                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {paid ? (
                          <div className="inline-flex flex-col items-center gap-0.5">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold">
                              <CheckCircle2 className="w-3 h-3" /> PAGADO &bull; {paid.receiptNumber}
                            </span>
                            <span className="text-[9.5px] text-muted-foreground font-sans">
                              {paid.paymentMethod === 'TRANSFERENCIA_BANCARIA'
                                ? `Transferencia${paid.paymentReference ? ` (${paid.paymentReference})` : ''}`
                                : 'Efectivo (Admin.)'}
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-300 text-[10px] font-bold">
                            PENDIENTE
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center whitespace-nowrap">
                        {paid ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => openReceiptForRow(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0d121c] border border-primary/40 hover:bg-primary/15 text-primary text-[10.5px] font-semibold transition-colors"
                            >
                              <Printer className="w-3 h-3" />
                              <span>Recibo A4</span>
                            </button>
                            {isAdmin && (
                              <button
                                type="button"
                                onClick={() => handleDeletePayment(row)}
                                title="Anular recibo de aguinaldo (solo Dirección)"
                                className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-500/10 border border-red-500/30 hover:bg-red-500/25 text-red-400 text-[10.5px] font-semibold transition-colors"
                              >
                                <Trash2 className="w-3 h-3" />
                                <span>Anular</span>
                              </button>
                            )}
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openPayModal(row)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold shadow transition-colors"
                          >
                            <Gift className="w-3.5 h-3.5" />
                            <span>Liquidar y Pagar</span>
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Liquidar y Pagar Aguinaldo Individual */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto overscroll-contain">
          <div className="bg-card border border-emerald-500/30 rounded-xl shadow-2xl max-w-lg w-full overflow-hidden flex flex-col max-h-[90vh] my-auto">
            <div className="px-5 py-4 border-b border-card-border bg-[#0b0e14] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-emerald-500/15 border border-emerald-500/30 text-emerald-400">
                  <Gift className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-bold text-foreground">
                    Liquidar Aguinaldo {year} &bull; {payTarget.firstName} {payTarget.lastName}
                  </h3>
                  <p className="text-[11px] font-mono text-muted-foreground">
                    C.I.: {payTarget.documentNumber} &bull; {payTarget.jobTitle}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="p-1 text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmPay} className="flex flex-col flex-1 min-h-0 text-xs">
              <div className="p-5 space-y-3.5 overflow-y-auto overscroll-contain flex-1 min-h-0">
                <div className="p-2.5 rounded-lg bg-sky-500/10 border border-sky-500/30 text-sky-200 text-[11px] flex items-start gap-2">
                  <ShieldCheck className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" />
                  <span>
                    <strong>Pago desde Administración (DOME E.A.S.):</strong> Elegí Efectivo o Transferencia Bancaria según corresponda al colaborador. No descuenta de la caja diaria del mostrador, y el recibo impreso muestra únicamente los montos liquidados.
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                      Inicio Período en {year} (DD/MM/AAAA)
                    </label>
                    <DateInputPY
                      required
                      value={periodStart}
                      onChange={(iso) => {
                        setPeriodStart(iso);
                        recalculateForPeriod(iso, periodEnd);
                      }}
                      className="bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                      Fin Período en {year} (DD/MM/AAAA)
                    </label>
                    <DateInputPY
                      required
                      value={periodEnd}
                      onChange={(iso) => {
                        setPeriodEnd(iso);
                        recalculateForPeriod(periodStart, iso);
                      }}
                      className="bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                    Total Ganado en el Año (₲) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={annualEarnedInput}
                    onChange={(e) => {
                      setAnnualEarnedInput(e.target.value);
                      recalculateFromInputs(e.target.value, absenceDaysInput);
                    }}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-2 font-mono font-bold text-foreground focus:outline-none focus:border-primary"
                  />
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                      Días de Ausencia a Descontar
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={absenceDaysInput}
                      onChange={(e) => {
                        setAbsenceDaysInput(e.target.value);
                        recalculateFromInputs(annualEarnedInput, e.target.value);
                      }}
                      className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 font-mono text-foreground focus:outline-none focus:border-amber-400"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                      Descuento por Ausencias (₲)
                    </label>
                    <input
                      type="number"
                      min="0"
                      value={absenceDeductionInput}
                      onChange={(e) => {
                        setAbsenceDeductionInput(e.target.value);
                        recalculateFromInputs(annualEarnedInput, absenceDaysInput, e.target.value);
                      }}
                      className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 font-mono text-red-300 focus:outline-none focus:border-amber-400"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-emerald-400 font-bold mb-1">
                    Aguinaldo Neto a Pagar (&divide; 12) (₲) *
                  </label>
                  <input
                    type="number"
                    required
                    min="1"
                    value={finalAmountInput}
                    onChange={(e) => setFinalAmountInput(e.target.value)}
                    className="w-full bg-[#0d121c] border border-emerald-500/40 rounded-md px-3 py-2 font-mono text-base font-bold text-emerald-400 focus:outline-none focus:border-emerald-400"
                  />
                </div>

                <div className="space-y-2">
                  <label className="block text-[11px] font-mono text-muted-foreground font-semibold">
                    Forma de Pago (desde Administración) *
                  </label>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('EFECTIVO')}
                      className={`py-2 px-3 rounded-lg border flex items-center justify-center gap-1.5 font-mono text-xs transition-colors ${
                        paymentMethod === 'EFECTIVO'
                          ? 'bg-emerald-600/25 border-emerald-500 text-emerald-300 font-bold'
                          : 'bg-[#0d121c] border-card-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Banknote className="w-4 h-4" />
                      <span>Efectivo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setPaymentMethod('TRANSFERENCIA_BANCARIA')}
                      className={`py-2 px-3 rounded-lg border flex items-center justify-center gap-1.5 font-mono text-xs transition-colors ${
                        paymentMethod === 'TRANSFERENCIA_BANCARIA'
                          ? 'bg-primary/25 border-primary text-primary font-bold'
                          : 'bg-[#0d121c] border-card-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Landmark className="w-4 h-4" />
                      <span>Transferencia</span>
                    </button>
                  </div>
                </div>

                {paymentMethod === 'TRANSFERENCIA_BANCARIA' && (
                  <div>
                    <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                      N° de Comprobante / Transferencia (Opcional)
                    </label>
                    <input
                      type="text"
                      value={paymentReference}
                      onChange={(e) => setPaymentReference(e.target.value)}
                      placeholder="Ej: SIPAP 948271"
                      className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 font-mono text-foreground focus:outline-none focus:border-primary"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                    Observación Interna (No sale impresa como sugerencia)
                  </label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ej: Pagado en sobre en administración"
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="px-5 py-3 border-t border-card-border bg-[#0b0e14]/90 flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setPayTarget(null)}
                  className="px-3.5 py-2 rounded-lg border border-card-border text-muted-foreground hover:text-foreground text-xs font-medium"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow disabled:opacity-50"
                >
                  {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                  <span>{submitting ? 'Registrando...' : 'Confirmar Pago y Emitir Recibo'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Recibo Imprimible A4 */}
      <AguinaldoReceiptModal
        data={receiptData}
        isOpen={!!receiptData}
        onClose={() => setReceiptData(null)}
      />
    </div>
  );
}
