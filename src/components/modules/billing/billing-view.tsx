'use client';

import React, { useState, useEffect, useCallback, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import { PosTerminal } from './pos-terminal';
import { SalesHistoryTable } from './sales-history-table';
import { InvoiceDetailModal } from './invoice-detail-modal';
import { CashShiftPanel } from './cash-shift-panel';
import { CustomerAccountsPanel } from './customer-accounts-panel';
import { ScheduledOrdersPanel } from './scheduled-orders-panel';
import { ScheduledOrdersAlertBanner } from './scheduled-orders-alert-banner';
import { QuotationsPanel } from './quotations-panel';
import { EditSaleCustomerModal } from './edit-sale-customer-modal';
import { EmitSaleInvoiceModal } from './emit-sale-invoice-modal';
import { ReceiptText, History, Landmark, DollarSign, Receipt, CheckCircle2, Clock, BookOpen, Calendar, FileSpreadsheet, Lock, Ban, X, Loader2 } from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { hasMissingTransferReference } from '@/shared/utils/payment-breakdown';
import { useAuth } from '@/lib/auth/auth-context';
import { useCustomDialog } from '@/components/common/custom-dialog-provider';

export function BillingView() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN';
  const { alert: customAlert } = useCustomDialog();
  const searchParams = useSearchParams();
  const initialTab = (searchParams.get('tab') as any) || 'pos';
  const [activeTab, setActiveTab] = useState<'pos' | 'history' | 'quotations' | 'shifts' | 'accounts' | 'scheduled'>(initialTab);
  const [sales, setSales] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedSaleForDetail, setSelectedSaleForDetail] = useState<any>(null);
  const [previewState, setPreviewState] = useState<{
    sale: any;
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmingPreview, setConfirmingPreview] = useState(false);
  const confirmingPreviewRef = useRef(false);
  const [saleToEditCustomer, setSaleToEditCustomer] = useState<any>(null);
  const [saleToIssueInvoice, setSaleToIssueInvoice] = useState<any>(null);
  const [detailInitialDoc, setDetailInitialDoc] = useState<'delivery_order' | 'invoice'>('delivery_order');
  const [saleToCancel, setSaleToCancel] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancellingSale, setCancellingSale] = useState(false);
  const [quotationForPos, setQuotationForPos] = useState<any>(null);
  const [isCashShiftOpen, setIsCashShiftOpen] = useState<boolean | null>(null);

  const fetchCashShiftStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/billing/shifts');
      const json = await res.json();
      if (json.success) {
        setIsCashShiftOpen(!!json.data?.currentShift);
      }
    } catch {
      // Ignorar errores transitorios de red
    }
  }, []);

  const fetchSales = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/billing/sales?limit=500');
      const json = await res.json();
      if (json.success) setSales(json.data || []);
    } finally {
      setLoading(false);
    }
  }, []);

  const handleConfirmCancelSale = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!saleToCancel || cancellingSale) return;
    setCancellingSale(true);
    try {
      const res = await fetch(`/api/v1/billing/sales/${saleToCancel.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: cancelReason.trim() || 'Anulada por Dirección' }),
      });
      const json = await res.json();
      if (json.success) {
        setSaleToCancel(null);
        setCancelReason('');
        await fetchSales();
        await fetchCashShiftStatus();
        await customAlert({
          title: 'Venta Anulada',
          message: 'El comprobante quedó marcado como ANULADO y la mercadería regresó automáticamente al stock.',
          variant: 'success',
        });
      } else {
        await customAlert({
          title: 'No se pudo anular',
          message: json.error?.message || 'Error al anular la venta.',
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
      setCancellingSale(false);
    }
  };

  useEffect(() => {
    fetchSales();
  }, [fetchSales]);

  useEffect(() => {
    fetchCashShiftStatus();
    if (activeTab === 'history') {
      fetchSales();
    }
  }, [activeTab, fetchCashShiftStatus, fetchSales]);

  // Totales acumulados (excluye anuladas, presupuestos y reservas sin entregar)
  const activeSales = sales.filter(
    (s) =>
      s.status !== 'CANCELLED' &&
      s.status !== 'QUOTATION' &&
      !(s.isScheduled && s.deliveryStatus !== 'DELIVERED')
  );
  const fiscalSales = activeSales.filter((s) => s.invoice && s.invoice.sifenStatus !== 'CANCELLED');
  const totalBilled = activeSales.reduce((sum, s) => sum + Number(s.grandTotal), 0);
  const totalFiscalVat10 = fiscalSales.reduce((sum, s) => sum + Number(s.vat10Amount), 0);
  const estimatedInternalVat10 = activeSales.reduce((sum, s) => sum + Number(s.vat10Amount), 0);
  const missingTransferRefsCount = sales.filter((s) => hasMissingTransferReference(s)).length;

  return (
    <div className="space-y-5">
      {/* Cabecera */}
      <div>
        <div className="flex items-center gap-2">
          <ReceiptText className="w-5 h-5 text-primary" />
          <h1 className="text-xl font-bold tracking-tight text-foreground">
            Ventas & Facturación Electrónica SIFEN
          </h1>
        </div>
        <p className="text-xs text-muted-foreground mt-0.5">
          Emisión de DTEs fiscales con CDC de 44 dígitos, liquidación de IVA y control de turnos de caja.
        </p>
      </div>

      {/* Alerta Destacada de Caja Cerrada */}
      {isCashShiftOpen === false && activeTab !== 'shifts' && (
        <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/40 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2.5 text-amber-200">
            <Lock className="w-4 h-4 text-amber-400 shrink-0" />
            <span>
              <strong>Caja Cerrada:</strong> Solo podés emitir <strong>Presupuestos</strong> (no modifican stock). Para vender, facturar o cobrar, abrí la caja del día.
            </span>
          </div>
          <button
            type="button"
            onClick={() => setActiveTab('shifts')}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs shrink-0 transition-colors"
          >
            Abrir Caja Ahora
          </button>
        </div>
      )}

      {/* Alerta Destacada de Entregas Programadas para HOY */}
      <ScheduledOrdersAlertBanner onViewScheduled={() => setActiveTab('scheduled')} />

      {/* Tarjetas KPI de Facturación */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="p-4 rounded-lg bg-card border border-card-border space-y-1">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
            <span>Ventas Internas / Tickets</span>
            <DollarSign className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl font-bold font-mono text-emerald-400">{formatCurrencyPYG(totalBilled)}</div>
          <span className="text-[10px] text-muted-foreground font-mono">
            {activeSales.length} completadas &bull; {fiscalSales.length} con factura fiscal
          </span>
        </div>

        <div className="p-4 rounded-lg bg-card border border-card-border space-y-1">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
            <span>IVA Fiscal Emitido (DNIT)</span>
            <Receipt className="w-4 h-4 text-primary" />
          </div>
          <div className="text-xl font-bold font-mono text-primary">{formatCurrencyPYG(totalFiscalVat10)}</div>
          <span className="text-[10px] text-muted-foreground font-mono">
            IVA est. tickets internos: {formatCurrencyPYG(estimatedInternalVat10)}
          </span>
        </div>

        <div className="p-4 rounded-lg bg-card border border-card-border space-y-1">
          <div className="flex items-center justify-between text-muted-foreground text-xs font-medium">
            <span>Estado SIFEN</span>
            <Clock className="w-4 h-4 text-amber-400" />
          </div>
          <div className="text-xl font-bold font-mono text-amber-400">No conectado</div>
          <span className="text-[10px] text-muted-foreground font-mono">Modo interno &bull; Pendiente DNIT</span>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-card-border pb-2">
        <button
          type="button"
          onClick={() => setActiveTab('pos')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            activeTab === 'pos'
              ? 'bg-primary/10 text-primary border border-primary/20 font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <ReceiptText className="w-3.5 h-3.5" />
          <span>Punto de Venta (POS)</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('quotations')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            activeTab === 'quotations'
              ? 'bg-cyan-500/10 text-cyan-400 border border-cyan-500/20 font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <FileSpreadsheet className="w-3.5 h-3.5" />
          <span>Presupuestos</span>
        </button>

        <button
          type="button"
          onClick={() => { setActiveTab('history'); fetchSales(); }}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            activeTab === 'history'
              ? 'bg-primary/10 text-primary border border-primary/20 font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <History className="w-3.5 h-3.5" />
          <span>Historial de Ventas & DTEs</span>
          {missingTransferRefsCount > 0 && (
            <span
              title="Ventas por transferencia sin N° de comprobante cargado"
              className="px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold"
            >
              {missingTransferRefsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('shifts')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            activeTab === 'shifts'
              ? 'bg-primary/10 text-primary border border-primary/20 font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Landmark className="w-3.5 h-3.5" />
          <span>Control de Cajas</span>
          {missingTransferRefsCount > 0 && (
            <span
              title="Transferencias pendientes de comprobante"
              className="px-1.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-mono font-bold"
            >
              {missingTransferRefsCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('accounts')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            activeTab === 'accounts'
              ? 'bg-primary/10 text-primary border border-primary/20 font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <BookOpen className="w-3.5 h-3.5" />
          <span>Cuentas Corrientes & Libreta</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('scheduled')}
          className={`flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-colors ${
            activeTab === 'scheduled'
              ? 'bg-amber-500/10 text-amber-400 border border-amber-500/20 font-semibold'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Calendar className="w-3.5 h-3.5" />
          <span>Pedidos Programados & Reservas</span>
        </button>
      </div>

      {/* Contenido */}
      {activeTab === 'pos' ? (
        <PosTerminal
          initialQuotation={quotationForPos}
          isCashShiftOpen={isCashShiftOpen}
          onGoToShifts={() => setActiveTab('shifts')}
          onQuotationLoaded={() => setQuotationForPos(null)}
          onPreviewRequest={(draftSale, onConfirm) => {
            setPreviewState({ sale: draftSale, onConfirm });
          }}
          onSaleCompleted={(sale) => {
            setPreviewState(null);
            fetchSales();
            fetchCashShiftStatus();
            if (sale) {
              setDetailInitialDoc('delivery_order');
              setSelectedSaleForDetail(sale);
            }
          }}
        />
      ) : activeTab === 'quotations' ? (
        <QuotationsPanel
          onViewQuotation={setSelectedSaleForDetail}
          onLoadToPos={(q) => {
            setQuotationForPos(q);
            setActiveTab('pos');
          }}
        />
      ) : activeTab === 'history' ? (
        <SalesHistoryTable
          sales={sales}
          loading={loading}
          onViewInvoice={(s) => {
            setDetailInitialDoc('delivery_order');
            setSelectedSaleForDetail(s);
          }}
          onEditCustomer={setSaleToEditCustomer}
          onIssueInvoice={setSaleToIssueInvoice}
          onCancelSale={(s) => {
            setCancelReason('');
            setSaleToCancel(s);
          }}
          canCancelSale={(s) =>
            isAdmin || (!s.invoice && (s.paymentCondition === 'A_CUENTA' || s.paymentCondition === 'CREDITO'))
          }
        />
      ) : activeTab === 'shifts' ? (
        <CashShiftPanel
          onTransferUpdated={() => {
            fetchSales();
            fetchCashShiftStatus();
          }}
        />
      ) : activeTab === 'accounts' ? (
        <CustomerAccountsPanel
          onViewInvoice={setSelectedSaleForDetail}
          isCashShiftOpen={isCashShiftOpen}
          onGoToShifts={() => setActiveTab('shifts')}
        />
      ) : (
        <ScheduledOrdersPanel onOrderDispatched={fetchSales} />
      )}

      {/* Modal de Detalle de DTE / Presupuesto (o Vista Previa Pendiente) */}
      <InvoiceDetailModal
        sale={previewState ? previewState.sale : selectedSaleForDetail}
        isOpen={!!(previewState || selectedSaleForDetail)}
        isPreviewOnly={!!previewState}
        confirmLoading={confirmingPreview}
        initialDoc={previewState ? 'delivery_order' : detailInitialDoc}
        onConfirmAndProcess={
          previewState
            ? async () => {
                if (confirmingPreviewRef.current) return;
                confirmingPreviewRef.current = true;
                setConfirmingPreview(true);
                try {
                  await previewState.onConfirm();
                } finally {
                  confirmingPreviewRef.current = false;
                  setConfirmingPreview(false);
                }
              }
            : undefined
        }
        onClose={() => {
          if (previewState) {
            // Al cerrar la vista previa con X sin procesar, se conserva todo en el POS
            setPreviewState(null);
          } else {
            setSelectedSaleForDetail(null);
            setDetailInitialDoc('delivery_order');
          }
        }}
        onEditCustomer={(sale) => {
          setSaleToEditCustomer(sale);
        }}
        onIssueInvoice={(sale) => {
          setSaleToIssueInvoice(sale);
        }}
      />

      {/* Modal para Emitir Factura Posterior (sin doble descuento de stock) */}
      <EmitSaleInvoiceModal
        sale={saleToIssueInvoice}
        isOpen={!!saleToIssueInvoice}
        onClose={() => setSaleToIssueInvoice(null)}
        onInvoiced={(updatedSale) => {
          setSaleToIssueInvoice(null);
          fetchSales();
          setDetailInitialDoc('invoice');
          setSelectedSaleForDetail(updatedSale);
        }}
      />

      {/* Modal para Completar / Editar Datos, Dirección y Maps del Cliente */}
      <EditSaleCustomerModal
        sale={saleToEditCustomer}
        isOpen={!!saleToEditCustomer}
        onClose={() => setSaleToEditCustomer(null)}
        onUpdated={(updated) => {
          fetchSales();
          if (selectedSaleForDetail?.id === updated.id) {
            setSelectedSaleForDetail(updated);
          }
        }}
      />

      {/* Modal para Anular Venta y Devolver Stock */}
      {saleToCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-card border border-red-500/30 rounded-xl shadow-2xl max-w-md w-full overflow-hidden">
            <div className="p-4 bg-[#0b0e14] border-b border-card-border flex items-center justify-between">
              <div className="flex items-center gap-2 text-red-400">
                <Ban className="w-4 h-4" />
                <h3 className="text-sm font-bold">Anular Venta {saleToCancel.saleNumber}</h3>
              </div>
              <button
                type="button"
                onClick={() => setSaleToCancel(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmCancelSale} className="p-4 space-y-3 text-xs">
              <div className="p-3 rounded-lg bg-[#0d121c] border border-card-border space-y-1">
                <p className="font-semibold text-foreground">{saleToCancel.customerName}</p>
                <p className="text-muted-foreground font-mono">
                  Total: <strong className="text-red-400">{formatCurrencyPYG(Number(saleToCancel.grandTotal))}</strong> &bull;{' '}
                  {saleToCancel.paymentCondition} ({String(saleToCancel.paymentMethod || '').replace(/_/g, ' ')})
                </p>
                <p className="text-[11px] text-amber-300/90 pt-1">
                  La mercadería volverá automáticamente al stock y la venta quedará marcada como ANULADA en historial y caja actual.
                </p>
              </div>

              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                  Motivo de anulación (para auditoría):
                </label>
                <input
                  type="text"
                  value={cancelReason}
                  onChange={(e) => setCancelReason(e.target.value)}
                  placeholder="Ej: Venta cargada dos veces / error de cliente"
                  autoFocus
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-2 text-xs text-foreground focus:outline-none focus:border-red-400"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => setSaleToCancel(null)}
                  disabled={cancellingSale}
                  className="px-3 py-1.5 rounded-lg border border-card-border text-muted-foreground hover:text-foreground"
                >
                  Volver
                </button>
                <button
                  type="submit"
                  disabled={cancellingSale}
                  className="px-4 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white font-semibold flex items-center gap-1.5 disabled:opacity-50"
                >
                  {cancellingSale ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Ban className="w-3.5 h-3.5" />}
                  <span>{cancellingSale ? 'Anulando...' : 'Confirmar Anulación'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

