'use client';

import React, { useState, useEffect } from 'react';
import {
  Coins,
  Plus,
  Search,
  RefreshCw,
  Calendar,
  CheckCircle2,
  Clock,
  AlertCircle,
  Loader2,
  ChevronRight,
  TrendingDown,
  DollarSign,
  User,
  PauseCircle,
  PlayCircle,
  X,
  CreditCard,
  Layers,
  CalendarDays,
  FileText,
  BadgePercent,
  Check,
  FileSpreadsheet,
  Trash2,
} from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { useAuth } from '@/lib/auth/auth-context';
import { useCustomDialog } from '@/components/common/custom-dialog-provider';
import { DateInputPY } from '@/components/common/date-input-py';

interface LoanInstallment {
  id: string;
  installmentNumber: number;
  amount: number;
  scheduledDate: string;
  deductedDate: string | null;
  isDeducted: boolean;
  isSkipped: boolean;
  settlementPeriod: string | null;
  notes?: string | null;
}

interface EmployeeLoan {
  id: string;
  loanNumber: string;
  employee: {
    id: string;
    code: string;
    firstName: string;
    lastName: string;
    documentNumber: string;
    jobTitle: string;
  };
  totalAmount: number;
  installmentAmount: number;
  totalInstallments: number;
  paidInstallments: number;
  totalPaid: number;
  remainingBalance: number;
  issueDate: string;
  firstDeductionDate: string;
  status: 'ACTIVE' | 'PAID' | 'PAUSED' | 'CANCELLED';
  reason?: string | null;
  notes?: string | null;
  disbursedFromCash: boolean;
  installments: LoanInstallment[];
}

interface LoansManagerProps {
  initialEmployeeId?: string;
  initialAmount?: number;
  initialIsOverdraft?: boolean;
  initialFirstDeductionDate?: string;
}

export function LoansManager({
  initialEmployeeId,
  initialAmount,
  initialIsOverdraft,
  initialFirstDeductionDate,
}: LoansManagerProps = {}) {
  const { user } = useAuth();
  const { confirm: customConfirm, alert: customAlert } = useCustomDialog();
  const isOsvaldoSuperAdmin = user?.role === 'SUPER_ADMIN';

  const [loans, setLoans] = useState<EmployeeLoan[]>([]);
  const [employees, setEmployees] = useState<any[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filterStatus, setFilterStatus] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState('');
  const [skippingInstallmentId, setSkippingInstallmentId] = useState<string | null>(null);
  const [collectingInstallmentId, setCollectingInstallmentId] = useState<string | null>(null);
  const [togglingLoanId, setTogglingLoanId] = useState<string | null>(null);
  const [deletingLoanId, setDeletingLoanId] = useState<string | null>(null);

  const getParaguayDateStr = (d: Date) =>
    new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Asuncion' }).format(d);

  // Modal Nuevo Préstamo
  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [selectedEmployeeId, setSelectedEmployeeId] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [installmentAmount, setInstallmentAmount] = useState('');
  const [calculationMode, setCalculationMode] = useState<'BY_WEEKS' | 'BY_AMOUNT'>('BY_WEEKS');
  const [weeksCount, setWeeksCount] = useState<string>('10');
  const [issueDate, setIssueDate] = useState(() => getParaguayDateStr(new Date()));
  const [firstDeductionDate, setFirstDeductionDate] = useState(() => {
    const today = new Date();
    const day = today.getDay();
    const daysUntilNextSat = (6 - day + 7) % 7 || 7;
    const nextSat = new Date(today);
    nextSat.setDate(today.getDate() + daysUntilNextSat);
    return getParaguayDateStr(nextSat);
  });
  const [reason, setReason] = useState('');
  const [notes, setNotes] = useState('');
  const [disbursedFromCash, setDisbursedFromCash] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [createFeedback, setCreateFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  // Modal Ver Cronograma / Cuotas
  const [selectedLoan, setSelectedLoan] = useState<EmployeeLoan | null>(null);
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [reschedulingLoan, setReschedulingLoan] = useState(false);

  // Modal Abono Extraordinario
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [paymentNotes, setPaymentNotes] = useState('');
  const [isProcessingPayment, setIsProcessingPayment] = useState(false);

  const fetchLoans = async () => {
    setIsLoading(true);
    try {
      const res = await fetch('/api/v1/hr/loans');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setLoans(json.data);
      }
    } catch (err) {
      console.error('Error fetching loans:', err);
    } finally {
      setIsLoading(false);
    }
  };

  const fetchEmployees = async () => {
    try {
      const res = await fetch('/api/v1/hr/employees');
      const json = await res.json();
      if (json.success && Array.isArray(json.data)) {
        setEmployees(json.data.filter((e: any) => e.status === 'ACTIVE'));
      }
    } catch (err) {
      console.error('Error fetching employees:', err);
    }
  };

  useEffect(() => {
    fetchLoans();
    fetchEmployees();
  }, []);

  // Preselección si viene desde liquidación semanal (ej. sobregiro de vales)
  useEffect(() => {
    if (initialEmployeeId || initialAmount) {
      if (initialEmployeeId) setSelectedEmployeeId(initialEmployeeId);
      if (initialAmount && initialAmount > 0) {
        setTotalAmount(initialAmount.toString());
        setWeeksCount('10');
        setInstallmentAmount(Math.ceil(initialAmount / 10).toString());
      }
      if (initialIsOverdraft) {
        setDisbursedFromCash(false);
        setReason('Financiación de sobregiro de vales semanales');
        if (initialFirstDeductionDate) {
          setFirstDeductionDate(initialFirstDeductionDate);
        } else {
          // Próximo sábado después de la semana en curso (+7 días del sábado de esta semana)
          const today = new Date();
          const day = today.getDay();
          const daysUntilThisSat = (6 - day + 7) % 7;
          const nextWeekSatDays = daysUntilThisSat === 0 ? 7 : daysUntilThisSat + 7;
          const nextSat = new Date(today);
          nextSat.setDate(today.getDate() + nextWeekSatDays);
          setFirstDeductionDate(getParaguayDateStr(nextSat));
        }
      }
      setIsCreateModalOpen(true);
    }
  }, [initialEmployeeId, initialAmount, initialIsOverdraft, initialFirstDeductionDate]);

  useEffect(() => {
    if (selectedLoan?.firstDeductionDate) {
      setRescheduleDate(new Date(selectedLoan.firstDeductionDate).toISOString().slice(0, 10));
    } else {
      setRescheduleDate('');
    }
  }, [selectedLoan?.id, selectedLoan?.firstDeductionDate]);

  const handleRescheduleStart = async () => {
    if (!selectedLoan || !rescheduleDate) return;
    setReschedulingLoan(true);
    try {
      const res = await fetch(`/api/v1/hr/loans/${selectedLoan.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'reschedule_start',
          firstDeductionDate: rescheduleDate,
        }),
      });
      const json = await res.json();
      if (json.success && json.data) {
        setSelectedLoan(json.data);
        await fetchLoans();
        customAlert({
          title: 'Fecha de Inicio Actualizada',
          message: json.message || 'Cronograma de cuotas actualizado.',
          variant: 'success',
        });
      } else {
        customAlert({
          title: 'Error',
          message: json.error || 'No se pudo reprogramar la fecha de inicio.',
          variant: 'danger',
        });
      }
    } finally {
      setReschedulingLoan(false);
    }
  };

  // Cantidad total de cuotas calculada
  const totalInstallmentsCount =
    calculationMode === 'BY_WEEKS'
      ? Number(weeksCount) || 0
      : Number(totalAmount) > 0 && Number(installmentAmount) > 0
      ? Math.ceil(Number(totalAmount) / Number(installmentAmount))
      : 0;

  // Resumen de amortización exacto
  const getAmortizationSummary = () => {
    const t = Number(totalAmount) || 0;
    const n = totalInstallmentsCount;
    const regular = Number(installmentAmount) || 0;
    if (t <= 0 || n <= 0 || regular <= 0) return null;

    if (n === 1) {
      return {
        totalWeeks: 1,
        regularAmount: t,
        regularCount: 1,
        lastAmount: t,
        hasAdjustment: false,
        totalExact: t,
      };
    }

    const firstCount = n - 1;
    const sumFirst = firstCount * regular;
    const lastAmount = t - sumFirst;
    const hasAdjustment = lastAmount !== regular;

    return {
      totalWeeks: n,
      regularAmount: regular,
      regularCount: firstCount,
      lastAmount: lastAmount > 0 ? lastAmount : regular,
      hasAdjustment,
      totalExact: t,
    };
  };

  const amortSummary = getAmortizationSummary();

  const handleTotalAmountChange = (val: string) => {
    setTotalAmount(val);
    const t = Number(val) || 0;
    if (t > 0) {
      if (calculationMode === 'BY_WEEKS') {
        const w = Number(weeksCount) || 1;
        setInstallmentAmount(Math.ceil(t / w).toString());
      } else {
        const inst = Number(installmentAmount) || 0;
        if (inst > 0) {
          setWeeksCount(Math.ceil(t / inst).toString());
        }
      }
    }
  };

  const handleWeeksCountChange = (val: string) => {
    setWeeksCount(val);
    const w = Number(val) || 0;
    const t = Number(totalAmount) || 0;
    if (t > 0 && w > 0) {
      setInstallmentAmount(Math.ceil(t / w).toString());
    }
  };

  const handleInstallmentAmountChange = (val: string) => {
    setInstallmentAmount(val);
    const inst = Number(val) || 0;
    const t = Number(totalAmount) || 0;
    if (t > 0 && inst > 0) {
      setWeeksCount(Math.ceil(t / inst).toString());
    }
  };

  const switchCalculationMode = (mode: 'BY_WEEKS' | 'BY_AMOUNT') => {
    setCalculationMode(mode);
    const t = Number(totalAmount) || 0;
    if (mode === 'BY_WEEKS') {
      const w = Number(weeksCount) || 10;
      if (t > 0 && w > 0) {
        setInstallmentAmount(Math.ceil(t / w).toString());
      }
    } else {
      const inst = Number(installmentAmount) || 0;
      if (t > 0 && inst > 0) {
        setWeeksCount(Math.ceil(t / inst).toString());
      }
    }
  };

  const handleCreateSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedEmployeeId || !totalAmount || !installmentAmount) return;

    setIsSubmitting(true);
    setCreateFeedback(null);

    try {
      const res = await fetch('/api/v1/hr/loans', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employeeId: selectedEmployeeId,
          totalAmount: Number(totalAmount),
          installmentAmount: Number(installmentAmount),
          totalInstallments: totalInstallmentsCount,
          issueDate,
          firstDeductionDate,
          reason,
          notes,
          disbursedFromCash,
        }),
      });

      const json = await res.json();
      if (json.success) {
        setCreateFeedback({ type: 'success', text: json.message || 'Préstamo creado exitosamente.' });
        await fetchLoans();
        setTimeout(() => {
          setIsCreateModalOpen(false);
          setSelectedEmployeeId('');
          setTotalAmount('');
          setInstallmentAmount('');
          setWeeksCount('10');
          setReason('');
          setNotes('');
          setDisbursedFromCash(true);
          setCreateFeedback(null);
        }, 900);
      } else {
        setCreateFeedback({ type: 'error', text: json.error || 'Error al registrar préstamo' });
      }
    } catch (err: any) {
      setCreateFeedback({ type: 'error', text: err.message || 'Error de conexión' });
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleToggleStatus = async (loan: EmployeeLoan) => {
    const newStatus = loan.status === 'ACTIVE' ? 'PAUSED' : 'ACTIVE';
    setTogglingLoanId(loan.id);
    try {
      const res = await fetch(`/api/v1/hr/loans/${loan.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'status', status: newStatus }),
      });
      const json = await res.json();
      if (json.success) {
        setLoans((prev) => prev.map((l) => (l.id === loan.id ? { ...l, status: newStatus } : l)));
        if (selectedLoan && selectedLoan.id === loan.id) {
          setSelectedLoan({ ...selectedLoan, status: newStatus });
        }
      } else {
        await customAlert({
          title: 'Error al cambiar estado',
          message: json.error || 'No se pudo actualizar el estado del préstamo.',
          variant: 'danger',
        });
      }
    } catch (err: any) {
      await customAlert({
        title: 'Error de Red',
        message: err.message || 'Error al contactar con el servidor.',
        variant: 'danger',
      });
    } finally {
      setTogglingLoanId(null);
    }
  };

  const handleSkipInstallment = async (installmentId: string) => {
    if (!selectedLoan) return;
    setSkippingInstallmentId(installmentId);
    try {
      const res = await fetch(`/api/v1/hr/loans/${selectedLoan.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'skip_installment', installmentId }),
      });
      const json = await res.json();
      if (json.success) {
        if (json.data) {
          setSelectedLoan(json.data);
          setLoans((prev) => prev.map((l) => (l.id === json.data.id ? json.data : l)));
        } else {
          await fetchLoans();
        }
      } else {
        await customAlert({
          title: 'No se pudo pausar la cuota',
          message: json.error || 'Ocurrió un error al intentar pausar esta cuota.',
          variant: 'danger',
        });
      }
    } catch (err: any) {
      await customAlert({
        title: 'Error de Red',
        message: err.message || 'No se pudo contactar al servidor para pausar la cuota.',
        variant: 'danger',
      });
    } finally {
      setSkippingInstallmentId(null);
    }
  };

  const handleCollectInstallment = async (inst: LoanInstallment) => {
    if (!selectedLoan) return;
    const ok = await customConfirm({
      title: 'Marcar Cuota como Cobrada',
      message: `¿Confirmás marcar la Cuota ${inst.installmentNumber} de ${selectedLoan.totalInstallments} (${formatCurrencyPYG(inst.amount)}) del préstamo ${selectedLoan.loanNumber} como COBRADA y descontarla del saldo?`,
      confirmText: 'Sí, Marcar Cobrada',
      cancelText: 'Cancelar',
      variant: 'success',
    });
    if (!ok) return;

    setCollectingInstallmentId(inst.id);
    try {
      const res = await fetch(`/api/v1/hr/loans/${selectedLoan.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'collect_installment', installmentId: inst.id }),
      });
      const json = await res.json();
      if (json.success && json.data) {
        setSelectedLoan(json.data);
        setLoans((prev) => prev.map((l) => (l.id === json.data.id ? json.data : l)));
      } else {
        await customAlert({
          title: 'Error al cobrar cuota',
          message: json.error || 'No se pudo marcar la cuota como cobrada.',
          variant: 'danger',
        });
      }
    } catch (err: any) {
      await customAlert({
        title: 'Error de Red',
        message: err.message || 'Error al contactar con el servidor.',
        variant: 'danger',
      });
    } finally {
      setCollectingInstallmentId(null);
    }
  };

  const handleDeleteLoan = async (loan: EmployeeLoan) => {
    if (!isOsvaldoSuperAdmin) return;
    const deductedCount = loan.installments.filter((i) => i.isDeducted).length;
    const ok = await customConfirm({
      title: `Eliminar Préstamo ${loan.loanNumber}`,
      message: `¿Confirmás eliminar permanentemente el préstamo ${loan.loanNumber} de ${loan.employee.firstName} ${loan.employee.lastName} por ${formatCurrencyPYG(loan.totalAmount)}? Se eliminará el préstamo completo y todas sus ${loan.totalInstallments} cuota(s)${deductedCount > 0 ? ` (incluyendo ${deductedCount} cuota(s) ya marcada(s) como cobradas)` : ''}.${loan.disbursedFromCash ? ' Si salió de la caja de hoy todavía abierta, también se revertirá el egreso.' : ''}`,
      confirmText: 'Sí, Eliminar Préstamo',
      cancelText: 'Cancelar',
      variant: 'danger',
    });

    if (!ok) return;

    setDeletingLoanId(loan.id);
    try {
      const res = await fetch(`/api/v1/hr/loans/${loan.id}`, {
        method: 'DELETE',
      });
      const json = await res.json();
      if (json.success) {
        setLoans((prev) => prev.filter((l) => l.id !== loan.id));
        if (selectedLoan?.id === loan.id) {
          setSelectedLoan(null);
        }
        await customAlert({
          title: 'Préstamo Eliminado',
          message: json.message || `El préstamo ${loan.loanNumber} fue eliminado.`,
          variant: 'success',
        });
      } else {
        await customAlert({
          title: 'No se pudo eliminar',
          message: json.error || 'Error al eliminar el préstamo.',
          variant: 'danger',
        });
      }
    } catch (err: any) {
      await customAlert({
        title: 'Error de Red',
        message: err.message || 'No se pudo contactar al servidor.',
        variant: 'danger',
      });
    } finally {
      setDeletingLoanId(null);
    }
  };

  const handleManualPaymentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedLoan || !paymentAmount) return;

    setIsProcessingPayment(true);
    try {
      const res = await fetch(`/api/v1/hr/loans/${selectedLoan.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'manual_payment',
          amount: Number(paymentAmount),
          notes: paymentNotes,
        }),
      });
      const json = await res.json();
      if (json.success) {
        await fetchLoans();
        setIsPaymentModalOpen(false);
        setPaymentAmount('');
        setPaymentNotes('');
        setSelectedLoan(null);
      }
    } catch (err) {
      console.error('Error processing manual payment:', err);
    } finally {
      setIsProcessingPayment(false);
    }
  };

  // KPIs
  const activeLoans = loans.filter((l) => l.status === 'ACTIVE');
  const totalLoaned = loans.reduce((sum, l) => sum + l.totalAmount, 0);
  const totalRemaining = loans.reduce((sum, l) => sum + l.remainingBalance, 0);
  const totalCollected = loans.reduce((sum, l) => sum + l.totalPaid, 0);

  const filteredLoans = loans.filter((l) => {
    const matchesStatus = filterStatus === 'ALL' || l.status === filterStatus;
    const empFullName = `${l.employee.firstName} ${l.employee.lastName}`.toLowerCase();
    const matchesSearch =
      empFullName.includes(searchTerm.toLowerCase()) ||
      l.loanNumber.toLowerCase().includes(searchTerm.toLowerCase()) ||
      l.employee.code.toLowerCase().includes(searchTerm.toLowerCase());
    return matchesStatus && matchesSearch;
  });

  return (
    <div className="space-y-6">
      {/* Tarjetas KPI de Préstamos */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="p-4 bg-card border border-card-border rounded-xl">
          <div className="flex items-center justify-between text-muted-foreground mb-2">
            <span className="text-xs font-mono">Préstamos Activos</span>
            <Coins className="w-4 h-4 text-primary" />
          </div>
          <div className="text-2xl font-bold font-mono text-foreground">
            {activeLoans.length}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Funcionarios con cuotas vigentes</p>
        </div>

        <div className="p-4 bg-card border border-card-border rounded-xl">
          <div className="flex items-center justify-between text-muted-foreground mb-2">
            <span className="text-xs font-mono">Saldo por Cobrar</span>
            <TrendingDown className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-amber-400">
            {formatCurrencyPYG(totalRemaining)}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Capital pendiente de amortización</p>
        </div>

        <div className="p-4 bg-card border border-card-border rounded-xl">
          <div className="flex items-center justify-between text-muted-foreground mb-2">
            <span className="text-xs font-mono">Total Ya Cobrado</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-emerald-400">
            {formatCurrencyPYG(totalCollected)}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Cuotas descontadas en salarios</p>
        </div>

        <div className="p-4 bg-card border border-card-border rounded-xl">
          <div className="flex items-center justify-between text-muted-foreground mb-2">
            <span className="text-xs font-mono">Total Otorgado Histórico</span>
            <DollarSign className="w-4 h-4 text-blue-400" />
          </div>
          <div className="text-2xl font-bold font-mono text-blue-400">
            {formatCurrencyPYG(totalLoaned)}
          </div>
          <p className="text-[11px] text-muted-foreground mt-1">Suma acumulada de préstamos</p>
        </div>
      </div>

      {/* Barra de Acciones y Filtros */}
      <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <div className="relative flex-1 sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar funcionario o N° préstamo..."
              className="w-full pl-9 pr-4 py-2 bg-[#0d121c] border border-card-border rounded-lg text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary transition-colors"
            />
          </div>

          <div className="flex p-1 bg-[#0d121c] border border-card-border rounded-lg text-xs">
            <button
              type="button"
              onClick={() => setFilterStatus('ALL')}
              className={`px-2.5 py-1 rounded font-medium transition-colors ${
                filterStatus === 'ALL' ? 'bg-primary text-white font-semibold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Todos
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('ACTIVE')}
              className={`px-2.5 py-1 rounded font-medium transition-colors ${
                filterStatus === 'ACTIVE' ? 'bg-emerald-600 text-white font-semibold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Activos
            </button>
            <button
              type="button"
              onClick={() => setFilterStatus('PAID')}
              className={`px-2.5 py-1 rounded font-medium transition-colors ${
                filterStatus === 'PAID' ? 'bg-blue-600 text-white font-semibold' : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              Saldados
            </button>
          </div>
        </div>

        <div className="flex items-center gap-2 w-full sm:w-auto">
          <button
            type="button"
            onClick={fetchLoans}
            className="p-2 border border-card-border rounded-lg bg-card hover:bg-muted/40 text-muted-foreground hover:text-foreground transition-colors"
            title="Refrescar"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setIsCreateModalOpen(true)}
            className="flex-1 sm:flex-none flex items-center justify-center gap-2 px-4 py-2 bg-primary hover:bg-primary/90 text-white rounded-lg text-xs font-semibold shadow-lg shadow-primary/20 transition-all active:scale-[0.99]"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Préstamo al Personal</span>
          </button>
        </div>
      </div>

      {/* Tabla de Préstamos */}
      <div className="bg-card border border-card-border rounded-xl overflow-hidden shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-[#0b0e14] border-b border-card-border text-[11px] font-mono text-muted-foreground uppercase tracking-wider">
              <tr>
                <th className="px-4 py-3">N° / Funcionario</th>
                <th className="px-4 py-3">Monto Otorgado</th>
                <th className="px-4 py-3">Cuota Semanal</th>
                <th className="px-4 py-3">Progreso de Amortización</th>
                <th className="px-4 py-3">Saldo Restante</th>
                <th className="px-4 py-3">Estado</th>
                <th className="px-4 py-3 text-right">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-card-border">
              {isLoading ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground font-mono">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-primary" />
                    Cargando préstamos al personal...
                  </td>
                </tr>
              ) : filteredLoans.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-8 text-center text-muted-foreground font-mono">
                    No hay préstamos registrados con los filtros seleccionados.
                  </td>
                </tr>
              ) : (
                filteredLoans.map((loan) => {
                  const percentPaid = Math.round((loan.totalPaid / loan.totalAmount) * 100) || 0;
                  return (
                    <tr key={loan.id} className="hover:bg-muted/10 transition-colors">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="w-8 h-8 rounded-full bg-primary/10 border border-primary/20 flex items-center justify-center text-primary font-bold text-xs shrink-0">
                            {loan.employee.firstName.charAt(0)}
                          </div>
                          <div>
                            <div className="font-semibold text-foreground text-xs flex items-center gap-1.5 flex-wrap">
                              <span>{loan.employee.firstName} {loan.employee.lastName}</span>
                              <span className="text-[9px] font-mono bg-neutral-800 text-neutral-300 px-1.5 py-0.2 rounded border border-neutral-700">
                                {loan.loanNumber}
                              </span>
                              {loan.disbursedFromCash ? (
                                <span className="text-[9px] font-mono bg-emerald-500/10 text-emerald-400 px-1.5 py-0.2 rounded border border-emerald-500/20">
                                  Efectivo Caja
                                </span>
                              ) : (
                                <span className="text-[9px] font-mono bg-purple-500/10 text-purple-400 px-1.5 py-0.2 rounded border border-purple-500/20" title="Consolidación de sobregiro de vales - sin egreso de caja">
                                  Sobregiro Vales
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-muted-foreground font-mono">
                              {loan.employee.jobTitle} • Otorgado: {new Date(loan.issueDate).toLocaleDateString('es-PY')}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 font-mono font-bold text-foreground">
                        {formatCurrencyPYG(loan.totalAmount)}
                      </td>

                      <td className="px-4 py-3 font-mono text-primary font-semibold">
                        {formatCurrencyPYG(loan.installmentAmount)} / sem.
                      </td>

                      <td className="px-4 py-3 min-w-[170px]">
                        <div className="space-y-1">
                          <div className="flex justify-between text-[10px] font-mono text-muted-foreground">
                            <span>{loan.paidInstallments} de {loan.totalInstallments} cuotas</span>
                            <span className="font-bold text-foreground">{percentPaid}%</span>
                          </div>
                          <div className="w-full bg-[#0d121c] h-2 rounded-full overflow-hidden border border-card-border">
                            <div
                              className={`h-full transition-all duration-300 ${
                                loan.status === 'PAID' ? 'bg-blue-500' : 'bg-primary'
                              }`}
                              style={{ width: `${percentPaid}%` }}
                            />
                          </div>
                        </div>
                      </td>

                      <td className="px-4 py-3 font-mono font-bold text-amber-400">
                        {formatCurrencyPYG(loan.remainingBalance)}
                      </td>

                      <td className="px-4 py-3">
                        {loan.status === 'ACTIVE' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                            <Clock className="w-3 h-3" />
                            <span>Vigente</span>
                          </span>
                        ) : loan.status === 'PAID' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded border border-blue-500/30 bg-blue-500/10 text-blue-400">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Saldado</span>
                          </span>
                        ) : loan.status === 'PAUSED' ? (
                          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded border border-amber-500/30 bg-amber-500/10 text-amber-400">
                            <PauseCircle className="w-3 h-3" />
                            <span>Pausado</span>
                          </span>
                        ) : (
                          <span className="text-[10px] font-mono text-muted-foreground">Cancelado</span>
                        )}
                      </td>

                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setSelectedLoan(loan)}
                            className="inline-flex items-center gap-1 text-xs text-primary hover:text-primary-hover font-semibold px-2.5 py-1 rounded border border-card-border hover:border-primary/40 bg-[#0d121c] transition-colors"
                          >
                            <CalendarDays className="w-3.5 h-3.5" />
                            <span>Ver Cuotas</span>
                          </button>
                          {isOsvaldoSuperAdmin && (
                            <button
                              type="button"
                              disabled={deletingLoanId === loan.id}
                              onClick={() => handleDeleteLoan(loan)}
                              title="Eliminar préstamo completo (Permiso exclusivo Dirección)"
                              className="inline-flex items-center gap-1 text-xs text-red-400 hover:text-red-300 font-semibold px-2 py-1 rounded border border-red-500/30 hover:border-red-500/60 bg-red-500/10 transition-colors disabled:opacity-50"
                            >
                              {deletingLoanId === loan.id ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Modal: Registrar Nuevo Préstamo */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150 select-none">
          <div className="w-full max-w-lg bg-card border border-card-border rounded-xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
            
            <div className="p-4 bg-[#0b0e14] border-b border-card-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Coins className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-semibold text-foreground">
                  Registrar Nuevo Préstamo al Personal
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                className="text-muted-foreground hover:text-foreground p-1 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateSubmit} className="p-5 space-y-4 max-h-[85vh] overflow-y-auto">
              {createFeedback && (
                <div
                  className={`p-3 rounded-lg text-xs flex items-center gap-2 ${
                    createFeedback.type === 'success'
                      ? 'bg-emerald-500/10 border border-emerald-500/30 text-emerald-400'
                      : 'bg-red-500/10 border border-red-500/30 text-red-400'
                  }`}
                >
                  {createFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0" />
                  )}
                  <span>{createFeedback.text}</span>
                </div>
              )}

              {/* Selector de Empleado */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5">
                  <User className="w-3.5 h-3.5 text-primary" />
                  <span>Funcionario que solicita el préstamo:</span>
                </label>
                <select
                  value={selectedEmployeeId}
                  onChange={(e) => setSelectedEmployeeId(e.target.value)}
                  required
                  className="w-full bg-[#0d121c] border border-card-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary font-mono"
                >
                  <option value="">-- Seleccione funcionario --</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.code} - {emp.firstName} {emp.lastName} ({emp.jobTitle})
                    </option>
                  ))}
                </select>
              </div>

              {/* Modalidad / Origen del Préstamo */}
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-muted-foreground block">
                  Modalidad / Origen del Préstamo:
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setDisbursedFromCash(true);
                      if (reason === 'Financiación de sobregiro de vales semanales') {
                        setReason('');
                      }
                    }}
                    className={`p-3 rounded-lg border text-left transition-all ${
                      disbursedFromCash
                        ? 'bg-emerald-500/10 border-emerald-500/40 ring-1 ring-emerald-500/40 text-foreground'
                        : 'bg-[#0d121c] border-card-border text-muted-foreground hover:bg-[#131b28]'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-xs text-emerald-400 mb-1">
                      <DollarSign className="w-4 h-4" />
                      <span>Préstamo en Efectivo</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Desembolso nuevo desde la Caja Central del depósito.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setDisbursedFromCash(false);
                      if (!reason.trim()) {
                        setReason('Financiación de sobregiro de vales semanales');
                      }
                    }}
                    className={`p-3 rounded-lg border text-left transition-all ${
                      !disbursedFromCash
                        ? 'bg-purple-500/10 border-purple-500/40 ring-1 ring-purple-500/40 text-foreground'
                        : 'bg-[#0d121c] border-card-border text-muted-foreground hover:bg-[#131b28]'
                    }`}
                  >
                    <div className="flex items-center gap-2 font-semibold text-xs text-purple-400 mb-1">
                      <FileSpreadsheet className="w-4 h-4" />
                      <span>Financiación de Sobregiro</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-snug">
                      Financia vales ya retirados. <strong>Sin egreso de caja hoy</strong>.
                    </p>
                  </button>
                </div>

                {!disbursedFromCash && (
                  <div className="p-2.5 bg-purple-500/10 border border-purple-500/20 rounded-lg text-[11px] text-purple-300 flex items-start gap-2">
                    <CheckCircle2 className="w-4 h-4 text-purple-400 shrink-0 mt-0.5" />
                    <span>
                      <strong>Sin salida de caja hoy:</strong> El dinero ya fue retirado por el empleado mediante vales durante la semana. Este préstamo NO saca efectivo de caja, solo establece el plan de cuotas para no dejarlo sin sueldo en una sola liquidación.
                    </span>
                  </div>
                )}
              </div>

              {/* Monto Total a Prestar / Financiar */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground flex items-center justify-between">
                  <span className="flex items-center gap-1.5">
                    <DollarSign className="w-3.5 h-3.5 text-amber-400" />
                    <span>Monto Total a Financiar / Prestar:</span>
                  </span>
                  {Number(totalAmount) > 0 && (
                    <span className="text-amber-400 font-mono font-bold">
                      {formatCurrencyPYG(Number(totalAmount))}
                    </span>
                  )}
                </label>
                <div className="relative">
                  <input
                    type="number"
                    min="1000"
                    step="1"
                    value={totalAmount}
                    onChange={(e) => handleTotalAmountChange(e.target.value)}
                    placeholder="ej. 812000"
                    required
                    className="w-full bg-[#0d121c] border border-card-border rounded-lg pl-3 pr-10 py-2 text-xs font-mono font-bold text-foreground focus:outline-none focus:border-primary text-right"
                  />
                  <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono text-muted-foreground">
                    Gs.
                  </span>
                </div>
              </div>

              {/* Selector de Modo de Plan de Pago */}
              <div className="space-y-2 p-3 bg-[#0a0f18] border border-card-border rounded-xl">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-xs">
                  <span className="font-semibold text-foreground flex items-center gap-1.5">
                    <CalendarDays className="w-3.5 h-3.5 text-primary" />
                    <span>Definición del Plan de Cuotas:</span>
                  </span>
                  <div className="flex p-0.5 bg-[#0d121c] border border-card-border rounded-lg text-[11px] self-start sm:self-auto">
                    <button
                      type="button"
                      onClick={() => switchCalculationMode('BY_WEEKS')}
                      className={`px-2.5 py-1 rounded transition-colors ${
                        calculationMode === 'BY_WEEKS'
                          ? 'bg-primary text-white font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Por N° de Cuotas (Semanas)
                    </button>
                    <button
                      type="button"
                      onClick={() => switchCalculationMode('BY_AMOUNT')}
                      className={`px-2.5 py-1 rounded transition-colors ${
                        calculationMode === 'BY_AMOUNT'
                          ? 'bg-primary text-white font-semibold'
                          : 'text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      Por Cuota Semanal Fija
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                  {/* Campo N° de Semanas / Cuotas */}
                  <div className="space-y-1">
                    <label className={`text-[11px] font-semibold flex items-center gap-1.5 ${
                      calculationMode === 'BY_WEEKS' ? 'text-primary' : 'text-muted-foreground'
                    }`}>
                      <span>Cantidad de Cuotas (Semanas):</span>
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="1"
                        max="104"
                        step="1"
                        value={weeksCount}
                        onChange={(e) => handleWeeksCountChange(e.target.value)}
                        placeholder="ej. 11 o 13"
                        required
                        className={`w-full bg-[#0d121c] border rounded-lg pl-3 pr-16 py-2 text-xs font-mono font-bold text-foreground focus:outline-none text-right ${
                          calculationMode === 'BY_WEEKS'
                            ? 'border-primary ring-1 ring-primary/30'
                            : 'border-card-border'
                        }`}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono text-muted-foreground">
                        semanas
                      </span>
                    </div>
                  </div>

                  {/* Campo Monto Cuota Semanal */}
                  <div className="space-y-1">
                    <label className={`text-[11px] font-semibold flex items-center gap-1.5 ${
                      calculationMode === 'BY_AMOUNT' ? 'text-primary' : 'text-muted-foreground'
                    }`}>
                      <span>Cuota Semanal {calculationMode === 'BY_WEEKS' ? '(Calculada)' : 'Fija'}:</span>
                    </label>
                    <div className="relative">
                      <input
                        type="number"
                        min="1000"
                        step="1"
                        value={installmentAmount}
                        onChange={(e) => handleInstallmentAmountChange(e.target.value)}
                        placeholder="ej. 73819"
                        required
                        className={`w-full bg-[#0d121c] border rounded-lg pl-3 pr-10 py-2 text-xs font-mono font-bold text-foreground focus:outline-none text-right ${
                          calculationMode === 'BY_AMOUNT'
                            ? 'border-primary ring-1 ring-primary/30'
                            : 'border-card-border'
                        }`}
                      />
                      <span className="absolute right-3 top-1/2 -translate-y-1/2 text-[10px] font-mono text-muted-foreground">
                        Gs.
                      </span>
                    </div>
                  </div>
                </div>

                {/* Tarjeta de Resumen Automático de Cuotas */}
                {amortSummary && (
                  <div className="p-2.5 bg-primary/10 border border-primary/20 rounded-lg text-xs space-y-1 mt-2">
                    <div className="flex items-center justify-between font-mono font-bold text-primary text-[11px]">
                      <span className="flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5 text-primary" />
                        Plan de Amortización Automático:
                      </span>
                      <span>{amortSummary.totalWeeks} semanas consecutivas</span>
                    </div>
                    <p className="text-[11px] text-muted-foreground leading-relaxed">
                      {amortSummary.hasAdjustment ? (
                        <>
                          Se descontarán <strong className="text-foreground">{amortSummary.regularCount} cuotas de {formatCurrencyPYG(amortSummary.regularAmount)}</strong> y 1 cuota final de ajuste de <strong className="text-foreground">{formatCurrencyPYG(amortSummary.lastAmount)}</strong> cada sábado, completando los <strong className="text-foreground">{formatCurrencyPYG(amortSummary.totalExact)}</strong>. Tasa: 0%.
                        </>
                      ) : (
                        <>
                          Se descontará de forma fija <strong className="text-foreground">{formatCurrencyPYG(amortSummary.regularAmount)}</strong> cada sábado durante <strong className="text-foreground">{amortSummary.totalWeeks} semanas</strong> hasta completar los <strong className="text-foreground">{formatCurrencyPYG(amortSummary.totalExact)}</strong>. Tasa: 0%.
                        </>
                      )}
                    </p>
                  </div>
                )}
              </div>

              {/* Fechas de Entrega y Primer Descuento */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-sky-400" />
                    <span>Fecha de Entrega del Dinero:</span>
                  </label>
                  <DateInputPY
                    value={issueDate}
                    onChange={setIssueDate}
                    required
                    className="bg-[#0d121c] border border-card-border hover:border-sky-500/50 rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-sky-400 transition-colors"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-semibold text-sky-300 flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-sky-400" />
                    <span>Primer Sábado de Descuento:</span>
                  </label>
                  <DateInputPY
                    value={firstDeductionDate}
                    onChange={setFirstDeductionDate}
                    required
                    className="bg-[#0d121c] border border-card-border hover:border-sky-500/50 rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-sky-400 transition-colors"
                  />
                  {!disbursedFromCash && (
                    <p className="text-[10px] text-purple-300 font-mono mt-0.5">
                      • Elegí la fecha exacta en que empezará a descontarse la Cuota 1 (puede ser la semana que viene o más adelante).
                    </p>
                  )}
                </div>
              </div>

              {/* Motivo */}
              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">
                  Motivo / Destino del Préstamo (Opcional):
                </label>
                <input
                  type="text"
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="ej. Arreglo de moto / Urgencia médica / Reparación del hogar"
                  className="w-full bg-[#0d121c] border border-card-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              {/* Botones */}
              <div className="flex gap-2 pt-2 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  disabled={isSubmitting}
                  className="flex-1 py-2 rounded-lg border border-card-border bg-muted/20 hover:bg-muted/40 text-xs font-semibold text-muted-foreground transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="flex-1 py-2 rounded-lg bg-primary hover:bg-primary/90 text-white text-xs font-semibold flex items-center justify-center gap-2 shadow-lg shadow-primary/20 transition-all disabled:opacity-50"
                >
                  {isSubmitting ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <span>Registrar Préstamo</span>
                  )}
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Modal: Ver Cronograma de Cuotas del Préstamo */}
      {selectedLoan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-150 select-none">
          <div className="w-full max-w-xl bg-card border border-card-border rounded-xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
            
            {/* Cabecera */}
            <div className="p-4 bg-[#0b0e14] border-b border-card-border flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-foreground flex items-center gap-2 flex-wrap">
                  <span>Cronograma & Cuotas • {selectedLoan.loanNumber}</span>
                  <span className={`text-[10px] font-mono font-bold px-2 py-0.5 rounded border ${
                    selectedLoan.status === 'ACTIVE'
                      ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-400'
                      : selectedLoan.status === 'PAID'
                      ? 'border-blue-500/30 bg-blue-500/10 text-blue-400'
                      : 'border-amber-500/30 bg-amber-500/10 text-amber-400'
                  }`}>
                    {selectedLoan.status}
                  </span>
                  {selectedLoan.disbursedFromCash ? (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
                      Efectivo Caja
                    </span>
                  ) : (
                    <span className="text-[10px] font-mono px-2 py-0.5 rounded border border-purple-500/30 bg-purple-500/10 text-purple-400" title="Consolidación de sobregiro de vales">
                      Sobregiro Vales
                    </span>
                  )}
                </h3>
                <p className="text-xs text-muted-foreground font-mono mt-0.5">
                  Funcionario: <strong className="text-foreground">{selectedLoan.employee.firstName} {selectedLoan.employee.lastName}</strong> ({selectedLoan.employee.code})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedLoan(null)}
                className="text-muted-foreground hover:text-foreground p-1 rounded"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Resumen Superior */}
            <div className="p-4 bg-[#0d121c] border-b border-card-border grid grid-cols-3 gap-2 text-center text-xs font-mono">
              <div className="p-2 rounded bg-card/60 border border-card-border">
                <span className="text-[10px] text-muted-foreground block">Monto Original</span>
                <span className="font-bold text-foreground">{formatCurrencyPYG(selectedLoan.totalAmount)}</span>
              </div>
              <div className="p-2 rounded bg-card/60 border border-card-border">
                <span className="text-[10px] text-muted-foreground block">Total Ya Cobrado</span>
                <span className="font-bold text-emerald-400">{formatCurrencyPYG(selectedLoan.totalPaid)}</span>
              </div>
              <div className="p-2 rounded bg-card/60 border border-card-border">
                <span className="text-[10px] text-muted-foreground block">Saldo Restante</span>
                <span className="font-bold text-amber-400">{formatCurrencyPYG(selectedLoan.remainingBalance)}</span>
              </div>
            </div>

            {/* Reprogramar Fecha Exacta de Inicio de Descuento */}
            {selectedLoan.status === 'ACTIVE' && selectedLoan.paidInstallments === 0 && (
              <div className="px-4 py-2.5 bg-purple-500/10 border-b border-purple-500/20 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="font-mono text-[11px] text-purple-200">
                  <strong className="block text-purple-100">Fecha de inicio del descuento:</strong>
                  <span className="text-[10px] text-purple-300">
                    Si aún no empezó a cobrarse, podés cambiar el día exacto de la Cuota 1.
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <div className="w-36">
                    <DateInputPY
                      value={rescheduleDate}
                      onChange={setRescheduleDate}
                      className="bg-card border border-purple-400/40 rounded px-2 py-1 text-foreground text-xs"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={reschedulingLoan || !rescheduleDate}
                    onClick={handleRescheduleStart}
                    className="px-3 py-1.5 rounded bg-purple-600 hover:bg-purple-500 text-white font-semibold text-[11px] disabled:opacity-50 transition-colors"
                  >
                    {reschedulingLoan ? 'Guardando...' : 'Aplicar Fecha'}
                  </button>
                </div>
              </div>
            )}

            {/* Lista de Cuotas Programadas */}
            <div className="p-4 max-h-72 overflow-y-auto space-y-2">
              <div className="text-[11px] font-mono text-muted-foreground uppercase tracking-wider mb-2 flex items-center justify-between">
                <span>Cuotas Semanales Programadas:</span>
                <span>{selectedLoan.paidInstallments} de {selectedLoan.totalInstallments} completadas</span>
              </div>

              {selectedLoan.installments.map((inst) => {
                const sDate = new Date(inst.scheduledDate).toLocaleDateString('es-PY', {
                  weekday: 'short',
                  day: '2-digit',
                  month: '2-digit',
                  year: 'numeric',
                  timeZone: 'UTC',
                });
                return (
                  <div
                    key={inst.id}
                    className={`p-2.5 rounded-lg border text-xs flex items-center justify-between transition-colors ${
                      inst.isDeducted
                        ? 'bg-emerald-500/5 border-emerald-500/20 text-foreground'
                        : 'bg-[#0d121c] border-card-border text-muted-foreground'
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <div
                        className={`w-6 h-6 rounded-full flex items-center justify-center font-bold text-[10px] font-mono ${
                          inst.isDeducted
                            ? 'bg-emerald-500 text-white'
                            : 'bg-muted text-muted-foreground'
                        }`}
                      >
                        {inst.isDeducted ? <Check className="w-3.5 h-3.5" /> : inst.installmentNumber}
                      </div>
                      <div>
                        <div className="font-semibold text-foreground flex items-center gap-2">
                          <span>Cuota {inst.installmentNumber} de {selectedLoan.totalInstallments}</span>
                          <span className="font-mono text-primary font-bold">
                            {formatCurrencyPYG(inst.amount)}
                          </span>
                        </div>
                        <div className="text-[10px] font-mono text-muted-foreground flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-sky-400 shrink-0" />
                          <span>Prevista: {sDate}</span>
                          {inst.notes && inst.notes.includes('Pausado') && (
                            <span className="text-[10px] font-mono font-bold text-amber-300 bg-amber-500/10 px-1.5 py-0.5 rounded border border-amber-500/20 ml-1">
                              Reprogramada (+7d)
                            </span>
                          )}
                          {inst.isDeducted && inst.deductedDate && (
                            <span className="text-emerald-400 ml-1">
                              &bull; Descontado el {new Date(inst.deductedDate).toLocaleDateString('es-PY')}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 flex-wrap justify-end">
                      {inst.isDeducted ? (
                        <span className="text-[10px] font-mono font-bold text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20">
                          COBRADA
                        </span>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={collectingInstallmentId === inst.id || skippingInstallmentId === inst.id}
                            onClick={() => handleCollectInstallment(inst)}
                            className="inline-flex items-center gap-1 text-xs font-mono text-emerald-400 hover:text-emerald-300 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 rounded px-2.5 py-1 transition-colors disabled:opacity-50"
                            title="Marca esta cuota como COBRADA y actualiza el saldo restante"
                          >
                            {collectingInstallmentId === inst.id ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Cobrando...</span>
                              </>
                            ) : (
                              <>
                                <Check className="w-3 h-3" />
                                <span>Marcar Cobrada</span>
                              </>
                            )}
                          </button>

                          <button
                            type="button"
                            disabled={skippingInstallmentId === inst.id || collectingInstallmentId === inst.id}
                            onClick={() => handleSkipInstallment(inst.id)}
                            className="inline-flex items-center gap-1 text-xs font-mono text-amber-400 hover:text-amber-300 bg-amber-500/10 hover:bg-amber-500/20 border border-amber-500/30 rounded px-2.5 py-1 transition-colors disabled:opacity-50"
                            title="Pausa el descuento de esta semana y corre las fechas 7 días"
                          >
                            {skippingInstallmentId === inst.id ? (
                              <>
                                <Loader2 className="w-3 h-3 animate-spin" />
                                <span>Pausando...</span>
                              </>
                            ) : (
                              <>
                                <PauseCircle className="w-3 h-3" />
                                <span>Pausar esta semana</span>
                              </>
                            )}
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Pie de Acciones del Modal */}
            <div className="p-3 bg-[#0b0e14] border-t border-card-border flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={togglingLoanId === selectedLoan.id}
                  onClick={() => handleToggleStatus(selectedLoan)}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-card-border text-muted-foreground hover:text-foreground flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {selectedLoan.status === 'ACTIVE' ? (
                    <>
                      <PauseCircle className="w-3.5 h-3.5 text-amber-400" />
                      <span>Pausar Préstamo</span>
                    </>
                  ) : (
                    <>
                      <PlayCircle className="w-3.5 h-3.5 text-emerald-400" />
                      <span>Reanudar Préstamo</span>
                    </>
                  )}
                </button>

                {isOsvaldoSuperAdmin && (
                  <button
                    type="button"
                    disabled={deletingLoanId === selectedLoan.id}
                    onClick={() => handleDeleteLoan(selectedLoan)}
                    className="text-xs font-semibold px-3 py-1.5 rounded-lg border border-red-500/30 bg-red-500/10 text-red-400 hover:bg-red-500/20 flex items-center gap-1.5 transition-colors disabled:opacity-50"
                    title="Eliminar préstamo completo (Permiso exclusivo Dirección)"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Eliminar Préstamo</span>
                  </button>
                )}
              </div>

              <div className="flex items-center gap-2">
                {selectedLoan.status !== 'PAID' && (
                  <button
                    type="button"
                    onClick={() => setIsPaymentModalOpen(true)}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center gap-1.5 shadow-md transition-colors"
                  >
                    <CreditCard className="w-3.5 h-3.5" />
                    <span>Abono Extraordinario</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setSelectedLoan(null)}
                  className="px-3 py-1.5 rounded-lg border border-card-border text-xs text-muted-foreground hover:text-foreground"
                >
                  Cerrar
                </button>
              </div>
            </div>

          </div>
        </div>
      )}

      {/* Modal: Registrar Abono Extraordinario / Saldo Anticipado */}
      {isPaymentModalOpen && selectedLoan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/85 backdrop-blur-sm animate-in fade-in duration-150 select-none">
          <div className="w-full max-w-sm bg-card border border-card-border rounded-xl shadow-2xl overflow-hidden animate-in zoom-in-95 duration-150">
            <div className="p-4 bg-[#0b0e14] border-b border-card-border flex items-center justify-between">
              <h4 className="text-xs font-semibold text-foreground flex items-center gap-2">
                <CreditCard className="w-4 h-4 text-emerald-400" />
                <span>Registrar Abono en Efectivo</span>
              </h4>
              <button
                type="button"
                onClick={() => setIsPaymentModalOpen(false)}
                className="text-muted-foreground hover:text-foreground p-1 rounded"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <form onSubmit={handleManualPaymentSubmit} className="p-4 space-y-3">
              <div className="p-2.5 bg-[#0d121c] border border-card-border rounded-lg text-xs space-y-1">
                <div className="text-muted-foreground">Saldo actual por cobrar:</div>
                <div className="font-mono text-base font-bold text-amber-400">
                  {formatCurrencyPYG(selectedLoan.remainingBalance)}
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">
                  Monto que abona el personal (Gs.):
                </label>
                <input
                  type="number"
                  min="1"
                  max={selectedLoan.remainingBalance}
                  step="1"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  placeholder="ej. 174000"
                  required
                  autoFocus
                  className="w-full bg-[#0d121c] border border-card-border rounded-lg px-3 py-2 text-xs font-mono font-bold text-foreground focus:outline-none focus:border-primary text-right"
                />
              </div>

              <div className="space-y-1">
                <label className="text-xs font-semibold text-muted-foreground">
                  Observación:
                </label>
                <input
                  type="text"
                  value={paymentNotes}
                  onChange={(e) => setPaymentNotes(e.target.value)}
                  placeholder="ej. Pago adelantado en mano"
                  className="w-full bg-[#0d121c] border border-card-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="flex gap-2 pt-2 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => setIsPaymentModalOpen(false)}
                  className="flex-1 py-2 rounded-lg border border-card-border text-xs text-muted-foreground hover:text-foreground"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={isProcessingPayment || !paymentAmount}
                  className="flex-1 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  {isProcessingPayment ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <span>Confirmar Abono</span>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

    </div>
  );
}

