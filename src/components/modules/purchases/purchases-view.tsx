'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  Truck,
  Plus,
  Search,
  Receipt,
  Trash2,
  Calendar,
  Building2,
  Boxes,
  CheckCircle2,
  Clock,
  Eye,
  X,
  FileSpreadsheet,
  Users,
  Phone,
  Mail,
  MapPin,
  Pencil,
  Tag,
  CreditCard,
  ChevronDown,
  Landmark,
  AlertTriangle,
  PackagePlus,
  Lock,
  Ban,
} from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { formatParaguayDate, formatParaguayDateTime } from '@/shared/utils/paraguay-time';
import { format } from 'date-fns';
import { es } from 'date-fns/locale';
import { useCustomDialog } from '@/components/common/custom-dialog-provider';
import { CreateProductModal } from '../inventory/create-product-modal';
import { useAuth } from '@/lib/auth/auth-context';

const SUPPLIER_CATEGORIES = [
  { value: 'ALL', label: 'Todos los Rubros' },
  { value: 'CEMENTERA', label: 'Cementos & Ligantes' },
  { value: 'HIERROS', label: 'Hierros & Aceros' },
  { value: 'CERAMICAS', label: 'Cerámicas & Ladrillos' },
  { value: 'ARIDOS', label: 'Cantera, Arena & Áridos' },
  { value: 'HERRAMIENTAS', label: 'Ferretería & Maquinarias' },
  { value: 'GENERAL', label: 'Materiales Generales' },
];

export function PurchasesView() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN';
  const { confirm: customConfirm, alert: customAlert } = useCustomDialog();
  const [activeTab, setActiveTab] = useState<'purchases' | 'suppliers'>('purchases');

  // --- Estados de Compras ---
  const [purchases, setPurchases] = useState<any[]>([]);
  const [loadingPurchases, setLoadingPurchases] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [selectedPurchase, setSelectedPurchase] = useState<any | null>(null);

  // Estados del Formulario de Nueva Compra
  const [invoiceNumber, setInvoiceNumber] = useState('');
  const [supplierName, setSupplierName] = useState('');
  const [supplierRuc, setSupplierRuc] = useState('');
  const [paymentCondition, setPaymentCondition] = useState('CONTADO');
  const [withoutInvoice, setWithoutInvoice] = useState(false);
  const [notes, setNotes] = useState('');
  const [items, setItems] = useState<any[]>([]);
  const [showSupplierDropdown, setShowSupplierDropdown] = useState(false);

  // Buscador de proveedores dentro de la factura de compra
  const [allSuppliers, setAllSuppliers] = useState<any[]>([]);
  const [supplierSearchInput, setSupplierSearchInput] = useState('');
  const [showSupplierLookupDropdown, setShowSupplierLookupDropdown] = useState(false);

  // Buscador de productos para compra y alta rápida de producto
  const [productSearch, setProductSearch] = useState('');
  const [productResults, setProductResults] = useState<any[]>([]);
  const [savingPurchase, setSavingPurchase] = useState(false);
  const savingPurchaseRef = useRef(false);
  const [cancellingPurchaseId, setCancellingPurchaseId] = useState<string | null>(null);
  const [creditPayAmount, setCreditPayAmount] = useState('');
  const [creditPayMethod, setCreditPayMethod] = useState('TRANSFERENCIA_BANCARIA');
  const [creditPayRef, setCreditPayRef] = useState('');
  const [savingCreditPayment, setSavingCreditPayment] = useState(false);
  const [showQuickProductModal, setShowQuickProductModal] = useState(false);
  const [quickProductInitialName, setQuickProductInitialName] = useState('');

  // Control de Caja del Día (estricto por dueño del turno abierto)
  const [isCashShiftOpen, setIsCashShiftOpen] = useState<boolean | null>(null);
  const [isShiftOwnedBySession, setIsShiftOwnedBySession] = useState(false);
  const [shiftOwnerName, setShiftOwnerName] = useState<string | null>(null);
  const [deductFromCashShift, setDeductFromCashShift] = useState(false);

  // --- Estados de Proveedores ---
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [loadingSuppliers, setLoadingSuppliers] = useState(false);
  const [supplierQuery, setSupplierQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('ALL');
  const [showSupplierModal, setShowSupplierModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<any | null>(null);
  const [savingSupplier, setSavingSupplier] = useState(false);

  // Formulario de Proveedor
  const [formRuc, setFormRuc] = useState('');
  const [formName, setFormName] = useState('');
  const [formTradeName, setFormTradeName] = useState('');
  const [formCategory, setFormCategory] = useState('GENERAL');
  const [formContactName, setFormContactName] = useState('');
  const [formPhone, setFormPhone] = useState('');
  const [formEmail, setFormEmail] = useState('');
  const [formAddress, setFormAddress] = useState('');
  const [formCity, setFormCity] = useState('');
  const [formCreditDays, setFormCreditDays] = useState('0');
  const [formNotes, setFormNotes] = useState('');

  // Cargar compras
  const fetchPurchases = async () => {
    setLoadingPurchases(true);
    try {
      const res = await fetch(`/api/v1/inventory/purchases?limit=500&search=${encodeURIComponent(searchQuery)}`);
      const json = await res.json();
      if (json.success) {
        setPurchases(json.data || []);
      }
    } finally {
      setLoadingPurchases(false);
    }
  };

  // Cargar proveedores
  const fetchSuppliers = async () => {
    setLoadingSuppliers(true);
    try {
      const res = await fetch(
        `/api/v1/inventory/suppliers?query=${encodeURIComponent(supplierQuery)}&category=${encodeURIComponent(selectedCategory)}`
      );
      const json = await res.json();
      if (json.success) {
        setSuppliers(json.data || []);
      }
    } finally {
      setLoadingSuppliers(false);
    }
  };

  // Cargar todos los proveedores sin filtros de pestaña para el buscador de compras
  const fetchAllSuppliers = async () => {
    try {
      const res = await fetch('/api/v1/inventory/suppliers');
      const json = await res.json();
      if (json.success) {
        setAllSuppliers(json.data || []);
      }
    } catch {
      // Ignorar errores transitorios
    }
  };

  useEffect(() => {
    if (!user?.id) return;
    fetchPurchases();
  }, [searchQuery, user?.id]);

  useEffect(() => {
    fetchSuppliers();
  }, [supplierQuery, selectedCategory]);

  useEffect(() => {
    fetchAllSuppliers();
  }, []);

  useEffect(() => {
    if (!showCreateModal) return;
    fetchAllSuppliers();
    setSupplierSearchInput('');
    setShowSupplierLookupDropdown(false);
    if (!isAdmin) {
      setPaymentCondition('CONTADO');
    }
    fetch('/api/v1/billing/shifts')
      .then((res) => res.json())
      .then((json) => {
        const open = !!json?.data?.currentShift;
        const isOwner = !!json?.data?.isCurrentShiftOwnedBySession;
        const ownerName = json?.data?.currentShiftOwner?.name || null;
        setIsCashShiftOpen(open);
        setIsShiftOwnedBySession(isOwner);
        setShiftOwnerName(ownerName);
        if (!isAdmin) {
          setDeductFromCashShift(open && isOwner);
        } else {
          // Para Dirección, iniciar por defecto en Pago Propio / Tarjeta / Transferencia
          // para evitar descuentos accidentales de la Caja del Día.
          setDeductFromCashShift(false);
        }
      })
      .catch(() => {
        setIsCashShiftOpen(false);
        setIsShiftOwnedBySession(false);
        setShiftOwnerName(null);
        setDeductFromCashShift(false);
      });
  }, [showCreateModal, isAdmin]);

  // Buscar productos mientras tipea en la compra (con debounce y AbortController)
  useEffect(() => {
    const term = productSearch.trim();
    if (term.length < 2) {
      setProductResults([]);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/v1/inventory/products?search=${encodeURIComponent(term)}&limit=100&includeLastPurchaseCost=true`, {
        signal: controller.signal,
      })
        .then((res) => res.json())
        .then((json) => {
          if (json.success) setProductResults(json.data || []);
        })
        .catch(() => {});
    }, 180);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [productSearch]);

  const addProductToPurchase = (prod: any) => {
    const existing = items.find((i) => i.productId === prod.id);
    if (existing) {
      setItems(
        items.map((i) =>
          i.productId === prod.id ? { ...i, quantity: i.quantity + 1 } : i
        )
      );
    } else {
      setItems([
        ...items,
        {
          productId: prod.id,
          name: prod.name,
          sku: prod.sku,
          unitMeasure: prod.unitOfMeasure,
          quantity: 1,
          unitCost: Number(prod.lastPurchaseUnitCost ?? prod.costPrice) || 0,
          vatRate: prod.vatRate || 'IVA_10',
        },
      ]);
    }
    setProductSearch('');
    setProductResults([]);
  };

  const updateItemQty = (prodId: string, qty: number) => {
    if (qty <= 0) return removeItem(prodId);
    setItems(items.map((i) => (i.productId === prodId ? { ...i, quantity: qty } : i)));
  };

  const updateItemCost = (prodId: string, cost: number) => {
    setItems(items.map((i) => (i.productId === prodId ? { ...i, unitCost: cost } : i)));
  };

  const removeItem = (prodId: string) => {
    setItems(items.filter((i) => i.productId !== prodId));
  };

  const grandTotal = items.reduce((acc, i) => acc + i.quantity * i.unitCost, 0);

  // Seleccionar proveedor en la factura
  const selectSupplierForPurchase = (sup: any) => {
    setSupplierRuc(sup.ruc);
    setSupplierName(sup.name);
    if (isAdmin && sup.creditDays && sup.creditDays > 0) {
      const supportedTerm = [15, 30, 45, 60].includes(Number(sup.creditDays))
        ? `CREDITO_${sup.creditDays}`
        : 'CREDITO_30';
      setPaymentCondition(supportedTerm);
      setDeductFromCashShift(false);
    } else {
      setPaymentCondition('CONTADO');
    }
    setSupplierSearchInput('');
    setShowSupplierLookupDropdown(false);
    setShowSupplierDropdown(false);
  };

  // Guardar factura de compra
  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (savingPurchaseRef.current) return;
    if (items.length === 0) {
      customAlert({
        title: 'Detalle Requerido',
        message: 'Debe agregar al menos un material o producto a la compra.',
        variant: 'warning',
      });
      return;
    }

    if (!isAdmin && !(isCashShiftOpen && isShiftOwnedBySession)) {
      customAlert({
        title: 'Caja del Día Requerida',
        message: 'Para cargar una compra de mercadería tenés que tener abierta tu propia Caja del Día.',
        variant: 'warning',
      });
      return;
    }

    const effectiveCondition = isAdmin ? paymentCondition : 'CONTADO';
    const effectiveDeduct = isAdmin
      ? effectiveCondition === 'CONTADO'
        ? deductFromCashShift
        : false
      : true;

    if (isAdmin && effectiveDeduct) {
      const okCash = await customConfirm({
        title: 'Confirmar Egreso de Caja del Día',
        message: `Esta compra de ${formatCurrencyPYG(grandTotal)} está marcada como "Sí, Efectivo de Mi Caja" y se descontará del cajón del turno abierto. ¿Confirmás descontar de la caja?`,
        confirmText: 'Sí, Descontar de Caja',
        cancelText: 'Volver y Cambiar',
        variant: 'warning',
      });
      if (!okCash) return;
    }

    savingPurchaseRef.current = true;
    setSavingPurchase(true);
    try {
      const res = await fetch('/api/v1/inventory/purchases', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          invoiceNumber: invoiceNumber.trim(),
          supplierName: supplierName.trim(),
          supplierRuc: supplierRuc.trim(),
          paymentCondition: effectiveCondition,
          deductFromCashShift: effectiveDeduct,
          withoutInvoice,
          notes: notes.trim(),
          items,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setShowCreateModal(false);
        setInvoiceNumber('');
        setSupplierName('');
        setSupplierRuc('');
        setWithoutInvoice(false);
        setItems([]);
        setNotes('');
        await fetchPurchases();
        await fetchSuppliers();
        customAlert({
          title: 'Compra Asentada',
          message: effectiveDeduct
            ? 'Compra asentada, stock actualizado y efectivo descontado de tu Caja del Día.'
            : 'Factura de compra asentada exitosamente. Stock y costo promedio ponderado actualizados.',
          variant: 'success',
        });
      } else {
        customAlert({
          title: 'Error de Compra',
          message: json.error?.message || 'Error al asentar factura de compra',
          variant: 'danger',
        });
      }
    } finally {
      savingPurchaseRef.current = false;
      setSavingPurchase(false);
    }
  };

  const handleCancelPurchase = async (purchase: any) => {
    if (!isAdmin || purchase.status === 'CANCELLED') return;
    const ok = await customConfirm({
      title: `Anular Compra ${purchase.purchaseNumber}`,
      message: `¿Confirmás anular esta compra de ${formatCurrencyPYG(Number(purchase.grandTotal))}? Se descontará del stock la mercadería ingresada${
        purchase.paidFromCashShift ? ' y se revertirá el egreso de efectivo si la caja del turno sigue abierta' : ''
      }.`,
      confirmText: 'Sí, Anular Compra',
      cancelText: 'Cancelar',
      variant: 'danger',
    });
    if (!ok) return;

    setCancellingPurchaseId(purchase.id);
    try {
      const res = await fetch(`/api/v1/inventory/purchases/${purchase.id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'Compra anulada por Dirección' }),
      });
      const json = await res.json();
      if (json.success) {
        if (selectedPurchase?.id === purchase.id) {
          setSelectedPurchase(null);
        }
        await fetchPurchases();
        await customAlert({
          title: 'Compra Anulada',
          message: json.data?.cashReverted
            ? 'Compra anulada: el stock fue revertido y el efectivo volvió a tu Caja del Día.'
            : json.data?.closedShiftNotice
            ? 'Compra anulada y stock revertido. Nota: el egreso pertenecía a un turno de caja ya cerrado.'
            : 'Compra anulada y stock revertido exitosamente.',
          variant: 'success',
        });
      } else {
        await customAlert({
          title: 'No se pudo anular',
          message: json.error?.message || 'Error al anular la compra.',
          variant: 'danger',
        });
      }
    } finally {
      setCancellingPurchaseId(null);
    }
  };

  // Abrir modal de proveedor
  const openSupplierModal = (sup?: any, prefillName = '') => {
    if (sup) {
      setEditingSupplier(sup);
      setFormRuc(sup.ruc || '');
      setFormName(sup.name || '');
      setFormTradeName(sup.tradeName || '');
      setFormCategory(sup.category || 'GENERAL');
      setFormContactName(sup.contactName || '');
      setFormPhone(sup.phone || '');
      setFormEmail(sup.email || '');
      setFormAddress(sup.address || '');
      setFormCity(sup.city || '');
      setFormCreditDays(String(sup.creditDays || 0));
      setFormNotes(sup.notes || '');
    } else {
      setEditingSupplier(null);
      setFormRuc('');
      setFormName(prefillName);
      setFormTradeName('');
      setFormCategory('GENERAL');
      setFormContactName('');
      setFormPhone('');
      setFormEmail('');
      setFormAddress('');
      setFormCity('Asunción');
      setFormCreditDays('0');
      setFormNotes('');
    }
    setShowSupplierModal(true);
  };

  // Guardar Proveedor
  const handleSaveSupplier = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSupplier(true);
    try {
      const res = await fetch('/api/v1/inventory/suppliers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: editingSupplier?.id,
          ruc: formRuc.trim(),
          name: formName.trim(),
          tradeName: formTradeName.trim() || undefined,
          category: formCategory,
          contactName: formContactName.trim() || undefined,
          phone: formPhone.trim() || undefined,
          email: formEmail.trim() || undefined,
          address: formAddress.trim() || undefined,
          city: formCity.trim() || undefined,
          creditDays: Number(formCreditDays) || 0,
          notes: formNotes.trim() || undefined,
        }),
      });
      const json = await res.json();
      if (json.success) {
        setShowSupplierModal(false);
        await Promise.all([fetchSuppliers(), fetchAllSuppliers()]);
        // Si se creó o editó mientras estaba cargando una factura de compra, auto-seleccionarlo
        if (showCreateModal && json.data?.ruc) {
          selectSupplierForPurchase(json.data);
        }
      } else {
        customAlert({
          title: 'Error de Proveedor',
          message: json.error?.message || 'Error al guardar proveedor',
          variant: 'danger',
        });
      }
    } finally {
      setSavingSupplier(false);
    }
  };

  // Desactivar / dar de baja proveedor
  const handleDeleteSupplier = async (id: string, name: string) => {
    const ok = await customConfirm({
      title: 'Dar de Baja a Proveedor',
      message: `¿Desea dar de baja al proveedor "${name}"? No se eliminarán sus facturas pasadas en el sistema.`,
      confirmText: 'Dar de Baja',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      const res = await fetch(`/api/v1/inventory/suppliers?id=${id}`, { method: 'DELETE' });
      const json = await res.json();
      if (json.success) {
        await fetchSuppliers();
      }
    } catch {
      customAlert({
        title: 'Error',
        message: 'No se pudo desactivar el proveedor.',
        variant: 'danger',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabecera del Módulo con Tabs */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-card border border-card-border p-5 rounded-xl shadow-lg">
        <div>
          <div className="flex items-center gap-2">
            <Truck className="w-5 h-5 text-primary" />
            <h1 className="text-xl font-bold tracking-tight text-foreground font-sans">
              Gestión de Compras & Proveedores
            </h1>
          </div>
          <p className="text-xs text-muted-foreground mt-1">
            Control integral de entradas a depósito, catálogo oficial de proveedores y valuación automática de costos en Kardex.
          </p>
        </div>

        {/* Botones de Acción según el Tab */}
        <div className="flex items-center gap-2">
          {activeTab === 'purchases' ? (
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-md transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>{isAdmin ? 'Registrar Factura de Compra' : 'Registrar Compra de Caja'}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openSupplierModal()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-md transition-colors"
            >
              <Plus className="w-4 h-4" />
              <span>Nuevo Proveedor</span>
            </button>
          )}
        </div>
      </div>

      {/* Selector de Pestañas (Tabs) */}
      <div className="flex items-center gap-2 border-b border-card-border pb-1">
        <button
          type="button"
          onClick={() => setActiveTab('purchases')}
          className={`flex items-center gap-2 px-4 py-2 rounded-t-lg font-mono text-xs font-semibold border-b-2 transition-all ${
            activeTab === 'purchases'
              ? 'border-primary text-primary bg-card/60'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <FileSpreadsheet className="w-4 h-4" />
          <span>Facturas de Entrada & Kardex ({purchases.length})</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('suppliers')}
          className={`flex items-center gap-2 px-4 py-2 rounded-t-lg font-mono text-xs font-semibold border-b-2 transition-all ${
            activeTab === 'suppliers'
              ? 'border-primary text-primary bg-card/60'
              : 'border-transparent text-muted-foreground hover:text-foreground'
          }`}
        >
          <Building2 className="w-4 h-4" />
          <span>Registro de Proveedores ({suppliers.length})</span>
        </button>
      </div>

      {/* ========================================================================= */}
      {/* VISTA 1: FACTURAS DE COMPRA */}
      {/* ========================================================================= */}
      {activeTab === 'purchases' && (
        <div className="space-y-4">
          {!isAdmin && (
            <div className="p-3 rounded-xl bg-teal-500/10 border border-teal-500/30 text-xs text-teal-200 flex items-center gap-2">
              <Lock className="w-4 h-4 text-teal-400 shrink-0" />
              <span>
                <strong>Vista de Compras de Caja:</strong> Estás viendo únicamente las compras que cargaste en efectivo desde tu Caja del Día. Las compras por transferencia o crédito de Dirección permanecen ocultas.
              </span>
            </div>
          )}

          {/* Barra de Filtros y Búsqueda */}
          <div className="bg-card border border-card-border rounded-xl p-4 flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Buscar compra por N° factura de proveedor, razón social o RUC..."
                className="w-full bg-[#0d121c] border border-card-border rounded-lg pl-9 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary font-mono"
              />
            </div>
            <div className="text-xs font-mono text-muted-foreground whitespace-nowrap">
              Facturas registradas: <strong className="text-foreground">{purchases.length}</strong>
            </div>
          </div>

          {/* Tabla de Facturas de Compra */}
          <div className="bg-card border border-card-border rounded-xl overflow-hidden shadow-lg">
            {loadingPurchases ? (
              <div className="p-12 text-center text-xs text-muted-foreground font-mono">
                Consultando compras y entradas a depósito en Neon Postgres...
              </div>
            ) : purchases.length === 0 ? (
              <div className="p-16 text-center text-xs text-muted-foreground">
                <Truck className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
                <p className="text-foreground font-medium">No hay compras registradas aún.</p>
                <p className="text-[11px] text-muted-foreground mt-1">Haga clic en &quot;Registrar Factura de Compra&quot; para ingresar mercadería al stock.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0d121c] border-b border-card-border text-[11px] font-mono uppercase text-muted-foreground">
                    <tr>
                      <th className="py-3 px-4">Comprobante Interno</th>
                      <th className="py-3 px-4">Factura Proveedor</th>
                      <th className="py-3 px-4">Proveedor / RUC</th>
                      <th className="py-3 px-4">Fecha de Entrada</th>
                      <th className="py-3 px-4">Condición</th>
                      <th className="py-3 px-4 text-right">Ítems</th>
                      <th className="py-3 px-4 text-right">Monto Total</th>
                      <th className="py-3 px-4 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-card-border font-mono text-muted-foreground">
                    {purchases.map((p) => {
                      const dateStr = format(new Date(p.purchaseDate), "dd/MM/yyyy HH:mm", { locale: es });
                      return (
                        <tr key={p.id} className="hover:bg-muted/20 transition-colors">
                          <td className="py-3 px-4 font-bold text-foreground">
                            <span>{p.purchaseNumber}</span>
                            {p.status === 'CANCELLED' && (
                              <span className="ml-1.5 inline-block px-1.5 py-0.5 rounded bg-red-500/15 border border-red-500/30 text-red-400 text-[9px] font-bold">
                                ANULADA
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-accent font-bold">
                            <span>{p.invoiceNumber}</span>
                            {p.withoutInvoice && (
                              <span className="block mt-0.5 text-[9.5px] font-mono font-semibold text-amber-300">
                                Sin Factura / Boleta
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 font-sans">
                            <p className="font-semibold text-foreground truncate max-w-xs">{p.supplierName}</p>
                            <p className="text-[10px] text-muted-foreground font-mono">{p.supplierRuc}</p>
                          </td>
                          <td className="py-3 px-4 text-[11px]">{dateStr}</td>
                          <td className="py-3 px-4 font-sans">
                            <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-card border border-card-border text-foreground block w-fit">
                              {p.creditLabel || p.paymentCondition}
                            </span>
                            {p.paymentCondition === 'CONTADO' && (
                              <span
                                className={`inline-block mt-1 px-1.5 py-0.5 rounded border text-[9.5px] font-mono ${
                                  p.paidFromCashShift
                                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                                    : 'bg-slate-500/10 border-slate-500/30 text-slate-300'
                                }`}
                              >
                                {p.paidFromCashShift ? 'Efectivo de Caja' : 'Pago Propio / Fuera de Caja'}
                              </span>
                            )}
                            {p.recordedBy && (
                              <span className="block text-[9.5px] font-mono text-muted-foreground mt-0.5">
                                Por: {p.recordedBy}
                              </span>
                            )}
                          </td>
                          <td className="py-3 px-4 text-right font-mono">{p.items.length} SKUs</td>
                          <td className="py-3 px-4 text-right font-bold text-emerald-400 font-mono">
                            {formatCurrencyPYG(Number(p.grandTotal))}
                            {p.isCredit && p.status !== 'CANCELLED' && (
                              <div className="text-[9.5px] font-mono mt-0.5 space-y-0.5">
                                {p.dueDate && (
                                  <span className="block text-muted-foreground">
                                    Venc.: {formatParaguayDate(p.dueDate)}
                                  </span>
                                )}
                                <span className={p.balanceDue > 0 ? 'block text-amber-300' : 'block text-emerald-400'}>
                                  {p.balanceDue > 0 ? `Saldo: ${formatCurrencyPYG(p.balanceDue)}` : 'Pagado'}
                                </span>
                              </div>
                            )}
                          </td>
                          <td className="py-3 px-4 text-center">
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setSelectedPurchase(p)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded bg-[#0d121c] border border-card-border hover:border-primary text-muted-foreground hover:text-primary transition-colors text-[11px]"
                              >
                                <Eye className="w-3 h-3" />
                                <span>Ver Detalle</span>
                              </button>
                              {isAdmin && p.status !== 'CANCELLED' && (
                                <button
                                  type="button"
                                  disabled={cancellingPurchaseId === p.id}
                                  onClick={() => handleCancelPurchase(p)}
                                  title="Anular compra, revertir stock y devolver egreso de caja abierta"
                                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-red-400 transition-colors text-[11px] disabled:opacity-50"
                                >
                                  <Ban className="w-3 h-3" />
                                  <span>{cancellingPurchaseId === p.id ? 'Anulando...' : 'Anular'}</span>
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
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* VISTA 2: REGISTRO DE PROVEEDORES */}
      {/* ========================================================================= */}
      {activeTab === 'suppliers' && (
        <div className="space-y-4">
          {/* Barra de Búsqueda y Filtros de Proveedores */}
          <div className="bg-card border border-card-border rounded-xl p-4 flex flex-col md:flex-row items-center justify-between gap-4">
            <div className="relative flex-1 w-full">
              <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={supplierQuery}
                onChange={(e) => setSupplierQuery(e.target.value)}
                placeholder="Buscar por RUC, Razón Social, nombre comercial o contacto..."
                className="w-full bg-[#0d121c] border border-card-border rounded-lg pl-9 pr-4 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary font-mono"
              />
            </div>

            <div className="flex items-center gap-2 w-full md:w-auto">
              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="bg-[#0d121c] border border-card-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:border-primary font-mono"
              >
                {SUPPLIER_CATEGORIES.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Tabla de Directorio de Proveedores */}
          <div className="bg-card border border-card-border rounded-xl overflow-hidden shadow-lg">
            {loadingSuppliers ? (
              <div className="p-12 text-center text-xs text-muted-foreground font-mono">
                Consultando directorio maestro de proveedores en Neon Postgres...
              </div>
            ) : suppliers.length === 0 ? (
              <div className="p-16 text-center text-xs text-muted-foreground">
                <Building2 className="w-12 h-12 text-muted-foreground/30 mx-auto mb-3" />
                <p className="text-foreground font-medium">No se encontraron proveedores registrados.</p>
                <p className="text-[11px] text-muted-foreground mt-1">
                  Haga clic en &quot;Nuevo Proveedor&quot; para registrar un proveedor oficial al sistema.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0d121c] border-b border-card-border text-[11px] font-mono uppercase text-muted-foreground">
                    <tr>
                      <th className="py-3 px-4">Razón Social & Marca</th>
                      <th className="py-3 px-4">RUC Oficial</th>
                      <th className="py-3 px-4">Rubro Principal</th>
                      <th className="py-3 px-4">Contacto / Teléfono</th>
                      <th className="py-3 px-4">Ubicación</th>
                      <th className="py-3 px-4 text-center">Crédito</th>
                      <th className="py-3 px-4 text-center">Entradas</th>
                      <th className="py-3 px-4 text-center">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-card-border font-sans">
                    {suppliers.map((s) => (
                      <tr key={s.id} className="hover:bg-muted/20 transition-colors">
                        <td className="py-3 px-4">
                          <p className="font-bold text-foreground text-xs">{s.name}</p>
                          {s.tradeName && (
                            <span className="text-[10px] text-primary font-mono font-semibold">
                              Marca: {s.tradeName}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 font-mono font-bold text-accent">
                          {s.ruc}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded text-[10px] font-mono bg-card border border-card-border text-foreground">
                            {s.category}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-xs font-mono">
                          <p className="text-foreground">{s.contactName || 'Sin contacto fijo'}</p>
                          {s.phone && (
                            <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                              <Phone className="w-2.5 h-2.5 text-emerald-400" /> {s.phone}
                            </p>
                          )}
                        </td>
                        <td className="py-3 px-4 text-[11px] text-muted-foreground font-mono">
                          <p className="text-foreground">{s.city || 'Asunción'}</p>
                          <p className="text-[10px] truncate max-w-xs">{s.address || '—'}</p>
                        </td>
                        <td className="py-3 px-4 text-center font-mono">
                          {s.creditDays > 0 ? (
                            <span className="px-2 py-0.5 rounded text-[10px] bg-primary/10 border border-primary/30 text-primary font-bold">
                              {s.creditDays} días
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 rounded text-[10px] bg-muted/40 border border-card-border text-muted-foreground">
                              Contado
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center font-mono font-semibold text-foreground">
                          {s._count?.purchases || 0}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <div className="flex items-center justify-center gap-1">
                            <button
                              type="button"
                              onClick={() => openSupplierModal(s)}
                              title="Editar Proveedor"
                              className="p-1.5 rounded bg-[#0d121c] border border-card-border hover:border-primary text-muted-foreground hover:text-primary transition-colors"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSupplier(s.id, s.name)}
                              title="Dar de Baja"
                              className="p-1.5 rounded bg-[#0d121c] border border-card-border hover:border-danger text-muted-foreground hover:text-danger transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 1: REGISTRAR NUEVA FACTURA DE COMPRA */}
      {/* ========================================================================= */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-3xl w-full overflow-hidden max-h-[92vh] flex flex-col">
            <div className="px-5 py-4 border-b border-card-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Truck className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold text-foreground">Registrar Factura de Compra de Proveedor</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSavePurchase}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
                  e.preventDefault();
                }
              }}
              className="p-5 overflow-y-auto space-y-4 flex-1 text-xs"
            >
              {/* Buscador de Proveedores + Chips de Acceso Rápido */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-mono text-primary font-semibold">
                    Buscar / Seleccionar Proveedor:
                  </span>
                  <button
                    type="button"
                    onClick={() => openSupplierModal(undefined, supplierSearchInput.trim())}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-primary hover:underline font-semibold"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>+ Nuevo Proveedor en Catálogo</span>
                  </button>
                </div>

                {/* Buscador Autocompletado de TODOS los Proveedores */}
                {(() => {
                  const normalize = (v: string) =>
                    String(v || '')
                      .toLowerCase()
                      .normalize('NFD')
                      .replace(/[\u0300-\u036f]/g, '');
                  const q = normalize(supplierSearchInput).trim();
                  const sourceList = allSuppliers.length > 0 ? allSuppliers : suppliers;
                  const matchedSuppliers = q
                    ? sourceList.filter(
                        (s) =>
                          normalize(s.name).includes(q) ||
                          normalize(s.tradeName).includes(q) ||
                          normalize(s.ruc).includes(q)
                      )
                    : sourceList;

                  const quickChips = [...sourceList]
                    .sort((a, b) => {
                      const diffCount = (b._count?.purchases || 0) - (a._count?.purchases || 0);
                      if (diffCount !== 0) return diffCount;
                      return new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime();
                    })
                    .slice(0, 6);

                  return (
                    <>
                      <div className="relative">
                        <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={supplierSearchInput}
                          onFocus={() => setShowSupplierLookupDropdown(true)}
                          onBlur={() => setTimeout(() => setShowSupplierLookupDropdown(false), 180)}
                          onChange={(e) => {
                            setSupplierSearchInput(e.target.value);
                            setShowSupplierLookupDropdown(true);
                          }}
                          placeholder="Buscar proveedor por razón social, marca o RUC (clic para ver todos)..."
                          className="w-full bg-[#0d121c] border border-card-border rounded-lg pl-9 pr-8 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary font-mono"
                        />
                        {supplierSearchInput && (
                          <button
                            type="button"
                            onClick={() => setSupplierSearchInput('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}

                        {showSupplierLookupDropdown && matchedSuppliers.length > 0 && (
                          <div className="absolute left-0 right-0 top-full mt-1 bg-card border border-card-border rounded-lg shadow-2xl z-30 max-h-60 overflow-y-auto divide-y divide-card-border">
                            <div className="sticky top-0 bg-[#0d121c] px-3 py-1.5 border-b border-card-border flex items-center justify-between text-[10px] font-mono text-muted-foreground z-10">
                              <span>Proveedores disponibles ({matchedSuppliers.length})</span>
                              <span className="text-[9px] text-primary">Haz clic para seleccionar</span>
                            </div>
                            {matchedSuppliers.map((sup) => (
                              <div
                                key={sup.id}
                                onMouseDown={(e) => {
                                  e.preventDefault();
                                  selectSupplierForPurchase(sup);
                                }}
                                className="p-2 hover:bg-muted/30 cursor-pointer flex items-center justify-between gap-2 text-xs"
                              >
                                <div className="min-w-0">
                                  <span className="font-semibold text-foreground block truncate">
                                    {sup.name}
                                  </span>
                                  <span className="text-[10px] font-mono text-muted-foreground">
                                    RUC: {sup.ruc}
                                    {sup.tradeName ? ` • ${sup.tradeName}` : ''}
                                  </span>
                                </div>
                                <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-[#0d121c] border border-card-border text-muted-foreground shrink-0">
                                  {sup.creditDays > 0 ? `Crédito ${sup.creditDays}d` : 'Contado'}
                                </span>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>

                      {q.length >= 2 && matchedSuppliers.length === 0 && (
                        <div className="p-2 rounded-lg bg-primary/10 border border-primary/30 flex items-center justify-between gap-2 text-xs">
                          <span className="text-muted-foreground font-mono text-[11px]">
                            No se encontró proveedor &ldquo;{supplierSearchInput.trim()}&rdquo;.
                          </span>
                          <button
                            type="button"
                            onClick={() => openSupplierModal(undefined, supplierSearchInput.trim())}
                            className="px-2.5 py-1 rounded bg-primary hover:bg-primary-hover text-white font-semibold text-[11px] flex items-center gap-1 shrink-0"
                          >
                            <Plus className="w-3.5 h-3.5" />
                            <span>Crear Proveedor Nuevo</span>
                          </button>
                        </div>
                      )}

                      {quickChips.length > 0 && (
                        <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
                          <span className="text-[10px] font-mono text-muted-foreground mr-1">
                            Frecuentes / Recientes:
                          </span>
                          {quickChips.map((sup) => (
                            <button
                              key={sup.id}
                              type="button"
                              onClick={() => selectSupplierForPurchase(sup)}
                              className={`px-2 py-0.5 rounded text-[10px] font-mono border transition-colors ${
                                supplierRuc === sup.ruc
                                  ? 'bg-primary/20 border-primary text-primary font-bold'
                                  : 'bg-[#0d121c] hover:bg-card border-card-border text-muted-foreground hover:text-foreground'
                              }`}
                            >
                              {sup.tradeName || sup.name.split(' ')[0]} ({sup.ruc.split('-')[0]})
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  );
                })()}
              </div>

              {/* Tipo de comprobante: Con Factura vs Sin Factura / Boleta */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-2.5 rounded-lg bg-[#090d16] border border-card-border">
                <span className="text-[11px] font-mono text-muted-foreground">
                  Comprobante de Compra:
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setWithoutInvoice(false)}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono border transition-colors ${
                      !withoutInvoice
                        ? 'bg-primary/20 border-primary text-primary font-bold'
                        : 'bg-card border-card-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Con Factura Legal
                  </button>
                  <button
                    type="button"
                    onClick={() => setWithoutInvoice(true)}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono border transition-colors ${
                      withoutInvoice
                        ? 'bg-amber-500/20 border-amber-500/50 text-amber-300 font-bold'
                        : 'bg-card border-card-border text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    Boleta / Sin Factura
                  </button>
                </div>
              </div>

              {/* Datos de Cabecera */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 p-3 rounded-lg bg-[#0d121c] border border-card-border">
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                    {withoutInvoice ? 'N° Boleta / Recibo (opcional)' : 'N° Factura Proveedor *'}
                  </label>
                  <input
                    type="text"
                    required={!withoutInvoice}
                    placeholder={withoutInvoice ? 'Opcional o dejar vacío' : 'Ej: 001-002-0045612'}
                    value={invoiceNumber}
                    onChange={(e) => setInvoiceNumber(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="w-full bg-card border border-card-border rounded-md px-2.5 py-1.5 font-mono text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                    {withoutInvoice ? 'RUC / C.I. (opcional)' : 'RUC del Proveedor *'}
                  </label>
                  <input
                    type="text"
                    required={!withoutInvoice}
                    placeholder={withoutInvoice ? 'Opcional (ej. Sin RUC)' : 'Ej: 80000001-3'}
                    value={supplierRuc}
                    onChange={(e) => setSupplierRuc(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="w-full bg-card border border-card-border rounded-md px-2.5 py-1.5 font-mono font-bold text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                    {withoutInvoice ? 'Comercio / Lugar (opcional)' : 'Razón Social *'}
                  </label>
                  <input
                    type="text"
                    required={!withoutInvoice}
                    placeholder={withoutInvoice ? 'Ej: Ferretería vecina (opcional)' : 'Ej: Industria Nacional del Cemento'}
                    value={supplierName}
                    onChange={(e) => setSupplierName(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="w-full bg-card border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
              </div>

              {/* Selector de Materiales a Cargar */}
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="block text-[11px] font-mono text-primary font-semibold">
                    Buscar Material / Producto para Ingreso de Stock:
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setQuickProductInitialName(productSearch.trim());
                      setShowQuickProductModal(true);
                    }}
                    className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-400 hover:text-emerald-300 hover:underline font-semibold"
                  >
                    <PackagePlus className="w-3.5 h-3.5" />
                    <span>+ Nuevo Producto en Catálogo</span>
                  </button>
                </div>
                <div className="relative">
                  <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Buscar por código de barras o nombre de artículo..."
                    className="w-full bg-[#0d121c] border border-card-border rounded-lg pl-9 pr-3 py-2 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary font-mono"
                  />
                  {productResults.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 bg-card border border-card-border rounded-lg shadow-2xl z-30 max-h-80 overflow-y-auto divide-y divide-card-border">
                      <div className="sticky top-0 bg-[#0d121c] px-3 py-1.5 border-b border-card-border flex items-center justify-between text-[10px] font-mono text-muted-foreground z-10">
                        <span>Resultados encontrados ({productResults.length})</span>
                        <span className="text-[9px] text-primary">Haz clic para agregar a la compra</span>
                      </div>
                      {productResults.map((p) => (
                        <div
                          key={p.id}
                          onClick={() => addProductToPurchase(p)}
                          className="p-2 hover:bg-muted/30 cursor-pointer flex items-center justify-between text-xs"
                        >
                          <div>
                            <span className="font-mono font-bold text-foreground mr-2">{p.sku}</span>
                            <span className="text-foreground">{p.name}</span>
                          </div>
                          <span className="text-[10px] text-muted-foreground font-mono text-right">
                            Últ. Compra:{' '}
                            <strong className="text-foreground">
                              {formatCurrencyPYG(Number(p.lastPurchaseUnitCost ?? p.costPrice))}
                            </strong>
                            {p.lastPurchaseUnitCost != null &&
                              Number(p.lastPurchaseUnitCost) !== Number(p.costPrice) && (
                                <span className="block text-[9.5px] text-muted-foreground/80">
                                  PPP actual: {formatCurrencyPYG(Number(p.costPrice))}
                                </span>
                              )}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                  {productSearch.trim().length >= 2 && productResults.length === 0 && (
                    <div className="mt-1.5 p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-2 text-xs">
                      <span className="text-muted-foreground font-mono text-[11px]">
                        No existe &ldquo;{productSearch.trim()}&rdquo; en el catálogo todavía.
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickProductInitialName(productSearch.trim());
                          setShowQuickProductModal(true);
                        }}
                        className="px-2.5 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-[11px] flex items-center gap-1 shrink-0"
                      >
                        <PackagePlus className="w-3.5 h-3.5" />
                        <span>Crear Producto Nuevo</span>
                      </button>
                    </div>
                  )}
                </div>
              </div>

              {/* Tabla de Artículos a Ingresar */}
              <div className="border border-card-border rounded-lg overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-[#0d121c] text-muted-foreground font-mono text-[10px] uppercase">
                    <tr>
                      <th className="py-2 px-3">Artículo</th>
                      <th className="py-2 px-3 text-center w-24">Cantidad</th>
                      <th className="py-2 px-3 text-right w-36">Costo Unit. (₲)</th>
                      <th className="py-2 px-3 text-right">Subtotal</th>
                      <th className="py-2 px-3 text-center w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-card-border font-mono">
                    {items.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-muted-foreground text-xs">
                          No se han seleccionado productos aún. Busque y seleccione arriba.
                        </td>
                      </tr>
                    ) : (
                      items.map((it) => (
                        <tr key={it.productId} className="hover:bg-muted/10">
                          <td className="py-2 px-3">
                            <span className="font-bold text-foreground block font-sans truncate max-w-xs">{it.name}</span>
                            <span className="text-[10px] text-muted-foreground">{it.sku}</span>
                          </td>
                          <td className="py-2 px-3 text-center">
                            <input
                              type="number"
                              min="1"
                              value={it.quantity}
                              onChange={(e) => updateItemQty(it.productId, parseInt(e.target.value) || 1)}
                              onFocus={(e) => e.target.select()}
                              onClick={(e) => (e.target as HTMLInputElement).select()}
                              className="w-16 bg-card border border-card-border rounded px-1.5 py-0.5 text-center text-foreground font-mono text-xs focus:outline-none focus:border-primary"
                            />
                          </td>
                          <td className="py-2 px-3 text-right">
                            <input
                              type="number"
                              min="0"
                              value={it.unitCost}
                              onChange={(e) => updateItemCost(it.productId, parseInt(e.target.value) || 0)}
                              onFocus={(e) => e.target.select()}
                              onClick={(e) => (e.target as HTMLInputElement).select()}
                              className="w-28 bg-card border border-card-border rounded px-1.5 py-0.5 text-right text-foreground font-mono text-xs focus:outline-none focus:border-primary"
                            />
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-foreground">
                            {formatCurrencyPYG(it.quantity * it.unitCost)}
                          </td>
                          <td className="py-2 px-3 text-center">
                            <button
                              type="button"
                              onClick={() => removeItem(it.productId)}
                              className="text-muted-foreground hover:text-danger p-1"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>

              {/* Totales y Liquidación */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Notas / Observaciones de la Entrada</label>
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Ej: Camión descargado en nave 2, lote n° 4412"
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground text-xs"
                  />
                </div>
                <div className="p-3 rounded-lg bg-[#0d121c] border border-card-border font-mono space-y-2">
                  <div className="flex justify-between items-center text-muted-foreground text-[11px]">
                    <span>Condición de Pago:</span>
                    {isAdmin ? (
                      <select
                        value={paymentCondition}
                        onChange={(e) => {
                          const val = e.target.value;
                          setPaymentCondition(val);
                          if (val !== 'CONTADO') {
                            setDeductFromCashShift(false);
                          } else {
                            setDeductFromCashShift(Boolean(isCashShiftOpen && isShiftOwnedBySession));
                          }
                        }}
                        className="bg-card border border-card-border rounded px-2 py-0.5 text-foreground text-xs"
                      >
                        <option value="CONTADO">Contado</option>
                        <option value="CREDITO_15">Crédito 15 días</option>
                        <option value="CREDITO_30">Crédito 30 días</option>
                        <option value="CREDITO_45">Crédito 45 días</option>
                        <option value="CREDITO_60">Crédito 60 días</option>
                      </select>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold">
                        <Lock className="w-3 h-3" />
                        <span>Contado (Solo Caja)</span>
                      </span>
                    )}
                  </div>

                  {!isAdmin ? (
                    <div className="pt-2 border-t border-card-border space-y-1.5">
                      {isCashShiftOpen && isShiftOwnedBySession ? (
                        <div className="p-2 rounded bg-emerald-500/10 border border-emerald-500/30 text-[10.5px] text-emerald-300 flex items-center gap-1.5 font-sans">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                          <span>
                            Se descontará en efectivo de <strong>tu Caja del Día abierta</strong> e ingresará directo al stock.
                          </span>
                        </div>
                      ) : (
                        <div className="p-2 rounded bg-red-500/10 border border-red-500/30 text-[10.5px] text-red-300 flex items-start gap-1.5 font-sans">
                          <AlertTriangle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                          <span>
                            {isCashShiftOpen && !isShiftOwnedBySession
                              ? `La caja abierta pertenece a ${shiftOwnerName || 'otro usuario'}. Solo podés cargar compras si tenés tu propia Caja abierta.`
                              : 'Tu Caja del Día está cerrada. Abrí tu caja primero para poder cargar una compra en efectivo.'}
                          </span>
                        </div>
                      )}
                    </div>
                  ) : paymentCondition === 'CONTADO' ? (
                    <div className="pt-2 border-t border-card-border space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-1 text-[10.5px]">
                        <span className="text-foreground font-semibold flex items-center gap-1">
                          <Landmark className="w-3.5 h-3.5 text-primary" />
                          <span>¿Descontar de tu Caja del Día?</span>
                        </span>
                        {isCashShiftOpen === false && (
                          <span className="text-[10px] text-amber-300">Caja cerrada</span>
                        )}
                        {isCashShiftOpen && !isShiftOwnedBySession && (
                          <span className="text-[10px] text-amber-300">
                            Caja de: {shiftOwnerName || 'Otro usuario'}
                          </span>
                        )}
                      </div>

                      {isCashShiftOpen && !isShiftOwnedBySession && (
                        <div className="p-2 rounded bg-amber-500/10 border border-amber-500/30 text-[10px] text-amber-200 flex items-start gap-1.5 font-sans">
                          <AlertTriangle className="w-3.5 h-3.5 text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            La caja abierta pertenece a <strong>{shiftOwnerName || 'otro usuario'}</strong>. Se registrará como pago propio / fuera de caja para no afectar su efectivo.
                          </span>
                        </div>
                      )}

                      <div className="grid grid-cols-2 gap-1.5 text-[11px]">
                        <button
                          type="button"
                          disabled={!(isCashShiftOpen && isShiftOwnedBySession)}
                          onClick={() => setDeductFromCashShift(true)}
                          className={`py-1.5 px-2 rounded border transition-colors text-center disabled:opacity-40 disabled:cursor-not-allowed ${
                            deductFromCashShift
                              ? 'bg-emerald-600/20 border-emerald-500 text-emerald-300 font-bold'
                              : 'bg-card border-card-border text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          Sí, Efectivo de Mi Caja
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeductFromCashShift(false)}
                          className={`py-1.5 px-2 rounded border transition-colors text-center ${
                            !deductFromCashShift
                              ? 'bg-primary/20 border-primary text-primary font-bold'
                              : 'bg-card border-card-border text-muted-foreground hover:text-foreground'
                          }`}
                        >
                          No (Tarjeta / Transferencia / Propio)
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="text-[10px] text-muted-foreground pt-1 border-t border-card-border">
                      Compra a crédito — No descuenta efectivo de Caja hoy.
                    </div>
                  )}

                  <div className="flex justify-between text-xs pt-1.5 border-t border-card-border text-foreground font-bold">
                    <span>Total Compra:</span>
                    <span className="text-emerald-400 text-sm">{formatCurrencyPYG(grandTotal)}</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-card-border text-muted-foreground hover:text-foreground text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingPurchase || items.length === 0 || (!isAdmin && !(isCashShiftOpen && isShiftOwnedBySession))}
                  className="px-5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold flex items-center gap-2 shadow-md disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>
                    {savingPurchase
                      ? 'Guardando Entrada...'
                      : !isAdmin
                      ? 'Asentar Compra y Descontar de Caja'
                      : 'Asentar Factura en Kardex'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 2: CREAR O EDITAR PROVEEDOR */}
      {/* ========================================================================= */}
      {showSupplierModal && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-3 sm:p-4 overflow-y-auto">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-lg w-full max-h-[92vh] overflow-y-auto flex flex-col">
            <div className="px-5 py-4 border-b border-card-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-bold text-foreground">
                  {editingSupplier ? 'Editar Proveedor de Materiales' : 'Registrar Nuevo Proveedor'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSupplierModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSupplier} className="p-5 space-y-3.5 text-xs">
              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-5">
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">RUC Oficial con DV *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: 80000001-3"
                    value={formRuc}
                    onChange={(e) => setFormRuc(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 font-mono font-bold text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
                <div className="col-span-7">
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Razón Social Oficial *</label>
                  <input
                    type="text"
                    required
                    placeholder="Ej: Industria Nacional del Cemento"
                    value={formName}
                    onChange={(e) => setFormName(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Nombre Comercial / Marca</label>
                  <input
                    type="text"
                    placeholder="Ej: INC Vallemí / Cemento Yguazú"
                    value={formTradeName}
                    onChange={(e) => setFormTradeName(e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Rubro Principal *</label>
                  <select
                    value={formCategory}
                    onChange={(e) => setFormCategory(e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary text-xs font-mono"
                  >
                    <option value="CEMENTERA">Cementos & Ligantes</option>
                    <option value="HIERROS">Hierros & Aceros</option>
                    <option value="CERAMICAS">Cerámicas & Ladrillos</option>
                    <option value="ARIDOS">Cantera, Arena & Áridos</option>
                    <option value="HERRAMIENTAS">Ferretería & Maquinarias</option>
                    <option value="GENERAL">Materiales Generales</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Contacto / Asesor</label>
                  <input
                    type="text"
                    placeholder="Ej: Lic. Roberto Benítez"
                    value={formContactName}
                    onChange={(e) => setFormContactName(e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Teléfono / WhatsApp</label>
                  <input
                    type="text"
                    placeholder="Ej: 021-442233 / 0981-123456"
                    value={formPhone}
                    onChange={(e) => setFormPhone(e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary text-xs font-mono"
                  />
                </div>
              </div>

              <div className="grid grid-cols-12 gap-2">
                <div className="col-span-8">
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Email de Facturación / Pedidos</label>
                  <input
                    type="email"
                    placeholder="Ej: pedidos@proveedor.com.py"
                    value={formEmail}
                    onChange={(e) => setFormEmail(e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary text-xs font-mono"
                  />
                </div>
                <div className="col-span-4">
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Días Crédito</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    placeholder="0"
                    value={formCreditDays}
                    onChange={(e) => setFormCreditDays(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 font-mono text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Dirección de Planta / Sucursal</label>
                  <input
                    type="text"
                    placeholder="Ej: Ruta Villeta - Alberdi Km 14"
                    value={formAddress}
                    onChange={(e) => setFormAddress(e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Ciudad</label>
                  <input
                    type="text"
                    placeholder="Ej: Villeta, Villa Hayes, Asunción"
                    value={formCity}
                    onChange={(e) => setFormCity(e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">Notas Comerciales / Condiciones</label>
                <input
                  type="text"
                  placeholder="Ej: Descuento 5% por pago a 15 días, flete incluido"
                  value={formNotes}
                  onChange={(e) => setFormNotes(e.target.value)}
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1.5 text-foreground text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-3 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => setShowSupplierModal(false)}
                  className="px-4 py-2 rounded-lg border border-card-border text-muted-foreground hover:text-foreground text-xs"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingSupplier}
                  className="px-5 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold flex items-center gap-2 shadow-md disabled:opacity-50"
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>{savingSupplier ? 'Guardando...' : editingSupplier ? 'Actualizar Proveedor' : 'Guardar Proveedor'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL 3: VER DETALLE DE COMPRA */}
      {/* ========================================================================= */}
      {selectedPurchase && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-2xl w-full overflow-hidden p-5 space-y-4">
            <div className="flex items-center justify-between border-b border-card-border pb-3">
              <div>
                <h3 className="text-sm font-bold text-foreground">Comprobante Interno: {selectedPurchase.purchaseNumber}</h3>
                <p className="text-[11px] text-muted-foreground font-mono">
                  Comprobante: {selectedPurchase.invoiceNumber}
                  {selectedPurchase.withoutInvoice ? ' (Boleta / Sin Factura)' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedPurchase(null)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs bg-[#0d121c] p-3 rounded-lg border border-card-border">
              <div>
                <p className="text-[10px] uppercase font-mono text-muted-foreground">Proveedor</p>
                <p className="font-bold text-foreground">{selectedPurchase.supplierName}</p>
                <p className="text-muted-foreground font-mono">RUC: {selectedPurchase.supplierRuc}</p>
              </div>
              <div>
                <p className="text-[10px] uppercase font-mono text-muted-foreground">Condición & Liquidación</p>
                <p className="font-bold text-foreground">{selectedPurchase.creditLabel || selectedPurchase.paymentCondition}</p>
                {selectedPurchase.paymentCondition === 'CONTADO' && (
                  <p className={`text-[10.5px] font-mono ${selectedPurchase.paidFromCashShift ? 'text-emerald-300' : 'text-slate-300'}`}>
                    {selectedPurchase.paidFromCashShift ? 'Descontado de Caja' : 'Pago propio / Fuera de Caja'}
                    {selectedPurchase.recordedBy ? ` (${selectedPurchase.recordedBy})` : ''}
                  </p>
                )}
                <p className="text-emerald-400 font-bold font-mono">
                  Total: {formatCurrencyPYG(Number(selectedPurchase.grandTotal))}
                </p>
                {selectedPurchase.isCredit && (
                  <div className="mt-1.5 pt-1.5 border-t border-card-border text-[10.5px] font-mono space-y-0.5">
                    {selectedPurchase.dueDate && (
                      <p className="text-muted-foreground">
                        Vencimiento:{' '}
                        <strong className="text-foreground">
                          {formatParaguayDate(selectedPurchase.dueDate)}
                        </strong>
                      </p>
                    )}
                    <p className="text-emerald-300">
                      Pagado:{' '}
                      <strong>{formatCurrencyPYG(Number(selectedPurchase.totalPaid || 0))}</strong>
                    </p>
                    <p className={Number(selectedPurchase.balanceDue || 0) > 0 ? 'text-amber-300' : 'text-emerald-400'}>
                      Saldo pendiente:{' '}
                      <strong>{formatCurrencyPYG(Number(selectedPurchase.balanceDue || 0))}</strong>
                      {' • '}
                      <span className="uppercase">
                        {selectedPurchase.paymentStatus === 'PAID'
                          ? 'PAGADO'
                          : selectedPurchase.paymentStatus === 'PARTIAL'
                          ? 'ABONO PARCIAL'
                          : 'PENDIENTE'}
                      </span>
                    </p>
                  </div>
                )}
              </div>
            </div>

            <div className="border border-card-border rounded-lg overflow-hidden max-h-56 overflow-y-auto">
              <table className="w-full text-left text-xs font-mono">
                <thead className="bg-[#0d121c] text-muted-foreground text-[10px] uppercase">
                  <tr>
                    <th className="py-2 px-3">Artículo</th>
                    <th className="py-2 px-3 text-center">Cantidad</th>
                    <th className="py-2 px-3 text-right">Costo Unit.</th>
                    <th className="py-2 px-3 text-right">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-card-border text-foreground">
                  {selectedPurchase.items?.map((it: any) => (
                    <tr key={it.id}>
                      <td className="py-2 px-3 font-sans">
                        <span className="font-semibold block">{it.product?.name || 'Material'}</span>
                        <span className="text-[10px] text-muted-foreground font-mono">{it.product?.sku}</span>
                      </td>
                      <td className="py-2 px-3 text-center font-bold">{Number(it.quantity)}</td>
                      <td className="py-2 px-3 text-right">{formatCurrencyPYG(Number(it.unitCost))}</td>
                      <td className="py-2 px-3 text-right font-bold">{formatCurrencyPYG(Number(it.subtotal))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {(selectedPurchase.cleanNotes || selectedPurchase.notes) && (
              <p className="text-xs text-muted-foreground bg-[#0d121c] p-2.5 rounded border border-card-border">
                <strong className="text-foreground">Notas de entrada:</strong>{' '}
                {selectedPurchase.cleanNotes || selectedPurchase.notes}
              </p>
            )}

            {/* Seguimiento de Pagos para Compras a Crédito */}
            {selectedPurchase.isCredit && selectedPurchase.status !== 'CANCELLED' && (
              <div className="bg-[#0d121c] border border-card-border rounded-lg p-3 space-y-2.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase font-mono font-bold text-amber-300">
                    Pagos Vinculados al Comprobante
                  </span>
                  <span className="text-[10px] font-mono text-muted-foreground">
                    {(selectedPurchase.payments || []).length} pago(s)
                  </span>
                </div>

                {(selectedPurchase.payments || []).length > 0 && (
                  <div className="space-y-1 max-h-28 overflow-y-auto">
                    {selectedPurchase.payments.map((pay: any) => (
                      <div
                        key={pay.id}
                        className="flex items-center justify-between text-[10.5px] font-mono bg-card/70 px-2 py-1 rounded border border-card-border"
                      >
                        <div>
                          <span className="text-foreground font-semibold">
                            {String(pay.paymentMethod || '').replace(/_/g, ' ')}
                          </span>
                          {pay.paymentReference && (
                            <span className="text-sky-400 ml-1.5">Ref: {pay.paymentReference}</span>
                          )}
                          <span className="block text-[9.5px] text-muted-foreground">
                            {formatParaguayDateTime(pay.paidAt)} &bull; {pay.userName}
                          </span>
                        </div>
                        <span className="font-bold text-emerald-400">
                          {formatCurrencyPYG(Number(pay.amount))}
                        </span>
                      </div>
                    ))}
                  </div>
                )}

                {Number(selectedPurchase.balanceDue || 0) > 0 && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (savingCreditPayment) return;
                      const amt = Math.round(Number(creditPayAmount || selectedPurchase.balanceDue || 0));
                      if (!Number.isFinite(amt) || amt <= 0) return;
                      setSavingCreditPayment(true);
                      try {
                        const res = await fetch(`/api/v1/inventory/purchases/${selectedPurchase.id}/payments`, {
                          method: 'POST',
                          headers: { 'Content-Type': 'application/json' },
                          body: JSON.stringify({
                            amount: amt,
                            paymentMethod: creditPayMethod,
                            paymentReference: creditPayRef.trim() || null,
                          }),
                        });
                        const json = await res.json();
                        if (res.ok && json.success) {
                          setCreditPayAmount('');
                          setCreditPayRef('');
                          const refreshRes = await fetch(`/api/v1/inventory/purchases?limit=500&search=${encodeURIComponent(searchQuery)}`);
                          const refreshJson = await refreshRes.json();
                          if (refreshJson.success && Array.isArray(refreshJson.data)) {
                            setPurchases(refreshJson.data);
                            const updated = refreshJson.data.find((x: any) => x.id === selectedPurchase.id);
                            if (updated) setSelectedPurchase(updated);
                          }
                          await customAlert({
                            title: 'Pago Registrado',
                            message: `Se registró el pago de ${formatCurrencyPYG(amt)} para ${selectedPurchase.purchaseNumber}.`,
                            variant: 'success',
                          });
                        } else {
                          await customAlert({
                            title: 'No se pudo registrar el pago',
                            message: json.error?.message || 'Error al registrar el pago de la compra.',
                            variant: 'danger',
                          });
                        }
                      } finally {
                        setSavingCreditPayment(false);
                      }
                    }}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 pt-2 border-t border-card-border"
                  >
                    <input
                      type="number"
                      min="1"
                      max={Number(selectedPurchase.balanceDue || 0)}
                      value={creditPayAmount}
                      onChange={(e) => setCreditPayAmount(e.target.value)}
                      placeholder={`Monto (saldo ${Number(selectedPurchase.balanceDue || 0)})`}
                      className="sm:col-span-4 bg-card border border-card-border rounded px-2 py-1 text-[11px] font-mono text-foreground"
                    />
                    <select
                      value={creditPayMethod}
                      onChange={(e) => setCreditPayMethod(e.target.value)}
                      className="sm:col-span-4 bg-card border border-card-border rounded px-2 py-1 text-[11px] font-mono text-foreground"
                    >
                      <option value="TRANSFERENCIA_BANCARIA">Transferencia</option>
                      <option value="EFECTIVO_FUERA">Efectivo fuera de caja</option>
                      <option value="EFECTIVO_CAJA">Efectivo desde caja</option>
                      <option value="CHEQUE">Cheque</option>
                    </select>
                    <input
                      type="text"
                      value={creditPayRef}
                      onChange={(e) => setCreditPayRef(e.target.value)}
                      placeholder="Ref. (opc.)"
                      className="sm:col-span-2 bg-card border border-card-border rounded px-2 py-1 text-[11px] font-mono text-foreground"
                    />
                    <button
                      type="submit"
                      disabled={savingCreditPayment}
                      className="sm:col-span-2 px-2 py-1 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold disabled:opacity-50"
                    >
                      {savingCreditPayment ? '...' : 'Pagar'}
                    </button>
                  </form>
                )}
              </div>
            )}

            <div className="flex justify-between items-center pt-2 border-t border-card-border">
              {isAdmin && selectedPurchase.status !== 'CANCELLED' ? (
                <button
                  type="button"
                  disabled={cancellingPurchaseId === selectedPurchase.id}
                  onClick={() => handleCancelPurchase(selectedPurchase)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-500/10 border border-red-500/30 hover:bg-red-500/20 text-xs text-red-400 font-semibold disabled:opacity-50"
                >
                  <Ban className="w-3.5 h-3.5" />
                  <span>{cancellingPurchaseId === selectedPurchase.id ? 'Anulando...' : 'Anular Compra'}</span>
                </button>
              ) : (
                <span />
              )}
              <button
                type="button"
                onClick={() => setSelectedPurchase(null)}
                className="px-4 py-1.5 rounded-lg bg-[#0d121c] border border-card-border text-xs text-muted-foreground hover:text-foreground"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Sub-modal rápido para crear Producto Nuevo sin salir de la Factura de Compra */}
      <CreateProductModal
        isOpen={showQuickProductModal}
        initialName={quickProductInitialName}
        onClose={() => setShowQuickProductModal(false)}
        onProductCreated={(createdProduct) => {
          if (createdProduct?.id) {
            addProductToPurchase(createdProduct);
          }
        }}
      />
    </div>
  );
}
