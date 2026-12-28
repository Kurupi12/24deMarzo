'use client';

import React, { useState, useEffect, useCallback } from 'react';
import {
  Calendar,
  Clock,
  Bell,
  Truck,
  CheckCircle2,
  DollarSign,
  AlertCircle,
  Search,
  Printer,
  ChevronRight,
  ShieldCheck,
  X,
  Building2,
  Layers,
  MapPin,
  ExternalLink,
  Pencil,
  Trash2,
} from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { calculateVatBreakdown } from '@/shared/utils/vat-calculator';
import { InvoiceDetailModal } from './invoice-detail-modal';
import { useCustomDialog } from '@/components/common/custom-dialog-provider';
import { DateInputPY } from '@/components/common/date-input-py';
import {
  ReservationItemsEditor,
  EditableReservationItem,
  mapSaleItemsToEditable,
} from './reservation-items-editor';

export function ScheduledOrdersPanel({ onOrderDispatched }: { onOrderDispatched?: () => void }) {
  const { alert: customAlert, confirm: customConfirm } = useCustomDialog();
  const [filter, setFilter] = useState<'today' | 'upcoming' | 'pending' | 'history'>('today');
  const [orders, setOrders] = useState<any[]>([]);
  const [alerts, setAlerts] = useState({ todayCount: 0, totalPendingCount: 0, hasDeliveriesToday: false });
  const [loading, setLoading] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  // Modales
  const [selectedSaleForDetail, setSelectedSaleForDetail] = useState<any | null>(null);
  const [detailInitialDoc, setDetailInitialDoc] = useState<'delivery_order' | 'invoice'>('delivery_order');
  const [orderToDispatch, setOrderToDispatch] = useState<any | null>(null);

  // Datos para modal de despacho
  const [dispatchDriverId, setDispatchDriverId] = useState('');
  const [dispatchVehiclePlate, setDispatchVehiclePlate] = useState('');
  const [balancePaymentMethod, setBalancePaymentMethod] = useState('EFECTIVO');
  const [balancePaymentRef, setBalancePaymentRef] = useState('');
  const [issueInvoice, setIssueInvoice] = useState(false);
  const [submittingDispatch, setSubmittingDispatch] = useState(false);
  const [dispatchItems, setDispatchItems] = useState<EditableReservationItem[]>([]);
  const [dispatchItemsModified, setDispatchItemsModified] = useState(false);
  const [showDispatchItemsEditor, setShowDispatchItemsEditor] = useState(false);

  // Estado para editar una reserva pendiente
  const [orderToEdit, setOrderToEdit] = useState<any | null>(null);
  const [editDeliveryDate, setEditDeliveryDate] = useState('');
  const [editTimeSlot, setEditTimeSlot] = useState('');
  const [editDeliveryNotes, setEditDeliveryNotes] = useState('');
  const [editItems, setEditItems] = useState<EditableReservationItem[]>([]);
  const [submittingEdit, setSubmittingEdit] = useState(false);
  const [deletingOrderId, setDeletingOrderId] = useState<string | null>(null);

  // Listas de choferes y flota
  const [employees, setEmployees] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);

  const fetchOrders = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/v1/billing/scheduled-orders?filter=${filter}`);
      const json = await res.json();
      if (json.success && json.data) {
        setOrders(json.data.orders || []);
        setAlerts(json.data.alerts || { todayCount: 0, totalPendingCount: 0, hasDeliveriesToday: false });
      }
    } catch {
      // Ignorar errores transitorios
    } finally {
      setLoading(false);
    }
  }, [filter]);

  useEffect(() => {
    fetchOrders();
  }, [fetchOrders]);

  useEffect(() => {
    fetch('/api/v1/hr/employees')
      .then((r) => r.json())
      .then((d) => {
        if (d.success) setEmployees(d.data || []);
      })
      .catch(() => {});

    fetch('/api/v1/logistics/vehicles')
      .then((r) => r.json())
      .then((d) => {
        if (d.success) setVehicles(d.data || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!orderToDispatch && !orderToEdit) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [orderToDispatch, orderToEdit]);

  const toUtcYyyyMmDd = (val: string | Date | null | undefined) => {
    if (!val) return '';
    try {
      return new Date(val).toISOString().slice(0, 10);
    } catch {
      return '';
    }
  };

  const openEditModal = (order: any) => {
    setOrderToEdit(order);
    setEditDeliveryDate(toUtcYyyyMmDd(order.scheduledDeliveryDate));
    setEditTimeSlot(order.deliveryTimeSlot || '');
    setEditDeliveryNotes(order.deliveryNotes || '');
    setEditItems(mapSaleItemsToEditable(order.items));
  };

  const validateEditableItems = (items: EditableReservationItem[]) => {
    if (!items || items.length === 0) {
      return 'La reserva debe contener al menos 1 producto.';
    }
    for (const item of items) {
      if (!Number.isFinite(item.quantity) || item.quantity <= 0) {
        return `La cantidad de "${item.name}" debe ser mayor a 0.`;
      }
      if (!Number.isFinite(item.unitPrice) || item.unitPrice < 0) {
        return `El precio de "${item.name}" no puede ser negativo.`;
      }
    }
    return null;
  };

  const handleConfirmEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderToEdit) return;

    const itemError = validateEditableItems(editItems);
    if (itemError) {
      customAlert({ title: 'Validación de Reserva', message: itemError, variant: 'warning' });
      return;
    }

    setSubmittingEdit(true);
    try {
      const res = await fetch(`/api/v1/billing/scheduled-orders/${orderToEdit.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scheduledDeliveryDate: editDeliveryDate || null,
          deliveryTimeSlot: editTimeSlot.trim() || null,
          deliveryNotes: editDeliveryNotes.trim() || null,
          items: editItems.map((it) => ({
            productId: it.productId,
            quantity: it.quantity,
            unitPrice: it.unitPrice,
            vatRate: it.vatRate,
          })),
        }),
      });
      const json = await res.json();
      if (json.success) {
        setOrderToEdit(null);
        fetchOrders();
        if (onOrderDispatched) onOrderDispatched();
      } else {
        customAlert({
          title: 'Error al Guardar Reserva',
          message: json.error?.message || 'No se pudo actualizar la reserva.',
          variant: 'danger',
        });
      }
    } finally {
      setSubmittingEdit(false);
    }
  };

  const handleDeleteReservation = async (order: any) => {
    const confirmed = await customConfirm({
      title: `Eliminar Reserva ${order.saleNumber}`,
      message:
        `¿Seguro que deseas eliminar la reserva de ${order.customerName}? ` +
        `Se liberará el stock reservado sin tocar el stock físico del depósito.`,
      confirmText: 'Sí, eliminar reserva',
      cancelText: 'Cancelar',
      variant: 'danger',
    });
    if (!confirmed) return;

    setDeletingOrderId(order.id);
    try {
      const res = await fetch(`/api/v1/billing/scheduled-orders/${order.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Eliminado desde Pedidos Programados y Reservas' }),
      });
      const json = await res.json();
      if (json.success) {
        fetchOrders();
        if (onOrderDispatched) onOrderDispatched();
      } else {
        customAlert({
          title: 'No se pudo eliminar',
          message: json.error?.message || 'Error al eliminar la reserva.',
          variant: 'danger',
        });
      }
    } finally {
      setDeletingOrderId(null);
    }
  };

  const openDispatchModal = (order: any) => {
    const isLibretaOrder = order.paymentCondition === 'A_CUENTA' || order.paymentCondition === 'CREDITO';
    setOrderToDispatch(order);
    setDispatchDriverId(order.driverId || '');
    setDispatchVehiclePlate(order.vehiclePlate || '');
    setBalancePaymentMethod(isLibretaOrder ? 'A_CUENTA' : 'EFECTIVO');
    setBalancePaymentRef('');
    setIssueInvoice(false);
    setDispatchItems(mapSaleItemsToEditable(order.items));
    setDispatchItemsModified(false);
    setShowDispatchItemsEditor(false);
  };

  const handleConfirmDispatch = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!orderToDispatch) return;

    const itemError = validateEditableItems(dispatchItems);
    if (itemError) {
      customAlert({ title: 'Validación de Productos', message: itemError, variant: 'warning' });
      return;
    }

    if (balancePaymentMethod === 'TRANSFERENCIA_BANCARIA' && dispatchBalanceDue > 0 && !balancePaymentRef.trim()) {
      customAlert({
        title: 'Comprobante Requerido',
        message: 'Debe ingresar el número de comprobante SIPAP para registrar el cobro del saldo.',
        variant: 'warning',
      });
      return;
    }

    setSubmittingDispatch(true);
    try {
      const res = await fetch(`/api/v1/billing/scheduled-orders/${orderToDispatch.id}/dispatch`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          driverId: dispatchDriverId || null,
          vehiclePlate: dispatchVehiclePlate || null,
          balancePaymentMethod,
          balancePaymentReference: balancePaymentRef.trim() || null,
          issueInvoice,
          ...(dispatchItemsModified
            ? {
                items: dispatchItems.map((it) => ({
                  productId: it.productId,
                  quantity: it.quantity,
                  unitPrice: it.unitPrice,
                  vatRate: it.vatRate,
                })),
              }
            : {}),
        }),
      });

      const json = await res.json();
      if (json.success) {
        setOrderToDispatch(null);
        fetchOrders();
        if (onOrderDispatched) onOrderDispatched();
        // Abrir visor de ticket / comprobante final de entrega listo para imprimir
        setDetailInitialDoc('invoice');
        setSelectedSaleForDetail(json.data);
      } else {
        customAlert({
          title: 'Error de Despacho',
          message: json.error?.message || 'No se pudo procesar el despacho del pedido.',
          variant: 'danger',
        });
      }
    } finally {
      setSubmittingDispatch(false);
    }
  };

  const filteredOrders = orders.filter((o) => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return true;
    return (
      o.saleNumber.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      o.customerRuc.toLowerCase().includes(q) ||
      (o.reservationReceiptNumber && o.reservationReceiptNumber.toLowerCase().includes(q))
    );
  });

  const totalBalanceDue = filteredOrders.reduce((sum, o) => sum + Number(o.balanceDue || 0), 0);
  const totalGrandTotal = filteredOrders.reduce((sum, o) => sum + Number(o.grandTotal || 0), 0);

  const dispatchGrandTotal = orderToDispatch
    ? dispatchItemsModified
      ? calculateVatBreakdown(
          dispatchItems.map((it) => ({
            total: Math.round((Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)),
            vatRate: it.vatRate,
          }))
        ).grandTotal
      : Number(orderToDispatch.grandTotal)
    : 0;
  const dispatchDownPayment = orderToDispatch ? Number(orderToDispatch.downPayment || 0) : 0;
  const dispatchBalanceDue = Math.max(0, dispatchGrandTotal - dispatchDownPayment);

  const editGrandTotal = orderToEdit
    ? calculateVatBreakdown(
        editItems.map((it) => ({
          total: Math.round((Number(it.quantity) || 0) * (Number(it.unitPrice) || 0)),
          vatRate: it.vatRate,
        }))
      ).grandTotal
    : 0;
  const editDownPayment = orderToEdit ? Number(orderToEdit.downPayment || 0) : 0;
  const editBalanceDue = Math.max(0, editGrandTotal - editDownPayment);

  return (
    <div className="space-y-4">
      {/* ================= ALERTA DESTACADA DE PEDIDOS PARA HOY ================= */}
      {alerts.hasDeliveriesToday && (
        <div className="p-4 rounded-xl bg-amber-500/15 border-2 border-amber-500/40 text-amber-300 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-lg animate-in fade-in duration-200">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-full bg-amber-500/20 text-amber-400 shrink-0">
              <Bell className="w-6 h-6 animate-pulse" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-foreground">
                ¡Alerta de Entregas! Tienes <strong className="text-amber-400">{alerts.todayCount} pedido{alerts.todayCount > 1 ? 's' : ''}</strong> programado{alerts.todayCount > 1 ? 's' : ''} para despachar HOY
              </h2>
              <p className="text-xs text-muted-foreground font-sans mt-0.5">
                Verifica el camión, asigna el chofer y cobra el saldo contra entrega antes de bajar los materiales en obra.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setFilter('today')}
            className="px-3.5 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-xs font-mono flex items-center gap-1.5 shadow self-start sm:self-auto shrink-0"
          >
            <span>Ver Pedidos de Hoy</span>
            <ChevronRight className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ================= BARRA DE FILTROS & TABS ================= */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-card border border-card-border p-3.5 rounded-xl">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => setFilter('today')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              filter === 'today'
                ? 'bg-amber-500 text-black shadow-md'
                : 'bg-[#0d121c] text-muted-foreground hover:text-foreground border border-card-border'
            }`}
          >
            <Clock className="w-3.5 h-3.5" />
            <span>Para Entregar Hoy</span>
            {alerts.todayCount > 0 && (
              <span className="text-[10px] bg-black/30 px-1.5 py-0.2 rounded-full font-bold">
                {alerts.todayCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setFilter('upcoming')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              filter === 'upcoming'
                ? 'bg-primary text-white shadow-md'
                : 'bg-[#0d121c] text-muted-foreground hover:text-foreground border border-card-border'
            }`}
          >
            <Calendar className="w-3.5 h-3.5" />
            <span>Próximas Fechas</span>
          </button>

          <button
            type="button"
            onClick={() => setFilter('pending')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              filter === 'pending'
                ? 'bg-primary text-white shadow-md'
                : 'bg-[#0d121c] text-muted-foreground hover:text-foreground border border-card-border'
            }`}
          >
            <span>Todos los Pendientes</span>
            <span className="text-[10px] bg-primary/20 text-primary px-1.5 py-0.2 rounded-full font-mono">
              {alerts.totalPendingCount}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setFilter('history')}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all ${
              filter === 'history'
                ? 'bg-primary text-white shadow-md'
                : 'bg-[#0d121c] text-muted-foreground hover:text-foreground border border-card-border'
            }`}
          >
            <CheckCircle2 className="w-3.5 h-3.5" />
            <span>Historial Entregados</span>
          </button>
        </div>

        {/* Buscador */}
        <div className="relative w-full sm:w-64">
          <Search className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Buscar cliente, RUC o N°..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[#0d121c] border border-card-border rounded-md pl-8 pr-3 py-1.5 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary"
          />
        </div>
      </div>

      {/* ================= RESUMEN DE SALDOS ================= */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="p-3.5 rounded-xl bg-card border border-card-border space-y-1">
          <div className="flex items-center justify-between text-muted-foreground text-xs">
            <span>Pedidos en la Vista</span>
            <Layers className="w-4 h-4 text-primary" />
          </div>
          <div className="text-xl font-bold font-mono text-foreground">{filteredOrders.length}</div>
          <span className="text-[10px] text-muted-foreground font-mono">Cargados en el sistema</span>
        </div>

        <div className="p-3.5 rounded-xl bg-card border border-card-border space-y-1">
          <div className="flex items-center justify-between text-muted-foreground text-xs">
            <span>{filter === 'history' ? 'Total Mercadería Entregada' : 'Total Mercadería Reservada'}</span>
            <DollarSign className="w-4 h-4 text-emerald-400" />
          </div>
          <div className="text-xl font-bold font-mono text-emerald-400">{formatCurrencyPYG(totalGrandTotal)}</div>
          <span className="text-[10px] text-muted-foreground font-mono">
            {filter === 'history' ? 'Valor total de pedidos despachados' : 'Valor total de las notas de pedido'}
          </span>
        </div>

        <div className="p-3.5 rounded-xl bg-card border border-card-border space-y-1">
          <div className="flex items-center justify-between text-muted-foreground text-xs">
            <span>Saldo a Cobrar Contra Entrega</span>
            <DollarSign className="w-4 h-4 text-red-400" />
          </div>
          <div className="text-xl font-bold font-mono text-red-400">{formatCurrencyPYG(totalBalanceDue)}</div>
          <span className="text-[10px] text-muted-foreground font-mono">Dinero pendiente de cobro en obra</span>
        </div>
      </div>

      {/* ================= TABLA DE PEDIDOS PROGRAMADOS ================= */}
      <div className="bg-card border border-card-border rounded-xl overflow-hidden flex flex-col">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs font-sans">
            <thead className="bg-[#090d16] border-b border-card-border text-[11px] font-mono uppercase text-muted-foreground">
              <tr>
                <th className="py-2.5 px-3">Pedido / Reserva</th>
                <th className="py-2.5 px-3">Fecha Entrega & Turno</th>
                <th className="py-2.5 px-3">Cliente & Destino</th>
                <th className="py-2.5 px-3">Materiales Reservados</th>
                <th className="py-2.5 px-3 text-right">Total Pedido</th>
                <th className="py-2.5 px-3 text-right">Seña Abonada</th>
                <th className="py-2.5 px-3 text-right">Saldo en Obra</th>
                <th className="py-2.5 px-3 text-center">Acciones</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-card-border font-mono text-muted-foreground">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-muted-foreground font-mono">
                    Cargando pedidos programados...
                  </td>
                </tr>
              ) : filteredOrders.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-8 text-center text-xs text-muted-foreground font-mono">
                    No se encontraron pedidos programados para el filtro seleccionado.
                  </td>
                </tr>
              ) : (
                filteredOrders.map((order) => {
                  const isDelivered = order.deliveryStatus === 'DELIVERED';
                  const dateStr = order.scheduledDeliveryDate
                    ? new Date(order.scheduledDeliveryDate).toLocaleDateString('es-PY', {
                        day: '2-digit',
                        month: '2-digit',
                        year: 'numeric',
                        timeZone: 'UTC',
                      })
                    : 'Sin fecha';

                  return (
                    <tr key={order.id} className="hover:bg-muted/10 transition-colors">
                      <td className="py-2.5 px-3">
                        <div className="font-bold text-foreground">{order.saleNumber}</div>
                        {order.reservationReceiptNumber && (
                          <div className="text-[10px] text-amber-400 font-mono">
                            {order.reservationReceiptNumber}
                          </div>
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="font-bold text-foreground flex items-center gap-1">
                          <Calendar className="w-3 h-3 text-amber-400" />
                          <span>{dateStr}</span>
                        </div>
                        <div className="text-[10px] text-muted-foreground font-sans">
                          {order.deliveryTimeSlot || 'Jornada habitual'}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 font-sans">
                        <div className="font-semibold text-foreground">{order.customerName}</div>
                        <div className="text-[11px] text-muted-foreground font-mono">
                          RUC: {order.customerRuc}
                        </div>
                        <div className="text-[11px] text-muted-foreground truncate max-w-xs">
                          {order.customerAddress || order.project?.address || 'Mostrador'}
                        </div>
                        {(order.googleMapsUrl || order.project?.googleMapsUrl) && (
                          <a
                            href={(order.googleMapsUrl || order.project?.googleMapsUrl).startsWith('http') ? (order.googleMapsUrl || order.project?.googleMapsUrl) : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(order.googleMapsUrl || order.project?.googleMapsUrl)}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-[11px] text-primary hover:underline font-mono mt-0.5"
                          >
                            <MapPin className="w-3 h-3" />
                            <span>Abrir Ubicación Maps</span>
                            <ExternalLink className="w-2.5 h-2.5" />
                          </a>
                        )}
                      </td>

                      <td className="py-2.5 px-3">
                        <div className="space-y-0.5 max-w-xs text-[11px]">
                          {order.items?.slice(0, 2).map((item: any, idx: number) => (
                            <div key={idx} className="truncate text-foreground font-sans">
                              &bull; <strong className="font-mono">{item.quantity} {item.product?.unitOfMeasure}</strong> {item.product?.name}
                            </div>
                          ))}
                          {order.items?.length > 2 && (
                            <div className="text-[10px] text-muted-foreground italic">
                              + {order.items.length - 2} ítem(s) más...
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-2.5 px-3 text-right font-bold text-foreground">
                        {formatCurrencyPYG(Number(order.grandTotal))}
                      </td>

                      <td className="py-2.5 px-3 text-right text-emerald-400 font-medium">
                        {formatCurrencyPYG(Number(order.downPayment || 0))}
                      </td>

                      <td className="py-2.5 px-3 text-right">
                        {Number(order.balanceDue) > 0 ? (
                          <span className="font-extrabold text-red-400 text-xs">
                            {formatCurrencyPYG(Number(order.balanceDue))}
                          </span>
                        ) : (
                          <span className="text-[10px] text-emerald-400 font-bold bg-emerald-500/10 px-1.5 py-0.5 rounded border border-emerald-500/20">
                            100% Pagado
                          </span>
                        )}
                      </td>

                      <td className="py-2.5 px-3 text-center">
                        <div className="flex items-center justify-center gap-1.5">
                          {!isDelivered ? (
                            <>
                              <button
                                type="button"
                                onClick={() => openDispatchModal(order)}
                                className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold text-[11px] shadow-sm flex items-center gap-1 transition-colors"
                                title="Despachar mercadería y cobrar saldo en obra"
                              >
                                <Truck className="w-3 h-3" />
                                <span>Despachar</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openEditModal(order)}
                                className="p-1 rounded bg-[#0d121c] border border-card-border hover:border-amber-500 text-amber-400 hover:text-amber-300 transition-colors"
                                title="Editar fecha, cantidades o productos de esta reserva"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            </>
                          ) : (
                            <span className="text-[10px] text-muted-foreground font-mono bg-muted/20 px-2 py-0.5 rounded">
                              Entregado
                            </span>
                          )}

                          <button
                            type="button"
                            onClick={() => {
                              setDetailInitialDoc('delivery_order');
                              setSelectedSaleForDetail(order);
                            }}
                            className="p-1 rounded bg-[#0d121c] border border-card-border hover:border-primary text-muted-foreground hover:text-foreground transition-colors"
                            title="Ver e imprimir Ticket o Comprobante A4"
                          >
                            <Printer className="w-3.5 h-3.5" />
                          </button>

                          {!isDelivered && (
                            <button
                              type="button"
                              disabled={deletingOrderId === order.id}
                              onClick={() => handleDeleteReservation(order)}
                              className="p-1 rounded bg-[#0d121c] border border-card-border hover:border-red-500 text-red-400 hover:text-red-300 transition-colors disabled:opacity-50"
                              title="Eliminar reserva y liberar stock reservado"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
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

      {/* ================= MODAL DE DESPACHO Y COBRO DE SALDO ================= */}
      {orderToDispatch && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto overscroll-contain animate-in fade-in duration-150">
          <div className="relative w-full max-w-lg bg-card border border-card-border rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] my-auto">
            <div className="p-4 border-b border-card-border bg-[#0b0e14] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-foreground">
                  Despachar Pedido Programado: {orderToDispatch.saleNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOrderToDispatch(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmDispatch} className="flex flex-col flex-1 min-h-0 text-xs font-sans">
              <div className="p-4 space-y-3.5 overflow-y-auto overscroll-contain flex-1 min-h-0">
              <div className="p-2.5 rounded-lg bg-[#0d121c] border border-card-border font-mono text-[11px] space-y-0.5">
                <div>Cliente: <strong className="text-foreground">{orderToDispatch.customerName}</strong> ({orderToDispatch.customerRuc})</div>
                <div className="text-muted-foreground text-[10px]">
                  Destino: {orderToDispatch.customerAddress || 'Planta'}
                </div>
              </div>

              {/* Materiales a Entregar con opción de Editar / Agregar / Quitar antes de confirmar */}
              <div className="p-2.5 rounded-lg bg-[#0d121c] border border-card-border space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-muted-foreground">
                    Materiales a entregar ({dispatchItems.length})
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowDispatchItemsEditor((prev) => !prev)}
                    className="px-2 py-1 rounded bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 font-mono text-[10.5px] font-semibold flex items-center gap-1 transition-colors"
                  >
                    <Pencil className="w-3 h-3" />
                    <span>
                      {showDispatchItemsEditor
                        ? 'Listo / Ver resumen'
                        : 'Editar / Agregar / Quitar productos'}
                    </span>
                  </button>
                </div>

                {showDispatchItemsEditor ? (
                  <ReservationItemsEditor
                    items={dispatchItems}
                    onChange={(next) => {
                      setDispatchItems(next);
                      setDispatchItemsModified(true);
                    }}
                    title="Modificar productos antes de despachar"
                  />
                ) : (
                  <ul className="space-y-0.5 text-[11px] font-mono text-foreground/90 max-h-28 overflow-y-auto">
                    {dispatchItems.map((it, idx) => (
                      <li key={`${it.productId}-${idx}`} className="flex justify-between gap-2">
                        <span className="truncate">
                          • {it.quantity} {it.unitOfMeasure} — {it.name}
                        </span>
                        <span className="text-muted-foreground shrink-0">
                          {formatCurrencyPYG(Math.round(it.quantity * it.unitPrice))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              {/* Liquidación de Saldo */}
              <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 font-mono space-y-1">
                <div className="flex justify-between text-muted-foreground">
                  <span>Total Mercadería:</span>
                  <span>{formatCurrencyPYG(dispatchGrandTotal)}</span>
                </div>
                <div className="flex justify-between text-emerald-400">
                  <span>Seña ya abonada:</span>
                  <span>-{formatCurrencyPYG(dispatchDownPayment)}</span>
                </div>
                <div className="flex justify-between font-bold text-foreground text-sm pt-1 border-t border-amber-500/20">
                  <span>
                    {balancePaymentMethod === 'A_CUENTA'
                      ? 'Saldo que queda en Libreta:'
                      : 'Saldo a Cobrar Contra Entrega:'}
                  </span>
                  <span className={balancePaymentMethod === 'A_CUENTA' ? 'text-amber-400' : 'text-red-400'}>
                    {formatCurrencyPYG(dispatchBalanceDue)}
                  </span>
                </div>
              </div>

              {dispatchBalanceDue > 0 && (
                <div className="space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <div className={balancePaymentMethod === 'TRANSFERENCIA_BANCARIA' ? '' : 'col-span-2'}>
                      <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                        Condición / Medio de Cobro al Despachar
                      </label>
                      <select
                        value={balancePaymentMethod}
                        onChange={(e) => setBalancePaymentMethod(e.target.value)}
                        className="w-full bg-[#0d121c] border border-card-border rounded px-2 py-1.5 text-foreground font-mono"
                      >
                        <option value="A_CUENTA">A Cuenta / Libreta (Paga fin de semana — No entra a Caja)</option>
                        <option value="EFECTIVO">Efectivo (Entra a caja hoy)</option>
                        <option value="TRANSFERENCIA_BANCARIA">Transferencia SIPAP</option>
                        <option value="CHEQUE">Cheque al Día</option>
                      </select>
                    </div>

                    {balancePaymentMethod === 'TRANSFERENCIA_BANCARIA' && (
                      <div>
                        <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                          N° Comprobante SIPAP *
                        </label>
                        <input
                          type="text"
                          value={balancePaymentRef}
                          onChange={(e) => setBalancePaymentRef(e.target.value)}
                          placeholder="Obligatorio"
                          className="w-full bg-[#0d121c] border border-card-border rounded px-2 py-1.5 text-foreground font-mono"
                        />
                      </div>
                    )}
                  </div>

                  {balancePaymentMethod === 'A_CUENTA' && (
                    <div className="p-2 rounded bg-amber-500/10 border border-amber-500/25 text-[10.5px] font-mono text-amber-200">
                      El monto sigue en la <strong>Libreta de Obra</strong> del cliente para cobrarlo a fin de semana. No suma efectivo a Caja hoy.
                    </div>
                  )}
                </div>
              )}

              {/* Asignación de Chofer y Camión */}
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Chofer Asignado</label>
                  <select
                    value={dispatchDriverId}
                    onChange={(e) => setDispatchDriverId(e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded px-2 py-1.5 text-foreground"
                  >
                    <option value="">(Seleccionar Chofer)</option>
                    {employees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.firstName} {emp.lastName}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Camión / Chapa</label>
                  <select
                    value={dispatchVehiclePlate}
                    onChange={(e) => setDispatchVehiclePlate(e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded px-2 py-1.5 text-foreground font-mono"
                  >
                    <option value="">(Seleccionar Vehículo)</option>
                    {vehicles.map((v) => (
                      <option key={v.id} value={v.plateNumber}>
                        {v.brand} {v.model} ({v.plateNumber})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Tipo de Comprobante a Emitir al Despachar: Ticket vs Factura SIFEN */}
              {!orderToDispatch.invoice && (
                <div className="p-2.5 rounded bg-[#0d121c] border border-card-border space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-mono font-semibold text-foreground">
                      Comprobante a emitir al despachar
                    </span>
                    <span className="text-[10px] font-mono text-muted-foreground">
                      También genera Orden A4 Duplicado
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2 text-xs font-mono">
                    <button
                      type="button"
                      onClick={() => setIssueInvoice(false)}
                      className={`py-2 px-2.5 rounded border flex items-center justify-center gap-1.5 transition-colors ${
                        !issueInvoice
                          ? 'bg-emerald-600/25 border-emerald-500 text-emerald-300 font-bold'
                          : 'bg-card border-card-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <Printer className="w-3.5 h-3.5" />
                      <span>Ticket de Venta</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setIssueInvoice(true)}
                      className={`py-2 px-2.5 rounded border flex items-center justify-center gap-1.5 transition-colors ${
                        issueInvoice
                          ? 'bg-primary/25 border-primary text-primary font-bold'
                          : 'bg-card border-card-border text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <ShieldCheck className="w-3.5 h-3.5" />
                      <span>Factura SIFEN</span>
                    </button>
                  </div>
                </div>
              )}

              </div>

              <div className="px-4 py-3 border-t border-card-border bg-[#0b0e14]/90 flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setOrderToDispatch(null)}
                  className="px-3 py-1.5 rounded border border-card-border text-muted-foreground hover:bg-muted/20"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingDispatch}
                  className="px-4 py-1.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold flex items-center gap-1.5 shadow"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{submittingDispatch ? 'Despachando...' : 'Confirmar Despacho y Entrega'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ================= MODAL DE EDICIÓN DE RESERVA ================= */}
      {orderToEdit && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto overscroll-contain animate-in fade-in duration-150">
          <div className="relative w-full max-w-xl bg-card border border-card-border rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] my-auto">
            <div className="p-4 border-b border-card-border bg-[#0b0e14] flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2">
                <Pencil className="w-4 h-4 text-amber-400" />
                <h3 className="text-sm font-semibold text-foreground">
                  Editar Reserva Programada: {orderToEdit.saleNumber}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setOrderToEdit(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleConfirmEdit} className="flex flex-col flex-1 min-h-0 text-xs font-sans">
              <div className="p-4 space-y-3.5 overflow-y-auto overscroll-contain flex-1 min-h-0">
                <div className="p-2.5 rounded-lg bg-[#0d121c] border border-card-border font-mono text-[11px] flex flex-wrap justify-between gap-2">
                  <div>
                    Cliente: <strong className="text-foreground">{orderToEdit.customerName}</strong> ({orderToEdit.customerRuc})
                  </div>
                  <span className="text-amber-400 text-[10px]">
                    Solo ajusta stock reservado (sin descontar físico)
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                      Fecha Programada (DD/MM/AAAA)
                    </label>
                    <DateInputPY
                      value={editDeliveryDate}
                      onChange={setEditDeliveryDate}
                      required
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                      Turno / Franja Horaria
                    </label>
                    <input
                      type="text"
                      value={editTimeSlot}
                      onChange={(e) => setEditTimeSlot(e.target.value)}
                      placeholder="Ej: MAÑANA (07:30 - 12:00)"
                      className="w-full bg-[#0d121c] border border-card-border rounded px-2.5 py-1.5 text-foreground font-mono text-xs"
                    />
                  </div>
                </div>

                <ReservationItemsEditor
                  items={editItems}
                  onChange={setEditItems}
                  title="Productos y cantidades reservadas"
                />

                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                    Notas de entrega (Opcional)
                  </label>
                  <input
                    type="text"
                    value={editDeliveryNotes}
                    onChange={(e) => setEditDeliveryNotes(e.target.value)}
                    placeholder="Indicaciones para el chofer o depósito..."
                    className="w-full bg-[#0d121c] border border-card-border rounded px-2.5 py-1.5 text-foreground text-xs"
                  />
                </div>

                <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 font-mono space-y-1">
                  <div className="flex justify-between text-muted-foreground">
                    <span>Nuevo Total Pedido:</span>
                    <span>{formatCurrencyPYG(editGrandTotal)}</span>
                  </div>
                  <div className="flex justify-between text-emerald-400">
                    <span>Seña ya abonada:</span>
                    <span>-{formatCurrencyPYG(editDownPayment)}</span>
                  </div>
                  <div className="flex justify-between font-bold text-foreground text-sm pt-1 border-t border-amber-500/20">
                    <span>Saldo Actualizado en Obra:</span>
                    <span className="text-red-400">{formatCurrencyPYG(editBalanceDue)}</span>
                  </div>
                </div>
              </div>

              <div className="px-4 py-3 border-t border-card-border bg-[#0b0e14]/90 flex justify-end gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => setOrderToEdit(null)}
                  className="px-3 py-1.5 rounded border border-card-border text-muted-foreground hover:bg-muted/20"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={submittingEdit}
                  className="px-4 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-semibold flex items-center gap-1.5 shadow disabled:opacity-50"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{submittingEdit ? 'Guardando...' : 'Guardar Cambios de Reserva'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Visor de comprobante */}
      {selectedSaleForDetail && (
        <InvoiceDetailModal
          sale={selectedSaleForDetail}
          isOpen={!!selectedSaleForDetail}
          onClose={() => setSelectedSaleForDetail(null)}
          initialDoc={detailInitialDoc}
        />
      )}
    </div>
  );
}

