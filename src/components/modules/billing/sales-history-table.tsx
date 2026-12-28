'use client';

import React, { useState, useEffect } from 'react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { formatCalendarDate, formatParaguayDateTime } from '@/shared/utils/paraguay-time';
import { useAuth } from '@/lib/auth/auth-context';
import { isDirectionRole } from '@/lib/auth/permissions';
import {
  normalizePaymentBreakdown,
  hasMissingTransferReference,
  PAYMENT_METHOD_LABELS,
} from '@/shared/utils/payment-breakdown';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import {
  CheckCircle2,
  Eye,
  Pencil,
  MapPin,
  ExternalLink,
  Ban,
  ChevronLeft,
  ChevronRight,
  ShieldCheck,
} from 'lucide-react';

interface SalesHistoryProps {
  sales: any[];
  loading: boolean;
  onViewInvoice: (sale: any) => void;
  onEditCustomer?: (sale: any) => void;
  onIssueInvoice?: (sale: any) => void;
  onCancelSale?: (sale: any) => void;
  canCancelSale?: (sale: any) => boolean;
}

export function SalesHistoryTable({
  sales,
  loading,
  onViewInvoice,
  onEditCustomer,
  onIssueInvoice,
  onCancelSale,
  canCancelSale,
}: SalesHistoryProps) {
  const { user } = useAuth();
  const isDirection = isDirectionRole(user?.role);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  const totalPages = Math.max(1, Math.ceil(sales.length / pageSize));

  useEffect(() => {
    setPage(1);
  }, [sales.length, pageSize]);

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  if (loading) {
    return (
      <div className="bg-card border border-card-border rounded-lg p-12 text-center text-xs text-muted-foreground font-mono">
        Cargando historial de facturación desde Neon Postgres...
      </div>
    );
  }

  if (sales.length === 0) {
    return (
      <div className="bg-card border border-card-border rounded-lg p-12 text-center text-xs text-muted-foreground">
        No hay ventas emitidas en el período seleccionado.
      </div>
    );
  }

  const startIndex = (page - 1) * pageSize;
  const visibleSales = sales.slice(startIndex, startIndex + pageSize);

  const renderPaginationBar = () => (
    <div className="bg-[#0d121c] px-4 py-2 border-card-border flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground font-mono">
      <div className="flex items-center gap-3">
        <span>
          Mostrando <strong className="text-foreground">{startIndex + 1}-{Math.min(startIndex + pageSize, sales.length)}</strong> de{' '}
          <strong className="text-foreground">{sales.length}</strong>
        </span>
        <label className="flex items-center gap-1.5 text-[11px]">
          <span>Por pantalla:</span>
          <select
            value={pageSize}
            onChange={(e) => setPageSize(Number(e.target.value))}
            className="bg-card border border-card-border rounded px-1.5 py-0.5 text-foreground text-[11px]"
          >
            <option value={10}>10</option>
            <option value={20}>20</option>
            <option value={50}>50</option>
          </select>
        </label>
      </div>

      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setPage((p) => Math.max(1, p - 1))}
          disabled={page <= 1}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-card border border-card-border hover:border-primary text-foreground disabled:opacity-40 text-[11px]"
        >
          <ChevronLeft className="w-3.5 h-3.5" />
          <span>Ant.</span>
        </button>
        <span className="px-2 text-[11px]">
          Pág. <strong className="text-foreground">{page}</strong> / {totalPages}
        </span>
        <button
          type="button"
          onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
          disabled={page >= totalPages}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-card border border-card-border hover:border-primary text-foreground disabled:opacity-40 text-[11px]"
        >
          <span>Sig.</span>
          <ChevronRight className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );

  return (
    <div className="bg-card border border-card-border rounded-lg overflow-hidden flex flex-col">
      <div className="border-b border-card-border">{renderPaginationBar()}</div>

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="bg-[#0d121c] border-b border-card-border text-[11px] font-mono uppercase text-muted-foreground">
            <tr>
              <th className="py-2 px-2.5">Comprobante</th>
              <th className="py-2 px-2.5">Cliente / RUC</th>
              <th className="py-2 px-2.5">Obra / Despacho</th>
              <th className="py-2 px-2.5">Fecha</th>
              <th className="py-2 px-2.5">Pago</th>
              <th className="py-2 px-2.5 text-right">Total</th>
              <th className="py-2 px-2.5 text-center">Estado</th>
              <th className="py-2 px-2.5 text-center sticky right-0 bg-[#0d121c] border-l border-card-border z-10">
                Acciones
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-card-border font-mono text-muted-foreground">
            {visibleSales.map((s) => {
              const dateStr = formatParaguayDateTime(s.createdAt);
              const invoice = s.invoice;
              const isPendingReservation =
                Boolean(s.isScheduled) && s.deliveryStatus !== 'DELIVERED' && s.status !== 'CANCELLED';
              const downPaymentNum = Number(s.downPayment || 0);
              const balanceDueNum = Number(s.balanceDue ?? (Number(s.grandTotal || 0) - downPaymentNum));
              const allowCancel =
                onCancelSale &&
                s.status !== 'CANCELLED' &&
                (!canCancelSale || canCancelSale(s));

              return (
                <tr key={s.id} className="hover:bg-muted/20 transition-colors">
                  <td className="py-2 px-2.5 whitespace-nowrap">
                    <span className="font-bold text-foreground block">{s.saleNumber}</span>
                    <span className="text-[10px] text-muted-foreground font-mono block">
                      {invoice?.invoiceNumber || 'Sin Factura'}
                    </span>
                    {isDirection && s.user?.name && (
                      <span
                        className="block text-[9.5px] text-sky-400/90 font-sans truncate max-w-[140px] mt-0.5"
                        title={`Registrado por: ${s.user.name}`}
                      >
                        Vend.: {s.user.name}
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2.5 font-sans">
                    <p className="font-medium text-foreground truncate max-w-[190px]">{s.customerName}</p>
                    <p className="text-[10.5px] text-muted-foreground font-mono">{s.customerRuc}</p>
                    {s.customerAddress ? (
                      <p className="text-[10.5px] text-muted-foreground truncate max-w-[190px]">{s.customerAddress}</p>
                    ) : (
                      <p className="text-[10.5px] text-amber-400/80 italic">Dirección pendiente</p>
                    )}
                    {(s.googleMapsUrl || s.project?.googleMapsUrl) && (
                      <a
                        href={
                          (s.googleMapsUrl || s.project?.googleMapsUrl).startsWith('http')
                            ? s.googleMapsUrl || s.project?.googleMapsUrl
                            : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                              s.googleMapsUrl || s.project?.googleMapsUrl
                            )}`
                        }
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 text-[10.5px] text-primary hover:underline font-mono mt-0.5"
                      >
                        <MapPin className="w-3 h-3" />
                        <span>Maps</span>
                        <ExternalLink className="w-2.5 h-2.5" />
                      </a>
                    )}
                  </td>
                  <td className="py-2 px-2.5 text-[11px] font-sans">
                    {s.project ? (
                      <span
                        className="inline-block px-1.5 py-0.5 rounded bg-primary/10 border border-primary/20 text-primary font-semibold text-[10px] truncate max-w-[120px]"
                        title={s.project.address}
                      >
                        {s.project.name}
                      </span>
                    ) : (
                      <span className="text-muted-foreground text-[10px]">Mostrador</span>
                    )}
                    <span className="block text-[10px] text-muted-foreground font-mono mt-0.5">
                      {s.driver ? `Chofer: ${s.driver.firstName}` : 'Sin chofer'}
                    </span>
                    {s.isScheduled && s.status !== 'CANCELLED' && (
                      <span
                        className={`inline-block mt-0.5 px-1.5 py-0.2 rounded text-[9.5px] font-mono font-semibold border ${
                          s.deliveryStatus === 'DELIVERED'
                            ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
                        }`}
                      >
                        {s.deliveryStatus === 'DELIVERED' ? 'Entregado' : 'Pendiente entrega'}
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2.5 text-[10.5px] whitespace-nowrap">
                    <span className="block">{dateStr}</span>
                    {s.isScheduled && s.scheduledDeliveryDate && (
                      <span className="block text-[9.5px] text-amber-300/85">
                        Prev.: {formatCalendarDate(s.scheduledDeliveryDate)}
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2.5 text-[11px] font-sans">
                    {isPendingReservation ? (
                      <>
                        {downPaymentNum > 0 ? (
                          <>
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-sky-500/15 border border-sky-500/30 text-sky-300 text-[10px] font-mono font-bold">
                              RESERVA &bull; SEÑA ABONADA
                            </span>
                            <span className="block text-[10px] text-emerald-400 font-mono mt-0.5">
                              Seña: {formatCurrencyPYG(downPaymentNum)}
                            </span>
                            <span className="block text-[10px] text-amber-300/90 font-mono">
                              Saldo c/ entrega: {formatCurrencyPYG(Math.max(0, balanceDueNum))}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-mono font-bold">
                              RESERVA PENDIENTE
                            </span>
                            <span className="block text-[10px] text-amber-300/90 font-mono mt-0.5">
                              Saldo c/ entrega: {formatCurrencyPYG(Math.max(0, balanceDueNum))}
                            </span>
                          </>
                        )}
                      </>
                    ) : s.paymentCondition === 'A_CUENTA' || s.paymentCondition === 'CREDITO' ? (
                      <>
                        {s.accountPaymentStatus === 'PAID' ? (
                          <>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[10px] font-mono font-bold">
                              {s.paymentCondition.replace(/_/g, ' ')} &bull; PAGADO
                            </span>
                            <span className="block text-[10px] text-foreground font-medium mt-0.5">
                              {(s.settledPaymentMethods || [])
                                .map((m: string) => m.replace(/_/g, ' '))
                                .join(', ') || 'Pagado'}
                            </span>
                            {s.settledPaymentReference && (
                              <span
                                className="block text-[9.5px] font-mono text-blue-400 font-semibold truncate max-w-[140px]"
                                title="Comprobante de pago"
                              >
                                Ref: {s.settledPaymentReference}
                              </span>
                            )}
                            {s.settledReceiptNumbers?.length > 0 && (
                              <span className="block text-[9.5px] font-mono text-emerald-400/90">
                                {s.settledReceiptNumbers.join(', ')}
                              </span>
                            )}
                          </>
                        ) : s.accountPaymentStatus === 'PARTIAL' ? (
                          <>
                            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 text-amber-300 text-[10px] font-mono font-bold">
                              {s.paymentCondition.replace(/_/g, ' ')} &bull; ABONO PARCIAL
                            </span>
                            <span className="block text-[10px] text-muted-foreground mt-0.5">
                              Abono: {(s.settledPaymentMethods || []).map((m: string) => m.replace(/_/g, ' ')).join(', ')}
                            </span>
                            {s.settledReceiptNumbers?.length > 0 && (
                              <span className="block text-[9.5px] font-mono text-muted-foreground">
                                {s.settledReceiptNumbers.join(', ')}
                              </span>
                            )}
                          </>
                        ) : (
                          <>
                            <span className="block text-foreground font-medium">
                              {s.paymentCondition.replace(/_/g, ' ')}
                            </span>
                            <span className="block text-[10px] text-amber-300/80 italic">
                              Pendiente de pago
                            </span>
                          </>
                        )}
                        {s.status === 'CANCELLED' && s.deliveryNotes && (
                          <span
                            className="block text-[9.5px] font-mono text-danger/90 truncate max-w-[160px] mt-0.5"
                            title={s.deliveryNotes}
                          >
                            {s.deliveryNotes}
                          </span>
                        )}
                      </>
                    ) : s.paymentMethod === 'MIXTO' ? (
                      <>
                        <span className="inline-flex items-center px-1.5 py-0.5 rounded bg-indigo-500/15 border border-indigo-500/30 text-indigo-300 text-[10px] font-mono font-bold">
                          PAGO MIXTO
                        </span>
                        <div className="space-y-0.5 mt-0.5">
                          {normalizePaymentBreakdown(s).map((item, idx) => (
                            <span key={idx} className="block text-[10px] text-muted-foreground">
                              {PAYMENT_METHOD_LABELS[item.method] || item.method}:{' '}
                              <strong className="text-foreground font-mono">
                                {formatCurrencyPYG(item.amount)}
                              </strong>
                              {item.reference ? ` (${item.reference})` : ''}
                            </span>
                          ))}
                        </div>
                        {s.status === 'CANCELLED' && s.deliveryNotes ? (
                          <span
                            className="block text-[9.5px] font-mono text-danger/90 truncate max-w-[160px] mt-0.5"
                            title={s.deliveryNotes}
                          >
                            {s.deliveryNotes}
                          </span>
                        ) : hasMissingTransferReference(s) ? (
                          <button
                            type="button"
                            onClick={() => onEditCustomer?.(s)}
                            disabled={!onEditCustomer}
                            title="Hacer clic para cargar el N° de comprobante SIPAP"
                            className="mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[9.5px] font-mono font-bold hover:bg-amber-500/25 transition-colors"
                          >
                            Falta comprobante
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <>
                        <span className="block text-foreground">{s.paymentCondition}</span>
                        <span className="text-[10px] text-muted-foreground">
                          {s.paymentMethod.replace(/_/g, ' ')}
                        </span>
                        {s.status === 'CANCELLED' && s.deliveryNotes ? (
                          <span
                            className="block text-[9.5px] font-mono text-danger/90 truncate max-w-[160px] mt-0.5"
                            title={s.deliveryNotes}
                          >
                            {s.deliveryNotes}
                          </span>
                        ) : s.paymentReference ? (
                          <span
                            className="block text-[9.5px] font-mono text-blue-400 font-semibold truncate max-w-[120px]"
                            title="Comprobante de Transferencia"
                          >
                            Ref: {s.paymentReference}
                          </span>
                        ) : hasMissingTransferReference(s) ? (
                          <button
                            type="button"
                            onClick={() => onEditCustomer?.(s)}
                            disabled={!onEditCustomer}
                            title="Hacer clic para cargar el N° de comprobante SIPAP"
                            className="mt-0.5 inline-flex items-center px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-300 text-[9.5px] font-mono font-bold hover:bg-amber-500/25 transition-colors"
                          >
                            Falta comprobante
                          </button>
                        ) : null}
                      </>
                    )}
                  </td>
                  <td className="py-2 px-2.5 text-right font-bold text-foreground whitespace-nowrap">
                    {formatCurrencyPYG(Number(s.grandTotal))}
                    <span className="block text-[9.5px] text-primary font-normal">
                      IVA: {formatCurrencyPYG(Number(s.vat10Amount))}
                    </span>
                  </td>
                  <td className="py-2 px-2.5 text-center whitespace-nowrap">
                    {s.status === 'CANCELLED' ? (
                      <span
                        title={s.deliveryNotes || 'Venta anulada y stock devuelto'}
                        className="inline-flex items-center gap-1 text-[10px] text-danger bg-danger/10 px-2 py-0.5 rounded border border-danger/30 font-bold"
                      >
                        ANULADO
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[10px] text-emerald-400 bg-emerald-500/10 px-2 py-0.5 rounded border border-emerald-500/20 font-bold">
                        <CheckCircle2 className="w-3 h-3" /> Aprobado
                      </span>
                    )}
                  </td>
                  <td className="py-2 px-2.5 text-center sticky right-0 bg-card border-l border-card-border z-10 whitespace-nowrap">
                    <div className="inline-flex items-center gap-1">
                      {onIssueInvoice &&
                        s.status !== 'CANCELLED' &&
                        s.status !== 'QUOTATION' &&
                        (!invoice || invoice.sifenStatus === 'CANCELLED') && (
                          <button
                            type="button"
                            onClick={() => onIssueInvoice(s)}
                            title="Emitir Factura Electrónica SIFEN sobre esta venta sin volver a descontar stock"
                            className="inline-flex items-center gap-1 px-2 py-1 rounded bg-primary/15 border border-primary/40 hover:bg-primary/25 text-primary transition-colors text-[11px] font-semibold"
                          >
                            <ShieldCheck className="w-3 h-3" />
                            <span>Emitir Factura</span>
                          </button>
                        )}
                      {onEditCustomer && s.status !== 'CANCELLED' && (
                        <button
                          type="button"
                          onClick={() => onEditCustomer(s)}
                          title="Completar o editar RUC, Dirección, Comprobante y Google Maps"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0d121c] border border-card-border hover:border-amber-400 text-muted-foreground hover:text-amber-300 transition-colors text-[11px]"
                        >
                          <Pencil className="w-3 h-3" />
                          <span>Editar</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => onViewInvoice(s)}
                        title="Ver factura o comprobante"
                        className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#0d121c] border border-card-border hover:border-primary text-muted-foreground hover:text-primary transition-colors text-[11px]"
                      >
                        <Eye className="w-3 h-3" />
                        <span>Ver</span>
                      </button>
                      {allowCancel && (
                        <button
                          type="button"
                          onClick={() => onCancelSale(s)}
                          title="Anular venta y devolver mercadería al stock"
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-red-400 transition-colors text-[11px]"
                        >
                          <Ban className="w-3 h-3" />
                          <span>Anular</span>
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

      <div className="border-t border-card-border">{renderPaginationBar()}</div>
    </div>
  );
}
