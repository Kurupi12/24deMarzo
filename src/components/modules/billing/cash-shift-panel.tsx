'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Landmark,
  Lock,
  Unlock,
  DollarSign,
  AlertTriangle,
  CheckCircle2,
  Plus,
  Minus,
  ShieldCheck,
  History,
  FileText,
  X,
  Archive,
  ArrowUpRight,
  ArrowDownRight,
  Receipt,
  UserCheck,
  Eye,
  EyeOff,
  Calculator,
  Banknote,
  Coins,
  Clock,
} from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import {
  getSaleCashAmount,
  getSaleTransferAmount,
  getSaleCardAmount,
  hasMissingTransferReference,
  formatPaymentBreakdownSummary,
} from '@/shared/utils/payment-breakdown';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  BanknoteCounter,
  INITIAL_DENOMINATIONS,
  CashDenominations,
  calculateBreakdownTotals,
  BILL_DENOMINATIONS,
  COIN_DENOMINATIONS,
} from './banknote-counter';
import { useCustomDialog } from '@/components/common/custom-dialog-provider';

export function CashShiftPanel({
  onTransferUpdated,
}: {
  onTransferUpdated?: () => void;
} = {}) {
  const { alert: customAlert } = useCustomDialog();
  const [shiftData, setShiftData] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [transferInputs, setTransferInputs] = useState<Record<string, string>>({});
  const [savingTransferId, setSavingTransferId] = useState<string | null>(null);

  // Seguridad de Ceguera y PIN de Supervisor (1126)
  const SUPERVISOR_PIN = '1126';
  const [showPinModal, setShowPinModal] = useState(false);
  const [enteredPin, setEnteredPin] = useState('');
  const [pinError, setPinError] = useState('');
  const [isRevealed, setIsRevealed] = useState(false);
  const [revealSecondsLeft, setRevealSecondsLeft] = useState(0);

  // Estados de Apertura
  const [openingMethod, setOpeningMethod] = useState<'calculator' | 'direct'>('calculator');
  const [openingBalance, setOpeningBalance] = useState('');
  const [openingBreakdown, setOpeningBreakdown] = useState<CashDenominations>(INITIAL_DENOMINATIONS);
  const [openingNotes, setOpeningNotes] = useState('');

  // Modal de Discrepancia al Abrir Caja
  const [mismatchOpeningData, setMismatchOpeningData] = useState<{
    declared: number;
    expected: number;
    diff: number;
    notes: string;
  } | null>(null);
  const [mismatchNoteError, setMismatchNoteError] = useState(false);
  const mismatchNotesInputRef = useRef<HTMLInputElement>(null);

  // Estados de Cierre
  const [showCloseModal, setShowCloseModal] = useState(false);
  const [closingMethod, setClosingMethod] = useState<'calculator' | 'direct'>('calculator');
  const [closingBalance, setClosingBalance] = useState('');
  const [closingBreakdown, setClosingBreakdown] = useState<CashDenominations>(INITIAL_DENOMINATIONS);
  const [closingNotes, setClosingNotes] = useState('');

  // Modal de Confirmación Estilizado de Cierre
  const [pendingCloseAmount, setPendingCloseAmount] = useState<number | null>(null);

  // Modal de Corrección / Reapertura de Cierre Accidental con Código OTP de Osvaldo
  const [reopenTargetShift, setReopenTargetShift] = useState<any>(null);
  const [reopenOtpCode, setReopenOtpCode] = useState('');
  const [reopenReason, setReopenReason] = useState('');
  const [reopenError, setReopenError] = useState('');
  const [reopening, setReopening] = useState(false);

  // Filtro del historial unificado del turno actual
  const [turnFeedFilter, setTurnFeedFilter] = useState<'ALL' | 'TRANSFER' | 'CASH' | 'LIBRETA' | 'EXPENSE'>('ALL');

  // Modales Informativos y de Auditoría Post-Cierre
  const [showClosingSuccessModal, setShowClosingSuccessModal] = useState<any>(null);
  const [selectedShiftForBreakdown, setSelectedShiftForBreakdown] = useState<any>(null);

  // Modales de Movimientos de Caja Menor
  const [showIncomeModal, setShowIncomeModal] = useState(false);
  const [showExpenseModal, setShowExpenseModal] = useState(false);
  const [showSafeDepositModal, setShowSafeDepositModal] = useState(false);

  // Formulario de Movimiento
  const [movementAmount, setMovementAmount] = useState('');
  const [movementDescription, setMovementDescription] = useState('');
  const [movementCategory, setMovementCategory] = useState('');
  const [movementBeneficiary, setMovementBeneficiary] = useState('');
  const [envelopeCode, setEnvelopeCode] = useState('');
  const [receiptNo, setReceiptNo] = useState('');
  const [savingMovement, setSavingMovement] = useState(false);

  // Vista de Historial
  const [showHistoryView, setShowHistoryView] = useState(false);

  const fetchShift = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/billing/shifts');
      const json = await res.json();
      if (json.success) {
        setShiftData(json.data);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchShift();
  }, []);

  // Temporizador de auto-bloqueo a los 30 segundos si se revela con PIN
  useEffect(() => {
    if (!isRevealed || revealSecondsLeft <= 0) {
      if (isRevealed && revealSecondsLeft <= 0) {
        setIsRevealed(false);
      }
      return;
    }

    const timer = setInterval(() => {
      setRevealSecondsLeft((prev) => {
        if (prev <= 1) {
          setIsRevealed(false);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => clearInterval(timer);
  }, [isRevealed, revealSecondsLeft]);

  // Verificación del PIN de Supervisor (1126)
  const handleVerifyPin = (e: React.FormEvent) => {
    e.preventDefault();
    if (enteredPin === SUPERVISOR_PIN) {
      setIsRevealed(true);
      setRevealSecondsLeft(30);
      setShowPinModal(false);
      setEnteredPin('');
      setPinError('');
    } else {
      setPinError('PIN incorrecto. Acceso denegado.');
      setEnteredPin('');
    }
  };

  const currentShift = shiftData?.currentShift;
  const lastClosedShift = shiftData?.lastClosedShift;
  const metrics = shiftData?.metrics;
  const history = shiftData?.history || [];

  const handleReopenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reopenTargetShift) return;
    if (!reopenOtpCode.trim() || !reopenReason.trim()) {
      setReopenError('Ingrese el código de único uso de Osvaldo y el motivo.');
      return;
    }

    setReopening(true);
    setReopenError('');
    try {
      const res = await fetch('/api/v1/billing/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'REOPEN',
          shiftId: reopenTargetShift.id,
          code: reopenOtpCode.trim(),
          reason: reopenReason.trim(),
        }),
      });
      const json = await res.json();
      if (json.success) {
        setReopenTargetShift(null);
        setReopenOtpCode('');
        setReopenReason('');
        setShowHistoryView(false);
        await fetchShift();
        await customAlert({
          title: 'Cierre Reabierto con Auditoría',
          message: 'El turno volvió a quedar abierto conservando el registro del cierre previo en el acta. Puede continuar operando o realizar el nuevo conteo de cierre.',
          variant: 'primary',
        });
      } else {
        setReopenError(json.error?.message || 'Código inválido o expirado.');
      }
    } catch {
      setReopenError('Error de conexión al verificar el código.');
    } finally {
      setReopening(false);
    }
  };
  const pendingTransfers: any[] = shiftData?.pendingTransfers || [];
  const pendingTransfersTotal: number = shiftData?.pendingTransfersTotal || 0;

  const handleSaveTransferReference = async (saleId: string) => {
    const ref = (transferInputs[saleId] || '').trim();
    if (!ref) {
      await customAlert({
        title: 'Ingrese el N° de Comprobante',
        message: 'Escriba el número de comprobante o referencia bancaria SIPAP antes de guardar.',
        variant: 'warning',
      });
      return;
    }

    setSavingTransferId(saleId);
    try {
      const res = await fetch(`/api/v1/billing/sales/${saleId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentReference: ref }),
      });
      const json = await res.json();
      if (json.success) {
        setTransferInputs((prev) => {
          const next = { ...prev };
          delete next[saleId];
          return next;
        });
        await fetchShift();
        onTransferUpdated?.();
      } else {
        await customAlert({
          title: 'Error al Guardar Comprobante',
          message: json.error?.message || 'No se pudo actualizar el comprobante de transferencia.',
          variant: 'danger',
        });
      }
    } finally {
      setSavingTransferId(null);
    }
  };

  const renderPendingTransfersCard = (compact = false) => {
    if (pendingTransfers.length === 0) return null;

    return (
      <div className="bg-amber-500/5 border border-amber-500/35 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/20 pb-2.5">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
            <div>
              <h3 className="text-xs font-mono uppercase text-amber-300 font-bold">
                Transferencias SIPAP Pendientes de Comprobante ({pendingTransfers.length})
              </h3>
              <p className="text-[11px] text-muted-foreground font-sans">
                Ventas enviadas que esperan confirmación de transferencia. Quedan registradas aquí hasta cargar su número (incluso de días anteriores).
              </p>
            </div>
          </div>
          <span className="px-2.5 py-1 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 font-mono font-bold text-xs">
            Total por confirmar: {formatCurrencyPYG(pendingTransfersTotal)}
          </span>
        </div>

        <div className={`space-y-2 ${compact ? 'max-h-52' : 'max-h-80'} overflow-y-auto pr-1`}>
          {pendingTransfers.map((t) => {
            const isCurrentShift = currentShift && t.cashShiftId === currentShift.id;
            return (
              <div
                key={t.id}
                className="p-2.5 rounded-lg bg-[#0d121c] border border-card-border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 text-xs"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-foreground">{t.saleNumber}</span>
                    <span className="font-semibold text-foreground truncate">{t.customerName}</span>
                    <span
                      className={`px-1.5 py-0.5 rounded text-[9px] font-mono font-bold border ${
                        isCurrentShift
                          ? 'bg-primary/15 text-primary border-primary/30'
                          : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                      }`}
                    >
                      {isCurrentShift ? 'Turno actual' : format(new Date(t.createdAt), 'dd/MM HH:mm', { locale: es })}
                    </span>
                  </div>
                  <div className="text-[11px] font-mono text-muted-foreground">
                    RUC/CI: {t.customerRuc} &bull; Monto:{' '}
                    <strong className="text-amber-300">{formatCurrencyPYG(t.grandTotal)}</strong>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <input
                    type="text"
                    value={transferInputs[t.id] || ''}
                    onChange={(e) =>
                      setTransferInputs((prev) => ({ ...prev, [t.id]: e.target.value }))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        handleSaveTransferReference(t.id);
                      }
                    }}
                    placeholder="N° Comprobante SIPAP..."
                    className="w-44 sm:w-48 bg-card border border-amber-500/40 rounded px-2.5 py-1.5 font-mono text-xs text-foreground focus:outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    disabled={savingTransferId === t.id}
                    onClick={() => handleSaveTransferReference(t.id)}
                    className="px-3 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-mono text-xs font-bold transition-colors disabled:opacity-50"
                  >
                    {savingTransferId === t.id ? 'Guardando...' : 'Guardar'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  // Totales calculados de billetaje en vivo
  const openingBreakdownTotal = calculateBreakdownTotals(openingBreakdown).grandTotal;
  const closingBreakdownTotal = calculateBreakdownTotals(closingBreakdown).grandTotal;

  // Apertura de caja: Ejecución de apertura real
  const executeOpenShift = async (amount: number, notesStr: string) => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/billing/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'OPEN',
          openingBalance: amount,
          openingNotes: notesStr.trim() || undefined,
          breakdown: openingMethod === 'calculator' ? openingBreakdown : undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setMismatchOpeningData(null);
        setOpeningBalance('');
        setOpeningNotes('');
        setOpeningBreakdown({ ...INITIAL_DENOMINATIONS });
        fetchShift();
      } else {
        await customAlert({
          title: 'Error de Apertura',
          message: data.error?.message || 'Error al abrir caja',
          variant: 'danger',
        });
      }
    } finally {
      setLoading(false);
    }
  };

  // Apertura de caja: Verificación previa de ceguera y discrepancias
  const handleOpenShift = async (e: React.FormEvent) => {
    e.preventDefault();
    const finalAmount = openingMethod === 'calculator'
      ? openingBreakdownTotal
      : Number(openingBalance) || 0;

    if (finalAmount <= 0 && openingMethod === 'direct' && openingBalance === '') {
      await customAlert({
        title: 'Monto Requerido',
        message: 'Debe ingresar el monto de efectivo que encuentra físicamente en el cajón para iniciar el turno.',
        variant: 'warning',
      });
      return;
    }

    const expectedPreviousClose = shiftData?.lastClosedShift ? Number(shiftData.lastClosedShift.closingBalance) : null;

    // Si hay un saldo anterior registrado y NO coincide exactamente con el conteo físico:
    if (expectedPreviousClose !== null && finalAmount !== expectedPreviousClose) {
      setMismatchNoteError(false);
      setMismatchOpeningData({
        declared: finalAmount,
        expected: expectedPreviousClose,
        diff: finalAmount - expectedPreviousClose,
        notes: openingNotes,
      });
      return;
    }

    // Si coincide perfectamente o es la primera apertura:
    await executeOpenShift(finalAmount, openingNotes);
  };

  // Cierre de caja: Solicitar confirmación con Modal Estilizado (sin window.confirm)
  const handleCloseShift = (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentShift) return;

    const finalAmount = closingMethod === 'calculator'
      ? closingBreakdownTotal
      : Number(closingBalance) || 0;

    if (finalAmount < 0) {
      customAlert({
        title: 'Monto Inválido',
        message: 'El monto físico en efectivo no puede ser negativo.',
        variant: 'warning',
      });
      return;
    }

    setPendingCloseAmount(finalAmount);
  };

  // Cierre de caja: Ejecución definitiva tras confirmación en modal
  const executeCloseShift = async () => {
    if (pendingCloseAmount === null || !currentShift) return;

    setLoading(true);
    try {
      const res = await fetch('/api/v1/billing/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'CLOSE',
          shiftId: currentShift.id,
          closingBalance: pendingCloseAmount,
          notes: closingNotes.trim() || undefined,
          breakdown: closingMethod === 'calculator' ? closingBreakdown : undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setPendingCloseAmount(null);
        setShowCloseModal(false);
        setClosingBalance('');
        setClosingNotes('');
        setClosingBreakdown({ ...INITIAL_DENOMINATIONS });
        setShowClosingSuccessModal(data.data);
        fetchShift();
      } else {
        await customAlert({
          title: 'Error de Cierre',
          message: data.error?.message || 'Error al cerrar caja',
          variant: 'danger',
        });
      }
    } finally {
      setLoading(false);
    }
  };

  // Guardar Movimiento (Sencillo, Gasto o Extracción a Sobre)
  const handleCreateMovement = async (type: string) => {
    if (!movementAmount || Number(movementAmount) <= 0 || !movementDescription.trim()) {
      await customAlert({
        title: 'Datos Incompletos',
        message: 'El monto debe ser mayor a cero y el motivo o justificación es obligatorio.',
        variant: 'warning',
      });
      return;
    }
    setSavingMovement(true);
    try {
      const res = await fetch('/api/v1/billing/shifts/movements', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shiftId: currentShift.id,
          type,
          category: movementCategory || (type === 'SAFE_DEPOSIT' ? 'EXTRACCION_SOBRE' : type === 'INCOME_CHANGE' ? 'SENCILLO' : 'GASTO_OPERATIVO'),
          amount: Number(movementAmount),
          description: movementDescription.trim(),
          beneficiary: movementBeneficiary.trim() || undefined,
          envelopeCode: envelopeCode.trim() || undefined,
          receiptNo: receiptNo.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (data.success) {
        setShowIncomeModal(false);
        setShowExpenseModal(false);
        setShowSafeDepositModal(false);
        setMovementAmount('');
        setMovementDescription('');
        setMovementCategory('');
        setMovementBeneficiary('');
        setEnvelopeCode('');
        setReceiptNo('');
        fetchShift();
      } else {
        await customAlert({
          title: 'Error de Movimiento',
          message: data.error?.message || 'Error al registrar movimiento',
          variant: 'danger',
        });
      }
    } finally {
      setSavingMovement(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Barra de Título, Modo Ceguera y Conmutador de Vistas */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-card-border p-4 rounded-xl shadow-lg">
        <div className="flex items-center gap-2.5">
          <Landmark className="w-5 h-5 text-primary" />
          <div>
            <h2 className="text-base font-bold text-foreground font-sans">
              Control de Turnos de Caja, Tesorería & Arqueos a Ciegas
            </h2>
            <p className="text-[11px] text-muted-foreground font-mono">
              Terminal: {shiftData?.register?.name || 'Caja Mostrador Central'} ({shiftData?.register?.code || 'CAJA-01'})
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowHistoryView(!showHistoryView)}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-mono transition-colors ${
              showHistoryView
                ? 'bg-primary text-white border-primary'
                : 'bg-[#0d121c] border-card-border text-muted-foreground hover:text-foreground'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            <span>{showHistoryView ? 'Volver al Turno' : 'Historial de Cierres'}</span>
          </button>

          <span
            className={`px-2.5 py-1 rounded text-[10px] font-mono font-bold border ${
              currentShift
                ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                : 'bg-danger/10 text-danger border-danger/20'
            }`}
          >
            {currentShift ? 'Turno Abierto (Operativo)' : 'Caja Cerrada (Inactiva)'}
          </span>
        </div>
      </div>

      {showHistoryView ? (
        /* VISTA DE HISTORIAL DE CIERRES INMUTABLES */
        <div className="bg-card border border-card-border rounded-xl p-5 space-y-4 shadow-lg">
          <div className="flex items-center justify-between border-b border-card-border pb-3">
            <h3 className="text-xs font-mono uppercase tracking-wider text-muted-foreground font-semibold flex items-center gap-1.5">
              <Archive className="w-4 h-4 text-primary" /> Registro Histórico de Cierres de Caja Inmutables
            </h3>
            <span className="text-[11px] font-mono text-muted-foreground">{history.length} turnos archivados</span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-[#0d121c] border-b border-card-border text-[10px] uppercase text-muted-foreground">
                <tr>
                  <th className="py-2.5 px-3">Apertura</th>
                  <th className="py-2.5 px-3">Cierre</th>
                  <th className="py-2.5 px-3 text-right">Fondo Inicial</th>
                  <th className="py-2.5 px-3 text-right">Cobrado Efectivo</th>
                  <th className="py-2.5 px-3 text-right">Gastos / Salidas</th>
                  <th className="py-2.5 px-3 text-right">Sobres Fuerte</th>
                  <th className="py-2.5 px-3 text-right">Declarado Cajón</th>
                  <th className="py-2.5 px-3 text-center">Diferencia</th>
                  <th className="py-2.5 px-3 text-center">Billetaje</th>
                  <th className="py-2.5 px-3 text-center">Estado</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-card-border text-muted-foreground">
                {history.map((s: any) => {
                  const diff = Number(s.difference || 0);
                  const hasBreakdown = !!s.cashCountBreakdown;
                  return (
                    <tr key={s.id} className="hover:bg-muted/10">
                      <td className="py-2.5 px-3 text-[11px] text-foreground">
                        {format(new Date(s.openedAt), 'dd/MM/yyyy HH:mm', { locale: es })}
                      </td>
                      <td className="py-2.5 px-3 text-[11px]">
                        {s.closedAt ? format(new Date(s.closedAt), 'dd/MM/yyyy HH:mm', { locale: es }) : 'En curso'}
                      </td>
                      <td className="py-2.5 px-3 text-right">{formatCurrencyPYG(Number(s.openingBalance))}</td>
                      <td className="py-2.5 px-3 text-right text-foreground font-bold">
                        {formatCurrencyPYG(Number(s.totalCashCollected ?? s.totalCashSales ?? 0))}
                        {Number(s.totalCustomerPaymentsCash || 0) > 0 && (
                          <span className="block text-[9px] text-emerald-400 font-normal">
                            Libreta: {formatCurrencyPYG(Number(s.totalCustomerPaymentsCash))}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-right text-danger">{formatCurrencyPYG(Number(s.totalExpenses || 0))}</td>
                      <td className="py-2.5 px-3 text-right text-accent font-bold">{formatCurrencyPYG(Number(s.totalSafeDeposits || 0))}</td>
                      <td className="py-2.5 px-3 text-right text-emerald-400 font-bold">{formatCurrencyPYG(Number(s.closingBalance || 0))}</td>
                      <td className="py-2.5 px-3 text-center">
                        {s.isOpen ? (
                          <span className="text-[10px] text-muted-foreground">-</span>
                        ) : diff === 0 ? (
                          <span className="text-[10px] text-emerald-400 font-bold">Cuadrado</span>
                        ) : diff > 0 ? (
                          <span className="text-[10px] text-accent font-bold">+{formatCurrencyPYG(diff)}</span>
                        ) : (
                          <span className="text-[10px] text-danger font-bold">{formatCurrencyPYG(diff)}</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        {hasBreakdown ? (
                          <button
                            type="button"
                            onClick={() => setSelectedShiftForBreakdown(s)}
                            className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-primary/10 border border-primary/30 text-[10px] text-primary hover:bg-primary/20 transition-colors"
                          >
                            <Banknote className="w-3 h-3" />
                            <span>Ver Arqueo</span>
                          </button>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">-</span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-center">
                        <div className="inline-flex items-center gap-1.5">
                          {s.isOpen ? (
                            <span className="px-1.5 py-0.5 rounded text-[9px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/20 font-bold">Abierto</span>
                          ) : (
                            <span
                              title={s.closingNotes || 'Turno cerrado e inmutable'}
                              className="px-1.5 py-0.5 rounded text-[9px] bg-card border border-card-border text-muted-foreground font-bold"
                            >
                              Cerrado
                            </span>
                          )}
                          {!s.isOpen && !currentShift && lastClosedShift?.id === s.id && (
                            <button
                              type="button"
                              onClick={() => {
                                setReopenTargetShift(s);
                                setReopenOtpCode('');
                                setReopenReason('Cierre accidental (verificado y corregido)');
                                setReopenError('');
                              }}
                              className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 text-[10px] font-bold transition-colors"
                              title="Corregir / Reabrir este cierre con código OTP de Osvaldo"
                            >
                              Corregir Cierre
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : currentShift ? (
        /* VISTA: TURNO DE CAJA ACTIVO */
        <div className="space-y-5">
          {currentShift.closingNotes && (
            <div className="p-3.5 rounded-xl bg-sky-500/10 border border-sky-500/30 flex items-start gap-3 text-xs text-sky-200 shadow-md">
              <ShieldCheck className="w-5 h-5 shrink-0 text-sky-400 mt-0.5" />
              <div className="space-y-0.5">
                <p className="font-bold">Turno Reabierto para Corrección (Auditoría Activa)</p>
                <p className="text-[11px] text-sky-200/80 font-mono leading-relaxed">{currentShift.closingNotes}</p>
              </div>
            </div>
          )}
          {/* Alerta de Apertura con Sobrante o Discrepancia Justificada */}
          {currentShift.openingDifference && Number(currentShift.openingDifference) !== 0 && (() => {
            const isOpeningSurplus = Number(currentShift.openingDifference) > 0;
            return (
              <div
                className={`p-3.5 rounded-xl border flex items-start gap-3 text-xs shadow-md ${
                  isOpeningSurplus
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                    : 'bg-warning/10 border-warning/30 text-warning'
                }`}
              >
                {isOpeningSurplus ? (
                  <Coins className="w-5 h-5 shrink-0 text-emerald-400 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 shrink-0 text-warning mt-0.5" />
                )}
                <div className="space-y-1 font-mono">
                  <p className="font-bold">
                    {isOpeningSurplus
                      ? `Apertura Habilitada con Sobrante Justificado: +${formatCurrencyPYG(Number(currentShift.openingDifference))}`
                      : `Apertura Habilitada con Discrepancia Justificada: ${formatCurrencyPYG(Number(currentShift.openingDifference))}`}
                  </p>
                  {currentShift.openingNotes && (
                    <p className="text-[11px] text-muted-foreground font-sans">
                      Motivo asentado para auditoría: <strong className="text-foreground">&ldquo;{currentShift.openingNotes}&rdquo;</strong>
                    </p>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Tarjetas Métricas en Vivo */}
          <div className="grid grid-cols-2 md:grid-cols-6 gap-3">
            <div className="p-3 rounded-xl bg-card border border-card-border">
              <span className="text-[10px] font-mono uppercase text-muted-foreground block">Fondo Apertura</span>
              <p className="text-sm font-bold font-mono text-foreground mt-1">
                {formatCurrencyPYG(metrics?.openingBalance || 0)}
              </p>
              {currentShift.openingDifference && Number(currentShift.openingDifference) !== 0 ? (
                <span className="text-[9px] font-mono text-warning block mt-0.5 font-bold">
                  Dif: {Number(currentShift.openingDifference) > 0 ? '+' : ''}{formatCurrencyPYG(Number(currentShift.openingDifference))}
                </span>
              ) : (
                <span className="text-[9px] font-mono text-emerald-400 block mt-0.5">
                  Cuadrado con cierre previo
                </span>
              )}
            </div>

            <div className="p-3 rounded-xl bg-card border border-card-border">
              <span className="text-[10px] font-mono uppercase text-emerald-400 block flex items-center gap-1">
                <ArrowDownRight className="w-3 h-3 text-emerald-400" /> Cobrado Efectivo
              </span>
              <p className="text-sm font-bold font-mono text-emerald-400 mt-1">
                +{formatCurrencyPYG(metrics?.totalCashCollected ?? ((metrics?.cashSales || 0) + (metrics?.customerPaymentsCash || 0)))}
              </p>
              <span className="text-[9px] font-mono text-muted-foreground block mt-0.5 leading-tight">
                {metrics?.cashSalesCount ?? 0} contado &bull; {metrics?.customerPaymentsCashCount ?? 0} libreta
              </span>
              {Number(metrics?.customerPaymentsCash || 0) > 0 && (
                <span className="text-[9px] font-mono text-emerald-300/90 block leading-tight">
                  Incl. {formatCurrencyPYG(metrics.customerPaymentsCash)} de libreta
                </span>
              )}
            </div>

            <div className="p-3 rounded-xl bg-card border border-card-border">
              <span className="text-[10px] font-mono uppercase text-primary block flex items-center gap-1">
                <Plus className="w-3 h-3 text-primary" /> Sencillo Ingresado
              </span>
              <p className="text-sm font-bold font-mono text-primary mt-1">
                +{formatCurrencyPYG(metrics?.incomes || 0)}
              </p>
              <span className="text-[9px] font-mono text-muted-foreground block">Para dar cambio</span>
            </div>

            <div className="p-3 rounded-xl bg-card border border-card-border">
              <span className="text-[10px] font-mono uppercase text-danger block flex items-center gap-1">
                <Minus className="w-3 h-3 text-danger" /> Gastos / Adelantos
              </span>
              <p className="text-sm font-bold font-mono text-danger mt-1">
                -{formatCurrencyPYG(metrics?.expenses || 0)}
              </p>
              <span className="text-[9px] font-mono text-muted-foreground block">Salidas de caja</span>
            </div>

            <div className="p-3 rounded-xl bg-card border border-card-border">
              <span className="text-[10px] font-mono uppercase text-accent block flex items-center gap-1">
                <Archive className="w-3 h-3 text-accent" /> Retirado a Sobre
              </span>
              <p className="text-sm font-bold font-mono text-accent mt-1">
                -{formatCurrencyPYG(metrics?.safeDeposits || 0)}
              </p>
              <span className="text-[9px] font-mono text-muted-foreground block">En caja fuerte</span>
            </div>

            {/* Efectivo en Cajón: Ceguera Total con Autorización por PIN 1126 */}
            <div className="p-3 rounded-xl bg-[#0d121c] border-2 border-primary/40 shadow-inner flex flex-col justify-between">
              <span className="text-[10px] font-mono uppercase text-primary font-bold flex items-center justify-between">
                <span>Efectivo en Cajón</span>
                {!isRevealed ? (
                  <button
                    type="button"
                    onClick={() => {
                      setShowPinModal(true);
                      setEnteredPin('');
                      setPinError('');
                    }}
                    className="p-1 rounded text-muted-foreground/60 hover:text-amber-400 hover:bg-card transition-colors"
                    title="Auditoría: Desbloquear con PIN de Supervisor"
                  >
                    <Lock className="w-3.5 h-3.5" />
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setIsRevealed(false);
                      setRevealSecondsLeft(0);
                    }}
                    className="text-[10px] text-danger hover:underline flex items-center gap-1 font-mono font-bold"
                    title="Volver a bloquear inmediatamente"
                  >
                    <EyeOff className="w-3 h-3" /> Bloquear
                  </button>
                )}
              </span>

              <p className="text-base font-bold font-mono text-emerald-400 mt-1">
                {!isRevealed ? '••••••••' : formatCurrencyPYG(metrics?.expectedCashInDrawer || 0)}
              </p>

              <div className="text-[9px] font-mono mt-0.5">
                {!isRevealed ? (
                  <span className="text-muted-foreground">Protegido (Ceguera Total)</span>
                ) : (
                  <span className="text-amber-400 flex items-center gap-1 font-bold">
                    <Clock className="w-3 h-3 shrink-0" /> Ocultando en {revealSecondsLeft}s
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Barra de Acciones Rápidas y Botón de Cierre */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-card border border-card-border p-3 rounded-xl">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-mono text-muted-foreground font-semibold uppercase mr-1">
                Movimientos:
              </span>

              <button
                type="button"
                onClick={() => {
                  setMovementCategory('SENCILLO');
                  setMovementDescription('Carga de sencillo para dar vuelto');
                  setShowIncomeModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary/10 border border-primary/30 text-primary hover:bg-primary/20 text-xs font-mono font-semibold transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>+ Sencillo</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMovementCategory('ADELANTO_PERSONAL');
                  setMovementDescription('');
                  setShowExpenseModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-danger/10 border border-danger/30 text-danger hover:bg-danger/20 text-xs font-mono font-semibold transition-colors"
              >
                <Minus className="w-3.5 h-3.5" />
                <span>- Gasto / Salida</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setMovementCategory('EXTRACCION_SOBRE');
                  setMovementDescription('Extracción de billetes de 100k y 50k a sobre de seguridad');
                  setShowSafeDepositModal(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-accent/10 border border-accent/30 text-accent hover:bg-accent/20 text-xs font-mono font-semibold transition-colors"
              >
                <Archive className="w-3.5 h-3.5" />
                <span>Extraer Billetes Grandes a Sobre</span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => setShowCloseModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-danger hover:bg-danger/90 text-white text-xs font-mono font-bold shadow-md transition-colors"
            >
              <Lock className="w-4 h-4" />
              <span>Realizar Arqueo & Cerrar Caja</span>
            </button>
          </div>

          {/* Registro Completo del Turno: Ventas (Efectivo, Transferencia, Libreta), Cobros y Gastos */}
          {(() => {
            type TurnItem = {
              id: string;
              kind: 'SALE' | 'LIBRETA_PAYMENT' | 'MOVEMENT';
              createdAt: string;
              title: string;
              subtitleParts: string[];
              badgeText: string;
              badgeClass: string;
              iconBoxClass: string;
              iconType: 'IN' | 'OUT' | 'SAFE' | 'BANK' | 'LIBRETA';
              amountText: string;
              amountClass: string;
              missingTransferRef?: boolean;
              settledInShift?: boolean;
              categories: Array<'TRANSFER' | 'CASH' | 'LIBRETA' | 'EXPENSE'>;
            };

            const settledCreditSet = new Set<string>(metrics?.settledCreditSaleIds || []);
            const turnItems: TurnItem[] = [];

            for (const s of currentShift.sales || []) {
              const isCreditAccount = s.paymentCondition === 'A_CUENTA' || s.paymentCondition === 'CREDITO';
              const isMixed = !isCreditAccount && s.paymentMethod === 'MIXTO';
              const cashPart = !isCreditAccount ? getSaleCashAmount(s) : 0;
              const transferPart = !isCreditAccount ? getSaleTransferAmount(s) : 0;
              const cardPart = !isCreditAccount ? getSaleCardAmount(s) : 0;
              const isTransfer = !isCreditAccount && s.paymentMethod === 'TRANSFERENCIA_BANCARIA';
              const isCash = !isCreditAccount && s.paymentMethod === 'EFECTIVO';
              const isCashCountedInDrawer =
                !isCreditAccount && s.paymentCondition === 'CONTADO' && s.status === 'COMPLETED' && cashPart > 0;
              const displayAmount =
                s.isScheduled && s.status !== 'COMPLETED' && Number(s.downPayment || 0) > 0
                  ? Number(s.downPayment)
                  : Number(s.grandTotal || 0);

              const categories: TurnItem['categories'] = [];
              if (isTransfer || transferPart > 0 || cardPart > 0 || (!isCash && !isMixed && !isCreditAccount)) {
                categories.push('TRANSFER');
              }
              if (isCashCountedInDrawer) categories.push('CASH');
              if (isCreditAccount) categories.push('LIBRETA');

              const subtitleParts = [
                format(new Date(s.createdAt), 'HH:mm'),
                `RUC: ${s.customerRuc || '-'}`,
              ];
              if (s.invoice?.invoiceNumber) {
                subtitleParts.push(`Fact: ${s.invoice.invoiceNumber}`);
              }
              if (isMixed) {
                subtitleParts.push(formatPaymentBreakdownSummary(s));
                if (isCashCountedInDrawer) {
                  subtitleParts.push(`Efectivo al cajón: ${formatCurrencyPYG(cashPart)}`);
                }
              } else if (isTransfer) {
                subtitleParts.push(
                  s.paymentReference?.trim()
                    ? `Ref. SIPAP: ${s.paymentReference.trim()}`
                    : 'Banco (Sin ref. cargada)'
                );
              } else if (isCreditAccount) {
                subtitleParts.push('Libreta / Cuenta Corriente (No cajón)');
              } else if (isCashCountedInDrawer) {
                subtitleParts.push('Efectivo al cajón');
              } else if (isCash && s.isScheduled) {
                subtitleParts.push('Pedido programado / Seña');
              } else {
                subtitleParts.push(`${String(s.paymentMethod || '').replace(/_/g, ' ')} (No cajón)`);
              }

              const missingRef = hasMissingTransferReference(s);

              turnItems.push({
                id: `sale-${s.id}`,
                kind: 'SALE',
                createdAt: s.createdAt,
                title: `Venta ${s.saleNumber} • ${s.customerName}`,
                subtitleParts,
                badgeText: isCreditAccount
                  ? 'Venta Libreta'
                  : isMixed
                  ? 'Pago Mixto'
                  : isTransfer
                  ? 'Transferencia'
                  : isCashCountedInDrawer
                  ? 'Venta Efectivo'
                  : String(s.paymentMethod || 'Otro').replace(/_/g, ' '),
                badgeClass: isCreditAccount
                  ? 'bg-purple-500/15 border-purple-500/30 text-purple-300'
                  : isMixed
                  ? 'bg-indigo-500/15 border-indigo-500/30 text-indigo-300'
                  : isTransfer
                  ? 'bg-sky-500/15 border-sky-500/30 text-sky-300'
                  : isCashCountedInDrawer
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-slate-500/15 border-slate-500/30 text-slate-300',
                iconBoxClass: isCreditAccount
                  ? 'bg-purple-500/20 text-purple-300'
                  : isMixed
                  ? 'bg-indigo-500/20 text-indigo-300'
                  : isTransfer
                  ? 'bg-sky-500/20 text-sky-400'
                  : isCashCountedInDrawer
                  ? 'bg-emerald-500/20 text-emerald-400'
                  : 'bg-slate-500/20 text-slate-300',
                iconType: isCreditAccount ? 'LIBRETA' : isTransfer || (isMixed && cashPart === 0) ? 'BANK' : 'IN',
                amountText: isMixed && isCashCountedInDrawer
                  ? `+${formatCurrencyPYG(cashPart)} (cajón) / ${formatCurrencyPYG(displayAmount)}`
                  : isCashCountedInDrawer
                  ? `+${formatCurrencyPYG(displayAmount)}`
                  : formatCurrencyPYG(displayAmount),
                amountClass: isCreditAccount
                  ? 'text-purple-300'
                  : isMixed
                  ? 'text-indigo-300'
                  : isTransfer
                  ? 'text-sky-300'
                  : isCashCountedInDrawer
                  ? 'text-emerald-400'
                  : 'text-slate-300',
                missingTransferRef: missingRef,
                settledInShift: isCreditAccount && settledCreditSet.has(s.id),
                categories,
              });
            }

            for (const cp of currentShift.customerPayments || []) {
              const isCash = cp.paymentMethod === 'EFECTIVO';
              const categories: TurnItem['categories'] = ['LIBRETA'];
              if (isCash) categories.push('CASH');
              else categories.push('TRANSFER');

              const subtitleParts = [
                format(new Date(cp.createdAt), 'HH:mm'),
                `RUC: ${cp.customerRuc}`,
                isCash ? 'Efectivo al cajón' : `${String(cp.paymentMethod).replace(/_/g, ' ')} (No cajón)`,
              ];
              if (cp.paymentReference) {
                subtitleParts.push(`Ref: ${cp.paymentReference}`);
              }

              turnItems.push({
                id: `cp-${cp.id}`,
                kind: 'LIBRETA_PAYMENT',
                createdAt: cp.createdAt,
                title: `Cobro Libreta (${cp.receiptNumber}) • ${cp.customerName}`,
                subtitleParts,
                badgeText: isCash ? 'Libreta Efectivo' : 'Libreta Transf.',
                badgeClass: isCash
                  ? 'bg-emerald-500/15 border-emerald-500/30 text-emerald-300'
                  : 'bg-sky-500/15 border-sky-500/30 text-sky-300',
                iconBoxClass: isCash ? 'bg-emerald-500/20 text-emerald-400' : 'bg-sky-500/20 text-sky-400',
                iconType: isCash ? 'IN' : 'BANK',
                amountText: isCash
                  ? `+${formatCurrencyPYG(Number(cp.amount))}`
                  : formatCurrencyPYG(Number(cp.amount)),
                amountClass: isCash ? 'text-emerald-400' : 'text-sky-300',
                categories,
              });
            }

            for (const m of currentShift.movements || []) {
              const isIncome = m.type === 'INCOME_CHANGE';
              const isSafe = m.type === 'SAFE_DEPOSIT';
              const subtitleParts = [format(new Date(m.createdAt), 'HH:mm')];
              if (m.beneficiary) subtitleParts.push(`Beneficiario: ${m.beneficiary}`);
              if (m.envelopeCode) subtitleParts.push(`Sobre: ${m.envelopeCode}`);

              turnItems.push({
                id: `mov-${m.id}`,
                kind: 'MOVEMENT',
                createdAt: m.createdAt,
                title: m.description,
                subtitleParts,
                badgeText: isIncome ? 'Sencillo' : isSafe ? 'A Sobre' : 'Salida / Gasto',
                badgeClass: isIncome
                  ? 'bg-primary/15 border-primary/30 text-primary'
                  : isSafe
                  ? 'bg-accent/15 border-accent/30 text-accent'
                  : 'bg-danger/15 border-danger/30 text-danger',
                iconBoxClass: isIncome
                  ? 'bg-primary/20 text-primary'
                  : isSafe
                  ? 'bg-accent/20 text-accent'
                  : 'bg-danger/20 text-danger',
                iconType: isIncome ? 'IN' : isSafe ? 'SAFE' : 'OUT',
                amountText: `${isIncome ? '+' : '-'}${formatCurrencyPYG(Number(m.amount))}`,
                amountClass: isIncome ? 'text-primary' : isSafe ? 'text-accent' : 'text-danger',
                categories: [isIncome ? 'CASH' : 'EXPENSE'],
              });
            }

            turnItems.sort(
              (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
            );

            const countByFilter = {
              ALL: turnItems.length,
              TRANSFER: turnItems.filter((it) => it.categories.includes('TRANSFER')).length,
              CASH: turnItems.filter((it) => it.categories.includes('CASH')).length,
              LIBRETA: turnItems.filter((it) => it.categories.includes('LIBRETA')).length,
              EXPENSE: turnItems.filter((it) => it.categories.includes('EXPENSE')).length,
            };

            const filteredItems =
              turnFeedFilter === 'ALL'
                ? turnItems
                : turnItems.filter((it) => it.categories.includes(turnFeedFilter));

            return (
              <div className="bg-card border border-card-border rounded-xl p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-card-border pb-2.5">
                  <span className="text-xs font-mono uppercase text-muted-foreground font-semibold flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5 text-primary" /> Movimientos & Ventas del Turno (Todos los Medios)
                  </span>
                  <span className="text-[11px] font-mono text-muted-foreground">
                    {filteredItems.length} de {turnItems.length} registros en el turno
                  </span>
                </div>

                {/* Resumen por canal + filtros rápidos */}
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-2.5">
                  <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] font-mono">
                    <span className="px-2 py-1 rounded bg-[#0d121c] border border-emerald-500/25 text-emerald-300">
                      Ventas Efectivo ({metrics?.cashSalesCount || 0}):{' '}
                      <strong>{formatCurrencyPYG(metrics?.cashSales || 0)}</strong>
                    </span>
                    <span className="px-2 py-1 rounded bg-[#0d121c] border border-sky-500/25 text-sky-300">
                      Transferencias ({metrics?.transferSalesCount || 0}):{' '}
                      <strong>{formatCurrencyPYG(metrics?.transferSalesTotal || 0)}</strong>
                    </span>
                    {(metrics?.cardSalesTotal || 0) > 0 && (
                      <span className="px-2 py-1 rounded bg-[#0d121c] border border-indigo-500/25 text-indigo-300">
                        Tarjetas ({metrics?.cardSalesCount || 0}):{' '}
                        <strong>{formatCurrencyPYG(metrics?.cardSalesTotal || 0)}</strong>
                      </span>
                    )}
                    <span className="px-2 py-1 rounded bg-[#0d121c] border border-purple-500/25 text-purple-300">
                      Libreta Pendiente ({metrics?.creditSalesPendingCount ?? metrics?.creditSalesCount ?? 0}):{' '}
                      <strong>
                        {formatCurrencyPYG(metrics?.creditSalesPendingTotal ?? metrics?.creditSalesTotal ?? 0)}
                      </strong>
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-1">
                    {(
                      [
                        { id: 'ALL', label: `Todos (${countByFilter.ALL})` },
                        { id: 'TRANSFER', label: `Transferencias (${countByFilter.TRANSFER})` },
                        { id: 'CASH', label: `Efectivo (${countByFilter.CASH})` },
                        { id: 'LIBRETA', label: `Libreta (${countByFilter.LIBRETA})` },
                        { id: 'EXPENSE', label: `Gastos (${countByFilter.EXPENSE})` },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setTurnFeedFilter(tab.id)}
                        className={`px-2.5 py-1 rounded text-[10.5px] font-mono border transition-colors ${
                          turnFeedFilter === tab.id
                            ? 'bg-primary/20 border-primary text-primary font-bold'
                            : 'bg-[#0d121c] border-card-border text-muted-foreground hover:text-foreground'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>
                </div>

                {filteredItems.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-10 font-sans">
                    No hay ventas, cobros ni movimientos registrados para este filtro en el turno actual.
                  </p>
                ) : (
                  <div className="space-y-2 max-h-[28rem] overflow-y-auto pr-1">
                    {filteredItems.map((item) => (
                      <div
                        key={item.id}
                        className="p-2.5 rounded bg-[#0d121c] border border-card-border flex items-center justify-between gap-3 text-xs"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <div className={`p-1.5 rounded shrink-0 ${item.iconBoxClass}`}>
                            {item.iconType === 'BANK' ? (
                              <Landmark className="w-3.5 h-3.5" />
                            ) : item.iconType === 'LIBRETA' ? (
                              <Receipt className="w-3.5 h-3.5" />
                            ) : item.iconType === 'SAFE' ? (
                              <Archive className="w-3.5 h-3.5" />
                            ) : item.iconType === 'OUT' ? (
                              <ArrowUpRight className="w-3.5 h-3.5" />
                            ) : (
                              <ArrowDownRight className="w-3.5 h-3.5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 flex-wrap">
                              <p className="font-semibold text-foreground truncate">{item.title}</p>
                              <span
                                className={`text-[9.5px] font-mono font-semibold px-1.5 py-0.5 rounded border shrink-0 ${item.badgeClass}`}
                              >
                                {item.badgeText}
                              </span>
                              {item.missingTransferRef && (
                                <span className="text-[9.5px] font-mono font-semibold px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/15 text-amber-300 shrink-0">
                                  Sin Comprobante
                                </span>
                              )}
                              {item.settledInShift && (
                                <span className="text-[9.5px] font-mono font-semibold px-1.5 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/15 text-emerald-300 shrink-0">
                                  Saldada hoy
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-[10px] text-muted-foreground font-mono mt-0.5">
                              {item.subtitleParts.map((part, idx) => (
                                <span key={idx}>
                                  {idx > 0 ? '• ' : ''}
                                  {part}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>

                        <span className={`font-mono font-bold text-xs shrink-0 ${item.amountClass}`}>
                          {item.amountText}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      ) : (
        /* VISTA: CAJA CERRADA -> FORMULARIO DE APERTURA CON CEGUERA TOTAL */
        <div className="bg-card border border-card-border rounded-xl p-6 max-w-3xl mx-auto space-y-5 shadow-xl">
          <div className="border-b border-card-border pb-3 flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Unlock className="w-5 h-5 text-primary" />
              <div>
                <h3 className="text-sm font-bold text-foreground font-sans">
                  Apertura Diaria de Caja con Comprobación a Ciegas
                </h3>
                <p className="text-[11px] text-muted-foreground font-mono">
                  Cuente físicamente el dinero que encuentra en el cajón. El sistema contrasta el monto a ciegas.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 bg-[#0d121c] p-1 rounded-lg border border-card-border">
              <button
                type="button"
                onClick={() => setOpeningMethod('calculator')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-mono transition-colors ${
                  openingMethod === 'calculator'
                    ? 'bg-primary text-white font-bold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Banknote className="w-3.5 h-3.5" />
                <span>Billetaje</span>
              </button>
              <button
                type="button"
                onClick={() => setOpeningMethod('direct')}
                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded text-[11px] font-mono transition-colors ${
                  openingMethod === 'direct'
                    ? 'bg-primary text-white font-bold'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                <Calculator className="w-3.5 h-3.5" />
                <span>Monto Directo</span>
              </button>
            </div>
          </div>

          <form onSubmit={handleOpenShift} className="space-y-4 text-xs font-mono">
            {openingMethod === 'calculator' ? (
              <BanknoteCounter
                values={openingBreakdown}
                onChange={setOpeningBreakdown}
              />
            ) : (
              <div className="space-y-3 bg-[#0d121c] p-4 rounded-xl border border-card-border">
                <label className="block text-[11px] font-mono text-muted-foreground">
                  Efectivo Total Físico Encontrado en el Cajón (₲) *
                </label>
                <input
                  type="number"
                  required
                  min="0"
                  value={openingBalance}
                  onChange={(e) => setOpeningBalance(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  placeholder="Ingrese el monto total en guaraníes..."
                  className="w-full bg-card border border-card-border rounded-md px-3 py-2 font-mono text-foreground text-lg font-bold focus:outline-none focus:border-primary [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
            )}

            <div>
              <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                Observaciones Iniciales (Opcional)
              </label>
              <input
                type="text"
                value={openingNotes}
                onChange={(e) => setOpeningNotes(e.target.value)}
                placeholder="Ej: Billetes en fajos verificados al recibir el turno"
                className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-2 text-foreground text-xs"
              />
            </div>

            <button
              type="submit"
              disabled={loading || (openingMethod === 'direct' && openingBalance === '')}
              className="w-full py-3 rounded-lg bg-primary hover:bg-primary-hover text-white font-semibold text-xs flex items-center justify-center gap-2 shadow-md transition-colors"
            >
              <Unlock className="w-4 h-4" />
              <span>Confirmar Conteo Inicial e Iniciar Turno del Día</span>
            </button>
          </form>

          {lastClosedShift && (
            <div className="pt-4 border-t border-card-border flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
              <div className="space-y-0.5 font-mono">
                <p className="text-amber-300 font-bold">¿Cerraste la caja anterior por accidente?</p>
                <p className="text-[11px] text-muted-foreground">
                  Último cierre:{' '}
                  {lastClosedShift.closedAt
                    ? format(new Date(lastClosedShift.closedAt), 'dd/MM/yyyy HH:mm', { locale: es })
                    : '-'}{' '}
                  &bull; Declarado: <strong className="text-foreground">{formatCurrencyPYG(Number(lastClosedShift.closingBalance || 0))}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setReopenTargetShift(lastClosedShift);
                  setReopenOtpCode('');
                  setReopenReason('Cierre accidental (verificado y corregido)');
                  setReopenError('');
                }}
                className="px-3.5 py-2 rounded-lg bg-amber-500/15 border border-amber-500/40 text-amber-300 hover:bg-amber-500/25 font-mono font-bold text-xs shrink-0 transition-colors"
              >
                Corregir / Reabrir Último Cierre (OTP)
              </button>
            </div>
          )}
        </div>
      )}

      {/* MODAL: CORREGIR / REABRIR CIERRE ACCIDENTAL CON CÓDIGO DE ÚNICO USO (OSVALDO) */}
      {reopenTargetShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4">
          <div className="bg-card border-2 border-amber-500/50 rounded-xl shadow-2xl max-w-md w-full overflow-hidden p-5 space-y-4 text-xs font-mono">
            <div className="flex items-start justify-between border-b border-card-border pb-3">
              <div className="flex items-center gap-2">
                <ShieldCheck className="w-5 h-5 text-amber-400 shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-foreground font-sans">
                    Corregir / Reabrir Cierre de Caja
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    Requiere código de único uso generado por Osvaldo.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setReopenTargetShift(null)}
                className="text-muted-foreground hover:text-foreground p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-[#0d121c] border border-card-border space-y-1 text-[11px]">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Cierre previo declarado:</span>
                <strong className="text-emerald-400">
                  {formatCurrencyPYG(Number(reopenTargetShift.closingBalance || 0))}
                </strong>
              </div>
              <p className="text-[10px] text-muted-foreground font-sans">
                El cierre accidental no se borra: quedará asentado en las notas de auditoría del acta al volver a cerrar.
              </p>
            </div>

            <form onSubmit={handleReopenShift} className="space-y-3">
              <div>
                <label className="block text-[11px] text-amber-300 font-bold mb-1">
                  Código de Único Uso de Osvaldo (6 dígitos) *
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={reopenOtpCode}
                  onChange={(e) => setReopenOtpCode(e.target.value)}
                  placeholder="Ej: 482910"
                  className="w-full text-center text-2xl tracking-[0.35em] font-bold bg-[#0d121c] border border-amber-500/40 rounded-lg py-2.5 text-amber-300 focus:outline-none focus:border-amber-400"
                />
              </div>

              <div>
                <label className="block text-[11px] text-muted-foreground mb-1">
                  Motivo de Corrección (Auditoría) *
                </label>
                <input
                  type="text"
                  required
                  value={reopenReason}
                  onChange={(e) => setReopenReason(e.target.value)}
                  placeholder="Ej: Se cerró por error antes de terminar el día"
                  className="w-full bg-[#0d121c] border border-card-border rounded-lg px-3 py-2 text-foreground font-sans text-xs focus:outline-none focus:border-primary"
                />
              </div>

              {reopenError && (
                <div className="p-2.5 rounded bg-danger/10 border border-danger/30 text-danger text-[11px] font-sans">
                  {reopenError}
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => setReopenTargetShift(null)}
                  className="px-3.5 py-2 rounded-lg border border-card-border text-muted-foreground hover:text-foreground"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={reopening}
                  className="px-4 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-bold disabled:opacity-50"
                >
                  {reopening ? 'Validando...' : 'Autorizar y Reabrir Turno'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {!showHistoryView && renderPendingTransfersCard(false)}

      {/* MODAL PRINCIPAL: ARQUEO FÍSICO DE CIERRE A CIEGAS CON BILLETAJE */}
      {showCloseModal && currentShift && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-3xl w-full overflow-hidden p-5 space-y-4 text-xs font-mono my-8">
            <div className="flex items-center justify-between border-b border-card-border pb-3">
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5 text-danger" />
                <div>
                  <h3 className="text-sm font-bold text-foreground font-sans">
                    Arqueo Físico de Cierre a Ciegas
                  </h3>
                  <p className="text-[11px] text-muted-foreground font-mono">
                    Cuente y declare los billetes y monedas que quedan en el cajón del mostrador.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowCloseModal(false)}
                className="text-muted-foreground hover:text-foreground p-1 rounded hover:bg-muted/30"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Aviso de seguridad: El saldo esperado se mantiene oculto */}
            <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/30 flex items-center gap-2 text-amber-300 text-[11px]">
              <ShieldCheck className="w-4 h-4 shrink-0 text-amber-400" />
              <span>
                <strong>Control de Ceguera Activo:</strong> El sistema calculará el cuadre de caja comparando su declaración física contra las ventas registradas una vez congelado el cierre.
              </span>
            </div>

            {renderPendingTransfersCard(true)}

            {/* Selector de Método: Billetaje vs Monto Directo */}
            <div className="flex items-center justify-between pb-1">
              <span className="text-xs text-muted-foreground font-sans">Método de Declaración:</span>
              <div className="flex items-center gap-1 bg-[#0d121c] p-1 rounded-lg border border-card-border">
                <button
                  type="button"
                  onClick={() => setClosingMethod('calculator')}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded text-[11px] font-mono transition-colors ${
                    closingMethod === 'calculator'
                      ? 'bg-primary text-white font-bold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Banknote className="w-3.5 h-3.5" />
                  <span>Calculadora de Billetaje (Recomendado)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setClosingMethod('direct')}
                  className={`inline-flex items-center gap-1 px-3 py-1 rounded text-[11px] font-mono transition-colors ${
                    closingMethod === 'direct'
                      ? 'bg-primary text-white font-bold'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <Calculator className="w-3.5 h-3.5" />
                  <span>Monto Directo</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleCloseShift} className="space-y-4">
              {closingMethod === 'calculator' ? (
                <BanknoteCounter
                  values={closingBreakdown}
                  onChange={setClosingBreakdown}
                />
              ) : (
                <div className="space-y-3 bg-[#0d121c] p-4 rounded-xl border border-card-border">
                  <label className="block text-[11px] font-mono text-muted-foreground">
                    Efectivo Total Físico en Cajón (₲) *
                  </label>
                  <input
                    type="number"
                    required
                    min="0"
                    value={closingBalance}
                    onChange={(e) => setClosingBalance(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    placeholder="Ingrese el monto exacto contado..."
                    className="w-full bg-card border border-card-border rounded-md px-3 py-2 font-mono text-foreground text-lg font-bold focus:outline-none focus:border-danger [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                  Observaciones de Cierre (Opcional)
                </label>
                <input
                  type="text"
                  value={closingNotes}
                  onChange={(e) => setClosingNotes(e.target.value)}
                  placeholder="Ej: Arqueo conforme ante cambio de turno"
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-2 text-foreground text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => setShowCloseModal(false)}
                  className="px-4 py-2 rounded-lg border border-card-border text-muted-foreground hover:text-foreground"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading || (closingMethod === 'direct' && closingBalance === '')}
                  className="px-5 py-2 rounded-lg bg-danger hover:bg-danger/80 text-white font-bold flex items-center gap-2 shadow-md transition-colors"
                >
                  <Lock className="w-4 h-4" />
                  <span>Confirmar Arqueo Físico y Cerrar Caja</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: DISCREPANCIA EN APERTURA DE CAJA (RESOLUCIÓN DE CONTEO) */}
      {mismatchOpeningData && (() => {
        const isSurplus = mismatchOpeningData.diff > 0;
        const surplusReasons = [
          'Error de conteo en el cierre anterior',
          'Monedas / sencillo extra en cajón',
          'Vuelto no retirado del turno previo',
        ];
        const submitMismatchOpening = (e: React.FormEvent) => {
          e.preventDefault();
          if (!mismatchOpeningData.notes.trim()) {
            setMismatchNoteError(true);
            mismatchNotesInputRef.current?.focus();
            return;
          }
          executeOpenShift(
            mismatchOpeningData.declared,
            mismatchOpeningData.notes.trim()
          );
        };

        return (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150">
            <form
              onSubmit={submitMismatchOpening}
              className={`bg-card border-2 rounded-xl shadow-2xl max-w-lg w-full overflow-hidden p-6 space-y-4 font-mono text-xs ${
                isSurplus ? 'border-emerald-500/40' : 'border-warning/50'
              }`}
            >
              <div className="flex items-start justify-between border-b border-card-border pb-3">
                <div className="flex items-center gap-2.5">
                  {isSurplus ? (
                    <Coins className="w-5 h-5 text-emerald-400 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-warning shrink-0" />
                  )}
                  <div>
                    <h3 className="text-sm font-bold text-foreground font-sans">
                      {isSurplus
                        ? 'Sobrante Detectado al Abrir Caja'
                        : 'Discrepancia: Faltante en Conteo Inicial'}
                    </h3>
                    <p className="text-[11px] text-muted-foreground font-mono">
                      {isSurplus
                        ? 'Hay efectivo de más respecto al cierre anterior. Podés abrir la caja indicando el motivo.'
                        : 'El monto físico declarado es menor al saldo de cierre anterior.'}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMismatchOpeningData(null)}
                  className="text-muted-foreground hover:text-foreground p-1"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Aviso contextual según sea sobrante o faltante */}
              <div
                className={`p-3.5 rounded-lg border flex items-start gap-3 ${
                  isSurplus
                    ? 'bg-emerald-500/10 border-emerald-500/35 text-emerald-300'
                    : 'bg-warning/15 border-warning/40 text-warning'
                }`}
              >
                {isSurplus ? (
                  <CheckCircle2 className="w-5 h-5 shrink-0 text-emerald-400 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-5 h-5 shrink-0 text-warning mt-0.5" />
                )}
                <div className="space-y-1 font-sans text-xs">
                  <p className="font-bold text-sm">
                    {isSurplus
                      ? `Hay +${formatCurrencyPYG(mismatchOpeningData.diff)} de más respecto al cierre anterior.`
                      : `Faltan ${formatCurrencyPYG(Math.abs(mismatchOpeningData.diff))} respecto al cierre anterior.`}
                  </p>
                  <p className="text-muted-foreground text-xs leading-relaxed">
                    {isSurplus
                      ? 'Podés habilitar la caja normalmente ahora mismo: solo especificá brevemente por qué hay efectivo de más para que quede asentado en la auditoría.'
                      : 'Para habilitar la caja con faltante, especificá el motivo obligatorio para la auditoría (ej. dinero retirado para vuelto o flete).'}
                  </p>
                </div>
              </div>

              {/* Tarjeta de Comparación */}
              <div className="p-3.5 rounded-lg bg-[#0d121c] border border-card-border space-y-2">
                <div className="flex justify-between items-center text-muted-foreground">
                  <span>Efectivo Contado Físicamente:</span>
                  <span className="text-foreground font-bold text-sm">
                    {formatCurrencyPYG(mismatchOpeningData.declared)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-muted-foreground">
                  <span>Saldo del Cierre Anterior:</span>
                  <span className="text-foreground font-bold text-sm">
                    {formatCurrencyPYG(mismatchOpeningData.expected)}
                  </span>
                </div>

                <div className="pt-2 border-t border-card-border flex justify-between items-center text-sm font-bold">
                  <span>Diferencia Registrada:</span>
                  {mismatchOpeningData.diff < 0 ? (
                    <span className="text-danger flex items-center gap-1">
                      <AlertTriangle className="w-4 h-4" />
                      Faltante: -{formatCurrencyPYG(Math.abs(mismatchOpeningData.diff))}
                    </span>
                  ) : (
                    <span className="text-emerald-400 flex items-center gap-1">
                      <Plus className="w-4 h-4" />
                      Sobrante: +{formatCurrencyPYG(mismatchOpeningData.diff)}
                    </span>
                  )}
                </div>
              </div>

              {isSurplus && (
                <div className="space-y-1.5">
                  <span className="block text-[10px] font-mono text-muted-foreground uppercase">
                    Motivos rápidos (opcional, clic para completar):
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {surplusReasons.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setMismatchNoteError(false);
                          setMismatchOpeningData({ ...mismatchOpeningData, notes: preset });
                          mismatchNotesInputRef.current?.focus();
                        }}
                        className="px-2.5 py-1 rounded-md bg-emerald-500/10 border border-emerald-500/30 hover:bg-emerald-500/20 text-emerald-300 text-[11px] font-sans transition-colors"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label
                  className={`block text-[11px] font-mono font-semibold mb-1 ${
                    isSurplus ? 'text-emerald-300' : 'text-warning'
                  }`}
                >
                  {isSurplus
                    ? 'Especificar por qué hay efectivo de más (Auditoría) *'
                    : 'Motivo / Justificación obligatoria del faltante (Auditoría) *'}
                </label>
                <input
                  ref={mismatchNotesInputRef}
                  type="text"
                  autoFocus
                  value={mismatchOpeningData.notes}
                  onChange={(e) => {
                    if (e.target.value.trim()) setMismatchNoteError(false);
                    setMismatchOpeningData({ ...mismatchOpeningData, notes: e.target.value });
                  }}
                  placeholder={
                    isSurplus
                      ? 'Ej: Error al contar monedas ayer (había 8.000 Gs y se cerró con 7.500 Gs)'
                      : 'Ej: Faltante de 50.000 Gs. retirado anoche para cambio de flete'
                  }
                  className={`w-full bg-[#0d121c] border rounded-md px-3 py-2 text-foreground text-xs focus:outline-none ${
                    mismatchNoteError
                      ? 'border-danger focus:border-danger'
                      : isSurplus
                      ? 'border-emerald-500/40 focus:border-emerald-400'
                      : 'border-warning/50 focus:border-warning'
                  }`}
                />
                {mismatchNoteError && (
                  <p className="text-[11px] font-sans text-danger mt-1">
                    {isSurplus
                      ? 'Escribí brevemente por qué hay dinero de más (o elegí una opción rápida arriba) para abrir la caja.'
                      : 'Escribí el motivo del faltante antes de confirmar la apertura.'}
                  </p>
                )}
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-end gap-2 pt-2 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => setMismatchOpeningData(null)}
                  className="w-full sm:w-auto px-4 py-2 rounded-lg border border-card-border bg-[#0d121c] text-muted-foreground hover:text-foreground text-xs font-semibold"
                >
                  Recontar Billetes
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className={`w-full sm:w-auto px-4 py-2 rounded-lg font-bold text-xs shadow-md transition-colors disabled:opacity-50 ${
                    isSurplus
                      ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                      : 'bg-warning hover:bg-warning/80 text-black'
                  }`}
                >
                  {loading
                    ? 'Habilitando...'
                    : isSurplus
                    ? 'Confirmar Motivo y Abrir Caja'
                    : 'Confirmar y Habilitar Caja'}
                </button>
              </div>
            </form>
          </div>
        );
      })()}

      {/* MODAL: INGRESO DE PIN DE SUPERVISOR (1126) PARA AUDITORÍA */}
      {showPinModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150">
          <div className="bg-card border-2 border-primary/50 rounded-xl shadow-2xl max-w-sm w-full overflow-hidden p-6 space-y-4 font-mono text-xs text-foreground">
            <div className="flex items-center justify-between border-b border-card-border pb-3">
              <div className="flex items-center gap-2.5">
                <Lock className="w-5 h-5 text-primary shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-foreground font-sans">
                    Autorización de Supervisor
                  </h3>
                  <p className="text-[11px] text-muted-foreground font-mono">
                    Control de Auditoría de Efectivo
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowPinModal(false);
                  setEnteredPin('');
                  setPinError('');
                }}
                className="text-muted-foreground hover:text-foreground p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-muted-foreground font-sans leading-relaxed">
              Ingrese el PIN de seguridad de gerencia para auditar el saldo teórico en cajón durante 30 segundos.
            </p>

            <form onSubmit={handleVerifyPin} className="space-y-4">
              <div>
                <input
                  type="password"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={4}
                  autoFocus
                  required
                  placeholder="••••"
                  value={enteredPin}
                  onChange={(e) => {
                    setEnteredPin(e.target.value.replace(/\D/g, ''));
                    setPinError('');
                  }}
                  className="w-full text-center text-3xl tracking-[0.5em] font-bold bg-[#0d121c] border-2 border-card-border focus:border-primary rounded-xl py-3 text-primary focus:outline-none shadow-inner"
                />
                {pinError && (
                  <p className="text-danger text-[11px] font-bold text-center mt-2 flex items-center justify-center gap-1 font-sans">
                    <AlertTriangle className="w-3.5 h-3.5" />
                    <span>{pinError}</span>
                  </p>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => {
                    setShowPinModal(false);
                    setEnteredPin('');
                    setPinError('');
                  }}
                  className="px-4 py-2 rounded-lg border border-card-border bg-[#0d121c] text-muted-foreground hover:text-foreground text-xs font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={enteredPin.length < 4}
                  className="px-5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white font-bold text-xs shadow-md transition-colors disabled:opacity-40"
                >
                  Verificar PIN
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL: CONFIRMACIÓN PERSONALIZADA DE CIERRE DE CAJA (SIN POPUP NATIVO) */}
      {pendingCloseAmount !== null && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-md p-4 animate-in fade-in duration-150">
          <div className="bg-card border-2 border-danger/50 rounded-xl shadow-2xl max-w-md w-full overflow-hidden p-6 space-y-4 font-mono text-xs">
            <div className="flex items-center gap-2.5 border-b border-card-border pb-3">
              <Lock className="w-5 h-5 text-danger shrink-0" />
              <div>
                <h3 className="text-sm font-bold text-foreground font-sans">
                  ¿Confirmar Arqueo Físico y Cierre Definitivo?
                </h3>
                <p className="text-[11px] text-muted-foreground font-mono">
                  Esta acción congelará el turno de forma inmutable.
                </p>
              </div>
            </div>

            <div className="p-3.5 rounded-lg bg-[#0d121c] border border-card-border space-y-2">
              <div className="flex justify-between items-center text-muted-foreground">
                <span>Total Físico en Cajón:</span>
                <span className="text-emerald-400 font-bold text-base">
                  {formatCurrencyPYG(pendingCloseAmount)}
                </span>
              </div>
              <div className="flex justify-between items-center text-[11px] text-muted-foreground">
                <span>Método de Arqueo:</span>
                <span className="text-foreground">
                  {closingMethod === 'calculator' ? 'Calculadora de Billetaje' : 'Monto Directo Global'}
                </span>
              </div>
              {closingNotes && (
                <div className="pt-2 border-t border-card-border text-[11px] text-muted-foreground">
                  <span>Nota: &ldquo;{closingNotes}&rdquo;</span>
                </div>
              )}
            </div>

            <p className="text-[11px] text-muted-foreground leading-relaxed font-sans">
              Una vez confirmada, la caja quedará congelada e inmutable para auditoría. El sistema contrastará su declaración contra las ventas cobradas durante el día para emitir el acta final.
            </p>

            {pendingTransfers.length > 0 && (
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/35 text-amber-300 text-[11px] font-sans space-y-1">
                <p className="font-bold flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    Quedan {pendingTransfers.length} transferencia(s) sin N° de comprobante ({formatCurrencyPYG(pendingTransfersTotal)}).
                  </span>
                </p>
                <p className="text-muted-foreground">
                  Podrá cerrar la caja igual: quedarán asentadas en el acta de cierre y seguirán visibles en pendientes para cobrarlas/cargarlas al día siguiente.
                </p>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2 border-t border-card-border">
              <button
                type="button"
                onClick={() => setPendingCloseAmount(null)}
                className="px-4 py-2 rounded-lg border border-card-border bg-[#0d121c] text-muted-foreground hover:text-foreground text-xs font-semibold"
              >
                Volver a Revisar
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={executeCloseShift}
                className="px-4 py-2 rounded-lg bg-danger hover:bg-danger/80 text-white font-bold text-xs shadow-md transition-colors"
              >
                {loading ? 'Cerrando...' : 'Confirmar Cierre Inmutable'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE RESULTADO FINAL DE AUDITORÍA POST-CIERRE */}
      {showClosingSuccessModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden p-5 space-y-4 text-xs font-mono">
            <div className="flex items-center justify-between border-b border-card-border pb-3">
              <div className="flex items-center gap-2">
                <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                <h3 className="text-sm font-bold text-foreground font-sans">
                  Acta de Cierre Inmutable & Arqueo
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowClosingSuccessModal(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-lg bg-[#0d121c] border border-card-border space-y-2">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Efectivo Físico Declarado:</span>
                <span className="text-foreground font-bold">{formatCurrencyPYG(Number(showClosingSuccessModal.closingBalance || 0))}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Efectivo Esperado por Sistema:</span>
                <span className="text-foreground font-bold">{formatCurrencyPYG(Number(showClosingSuccessModal.expectedBalance || 0))}</span>
              </div>

              <div className="pt-2 border-t border-card-border flex justify-between items-center text-sm">
                <span className="font-sans font-semibold">Resultado del Arqueo:</span>
                {Number(showClosingSuccessModal.difference || 0) === 0 ? (
                  <span className="text-emerald-400 font-bold flex items-center gap-1">
                    <CheckCircle2 className="w-4 h-4" /> Caja Cuadrada
                  </span>
                ) : Number(showClosingSuccessModal.difference || 0) > 0 ? (
                  <span className="text-accent font-bold">
                    Sobrante: +{formatCurrencyPYG(Number(showClosingSuccessModal.difference))}
                  </span>
                ) : (
                  <span className="text-danger font-bold flex items-center gap-1">
                    <AlertTriangle className="w-4 h-4" />
                    Faltante: {formatCurrencyPYG(Number(showClosingSuccessModal.difference))}
                  </span>
                )}
              </div>
            </div>

            <div className="space-y-1 text-[11px] text-muted-foreground">
              <p>&bull; Ventas contado en efectivo del turno: <strong>{formatCurrencyPYG(Number(showClosingSuccessModal.totalCashSales || 0))}</strong></p>
              {Number(showClosingSuccessModal.totalCustomerPaymentsCash || 0) > 0 && (
                <p>&bull; Cobros de Libreta en efectivo: <strong className="text-emerald-400">{formatCurrencyPYG(Number(showClosingSuccessModal.totalCustomerPaymentsCash))}</strong></p>
              )}
              <p>&bull; Gastos / Adelantos deducidos: <strong>{formatCurrencyPYG(Number(showClosingSuccessModal.totalExpenses || 0))}</strong></p>
              <p>&bull; Billetes resguardados en sobres: <strong>{formatCurrencyPYG(Number(showClosingSuccessModal.totalSafeDeposits || 0))}</strong></p>
              {showClosingSuccessModal.closingNotes && (
                <p>&bull; Observaciones: &ldquo;{showClosingSuccessModal.closingNotes}&rdquo;</p>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowClosingSuccessModal(null)}
              className="w-full py-2.5 rounded-lg bg-primary hover:bg-primary-hover text-white font-semibold font-sans transition-colors"
            >
              Aceptar y Continuar
            </button>
          </div>
        </div>
      )}

      {/* MODAL PARA VER DETALLE DE BILLETAJE DESDE EL HISTORIAL */}
      {selectedShiftForBreakdown && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-xl w-full p-5 space-y-4 text-xs font-mono my-8">
            <div className="flex items-center justify-between border-b border-card-border pb-2.5">
              <div className="flex items-center gap-2">
                <Banknote className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold text-foreground font-sans">
                  Desglose de Billetaje Declarado en Arqueo
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSelectedShiftForBreakdown(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-4">
              {/* Billetes */}
              <div className="bg-[#0d121c] p-3 rounded-lg border border-card-border space-y-1.5">
                <span className="text-[11px] font-bold text-foreground uppercase block mb-1">Billetes Contados</span>
                {BILL_DENOMINATIONS.map((b) => {
                  const qty = selectedShiftForBreakdown.cashCountBreakdown?.[b.key] || 0;
                  return (
                    <div key={b.key} className="flex justify-between items-center text-[11px]">
                      <span className="text-muted-foreground">{b.label}:</span>
                      <span>
                        <strong className="text-foreground">{qty}</strong> u. = {formatCurrencyPYG(qty * b.value)}
                      </span>
                    </div>
                  );
                })}
              </div>

              {/* Monedas */}
              <div className="bg-[#0d121c] p-3 rounded-lg border border-card-border space-y-1.5">
                <span className="text-[11px] font-bold text-foreground uppercase block mb-1">Monedas Contadas</span>
                {COIN_DENOMINATIONS.map((m) => {
                  const qty = selectedShiftForBreakdown.cashCountBreakdown?.[m.key] || 0;
                  return (
                    <div key={m.key} className="flex justify-between items-center text-[11px]">
                      <span className="text-muted-foreground">{m.label}:</span>
                      <span>
                        <strong className="text-foreground">{qty}</strong> u. = {formatCurrencyPYG(qty * m.value)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="p-2.5 rounded bg-card border border-card-border flex justify-between items-center">
              <span className="text-muted-foreground">Total Físico Declarado:</span>
              <span className="text-base font-bold text-emerald-400">
                {formatCurrencyPYG(Number(selectedShiftForBreakdown.closingBalance || 0))}
              </span>
            </div>

            <div className="flex justify-end pt-2 border-t border-card-border">
              <button
                type="button"
                onClick={() => setSelectedShiftForBreakdown(null)}
                className="px-4 py-1.5 rounded-md bg-[#0d121c] border border-card-border text-foreground hover:bg-card"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 1: INGRESO DE SENCILLO */}
      {showIncomeModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden p-5 space-y-3.5 text-xs font-mono">
            <div className="flex items-center justify-between border-b border-card-border pb-2.5">
              <div className="flex items-center gap-2">
                <Plus className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold text-foreground font-sans">Ingreso de Sencillo / Cambio</h3>
              </div>
              <button type="button" onClick={() => setShowIncomeModal(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted-foreground mb-1">Monto de Sencillo (₲) *</label>
              <input
                type="number"
                required
                min="1"
                placeholder="Ej: 200000"
                value={movementAmount}
                onChange={(e) => setMovementAmount(e.target.value)}
                onFocus={(e) => e.target.select()}
                onClick={(e) => (e.target as HTMLInputElement).select()}
                className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 font-mono text-foreground text-sm font-bold focus:outline-none focus:border-primary [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
              />
              <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                <span className="text-[10px] font-mono text-muted-foreground">Rápido:</span>
                {[50000, 100000, 200000, 500000, 1000000].map((amt) => (
                  <button
                    key={amt}
                    type="button"
                    onClick={() => setMovementAmount(String(amt))}
                    className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#0d121c] hover:bg-card border border-card-border hover:border-primary text-muted-foreground hover:text-foreground transition-colors"
                  >
                    +{formatCurrencyPYG(amt)}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted-foreground mb-1">Motivo / Detalle *</label>
              <input
                type="text"
                required
                value={movementDescription}
                onChange={(e) => setMovementDescription(e.target.value)}
                className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-card-border">
              <button type="button" onClick={() => setShowIncomeModal(false)} className="px-3 py-1.5 rounded-md border border-card-border text-muted-foreground">
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingMovement}
                onClick={() => handleCreateMovement('INCOME_CHANGE')}
                className="px-4 py-1.5 rounded-md bg-primary hover:bg-primary-hover text-white font-semibold flex items-center gap-1.5 font-sans"
              >
                <span>{savingMovement ? 'Guardando...' : 'Asentar Ingreso'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 2: GASTO OPERATIVO / ADELANTO */}
      {showExpenseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden p-5 space-y-3.5 text-xs font-mono">
            <div className="flex items-center justify-between border-b border-card-border pb-2.5">
              <div className="flex items-center gap-2">
                <Minus className="w-4 h-4 text-danger" />
                <h3 className="text-sm font-bold text-foreground font-sans">Salida de Dinero / Gasto de Caja</h3>
              </div>
              <button type="button" onClick={() => setShowExpenseModal(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">Tipo de Salida *</label>
                <select
                  value={movementCategory}
                  onChange={(e) => setMovementCategory(e.target.value)}
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-2 py-1.5 text-foreground text-xs"
                >
                  <option value="ADELANTO_PERSONAL">Adelanto a Personal</option>
                  <option value="BIDONES_AGUA">Bidones de Agua / Insumos</option>
                  <option value="FLETE_MENOR">Flete Menor / Combustible</option>
                  <option value="OTROS">Otros Gastos Operativos</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">Monto (₲) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  placeholder="Ej: 100000"
                  value={movementAmount}
                  onChange={(e) => setMovementAmount(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 font-mono text-foreground text-sm font-bold focus:outline-none focus:border-danger [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-mono text-muted-foreground">Comunes:</span>
              {[20000, 50000, 100000, 200000, 500000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setMovementAmount(String(amt))}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#0d121c] hover:bg-card border border-card-border hover:border-danger text-muted-foreground hover:text-foreground transition-colors"
                >
                  {formatCurrencyPYG(amt)}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted-foreground mb-1">Persona que Recibe / Beneficiario *</label>
              <input
                type="text"
                required
                placeholder="Ej: Carlos Cabañas, Aguatería La Central..."
                value={movementBeneficiary}
                onChange={(e) => setMovementBeneficiary(e.target.value)}
                className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground text-xs"
              />
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted-foreground mb-1">Motivo / Justificación *</label>
              <input
                type="text"
                required
                placeholder="Ej: Adelanto de sueldo semanal autorizado"
                value={movementDescription}
                onChange={(e) => setMovementDescription(e.target.value)}
                className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-card-border">
              <button type="button" onClick={() => setShowExpenseModal(false)} className="px-3 py-1.5 rounded-md border border-card-border text-muted-foreground">
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingMovement}
                onClick={() =>
                  handleCreateMovement(
                    movementCategory === 'ADELANTO_PERSONAL' ? 'EXPENSE_ADVANCE' : 'EXPENSE_OPERATION'
                  )
                }
                className="px-4 py-1.5 rounded-md bg-danger hover:bg-danger/80 text-white font-semibold flex items-center gap-1.5 font-sans"
              >
                <span>{savingMovement ? 'Guardando...' : 'Asentar Salida'}</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL 3: EXTRACCIÓN A SOBRE / CAJA FUERTE */}
      {showSafeDepositModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden p-5 space-y-3.5 text-xs font-mono">
            <div className="flex items-center justify-between border-b border-card-border pb-2.5">
              <div className="flex items-center gap-2">
                <Archive className="w-4 h-4 text-accent" />
                <h3 className="text-sm font-bold text-foreground font-sans">Extracción de Billetes Grandes a Sobre</h3>
              </div>
              <button type="button" onClick={() => setShowSafeDepositModal(false)} className="text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-2.5 rounded bg-[#0d121c] border border-card-border text-muted-foreground text-[11px] leading-relaxed font-sans">
              Retiro de seguridad de billetes de 100.000 y 50.000 Gs. Este dinero se deduce del cajón del mostrador y se resguarda en el sobre de la caja fuerte.
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">Monto Retirado (₲) *</label>
                <input
                  type="number"
                  required
                  min="1"
                  placeholder="Ej: 3000000"
                  value={movementAmount}
                  onChange={(e) => setMovementAmount(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 font-mono text-foreground text-sm font-bold focus:outline-none focus:border-accent [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">N° de Sobre / Remesa *</label>
                <input
                  type="text"
                  required
                  placeholder="Ej: SOBRE-01"
                  value={envelopeCode}
                  onChange={(e) => setEnvelopeCode(e.target.value)}
                  onFocus={(e) => e.target.select()}
                  onClick={(e) => (e.target as HTMLInputElement).select()}
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 font-mono text-foreground text-xs uppercase"
                />
              </div>
            </div>

            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[10px] font-mono text-muted-foreground">Rápido:</span>
              {[500000, 1000000, 2000000, 3000000, 5000000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setMovementAmount(String(amt))}
                  className="px-2 py-0.5 rounded text-[10px] font-mono bg-[#0d121c] hover:bg-card border border-card-border hover:border-accent text-muted-foreground hover:text-accent transition-colors"
                >
                  {formatCurrencyPYG(amt)}
                </button>
              ))}
            </div>

            <div>
              <label className="block text-[11px] font-mono text-muted-foreground mb-1">Entregado a / Receptor</label>
              <input
                type="text"
                placeholder="Ej: Fátima (Caja Fuerte Interna)"
                value={movementBeneficiary}
                onChange={(e) => setMovementBeneficiary(e.target.value)}
                className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground text-xs"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2 border-t border-card-border">
              <button type="button" onClick={() => setShowSafeDepositModal(false)} className="px-3 py-1.5 rounded-md border border-card-border text-muted-foreground">
                Cancelar
              </button>
              <button
                type="button"
                disabled={savingMovement}
                onClick={() => handleCreateMovement('SAFE_DEPOSIT')}
                className="px-4 py-1.5 rounded-md bg-accent hover:bg-accent/80 text-foreground font-semibold flex items-center gap-1.5 font-sans"
              >
                <span>{savingMovement ? 'Guardando...' : 'Confirmar Extracción al Sobre'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
