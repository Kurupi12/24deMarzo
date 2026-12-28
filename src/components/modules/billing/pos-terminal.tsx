'use client';

import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  Search,
  Plus,
  Minus,
  Trash2,
  Receipt,
  ReceiptText,
  ShieldCheck,
  CheckCircle2,
  Building2,
  Truck,
  MapPin,
  Users,
  ChevronDown,
  ChevronUp,
  X,
  PlusCircle,
  AlertTriangle,
  Layers,
  Printer,
  FileText,
  Clock,
  Calendar,
  Bell,
  Lock,
  Unlock,
  KeyRound,
  FileSpreadsheet,
  ExternalLink,
  Loader2,
  AlertCircle,
  UserPlus,
} from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { formatUnitShort, isCubicMeterUnit, parseDecimalInput } from '@/shared/utils/unit-of-measure';
import { calculateVatBreakdown } from '@/shared/utils/vat-calculator';
import { validateParaguayRuc } from '@/shared/utils/ruc-validator';
import { useCustomDialog } from '@/components/common/custom-dialog-provider';
import { useAuth } from '@/lib/auth/auth-context';
import { PriceAuthModal } from './price-auth-modal';
import { DateInputPY } from '@/components/common/date-input-py';
import {
  PaymentSplitEditor,
  PaymentSplitDraft,
  createDefaultPaymentSplits,
  validateAndNormalizeSplits,
} from './payment-split-editor';

interface PosTerminalProps {
  onSaleCompleted: (sale?: any) => void;
  onPreviewRequest?: (draftSale: any, onConfirm: () => Promise<void>) => void;
  initialQuotation?: any | null;
  onQuotationLoaded?: () => void;
  isCashShiftOpen?: boolean | null;
  onGoToShifts?: () => void;
}

export function PosTerminal({
  onSaleCompleted,
  onPreviewRequest,
  initialQuotation,
  onQuotationLoaded,
  isCashShiftOpen,
  onGoToShifts,
}: PosTerminalProps) {
  const { user } = useAuth();
  const isSuperAdmin = user?.role === 'SUPER_ADMIN' || user?.role === 'ADMIN';
  const [unlockedProductIds, setUnlockedProductIds] = useState<string[]>([]);
  const [authModalProduct, setAuthModalProduct] = useState<{ id: string; name: string; originalPrice: number } | null>(null);

  const { alert: customAlert } = useCustomDialog();
  const [productSearch, setProductSearch] = useState('');
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [showProductDropdown, setShowProductDropdown] = useState(false);
  const [isSearchingProducts, setIsSearchingProducts] = useState(false);
  const [productSearchError, setProductSearchError] = useState<string | null>(null);
  const [highlightedIdx, setHighlightedIdx] = useState<number>(0);
  const productDropdownRef = useRef<HTMLDivElement>(null);
  const productAbortRef = useRef<AbortController | null>(null);
  const isSubmittingOrderRef = useRef(false);
  const [sourceQuotationId, setSourceQuotationId] = useState<string | null>(null);
  const [cart, setCart] = useState<any[]>([]);
  const [qtyDrafts, setQtyDrafts] = useState<Record<string, string>>({});
  
  // Cliente & Facturación (comienza limpio; si se deja vacío usa Consumidor Final o genera código interno OC-)
  const [docType, setDocType] = useState<'TICKET' | 'INVOICE' | 'QUOTATION'>('TICKET');
  const [customerName, setCustomerName] = useState('');
  const [customerRuc, setCustomerRuc] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [googleMapsUrl, setGoogleMapsUrl] = useState('');
  const [lookingUpDnit, setLookingUpDnit] = useState(false);
  const [savingCustomer, setSavingCustomer] = useState(false);
  const [dnitFeedback, setDnitFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [paymentCondition, setPaymentCondition] = useState('CONTADO');
  const [paymentMethod, setPaymentMethod] = useState('EFECTIVO');
  const [paymentReference, setPaymentReference] = useState('');
  const [paymentSplits, setPaymentSplits] = useState<PaymentSplitDraft[]>(createDefaultPaymentSplits);

  // Directorio y Autocompletado SIFEN de Clientes
  const [customersList, setCustomersList] = useState<any[]>([]);
  const [customerSearch, setCustomerSearch] = useState('');
  const [showCustomerDropdown, setShowCustomerDropdown] = useState(false);
  const customerDropdownRef = useRef<HTMLDivElement>(null);

  // Multi-obra por Cliente
  const [customerProjects, setCustomerProjects] = useState<any[]>([]);
  const [selectedProjectId, setSelectedProjectId] = useState<string>('');
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [newProjectAddress, setNewProjectAddress] = useState('');
  const [newProjectMapsUrl, setNewProjectMapsUrl] = useState('');
  const [newProjectContact, setNewProjectContact] = useState('');
  const [newProjectPhone, setNewProjectPhone] = useState('');
  const [savingProject, setSavingProject] = useState(false);

  // Flota y Logística de Despacho (1er Envío / Camión Principal)
  const [showDeliverySection, setShowDeliverySection] = useState(true);
  const [employees, setEmployees] = useState<any[]>([]);
  const [vehicles, setVehicles] = useState<any[]>([]);
  
  const [driverId, setDriverId] = useState<string>('');
  const [selectedHelperIds, setSelectedHelperIds] = useState<string[]>([]);
  const [vehiclePlate, setVehiclePlate] = useState<string>('');
  const [deliveryStatus, setDeliveryStatus] = useState<string>('DELIVERED');
  const [deliveryNotes, setDeliveryNotes] = useState<string>('');

  // 2do Camión y 2do Chofer (para pedidos divididos o de gran volumen)
  const [enableSecondaryDelivery, setEnableSecondaryDelivery] = useState(false);
  const [secondaryDriverId, setSecondaryDriverId] = useState<string>('');
  const [secondaryVehiclePlate, setSecondaryVehiclePlate] = useState<string>('');
  const [secondaryHelperIds, setSecondaryHelperIds] = useState<string[]>([]);

  // Programación de Entrega a Futuro y Señas
  const [isScheduled, setIsScheduled] = useState(false);
  const [scheduledDeliveryDate, setScheduledDeliveryDate] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 2); // 2 días después (ej: de sábado a lunes)
    return d.toISOString().slice(0, 10);
  });
  const [deliveryTimeSlot, setDeliveryTimeSlot] = useState('MAÑANA (07:30 - 12:00)');
  const [downPayment, setDownPayment] = useState<string>('');

  const [loading, setLoading] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const [lastAddedId, setLastAddedId] = useState<string | null>(null);

  // Auto-enfocar y seleccionar la cantidad al agregar un producto
  useEffect(() => {
    if (lastAddedId) {
      const el = document.getElementById(`qty-input-${lastAddedId}`) as HTMLInputElement;
      if (el) {
        el.focus();
        el.select();
      }
      setLastAddedId(null);
    }
  }, [lastAddedId]);

  // Cargar Empleados (Choferes y Ayudantes)
  useEffect(() => {
    fetch('/api/v1/hr/employees')
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data) {
          setEmployees(json.data);
        }
      })
      .catch(() => {});
  }, []);

  // Cargar Flota de Vehículos Oficiales
  useEffect(() => {
    fetch('/api/v1/logistics/vehicles')
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data && json.data.length > 0) {
          setVehicles(json.data);
          if (!vehiclePlate) {
            setVehiclePlate(json.data[0].plateNumber);
          }
        }
      })
      .catch(() => {});
  }, []);

  // Cargar lista de clientes para autocompletado SIFEN / Ocasionales
  const fetchCustomersList = useCallback((q?: string) => {
    const query = (q !== undefined ? q : customerSearch).trim();
    fetch(`/api/v1/billing/customers?query=${encodeURIComponent(query)}`)
      .then((res) => res.json())
      .then((json) => {
        if (json.success && json.data) {
          setCustomersList(json.data);
        }
      })
      .catch(() => {});
  }, [customerSearch]);

  useEffect(() => {
    fetchCustomersList();
  }, [fetchCustomersList]);

  // Cargar presupuesto convertido al carrito del POS
  useEffect(() => {
    if (initialQuotation) {
      setSourceQuotationId(initialQuotation.id || null);
      setDocType('TICKET');
      setCustomerName(initialQuotation.customerName || 'Sin Nombre (Consumidor Final)');
      setCustomerRuc(initialQuotation.customerRuc || '44444401-7');
      setCustomerAddress(initialQuotation.customerAddress || '');
      setGoogleMapsUrl(initialQuotation.googleMapsUrl || initialQuotation.project?.googleMapsUrl || '');
      if (initialQuotation.projectId) {
        setSelectedProjectId(initialQuotation.projectId);
      }
      if (Array.isArray(initialQuotation.items)) {
        setCart(
          initialQuotation.items.map((it: any) => ({
            productId: it.productId,
            name: it.product?.name || 'Material',
            sku: it.product?.sku || 'ART',
            unitPrice: Number(it.unitPrice),
            originalPrice: Number(it.product?.salePrice || it.unitPrice),
            costPrice: Number(it.product?.costPrice || 0),
            vatRate: it.vatRate || 'IVA_10',
            quantity: Number(it.quantity),
          }))
        );
      }
      if (onQuotationLoaded) onQuotationLoaded();
    }
  }, [initialQuotation, onQuotationLoaded]);

  // Cerrar menú flotante de clientes y productos al hacer clic fuera
  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (customerDropdownRef.current && !customerDropdownRef.current.contains(e.target as Node)) {
        setShowCustomerDropdown(false);
      }
      if (productDropdownRef.current && !productDropdownRef.current.contains(e.target as Node)) {
        setShowProductDropdown(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const handleSelectCustomer = (customer: { name: string; ruc: string; address?: string; googleMapsUrl?: string }) => {
    setCustomerName(customer.name);
    setCustomerRuc(customer.ruc);
    if (customer.address !== undefined) {
      setCustomerAddress(customer.address || '');
    }
    if (customer.googleMapsUrl !== undefined) {
      setGoogleMapsUrl(customer.googleMapsUrl || '');
    }
    setDnitFeedback(null);
    setShowCustomerDropdown(false);
    setCustomerSearch('');
  };

  const saveCustomerSnapshot = useCallback(
    async (opts?: {
      ruc?: string;
      name?: string;
      address?: string;
      googleMapsUrl?: string;
      showFeedback?: boolean;
      allowWithoutRuc?: boolean;
    }) => {
      const cleanName = (opts?.name ?? customerName).trim();
      const cleanRuc = (opts?.ruc ?? customerRuc).trim();
      const normalizedName = cleanName.toLowerCase();
      const isGenericName =
        !cleanName ||
        normalizedName === 'sin nombre (consumidor final)' ||
        normalizedName === 'consumidor final' ||
        normalizedName === 'cliente ocasional / mostrador';

      if (isGenericName) return null;
      if (cleanRuc === '44444401-7' || cleanRuc === 'OC-PENDIENTE') return null;
      if (!cleanRuc && !opts?.allowWithoutRuc) return null;

      if (opts?.showFeedback) setSavingCustomer(true);
      try {
        const res = await fetch('/api/v1/billing/customers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            ruc: cleanRuc,
            name: cleanName,
            address: (opts?.address ?? customerAddress).trim() || undefined,
            googleMapsUrl: (opts?.googleMapsUrl ?? googleMapsUrl).trim() || undefined,
          }),
        });
        const json = await res.json();
        if (json.success && json.data) {
          fetchCustomersList('');
          if (!opts?.ruc && json.data.ruc && !customerRuc.trim()) {
            setCustomerRuc(json.data.ruc);
          }
          if (opts?.showFeedback) {
            setDnitFeedback({
              ok: true,
              msg: `Cliente "${json.data.name}" (${json.data.ruc}) guardado en su agenda.`,
            });
          }
          return json.data;
        }
        if (opts?.showFeedback) {
          setDnitFeedback({
            ok: false,
            msg: json.error?.message || 'No se pudo guardar el cliente en la agenda.',
          });
        }
      } catch {
        if (opts?.showFeedback) {
          setDnitFeedback({
            ok: false,
            msg: 'Error de conexión al guardar el cliente en la agenda.',
          });
        }
      } finally {
        if (opts?.showFeedback) setSavingCustomer(false);
      }
      return null;
    },
    [customerName, customerRuc, customerAddress, googleMapsUrl, fetchCustomersList]
  );

  // Consultar RUC o C.I. en DNIT y Agenda Local
  const handleLookupDnit = async () => {
    const doc = customerRuc.trim();
    if (!doc || doc.length < 4) {
      customAlert({
        title: 'Documento Incompleto',
        message: 'Ingrese al menos 4 dígitos de C.I. o RUC antes de consultar en la DNIT.',
        variant: 'warning',
      });
      return;
    }

    setLookingUpDnit(true);
    setDnitFeedback(null);
    try {
      const res = await fetch(`/api/v1/billing/customers/lookup?doc=${encodeURIComponent(doc)}`);
      const json = await res.json();
      if (json.success && json.data) {
        const d = json.data;
        if (d.found) {
          setCustomerRuc(d.ruc);
          setCustomerName(d.name);
          if (d.address) setCustomerAddress(d.address);
          if (d.googleMapsUrl) setGoogleMapsUrl(d.googleMapsUrl);
          if (d.source === 'DNIT' && d.ruc && d.ruc !== '44444401-7') {
            await saveCustomerSnapshot({
              ruc: d.ruc,
              name: d.name,
              address: d.address || customerAddress,
              googleMapsUrl: d.googleMapsUrl || googleMapsUrl,
            });
            setDnitFeedback({
              ok: true,
              msg: `${d.message} Además quedó guardado en su agenda local.`,
            });
          } else {
            setDnitFeedback({ ok: true, msg: d.message });
          }
        } else {
          setDnitFeedback({ ok: false, msg: d.message });
        }
      } else {
        setDnitFeedback({ ok: false, msg: json.error?.message || 'No se pudo consultar el documento.' });
      }
    } catch {
      setDnitFeedback({ ok: false, msg: 'Error de conexión al consultar la DNIT. Puede ingresar el nombre manualmente.' });
    } finally {
      setLookingUpDnit(false);
    }
  };

  // Cargar Obras del Cliente al cambiar RUC
  useEffect(() => {
    if (customerRuc && customerRuc.trim().length >= 4) {
      fetch(`/api/v1/billing/projects?customerRuc=${encodeURIComponent(customerRuc.trim())}`)
        .then((res) => res.json())
        .then((json) => {
          if (json.success) {
            setCustomerProjects(json.data || []);
          }
        })
        .catch(() => {});
    } else {
      setCustomerProjects([]);
      setSelectedProjectId('');
    }
  }, [customerRuc]);

  // Búsqueda robusta de productos con debounce + AbortController (sin trancas ni duplicación de requests)
  const executeProductSearch = useCallback(async (rawTerm: string) => {
    const term = rawTerm.trim();
    if (term.length < 2) {
      setSearchResults([]);
      setShowProductDropdown(false);
      setIsSearchingProducts(false);
      setProductSearchError(null);
      return;
    }

    if (productAbortRef.current) {
      productAbortRef.current.abort();
    }
    const controller = new AbortController();
    productAbortRef.current = controller;

    setIsSearchingProducts(true);
    setProductSearchError(null);
    setShowProductDropdown(true);

    try {
      const res = await fetch(
        `/api/v1/inventory/products?search=${encodeURIComponent(term)}&limit=100`,
        { signal: controller.signal }
      );
      const json = await res.json();
      if (json.success) {
        setSearchResults(json.data || []);
        setHighlightedIdx(0);
      } else {
        setSearchResults([]);
        setProductSearchError('No se pudo completar la búsqueda.');
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        setProductSearchError('Error de red al buscar productos. Intenta nuevamente.');
      }
    } finally {
      if (productAbortRef.current === controller) {
        setIsSearchingProducts(false);
      }
    }
  }, []);

  useEffect(() => {
    const term = productSearch.trim();
    if (term.length < 2) {
      if (productAbortRef.current) productAbortRef.current.abort();
      setSearchResults([]);
      setShowProductDropdown(false);
      setIsSearchingProducts(false);
      return;
    }

    const timer = setTimeout(() => {
      executeProductSearch(term);
    }, 180);

    return () => {
      clearTimeout(timer);
    };
  }, [productSearch, executeProductSearch]);

  const addToCart = (product: any) => {
    const physical = Number(product.stockItems?.[0]?.currentStock ?? 0);
    const reserved = Number(product.stockItems?.[0]?.reservedStock ?? 0);
    const available = Math.max(0, physical - reserved);

    const existing = cart.find((i) => i.productId === product.id);
    if (existing) {
      const nextQty = Math.round((existing.quantity + 1) * 1000) / 1000;
      setCart(
        cart.map((i) =>
          i.productId === product.id
            ? {
                ...i,
                quantity: nextQty,
                unitOfMeasure: product.unitOfMeasure || i.unitOfMeasure || 'UNIDAD',
                currentStock: physical,
                reservedStock: reserved,
                availableStock: available,
              }
            : i
        )
      );
      setQtyDrafts((prev) => ({ ...prev, [product.id]: String(nextQty) }));
    } else {
      setCart([
        ...cart,
        {
          productId: product.id,
          name: product.name,
          sku: product.sku,
          unitOfMeasure: product.unitOfMeasure || 'UNIDAD',
          unitPrice: Number(product.salePrice),
          originalPrice: Number(product.salePrice),
          costPrice: Number(product.costPrice) || 0,
          vatRate: product.vatRate,
          currentStock: physical,
          reservedStock: reserved,
          availableStock: available,
          quantity: 1,
        },
      ]);
      setQtyDrafts((prev) => ({ ...prev, [product.id]: '1' }));
    }
    setProductSearch('');
    setSearchResults([]);
    setShowProductDropdown(false);
    setHighlightedIdx(0);
    setLastAddedId(product.id);
  };

  const removeFromCart = (productId: string) => {
    setCart(cart.filter((i) => i.productId !== productId));
  };

  const updateQuantity = (productId: string, qty: number) => {
    if (qty <= 0) return removeFromCart(productId);
    const item = cart.find((i) => i.productId === productId);
    const isM3 = isCubicMeterUnit(item?.unitOfMeasure);
    const normalizedQty = isM3 ? Math.round(qty * 1000) / 1000 : Math.max(1, Math.trunc(qty));
    setCart(cart.map((i) => (i.productId === productId ? { ...i, quantity: normalizedQty } : i)));
    setQtyDrafts((prev) => ({ ...prev, [productId]: String(normalizedQty) }));
  };

  // Modificar precio de venta unitario negociado para un cliente
  const updateUnitPrice = (productId: string, newPrice: number) => {
    if (newPrice < 0) return;
    setCart(cart.map((i) => (i.productId === productId ? { ...i, unitPrice: newPrice } : i)));
  };

  const toggleHelper = (id: string, isSecondary = false) => {
    if (isSecondary) {
      if (secondaryHelperIds.includes(id)) {
        setSecondaryHelperIds(secondaryHelperIds.filter((h) => h !== id));
      } else {
        setSecondaryHelperIds([...secondaryHelperIds, id]);
      }
    } else {
      if (selectedHelperIds.includes(id)) {
        setSelectedHelperIds(selectedHelperIds.filter((h) => h !== id));
      } else {
        setSelectedHelperIds([...selectedHelperIds, id]);
      }
    }
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjectName.trim()) {
      customAlert({
        title: 'Nombre Requerido',
        message: 'Ingrese al menos el nombre de la obra para guardarla.',
        variant: 'warning',
      });
      return;
    }
    setSavingProject(true);
    try {
      const res = await fetch('/api/v1/billing/projects', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerRuc: customerRuc.trim(),
          customerName: customerName.trim(),
          name: newProjectName.trim(),
          address: newProjectAddress.trim() || undefined,
          googleMapsUrl: newProjectMapsUrl.trim() || null,
          contactName: newProjectContact.trim(),
          contactPhone: newProjectPhone.trim(),
        }),
      });
      const data = await res.json();
      if (data.success && data.data) {
        setCustomerProjects([data.data, ...customerProjects]);
        setSelectedProjectId(data.data.id);
        if (!customerRuc.trim() && data.data.customerRuc?.startsWith('OC-')) {
          setCustomerRuc(data.data.customerRuc);
        }
        setShowNewProjectModal(false);
        setNewProjectName('');
        setNewProjectAddress('');
        setNewProjectMapsUrl('');
        setNewProjectContact('');
        setNewProjectPhone('');
      } else {
        customAlert({
          title: 'Error al Guardar Obra',
          message: data.error?.message || 'No se pudo guardar la obra en el sistema.',
          variant: 'danger',
        });
      }
    } finally {
      setSavingProject(false);
    }
  };

  // Desglose impositivo en tiempo real (considerando el precio negociado)
  const breakdown = calculateVatBreakdown(
    cart.map((i) => ({ total: i.quantity * i.unitPrice, vatRate: i.vatRate }))
  );

  const rucValidation = validateParaguayRuc(customerRuc);

  // Limpia por completo TODO el formulario (incluidos datos del cliente) tras procesar/facturar
  const resetPosForm = useCallback(() => {
    setCart([]);
    setUnlockedProductIds([]);
    setProductSearch('');
    setSearchResults([]);
    setShowProductDropdown(false);

    // Limpiar todos los datos del cliente para la siguiente operación
    setCustomerName('');
    setCustomerRuc('');
    setCustomerAddress('');
    setGoogleMapsUrl('');
    setDnitFeedback(null);
    setCustomerSearch('');
    setShowCustomerDropdown(false);
    setSelectedProjectId('');
    setCustomerProjects([]);

    // Restablecer pago y logística
    setDocType('TICKET');
    setPaymentCondition('CONTADO');
    setPaymentMethod('EFECTIVO');
    setPaymentReference('');
    setPaymentSplits(createDefaultPaymentSplits());
    setDriverId('');
    setSelectedHelperIds([]);
    setVehiclePlate(vehicles[0]?.plateNumber || '');
    setDeliveryStatus('DELIVERED');
    setDeliveryNotes('');
    setIsScheduled(false);
    setDownPayment('');
    setEnableSecondaryDelivery(false);
    setSecondaryDriverId('');
    setSecondaryVehiclePlate('');
    setSecondaryHelperIds([]);
    setSourceQuotationId(null);
  }, [vehicles]);

  const validateBeforeOrder = (): boolean => {
    if (cart.length === 0) {
      customAlert({
        title: 'Carrito Vacío',
        message: 'Debe agregar al menos un producto al carrito para continuar.',
        variant: 'warning',
      });
      return false;
    }

    const isQuotation = docType === 'QUOTATION';

    if (!isQuotation && isCashShiftOpen === false) {
      customAlert({
        title: 'Caja del Día Cerrada',
        message: 'La caja está cerrada. Solo podés emitir Presupuestos (no modifican stock). Abrí la caja en "Control de Cajas" para vender, facturar o cobrar.',
        variant: 'warning',
      });
      return false;
    }

    if (!isQuotation && paymentCondition !== 'A_CUENTA' && paymentMethod === 'CHEQUE' && !paymentReference.trim()) {
      customAlert({
        title: 'N° de Cheque Requerido',
        message: 'Cuando el pago es con cheque, cargue el número o banco emisor para tener un registro.',
        variant: 'warning',
      });
      return false;
    }

    if (!isQuotation && paymentCondition !== 'A_CUENTA' && paymentMethod === 'MIXTO') {
      const check = validateAndNormalizeSplits(paymentSplits, breakdown.grandTotal);
      if (!check.ok) {
        customAlert({
          title: check.title,
          message: check.message,
          variant: 'warning',
        });
        return false;
      }
    }

    if (
      docType === 'INVOICE' &&
      !rucValidation.isValid &&
      customerRuc.trim() !== '' &&
      customerRuc.trim() !== '44444401-7'
    ) {
      customAlert({
        title: 'RUC Inválido para Factura SIFEN',
        message: customerRuc.trim().startsWith('OC-')
          ? 'Este cliente tiene un código interno ocasional (OC-). Para emitir Factura Electrónica SIFEN debe ingresar su RUC o C.I. con Dígito Verificador, o emitir un "Ticket / Acuse de Recibo".'
          : 'Para emitir Factura Electrónica SIFEN, debe ingresar un RUC válido con su Dígito Verificador (ej: 80012345-6). Si el cliente no tiene RUC, seleccione "Ticket / Venta" o "Presupuesto".',
        variant: 'warning',
      });
      return false;
    }

    return true;
  };

  const executeSaveOrder = async () => {
    if (isSubmittingOrderRef.current) return;
    if (!validateBeforeOrder()) return;
    isSubmittingOrderRef.current = true;

    const isQuotation = docType === 'QUOTATION';
    const rawRuc = customerRuc.trim();
    const rawName = customerName.trim();

    // Si es Factura SIFEN innominada sin datos, usar 44444401-7
    // Si es Ticket/Acuse o Presupuesto con nombre pero sin RUC, enviar '' para que backend asigne código interno OC-XXXXX
    const finalCustomerRuc = rawRuc || (docType === 'INVOICE' || !rawName ? '44444401-7' : '');
    const finalCustomerName = rawName || 'Sin Nombre (Consumidor Final)';

    const grandTotal = breakdown.grandTotal;
    const downPaymentNum = !isQuotation && isScheduled
      ? Math.min(grandTotal, Math.max(0, parseFloat(downPayment) || 0))
      : 0;
    const balanceDueNum = !isQuotation && isScheduled ? Math.max(0, grandTotal - downPaymentNum) : 0;

    const splitResult =
      !isQuotation && paymentCondition !== 'A_CUENTA' && paymentMethod === 'MIXTO'
        ? validateAndNormalizeSplits(paymentSplits, grandTotal)
        : null;

    setLoading(true);
    try {
      const res = await fetch('/api/v1/billing/sales', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerName: finalCustomerName,
          customerRuc: finalCustomerRuc,
          customerAddress: customerAddress.trim() || undefined,
          googleMapsUrl: googleMapsUrl.trim() || undefined,
          isQuotation,
          paymentCondition,
          paymentMethod,
          paymentReference:
            splitResult && splitResult.ok
              ? splitResult.derivedReference
              : paymentReference.trim() || null,
          paymentBreakdown: splitResult && splitResult.ok ? splitResult.items : undefined,
          projectId: selectedProjectId || null,
          driverId: driverId || null,
          helperIds: selectedHelperIds,
          vehiclePlate: vehiclePlate || null,
          deliveryStatus: isQuotation ? 'QUOTATION' : isScheduled ? 'PENDING_DELIVERY' : deliveryStatus,
          deliveryNotes: deliveryNotes || null,
          isScheduled: !isQuotation && isScheduled,
          scheduledDeliveryDate: !isQuotation && isScheduled ? scheduledDeliveryDate : null,
          deliveryTimeSlot: !isQuotation && isScheduled ? deliveryTimeSlot : null,
          downPayment: downPaymentNum,
          balanceDue: balanceDueNum,
          secondaryDriverId: enableSecondaryDelivery ? (secondaryDriverId || null) : null,
          secondaryVehiclePlate: enableSecondaryDelivery ? (secondaryVehiclePlate || null) : null,
          secondaryHelperIds: enableSecondaryDelivery ? secondaryHelperIds : [],
          items: cart.map((i) => ({
            productId: i.productId,
            quantity: i.quantity,
            unitPrice: i.unitPrice,
            vatRate: i.vatRate,
          })),
          issueInvoiceImmediately: !isQuotation && !isScheduled && paymentCondition !== 'A_CUENTA' && docType === 'INVOICE',
        }),
      });
      const data = await res.json();
      if (data.success) {
        // Si esta venta provino de un Presupuesto guardado, eliminarlo de Presupuestos pendientes
        const convertedFromId = !isQuotation ? sourceQuotationId : null;
        if (convertedFromId) {
          try {
            await fetch(`/api/v1/billing/sales/${convertedFromId}`, { method: 'DELETE' });
          } catch {
            // No bloquear la venta ya procesada si falla la limpieza del borrador
          }
        }
        // Limpiar TODO el formulario (incluidos datos del cliente) al procesar la orden
        resetPosForm();
        fetchCustomersList('');
        onSaleCompleted(data.data);
      } else {
        customAlert({
          title: 'Error de Facturación',
          message: data.error?.message || 'No se pudo emitir el comprobante en el sistema.',
          variant: 'danger',
        });
      }
    } finally {
      isSubmittingOrderRef.current = false;
      setLoading(false);
    }
  };

  const handlePreviewOrder = () => {
    if (!validateBeforeOrder() || !onPreviewRequest) return;

    const isQuotation = docType === 'QUOTATION';
    const rawRuc = customerRuc.trim();
    const rawName = customerName.trim();

    if (rawRuc && rawRuc !== '44444401-7' && rawName) {
      void saveCustomerSnapshot({
        ruc: rawRuc,
        name: rawName,
        address: customerAddress.trim(),
        googleMapsUrl: googleMapsUrl.trim(),
      });
    }

    const selectedProj = customerProjects.find((p) => p.id === selectedProjectId) || null;
    const selectedDrv = employees.find((e) => e.id === driverId) || null;
    const grandTotal = breakdown.grandTotal;
    const downPaymentNum = !isQuotation && isScheduled
      ? Math.min(grandTotal, Math.max(0, parseFloat(downPayment) || 0))
      : 0;

    const draftSale = {
      id: 'preview-draft',
      saleNumber: isQuotation ? 'PRES-BORRADOR' : 'VISTA-PREVIA',
      createdAt: new Date().toISOString(),
      status: isQuotation ? 'QUOTATION' : 'PENDING',
      isScheduled: !isQuotation && isScheduled,
      scheduledDeliveryDate: !isQuotation && isScheduled ? scheduledDeliveryDate : null,
      deliveryTimeSlot: !isQuotation && isScheduled ? deliveryTimeSlot : null,
      downPayment: downPaymentNum,
      balanceDue: !isQuotation && isScheduled ? Math.max(0, grandTotal - downPaymentNum) : 0,
      customerName: rawName || 'Sin Nombre (Consumidor Final)',
      customerRuc: rawRuc || (!rawName ? '44444401-7' : 'OC-PENDIENTE'),
      customerAddress: customerAddress.trim() || null,
      googleMapsUrl: googleMapsUrl.trim() || null,
      paymentCondition,
      paymentMethod,
      paymentReference:
        !isQuotation && paymentCondition !== 'A_CUENTA' && paymentMethod === 'MIXTO'
          ? (() => {
              const r = validateAndNormalizeSplits(paymentSplits, grandTotal);
              return r.ok ? r.derivedReference : null;
            })()
          : paymentReference.trim() || null,
      paymentBreakdown:
        !isQuotation && paymentCondition !== 'A_CUENTA' && paymentMethod === 'MIXTO'
          ? (() => {
              const r = validateAndNormalizeSplits(paymentSplits, grandTotal);
              return r.ok ? r.items : null;
            })()
          : null,
      project: selectedProj,
      driver: selectedDrv,
      vehiclePlate: vehiclePlate || null,
      grandTotal: breakdown.grandTotal,
      totalExempt: breakdown.exempt,
      totalVat5: breakdown.taxable5,
      totalVat10: breakdown.taxable10,
      vat5Amount: breakdown.vat5Amount,
      vat10Amount: breakdown.vat10Amount,
      invoice: null,
      items: cart.map((i, idx) => ({
        id: `preview-item-${idx}`,
        productId: i.productId,
        quantity: i.quantity,
        unitPrice: i.unitPrice,
        vatRate: i.vatRate,
        subtotal: i.quantity * i.unitPrice,
        product: {
          sku: i.sku,
          name: i.name,
          unitOfMeasure: 'UN',
        },
      })),
    };

    onPreviewRequest(draftSale, executeSaveOrder);
  };

  const handleCheckout = async (e: React.FormEvent) => {
    e.preventDefault();
    await executeSaveOrder();
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
      {/* Columna Izquierda: Buscador y Carrito */}
      <div className="lg:col-span-7 space-y-4">
        {/* Buscador de artículos */}
        <div className="relative" ref={productDropdownRef}>
          <Search className="w-4 h-4 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            ref={searchInputRef}
            type="text"
            value={productSearch}
            onChange={(e) => setProductSearch(e.target.value)}
            onFocus={() => {
              if (productSearch.trim().length >= 2) {
                setShowProductDropdown(true);
                executeProductSearch(productSearch);
              }
            }}
            onKeyDown={(e) => {
              if (!showProductDropdown || searchResults.length === 0) {
                if (e.key === 'Enter' && productSearch.trim().length >= 2) {
                  e.preventDefault();
                  executeProductSearch(productSearch);
                }
                return;
              }
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setHighlightedIdx((prev) => Math.min(prev + 1, searchResults.length - 1));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setHighlightedIdx((prev) => Math.max(prev - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const picked = searchResults[highlightedIdx] || searchResults[0];
                if (picked) addToCart(picked);
              } else if (e.key === 'Escape') {
                setShowProductDropdown(false);
              }
            }}
            placeholder="Buscar por SKU o descripción (ej: Cemento, Varilla, Cal, Ladrillo, Arena)..."
            className="w-full bg-[#0d121c] border border-card-border rounded-lg pl-9 pr-9 py-2.5 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary font-mono"
          />
          {productSearch && (
            <button
              type="button"
              onClick={() => {
                setProductSearch('');
                setSearchResults([]);
                setShowProductDropdown(false);
                setProductSearchError(null);
                searchInputRef.current?.focus();
              }}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
              title="Limpiar búsqueda"
            >
              <X className="w-4 h-4" />
            </button>
          )}
          {showProductDropdown && productSearch.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-full mt-1 bg-card border border-card-border rounded-lg shadow-2xl z-30 max-h-80 overflow-y-auto divide-y divide-card-border">
              <div className="sticky top-0 bg-[#0d121c] px-3 py-2 border-b border-card-border flex items-center justify-between text-xs font-mono text-muted-foreground z-10">
                <span>
                  {isSearchingProducts
                    ? 'Buscando en el catálogo...'
                    : productSearchError
                    ? productSearchError
                    : `Resultados encontrados (${searchResults.length})`}
                </span>
                <span className="text-[11px] text-primary">Clic o Enter para agregar</span>
              </div>
              {isSearchingProducts && searchResults.length === 0 ? (
                <div className="p-4 text-center text-xs text-muted-foreground font-mono flex items-center justify-center gap-2">
                  <Loader2 className="w-4 h-4 animate-spin text-primary" />
                  <span>Cargando coincidencias...</span>
                </div>
              ) : searchResults.length === 0 ? (
                <div className="p-4 text-center text-xs text-muted-foreground">
                  No se encontraron productos para &ldquo;{productSearch}&rdquo;.
                </div>
              ) : (
                searchResults.map((p, idx) => {
                  const physical = Number(p.stockItems?.[0]?.currentStock ?? 0);
                  const reserved = Number(p.stockItems?.[0]?.reservedStock ?? 0);
                  const available = Math.max(0, physical - reserved);
                  return (
                    <div
                      key={p.id}
                      onClick={() => addToCart(p)}
                      className={`p-3 cursor-pointer flex items-center justify-between text-sm transition-colors ${
                        idx === highlightedIdx ? 'bg-primary/15' : 'hover:bg-muted/40'
                      }`}
                    >
                      <div className="flex-1 pr-3">
                        <div>
                          <span className="font-mono font-bold text-primary mr-2 px-1.5 py-0.5 bg-primary/10 rounded text-xs">{p.sku}</span>
                          <span className="text-foreground font-medium">{p.name}</span>
                        </div>
                        <div className="mt-1 flex items-center gap-3 text-[10px] font-mono text-muted-foreground">
                          <span>Físico: <strong className="text-foreground">{physical}</strong></span>
                          <span>Res.: <strong className={reserved > 0 ? 'text-amber-400' : 'text-muted-foreground'}>{reserved}</strong></span>
                          <span>
                            Disp.:{' '}
                            <strong className={available <= 0 ? 'text-danger' : 'text-emerald-400'}>
                              {available} {formatUnitShort(p.unitOfMeasure)}
                            </strong>
                          </span>
                        </div>
                      </div>
                      <span className="font-mono text-emerald-400 font-bold whitespace-nowrap">{formatCurrencyPYG(Number(p.salePrice))}</span>
                    </div>
                  );
                })
              )}
            </div>
          )}
        </div>

        {/* Lista del carrito con Precio Editable */}
        <div className="bg-card border border-card-border rounded-lg p-4 min-h-[380px] flex flex-col justify-between">
          <div className="space-y-2">
            <div className="flex items-center justify-between pb-2 border-b border-card-border text-[11px] font-mono text-muted-foreground uppercase">
              <span>Material / Producto (Precio Unit. Editable)</span>
              <span>Subtotal</span>
            </div>
            {cart.length === 0 ? (
              <div className="text-center py-16">
                <ReceiptText className="w-10 h-10 text-muted-foreground/30 mx-auto mb-2" />
                <p className="text-xs text-muted-foreground">Carrito vacío. Busque y agregue materiales arriba.</p>
              </div>
            ) : (
              <div className="space-y-2 max-h-80 overflow-y-auto pr-1">
                {cart.map((item) => {
                  const isBelowCost = item.costPrice > 0 && item.unitPrice < item.costPrice;
                  const isModified = item.unitPrice !== item.originalPrice;
                  const hasStockInfo = typeof item.availableStock === 'number';
                  const exceedsAvailable = hasStockInfo && item.quantity > item.availableStock;

                  return (
                    <div key={item.productId} className={`p-2.5 rounded bg-[#0d121c] border text-xs space-y-1.5 ${exceedsAvailable ? 'border-danger/60' : 'border-card-border'}`}>
                      <div className="flex items-center justify-between">
                        <div className="flex-1 pr-2 truncate">
                          <p className="font-medium text-foreground truncate">{item.name}</p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                            <span className="text-[10px] text-muted-foreground font-mono">SKU: {item.sku}</span>
                            {hasStockInfo && (
                              <span className="text-[10px] font-mono text-muted-foreground">
                                Fís: <strong className="text-foreground">{item.currentStock}</strong>
                                {' | '}Res: <strong className={item.reservedStock > 0 ? 'text-amber-400' : 'text-muted-foreground'}>{item.reservedStock}</strong>
                                {' | '}Disp: <strong className={item.availableStock <= 0 ? 'text-danger' : 'text-emerald-400'}>{item.availableStock}</strong>
                              </span>
                            )}
                          </div>
                          {exceedsAvailable && (
                            <div className="inline-flex items-center gap-1 text-[9px] font-mono text-danger bg-danger/10 px-1.5 py-0.5 rounded border border-danger/30 mt-1">
                              <AlertTriangle className="w-3 h-3 text-danger" />
                              <span>Supera el stock disponible ({item.availableStock})</span>
                            </div>
                          )}
                          {isModified && (
                            <span className="ml-2 text-[9px] font-mono text-primary bg-primary/10 px-1 py-0.2 rounded border border-primary/20">
                              Precio de lista: {formatCurrencyPYG(item.originalPrice)}
                            </span>
                          )}
                          {isBelowCost && (
                            <div className="inline-flex items-center gap-1 text-[9px] font-mono text-warning bg-warning/10 px-1.5 py-0.5 rounded border border-warning/20 ml-2">
                              <AlertTriangle className="w-3 h-3 text-warning" />
                              <span>Alerta: Menor al costo ({formatCurrencyPYG(item.costPrice)})</span>
                            </div>
                          )}
                        </div>

                        <button type="button" onClick={() => removeFromCart(item.productId)} className="text-muted-foreground hover:text-danger p-1">
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-card-border/60">
                        {/* Selector Ergonómico de Cantidad (decimales solo para m³) */}
                        <div className="flex items-center gap-1.5">
                          <span className="text-[10px] font-mono text-muted-foreground font-semibold">
                            Cant ({formatUnitShort(item.unitOfMeasure)}):
                          </span>
                          {(() => {
                            const isM3 = isCubicMeterUnit(item.unitOfMeasure);
                            const minusStep = isM3 ? 0.5 : 1;
                            const plusStep = isM3 ? 0.5 : 1;
                            const minVal = isM3 ? 0.1 : 1;
                            const quickSteps = isM3 ? [0.5, 1, 5] : [10, 50, 100];
                            return (
                              <>
                                <div className="inline-flex items-center rounded border border-card-border bg-card">
                                  <button
                                    type="button"
                                    onClick={() => updateQuantity(item.productId, Math.max(minVal, Math.round((item.quantity - minusStep) * 1000) / 1000))}
                                    title={`Restar ${minusStep}`}
                                    className="px-1.5 py-1 text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  {isM3 ? (
                                    <input
                                      id={`qty-input-${item.productId}`}
                                      type="text"
                                      inputMode="decimal"
                                      value={qtyDrafts[item.productId] ?? String(item.quantity)}
                                      onFocus={(e) => e.target.select()}
                                      onClick={(e) => (e.target as HTMLInputElement).select()}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          e.preventDefault();
                                          searchInputRef.current?.focus();
                                        }
                                      }}
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        if (!/^[0-9]*[.,]?[0-9]{0,3}$/.test(raw)) return;
                                        setQtyDrafts((prev) => ({ ...prev, [item.productId]: raw }));
                                        const parsed = parseDecimalInput(raw);
                                        if (Number.isFinite(parsed) && parsed > 0) {
                                          const rounded = Math.round(parsed * 1000) / 1000;
                                          setCart((prevCart) =>
                                            prevCart.map((i) =>
                                              i.productId === item.productId ? { ...i, quantity: rounded } : i
                                            )
                                          );
                                        }
                                      }}
                                      onBlur={() => {
                                        const parsed = parseDecimalInput(qtyDrafts[item.productId] ?? '');
                                        const safe = Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed * 1000) / 1000 : item.quantity;
                                        setQtyDrafts((prev) => ({ ...prev, [item.productId]: String(safe) }));
                                        setCart((prevCart) =>
                                          prevCart.map((i) =>
                                            i.productId === item.productId ? { ...i, quantity: safe } : i
                                          )
                                        );
                                      }}
                                      placeholder="0,5"
                                      className="w-16 bg-transparent text-center font-mono text-foreground font-bold text-xs focus:outline-none focus:bg-primary/10"
                                    />
                                  ) : (
                                    <input
                                      id={`qty-input-${item.productId}`}
                                      type="number"
                                      min="1"
                                      step="1"
                                      value={item.quantity}
                                      onFocus={(e) => e.target.select()}
                                      onClick={(e) => (e.target as HTMLInputElement).select()}
                                      onKeyDown={(e) => {
                                        if (e.key === '.' || e.key === ',') {
                                          e.preventDefault();
                                        } else if (e.key === 'Enter') {
                                          e.preventDefault();
                                          searchInputRef.current?.focus();
                                        }
                                      }}
                                      onChange={(e) => updateQuantity(item.productId, parseInt(e.target.value, 10) || 1)}
                                      className="w-14 bg-transparent text-center font-mono text-foreground font-bold text-xs [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus:outline-none focus:bg-primary/10"
                                    />
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => updateQuantity(item.productId, Math.round((item.quantity + plusStep) * 1000) / 1000)}
                                    title={`Sumar ${plusStep}`}
                                    className="px-1.5 py-1 text-muted-foreground hover:text-foreground hover:bg-muted/40 transition-colors"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>

                                {/* Botones de Volumen Rápido para Materiales de Construcción */}
                                <div className="hidden sm:flex items-center gap-1 ml-1">
                                  {quickSteps.map((step) => (
                                    <button
                                      key={step}
                                      type="button"
                                      onClick={() => updateQuantity(item.productId, Math.round((item.quantity + step) * 1000) / 1000)}
                                      title={`Sumar ${step}`}
                                      className="px-1.5 py-0.5 rounded text-[9px] font-mono font-bold bg-card hover:bg-primary/20 border border-card-border hover:border-primary/40 text-muted-foreground hover:text-primary transition-colors"
                                    >
                                      +{String(step).replace('.', ',')}
                                    </button>
                                  ))}
                                </div>
                              </>
                            );
                          })()}
                        </div>

                        {/* Modificador de Precio Unitario (Precio Protegido por Token OTP) */}
                        {(() => {
                          const isPriceUnlocked = isSuperAdmin || unlockedProductIds.includes(item.productId);
                          return (
                            <div className="flex items-center gap-1">
                              <span className="text-[10px] font-mono text-muted-foreground font-semibold">P. Unit:</span>
                              {!isPriceUnlocked ? (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setAuthModalProduct({
                                      id: item.productId,
                                      name: item.productName,
                                      originalPrice: item.originalPrice,
                                    })
                                  }
                                  className="p-1 rounded hover:bg-amber-500/20 text-amber-400 transition-colors"
                                  title="Precio protegido. Clic para ingresar código de autorización de Osvaldo"
                                >
                                  <Lock className="w-3.5 h-3.5 text-amber-400" />
                                </button>
                              ) : (
                                !isSuperAdmin && (
                                  <span title="Precio desbloqueado con autorización" className="p-1 text-emerald-400">
                                    <Unlock className="w-3.5 h-3.5 text-emerald-400" />
                                  </span>
                                )
                              )}
                              <input
                                type="number"
                                min="0"
                                step="1"
                                readOnly={!isPriceUnlocked}
                                value={item.unitPrice}
                                onFocus={(e) => {
                                  if (!isPriceUnlocked) {
                                    e.target.blur();
                                    setAuthModalProduct({
                                      id: item.productId,
                                      name: item.productName,
                                      originalPrice: item.originalPrice,
                                    });
                                  } else {
                                    e.target.select();
                                  }
                                }}
                                onClick={(e) => {
                                  if (!isPriceUnlocked) {
                                    setAuthModalProduct({
                                      id: item.productId,
                                      name: item.productName,
                                      originalPrice: item.originalPrice,
                                    });
                                  } else {
                                    (e.target as HTMLInputElement).select();
                                  }
                                }}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    searchInputRef.current?.focus();
                                  }
                                }}
                                onChange={(e) => updateUnitPrice(item.productId, parseInt(e.target.value) || 0)}
                                className={`w-28 bg-card border rounded px-2 py-0.5 text-right font-mono font-bold text-xs [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none focus:outline-none ${
                                  !isPriceUnlocked
                                    ? 'cursor-pointer border-card-border/60 text-foreground/80 bg-[#0b0e14]'
                                    : isBelowCost
                                    ? 'border-warning text-warning focus:bg-warning/10'
                                    : isModified
                                    ? 'border-primary text-primary focus:bg-primary/10'
                                    : 'border-card-border text-foreground focus:bg-primary/10'
                                }`}
                                title={
                                  !isPriceUnlocked
                                    ? 'Precio fijado por catálogo. Requiere código de autorización para modificar.'
                                    : 'Precio editable'
                                }
                              />
                            </div>
                          );
                        })()}

                        {/* Subtotal de Fila */}
                        <span className="w-24 text-right font-mono font-bold text-foreground text-xs">
                          {formatCurrencyPYG(item.quantity * item.unitPrice)}
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Columna Derecha: Datos Fiscales, Obras y Logística con Doble Camión */}
      <div className="lg:col-span-5 bg-card border border-card-border rounded-lg p-5 flex flex-col justify-between space-y-4">
        <form
          onSubmit={handleCheckout}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') {
              e.preventDefault();
            }
          }}
          className="space-y-3 font-sans text-xs flex-1 flex flex-col justify-between"
        >
          <div className="space-y-3">
            {/* Cabecera Tipo de Documento */}
            <div className="flex items-center justify-between pb-2 border-b border-card-border">
              <span className="text-xs font-mono uppercase text-muted-foreground font-semibold flex items-center gap-1.5">
                <Receipt className="w-3.5 h-3.5 text-primary" /> Datos del Cliente & Comprobante
              </span>
              <div className="flex items-center gap-2.5">
                {customerName.trim() && customerRuc.trim() !== '44444401-7' && (
                  <button
                    type="button"
                    disabled={savingCustomer}
                    onClick={() =>
                      saveCustomerSnapshot({
                        showFeedback: true,
                        allowWithoutRuc: true,
                      })
                    }
                    className="text-[10px] font-mono text-emerald-400 hover:text-emerald-300 hover:underline flex items-center gap-1 disabled:opacity-50"
                    title="Guardar o actualizar los datos de este cliente en la agenda sin procesar todavía la venta"
                  >
                    {savingCustomer ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <UserPlus className="w-3 h-3" />
                    )}
                    <span>Guardar en Agenda</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    handleSelectCustomer({
                      name: 'Sin Nombre (Consumidor Final)',
                      ruc: '44444401-7',
                      address: 'Mostrador / Planta Central',
                    })
                  }
                  className="text-[10px] font-mono text-primary hover:underline flex items-center gap-1"
                >
                  <span>Consumidor Final (44444401-7)</span>
                </button>
              </div>
            </div>

            {/* Selector de Tipo de Venta: Comprobante / Ticket, Factura SIFEN o Presupuesto */}
            <div className="space-y-1.5">
              <label className="block text-xs font-mono text-muted-foreground font-semibold">
                Tipo de Comprobante a Emitir:
              </label>
              <div className="grid grid-cols-3 gap-1.5 p-1 bg-[#090d16] border border-card-border rounded-lg">
                <button
                  type="button"
                  onClick={() => {
                    setDocType('TICKET');
                  }}
                  className={`py-2 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    docType === 'TICKET'
                      ? 'bg-emerald-600 text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-card/40'
                  }`}
                >
                  <Receipt className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Ticket / Venta</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDocType('INVOICE');
                    if (customerRuc === '44444401-7' || customerRuc.startsWith('OC-')) {
                      setCustomerRuc('');
                    }
                  }}
                  className={`py-2 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    docType === 'INVOICE'
                      ? 'bg-primary text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-card/40'
                  }`}
                >
                  <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Factura SIFEN</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDocType('QUOTATION');
                    setIsScheduled(false);
                  }}
                  className={`py-2 px-2 rounded-md text-xs font-semibold flex items-center justify-center gap-1.5 transition-all ${
                    docType === 'QUOTATION'
                      ? 'bg-cyan-600 text-white shadow-sm'
                      : 'text-muted-foreground hover:text-foreground hover:bg-card/40'
                  }`}
                >
                  <FileSpreadsheet className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">Presupuesto</span>
                </button>
              </div>
              {docType === 'QUOTATION' && (
                <div className="p-2 rounded-md bg-cyan-500/10 border border-cyan-500/30 text-xs text-cyan-300 flex items-center gap-2">
                  <FileSpreadsheet className="w-4 h-4 shrink-0 text-cyan-400" />
                  <span>
                    <strong>Modo Presupuesto:</strong> NO descuenta ni reserva stock del depósito y NO registra cobro en caja.
                  </span>
                </div>
              )}
            </div>

            {/* Buscador y Selector Autocompletable de Clientes */}
            <div className="relative" ref={customerDropdownRef}>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-mono text-muted-foreground">
                  Buscar o Seleccionar Cliente (por Nombre o RUC)
                </label>
                {customersList.length > 0 && (
                  <span className="text-[9px] font-mono text-muted-foreground">
                    {customersList.length} registrados
                  </span>
                )}
              </div>
              <div className="relative">
                <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  placeholder="Escriba nombre de empresa, arquitecto o RUC..."
                  value={customerSearch}
                  onChange={(e) => {
                    setCustomerSearch(e.target.value);
                    setShowCustomerDropdown(true);
                  }}
                  onFocus={() => setShowCustomerDropdown(true)}
                  className="w-full bg-[#0d121c] border border-card-border rounded-md pl-8 pr-8 py-1.5 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-primary text-xs"
                />
                <button
                  type="button"
                  onClick={() => setShowCustomerDropdown(!showCustomerDropdown)}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5"
                >
                  <ChevronDown className="w-3.5 h-3.5" />
                </button>
              </div>

              {/* Menú Flotante de Resultados de Clientes */}
              {showCustomerDropdown && (
                <div className="absolute top-full left-0 right-0 mt-1 bg-[#0b0f19] border border-card-border rounded-lg shadow-2xl z-40 max-h-56 overflow-y-auto divide-y divide-card-border">
                  {customersList.length === 0 ? (
                    <div className="p-3 text-center text-muted-foreground text-[11px]">
                      No se encontraron clientes registrados con ese criterio. Puede ingresar los datos manualmente en los campos inferiores.
                    </div>
                  ) : (
                    customersList.map((cust) => (
                      <button
                        key={cust.id || cust.ruc}
                        type="button"
                        onClick={() => handleSelectCustomer(cust)}
                        className="w-full text-left px-3 py-2 hover:bg-muted/20 transition-colors flex items-center justify-between group"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="font-semibold text-foreground text-xs group-hover:text-primary transition-colors truncate">
                            {cust.name}
                          </p>
                          <p className="text-[10px] text-muted-foreground font-mono truncate">
                            {cust.address || 'Sin dirección registrada'} {cust.phone ? `• Tel: ${cust.phone}` : ''}
                          </p>
                        </div>
                        <span className="shrink-0 px-2 py-0.5 rounded text-[10px] font-mono bg-card border border-card-border text-primary font-bold">
                          {cust.ruc}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* RUC / C.I. con Consulta DNIT y Nombre (Editables) */}
            <div className="space-y-2">
              <div className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-6 min-w-0">
                  <div className="h-5 flex justify-between items-center gap-1 mb-1">
                    <label className="text-[11px] font-mono text-muted-foreground truncate">
                      {docType === 'INVOICE' ? 'RUC / CI con DV *' : 'C.I. / RUC'}
                    </label>
                    {docType === 'TICKET' ? (
                      <span className="text-[10px] text-emerald-400 font-mono shrink-0">
                        Opcional
                      </span>
                    ) : rucValidation.isValid ? (
                      <span className="text-[10px] text-emerald-400 font-mono flex items-center gap-0.5 shrink-0">
                        <CheckCircle2 className="w-3 h-3" /> Válido
                      </span>
                    ) : (
                      <span className="text-[10px] text-warning font-mono shrink-0">XXXXXX-DV</span>
                    )}
                  </div>
                  <div className="flex gap-1">
                    <input
                      type="text"
                      value={customerRuc}
                      onChange={(e) => {
                        setCustomerRuc(e.target.value);
                        setDnitFeedback(null);
                      }}
                      onFocus={(e) => e.target.select()}
                      onClick={(e) => (e.target as HTMLInputElement).select()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleLookupDnit();
                        }
                      }}
                      placeholder={docType === 'TICKET' ? 'RUC / CI (opcional)' : 'Ej: 80134022-5'}
                      className="w-full min-w-0 h-8 bg-[#0d121c] border border-card-border rounded-md px-2.5 font-mono font-bold text-foreground focus:outline-none focus:border-primary text-xs"
                    />
                    <button
                      type="button"
                      onClick={handleLookupDnit}
                      disabled={lookingUpDnit}
                      title="Consultar RUC o C.I. en DNIT y Agenda Local"
                      className="h-8 px-2.5 rounded-md bg-primary/15 border border-primary/40 text-primary hover:bg-primary/25 font-mono text-xs font-semibold flex items-center gap-1 shrink-0"
                    >
                      {lookingUpDnit ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                      <span>DNIT</span>
                    </button>
                  </div>
                </div>
                <div className="col-span-6 min-w-0">
                  <div className="h-5 flex justify-between items-center gap-1 mb-1">
                    <label className="text-[11px] font-mono text-muted-foreground truncate">
                      {docType === 'INVOICE' ? 'Razón Social Oficial *' : 'Nombre del Cliente'}
                    </label>
                    {docType === 'TICKET' && (
                      <span className="text-[10px] text-emerald-400 font-mono shrink-0">
                        Mostrador
                      </span>
                    )}
                  </div>
                  <input
                    type="text"
                    value={customerName}
                    onChange={(e) => setCustomerName(e.target.value)}
                    onFocus={(e) => e.target.select()}
                    onClick={(e) => (e.target as HTMLInputElement).select()}
                    placeholder={docType === 'TICKET' ? 'Ej: Don Pedro (opcional)' : 'Nombre o Razón Social'}
                    className="w-full h-8 bg-[#0d121c] border border-card-border rounded-md px-2.5 text-foreground font-semibold focus:outline-none focus:border-primary text-xs truncate"
                  />
                </div>
              </div>

              {dnitFeedback && (
                <div className={`px-2.5 py-1.5 rounded text-[11px] flex items-center gap-1.5 border ${dnitFeedback.ok ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300' : 'bg-amber-500/10 border-amber-500/30 text-amber-300'}`}>
                  {dnitFeedback.ok ? <CheckCircle2 className="w-3.5 h-3.5 shrink-0" /> : <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                  <span>{dnitFeedback.msg}</span>
                </div>
              )}

              {/* Carga Rápida de Dirección y Enlace Google Maps (Opcional / Diferible) */}
              <div className="grid grid-cols-12 gap-2 items-end">
                <div className="col-span-7 min-w-0">
                  <div className="h-5 flex items-center justify-between gap-1 mb-1">
                    <label className="text-[11px] font-mono text-muted-foreground truncate">
                      Dirección (opcional)
                    </label>
                  </div>
                  <input
                    type="text"
                    value={customerAddress}
                    onChange={(e) => setCustomerAddress(e.target.value)}
                    placeholder="Ej: Avda. Defensores del Chaco..."
                    className="w-full h-8 bg-[#0d121c] border border-card-border rounded-md px-2.5 text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
                <div className="col-span-5 min-w-0">
                  <div className="h-5 flex items-center justify-between gap-1 mb-1">
                    <label className="text-[11px] font-mono text-muted-foreground truncate">Google Maps</label>
                    {(googleMapsUrl.trim() || customerAddress.trim()) && (
                      <button
                        type="button"
                        onClick={() => {
                          const target = googleMapsUrl.trim();
                          const url =
                            target.startsWith('http://') || target.startsWith('https://')
                              ? target
                              : `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(customerAddress.trim() || target)}`;
                          window.open(url, '_blank', 'noopener,noreferrer');
                        }}
                        className="text-[11px] font-mono text-primary hover:underline flex items-center gap-0.5 shrink-0"
                        title="Abrir o buscar ubicación en Google Maps"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>{googleMapsUrl.trim().startsWith('http') ? 'Abrir' : 'Buscar'}</span>
                      </button>
                    )}
                  </div>
                  <input
                    type="text"
                    value={googleMapsUrl}
                    onChange={(e) => setGoogleMapsUrl(e.target.value)}
                    placeholder="Link de Maps..."
                    className="w-full h-8 bg-[#0d121c] border border-card-border rounded-md px-2.5 font-mono text-foreground focus:outline-none focus:border-primary text-xs"
                  />
                </div>
              </div>
            </div>

            {/* Selector de Obra / Destino para este cliente */}
            <div className="p-2.5 rounded-md bg-[#0b0f19] border border-card-border space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-mono text-primary flex items-center gap-1 font-semibold">
                  <Building2 className="w-3.5 h-3.5 text-primary" /> Obra / Destino de Entrega
                </label>
                <button
                  type="button"
                  onClick={() => setShowNewProjectModal(true)}
                  className="text-[10px] font-mono text-emerald-400 hover:text-emerald-300 flex items-center gap-1 bg-emerald-950/40 border border-emerald-800/60 px-2 py-0.5 rounded transition-colors"
                >
                  <PlusCircle className="w-3 h-3" /> + Nueva Obra
                </button>
              </div>

              <select
                value={selectedProjectId}
                onChange={(e) => setSelectedProjectId(e.target.value)}
                className="w-full bg-[#0d121c] border border-card-border rounded-md px-2 py-1.5 text-foreground text-xs focus:outline-none focus:border-primary"
              >
                <option value="">(Sin Obra Asignada - Venta General / Mostrador)</option>
                {customerProjects.map((proj) => (
                  <option key={proj.id} value={proj.id}>
                    {proj.name}
                    {proj.address && proj.address !== 'Dirección a confirmar' ? ` (${proj.address})` : ''}
                  </option>
                ))}
              </select>

              {selectedProjectId &&
                (() => {
                  const addr = customerProjects.find((p) => p.id === selectedProjectId)?.address;
                  if (!addr || addr === 'Dirección a confirmar') return null;
                  return (
                    <div className="text-[10px] text-muted-foreground font-mono flex items-center gap-1 pt-1">
                      <MapPin className="w-3 h-3 text-muted-foreground shrink-0" />
                      <span className="truncate">{addr}</span>
                    </div>
                  );
                })()}
            </div>

            {/* Condición y Método de Pago */}
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">Condición</label>
                <select
                  value={paymentCondition}
                  onChange={(e) => setPaymentCondition(e.target.value)}
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-2 py-1.5 text-foreground font-medium"
                >
                  <option value="CONTADO">Contado (Cobro Inmediato)</option>
                  <option value="CREDITO">Crédito Fiscal (Factura a Cobrar)</option>
                  <option value="A_CUENTA">A Cuenta / Libreta (Sin Facturar)</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">Método de Pago</label>
                {paymentCondition === 'A_CUENTA' ? (
                  <div className="w-full bg-[#0d121c]/70 border border-amber-500/40 rounded-md px-2.5 py-1.5 text-amber-300 font-mono text-xs flex items-center justify-between">
                    <span className="font-semibold">Pendiente / Libreta</span>
                    <span className="text-[9px] bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded border border-amber-500/30">
                      Sin cobro hoy
                    </span>
                  </div>
                ) : (
                  <select
                    value={paymentMethod}
                    onChange={(e) => {
                      const nextMethod = e.target.value;
                      setPaymentMethod(nextMethod);
                      if (nextMethod === 'MIXTO') {
                        setPaymentSplits(createDefaultPaymentSplits());
                      }
                    }}
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-2 py-1.5 text-foreground"
                  >
                    <option value="EFECTIVO">Efectivo</option>
                    <option value="TRANSFERENCIA_BANCARIA">Transferencia SIPAP</option>
                    <option value="TARJETA_DEBITO">Tarjeta Débito</option>
                    <option value="TARJETA_CREDITO">Tarjeta Crédito</option>
                    <option value="CHEQUE">Cheque al Día</option>
                    <option value="BILLETERA_ELECTRONICA">Billetera Electrónica</option>
                    <option value="MIXTO">Mixto (Efectivo / Transf. / Tarjeta)</option>
                  </select>
                )}
              </div>
            </div>

            {/* Aviso Informativo cuando es A CUENTA */}
            {paymentCondition === 'A_CUENTA' && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1 animate-in fade-in duration-150">
                <div className="flex items-center gap-1.5 text-amber-400 font-semibold text-[11px]">
                  <Clock className="w-3.5 h-3.5" />
                  <span>Entrega a Cuenta de Obra (Sin ingreso a caja hoy)</span>
                </div>
                <p className="text-[10.5px] text-muted-foreground font-sans leading-relaxed">
                  El cliente no paga en este momento. La mercadería se descuenta del stock y se imprime la <strong>Orden de Entrega A4 en Duplicado</strong> para el chofer y archivo. El dinero se cobrará en la pestaña <em>Cuentas Corrientes & Libreta</em> cuando haga su entrega (ej. viernes).
                </p>
              </div>
            )}

            {/* Campo Condicional: Comprobante de Transferencia SIPAP (Opcional al emitir) */}
            {paymentCondition !== 'A_CUENTA' && paymentMethod === 'TRANSFERENCIA_BANCARIA' && (
              <div className="p-2.5 rounded-lg bg-blue-500/10 border border-blue-500/30 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-[11px] font-mono font-semibold text-blue-400 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    <span>N° Comprobante Transferencia SIPAP</span>
                  </label>
                  <span className="text-[9px] font-mono bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded border border-amber-500/30 shrink-0">
                    Opcional si paga al recibir
                  </span>
                </div>
                <input
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="Cargar N° si ya pagó, o dejar vacío si transfiere al recibir"
                  className="w-full bg-[#0d121c] border border-blue-500/40 rounded-md px-2.5 py-1.5 text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-blue-400 font-mono text-xs"
                />
                <p className="text-[10px] text-muted-foreground font-sans leading-snug">
                  Si lo deja vacío, se imprimirá igual y quedará marcado como <strong className="text-amber-300">Comprobante Pendiente</strong> para completarlo luego o en Caja.
                </p>
              </div>
            )}

            {/* Campo Condicional: Pago Mixto / Dividido (Efectivo + Transferencia + Tarjetas, etc.) */}
            {paymentCondition !== 'A_CUENTA' && paymentMethod === 'MIXTO' && (
              <PaymentSplitEditor
                totalAmount={breakdown.grandTotal}
                splits={paymentSplits}
                onChange={setPaymentSplits}
              />
            )}

            {/* Campo Condicional: N° de Cheque */}
            {paymentCondition !== 'A_CUENTA' && paymentMethod === 'CHEQUE' && (
              <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/30 space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[11px] font-mono font-semibold text-amber-400 flex items-center gap-1.5">
                    <FileText className="w-3.5 h-3.5" />
                    <span>N° de Cheque / Banco Emisor *</span>
                  </label>
                  <span className="text-[9px] font-mono bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded border border-amber-500/30">
                    Obligatorio
                  </span>
                </div>
                <input
                  type="text"
                  required
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="Ej: CHQ-901824 - Banco Itaú"
                  className="w-full bg-[#0d121c] border border-amber-500/40 rounded-md px-2.5 py-1.5 text-foreground font-mono text-xs"
                />
              </div>
            )}

            {/* SECCIÓN ESPECIAL: PROGRAMACIÓN DE ENTREGA A FUTURO & SEÑA */}
            <div className="border border-card-border rounded-md bg-[#0b0f19] p-3 space-y-2.5">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-mono font-bold text-amber-400 flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={isScheduled}
                    onChange={(e) => setIsScheduled(e.target.checked)}
                    className="w-4 h-4 rounded border-card-border text-amber-500 focus:ring-amber-400 accent-amber-500 cursor-pointer"
                  />
                  <Calendar className="w-3.5 h-3.5 text-amber-400" />
                  <span>Programar Entrega a Futuro (Reserva con Seña)</span>
                </label>
                {isScheduled && (
                  <span className="text-[9px] font-mono bg-amber-500/20 text-amber-300 px-1.5 py-0.5 rounded border border-amber-500/30 font-semibold flex items-center gap-1">
                    <Bell className="w-2.5 h-2.5" /> Alarma Activa
                  </span>
                )}
              </div>

              {isScheduled && (
                <div className="p-3 rounded-lg bg-[#0d121c] border border-amber-500/30 space-y-3 animate-in fade-in duration-150">
                  <div className="grid grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[10px] font-mono font-semibold text-amber-300 mb-1 flex items-center gap-1.5">
                        <Calendar className="w-3.5 h-3.5 text-amber-400" />
                        <span>Fecha de Entrega *</span>
                      </label>
                      <DateInputPY
                        required
                        value={scheduledDeliveryDate}
                        onChange={setScheduledDeliveryDate}
                        className="bg-card border border-amber-500/40 hover:border-amber-400 rounded px-2.5 py-1.5 text-foreground text-xs focus:outline-none focus:border-amber-400 font-bold transition-colors"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-mono text-muted-foreground mb-1">
                        Turno / Franja Horaria
                      </label>
                      <select
                        value={deliveryTimeSlot}
                        onChange={(e) => setDeliveryTimeSlot(e.target.value)}
                        className="w-full bg-card border border-card-border rounded px-2 py-1.5 text-foreground text-xs font-mono"
                      >
                        <option value="MAÑANA (07:30 - 12:00)">Mañana (07:30 - 12:00)</option>
                        <option value="TARDE (13:00 - 18:00)">Tarde (13:00 - 18:00)</option>
                        <option value="PRIMERA HORA">Primera Hora (07:00 hs)</option>
                        <option value="A COORDINAR">A coordinar con cliente</option>
                      </select>
                    </div>
                  </div>

                  {/* Cuadro de Seña y Saldo a Cobrar */}
                  <div className="p-2.5 rounded bg-amber-500/10 border border-amber-500/20 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-mono">
                      <span className="text-muted-foreground font-semibold">Monto de Seña Abonado Hoy (Gs.):</span>
                      <input
                        type="number"
                        min="0"
                        max={breakdown.grandTotal}
                        value={downPayment}
                        onChange={(e) => setDownPayment(e.target.value)}
                        placeholder="Ej: 300000"
                        className="w-32 bg-[#090d16] border border-amber-500/40 rounded px-2.5 py-1 text-right font-mono text-xs font-bold text-foreground focus:outline-none focus:border-amber-400"
                      />
                    </div>

                    <div className="flex justify-between items-center text-[11px] font-mono pt-1.5 border-t border-amber-500/20">
                      <span className="text-muted-foreground">Saldo a Cobrar al Entregar:</span>
                      <span className="font-extrabold text-red-400 text-xs">
                        {formatCurrencyPYG(
                          Math.max(0, breakdown.grandTotal - (parseFloat(downPayment) || 0))
                        )}
                      </span>
                    </div>

                    <p className="text-[10px] text-muted-foreground font-sans leading-tight">
                      &bull; El stock físico queda <strong className="text-foreground">reservado</strong> en depósito para evitar sobreventas.<br />
                      &bull; La seña ingresa a la caja del día y se emite el <strong className="text-foreground">Comprobante de Reserva A4 en Duplicado</strong>.
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Logística y Despacho con Soporte de Dos Choferes y Camiones */}
            <div className="border border-card-border rounded-md bg-[#0b0f19] overflow-hidden">
              <button
                type="button"
                onClick={() => setShowDeliverySection(!showDeliverySection)}
                className="w-full px-3 py-2 flex items-center justify-between text-left hover:bg-muted/20 transition-colors"
              >
                <span className="text-[11px] font-mono uppercase text-muted-foreground font-semibold flex items-center gap-1.5">
                  <Truck className="w-3.5 h-3.5 text-warning" /> Despacho, Choferes & Flota de Camiones
                </span>
                {showDeliverySection ? <ChevronUp className="w-3.5 h-3.5 text-muted-foreground" /> : <ChevronDown className="w-3.5 h-3.5 text-muted-foreground" />}
              </button>

              {showDeliverySection && (
                <div className="p-3 border-t border-card-border space-y-3">
                  {/* CAMIÓN Y CHOFER PRINCIPAL (ENVÍO 1) */}
                  <div className="p-2.5 rounded bg-[#0d121c] border border-card-border space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-mono font-bold text-foreground flex items-center gap-1">
                        <Truck className="w-3 h-3 text-primary" /> Camión 1 (Envío Principal)
                      </span>
                      <select
                        value={deliveryStatus}
                        onChange={(e) => setDeliveryStatus(e.target.value)}
                        className="bg-card border border-card-border rounded px-1.5 py-0.5 text-foreground text-[10px] font-mono"
                      >
                        <option value="DELIVERED">Entregado</option>
                        <option value="IN_TRANSIT">En Camino</option>
                        <option value="PENDING">Pendiente</option>
                        <option value="STORE_PICKUP">Retiro Mostrador</option>
                      </select>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      <div>
                        <label className="block text-[10px] font-mono text-muted-foreground mb-0.5">Chofer 1</label>
                        <select
                          value={driverId}
                          onChange={(e) => setDriverId(e.target.value)}
                          className="w-full bg-card border border-card-border rounded px-2 py-1 text-foreground text-xs"
                        >
                          <option value="">(Mostrador / Retiro Propio)</option>
                          {employees.map((emp) => (
                            <option key={emp.id} value={emp.id}>
                              {emp.firstName} {emp.lastName} ({emp.code})
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-[10px] font-mono text-muted-foreground mb-0.5">Camión / Chapa 1</label>
                        <select
                          value={vehiclePlate}
                          onChange={(e) => setVehiclePlate(e.target.value)}
                          className="w-full bg-card border border-card-border rounded px-2 py-1 text-foreground text-xs font-mono"
                        >
                          <option value="">(Sin vehículo oficial)</option>
                          {vehicles.map((v) => (
                            <option key={v.id} value={v.plateNumber}>
                              {v.plateNumber} • {v.brand} {v.model} ({v.capacityTons || 0} Tn)
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    {/* Ayudantes Cuadrilla 1 */}
                    <div>
                      <label className="block text-[9px] font-mono text-muted-foreground mb-1 flex items-center gap-1">
                        <Users className="w-3 h-3 text-muted-foreground" /> Ayudantes Cuadrilla 1:
                      </label>
                      <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto p-1 bg-card border border-card-border rounded">
                        {employees.map((emp) => {
                          const isSelected = selectedHelperIds.includes(emp.id);
                          return (
                            <button
                              key={emp.id}
                              type="button"
                              onClick={() => toggleHelper(emp.id, false)}
                              className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                                isSelected ? 'bg-primary/20 border-primary text-primary font-bold' : 'border-card-border text-muted-foreground'
                              }`}
                            >
                              {emp.firstName} {emp.lastName.charAt(0)}.
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>

                  {/* BOTÓN OBLIGATORIO PARA 2DO CAMIÓN */}
                  {!enableSecondaryDelivery ? (
                    <button
                      type="button"
                      onClick={() => setEnableSecondaryDelivery(true)}
                      className="w-full py-1.5 rounded border border-dashed border-primary/50 hover:border-primary text-primary hover:bg-primary/5 text-xs font-mono font-semibold flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Layers className="w-3.5 h-3.5" />
                      <span>+ Cargar 2do Camión / Chofer (Pedido Dividido)</span>
                    </button>
                  ) : (
                    /* CAMIÓN Y CHOFER SECUNDARIO (ENVÍO 2) */
                    <div className="p-2.5 rounded bg-[#0d121c] border border-primary/30 space-y-2 animate-in fade-in duration-150">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono font-bold text-accent flex items-center gap-1">
                          <Truck className="w-3 h-3 text-accent" /> Camión 2 (Segundo Envío de la Misma Factura)
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            setEnableSecondaryDelivery(false);
                            setSecondaryDriverId('');
                            setSecondaryVehiclePlate('');
                            setSecondaryHelperIds([]);
                          }}
                          className="text-muted-foreground hover:text-danger text-[10px] font-mono flex items-center gap-0.5"
                        >
                          <X className="w-3 h-3" /> Quitar 2do Camión
                        </button>
                      </div>

                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-mono text-muted-foreground mb-0.5">Chofer 2</label>
                          <select
                            value={secondaryDriverId}
                            onChange={(e) => setSecondaryDriverId(e.target.value)}
                            className="w-full bg-card border border-card-border rounded px-2 py-1 text-foreground text-xs"
                          >
                            <option value="">(Seleccionar Chofer 2)</option>
                            {employees.map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.firstName} {emp.lastName} ({emp.code})
                              </option>
                            ))}
                          </select>
                        </div>

                        <div>
                          <label className="block text-[10px] font-mono text-muted-foreground mb-0.5">Camión / Chapa 2</label>
                          <select
                            value={secondaryVehiclePlate}
                            onChange={(e) => setSecondaryVehiclePlate(e.target.value)}
                            className="w-full bg-card border border-card-border rounded px-2 py-1 text-foreground text-xs font-mono"
                          >
                            <option value="">(Seleccionar Camión 2)</option>
                            {vehicles.map((v) => (
                              <option key={v.id} value={v.plateNumber}>
                                {v.plateNumber} • {v.brand} {v.model} ({v.capacityTons || 0} Tn)
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>

                      {/* Ayudantes Cuadrilla 2 */}
                      <div>
                        <label className="block text-[9px] font-mono text-muted-foreground mb-1 flex items-center gap-1">
                          <Users className="w-3 h-3 text-muted-foreground" /> Ayudantes Cuadrilla 2:
                        </label>
                        <div className="flex flex-wrap gap-1 max-h-16 overflow-y-auto p-1 bg-card border border-card-border rounded">
                          {employees.map((emp) => {
                            const isSelected = secondaryHelperIds.includes(emp.id);
                            return (
                              <button
                                key={emp.id}
                                type="button"
                                onClick={() => toggleHelper(emp.id, true)}
                                className={`px-1.5 py-0.5 rounded text-[9px] font-mono border ${
                                  isSelected ? 'bg-accent/20 border-accent text-accent font-bold' : 'border-card-border text-muted-foreground'
                                }`}
                              >
                                {emp.firstName} {emp.lastName.charAt(0)}.
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    </div>
                  )}

                  {/* Observaciones generales de entrega */}
                  <div>
                    <label className="block text-[10px] font-mono text-muted-foreground mb-1">Notas / Instrucciones de Entrega</label>
                    <input
                      type="text"
                      value={deliveryNotes}
                      onChange={(e) => setDeliveryNotes(e.target.value)}
                      placeholder="Ej: Entregar al capataz en obra antes de las 16hs"
                      className="w-full bg-[#0d121c] border border-card-border rounded-md px-2.5 py-1 text-foreground text-xs"
                    />
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Desglose impositivo fiscal con precios negociados */}
          <div className="p-3.5 rounded-lg bg-[#0d121c] border border-card-border font-mono text-xs space-y-1.5">
            <div className="flex justify-between text-muted-foreground text-[11px]">
              <span>Gravada IVA 10%:</span>
              <span>{formatCurrencyPYG(breakdown.taxable10)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground text-[11px]">
              <span>Liquidación IVA 10% (Base / 11):</span>
              <span className="text-primary font-bold">{formatCurrencyPYG(breakdown.vat10Amount)}</span>
            </div>
            <div className="flex justify-between text-muted-foreground text-[11px]">
              <span>Exentas / IVA 5%:</span>
              <span>{formatCurrencyPYG(breakdown.exempt + breakdown.taxable5)}</span>
            </div>
            <div className="flex justify-between text-sm font-bold text-foreground pt-2 border-t border-card-border">
              <span>Total a Cobrar:</span>
              <span className="text-emerald-400">{formatCurrencyPYG(breakdown.grandTotal)}</span>
            </div>
          </div>

          {isCashShiftOpen === false && docType !== 'QUOTATION' && (
            <div className="p-2.5 rounded-lg bg-amber-500/10 border border-amber-500/40 text-xs text-amber-200 flex flex-wrap items-center justify-between gap-2">
              <span>
                <strong>Caja cerrada:</strong> Solo podés emitir Presupuestos (sin stock ni cobro).
              </span>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={() => setDocType('QUOTATION')}
                  className="px-2.5 py-1 rounded bg-cyan-600/25 border border-cyan-500/40 text-cyan-200 hover:bg-cyan-600/40 font-mono text-[11px] font-semibold"
                >
                  Cambiar a Presupuesto
                </button>
                {onGoToShifts && (
                  <button
                    type="button"
                    onClick={onGoToShifts}
                    className="px-2.5 py-1 rounded bg-amber-500 text-black hover:bg-amber-400 font-mono text-[11px] font-bold"
                  >
                    Ir a Abrir Caja
                  </button>
                )}
              </div>
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-2">
            {onPreviewRequest && (
              <button
                type="button"
                disabled={loading || cart.length === 0}
                onClick={handlePreviewOrder}
                className="sm:w-44 py-3 px-3 rounded-md bg-[#0d121c] border border-card-border hover:border-primary text-foreground text-xs font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 transition-colors"
                title="Ver el comprobante antes de confirmar (si cerrás con X se conserva todo)"
              >
                <FileText className="w-4 h-4 text-primary shrink-0" />
                <span>Vista Previa</span>
              </button>
            )}
            <button
              type="submit"
              disabled={loading || cart.length === 0}
              className={`flex-1 py-3 rounded-md text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-50 transition-colors shadow-md ${
              docType === 'QUOTATION'
                ? 'bg-cyan-600 hover:bg-cyan-500'
                : isScheduled
                ? 'bg-amber-600 hover:bg-amber-500'
                : paymentCondition === 'A_CUENTA'
                ? 'bg-amber-600 hover:bg-amber-500'
                : docType === 'TICKET'
                ? 'bg-emerald-600 hover:bg-emerald-500'
                : 'bg-primary hover:bg-primary-hover'
            }`}
          >
            {docType === 'QUOTATION' ? (
              <>
                <FileSpreadsheet className="w-4 h-4" />
                <span>
                  {loading
                    ? 'Guardando Presupuesto...'
                    : 'Guardar e Imprimir Presupuesto A4 (Sin Stock)'}
                </span>
              </>
            ) : isScheduled ? (
              <>
                <Calendar className="w-4 h-4" />
                <span>
                  {loading
                    ? 'Registrando Reserva...'
                    : 'Registrar Pedido Programado (Imprimir Reserva A4 Duplicado)'}
                </span>
              </>
            ) : paymentCondition === 'A_CUENTA' ? (
              <>
                <Truck className="w-4 h-4" />
                <span>
                  {loading
                    ? 'Registrando Entrega A Cuenta...'
                    : 'Despachar a Cuenta (Imprimir Orden A4 Duplicado)'}
                </span>
              </>
            ) : docType === 'TICKET' ? (
              <>
                <Printer className="w-4 h-4" />
                <span>
                  {loading
                    ? 'Registrando Venta en Caja...'
                    : 'Cobrar y Emitir Comprobante (A4 Duplicado)'}
                </span>
              </>
            ) : (
              <>
                <ShieldCheck className="w-4 h-4" />
                <span>{loading ? 'Emitiendo DTE en DNIT...' : 'Emitir Factura Electrónica SIFEN'}</span>
              </>
            )}
            </button>
          </div>
        </form>
      </div>

      {/* Modal: Registro Rápido de Nueva Obra para el Cliente */}
      {showNewProjectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4">
          <div className="bg-card border border-card-border rounded-xl shadow-2xl max-w-md w-full overflow-hidden animate-in fade-in zoom-in-95 duration-150">
            <div className="px-5 py-4 border-b border-card-border flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Building2 className="w-4 h-4 text-primary" />
                <h3 className="text-sm font-semibold text-foreground">Registrar Nueva Obra para Cliente</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowNewProjectModal(false)}
                className="text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleCreateProject} className="p-5 space-y-3.5 text-xs">
              <div className="bg-[#0d121c] p-2.5 rounded-lg border border-card-border text-[11px] font-mono">
                <span className="text-muted-foreground">Cliente Asignado: </span>
                <span className="font-bold text-foreground">
                  {customerName.trim() || 'Cliente Ocasional / Sin asignar'}
                </span>
                <div className="text-muted-foreground text-[10px]">
                  {customerRuc.trim()
                    ? `RUC / C.I.: ${customerRuc}`
                    : customerName.trim()
                    ? 'Sin RUC (se asignará código interno automático)'
                    : 'Sin RUC ni nombre (obra general de mostrador)'}
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">Nombre o Identificador de Obra *</label>
                <input
                  type="text"
                  required
                  value={newProjectName}
                  onChange={(e) => setNewProjectName(e.target.value)}
                  placeholder="Ej: Edificio Altamira - Torre B, Casa Quinta San Bernardino..."
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <label className="block text-[11px] font-mono text-muted-foreground mb-1">
                  Dirección de Descarga (Opcional)
                </label>
                <input
                  type="text"
                  value={newProjectAddress}
                  onChange={(e) => setNewProjectAddress(e.target.value)}
                  placeholder="Opcional: se puede completar más adelante"
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-[11px] font-mono text-muted-foreground">Enlace Google Maps (Opcional)</label>
                  {newProjectAddress.trim() && (
                    <button
                      type="button"
                      onClick={() =>
                        window.open(
                          `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(newProjectAddress.trim())}`,
                          '_blank',
                          'noopener,noreferrer'
                        )
                      }
                      className="text-[10px] font-mono text-primary hover:underline flex items-center gap-1"
                    >
                      <ExternalLink className="w-3 h-3" />
                      <span>Buscar en Maps</span>
                    </button>
                  )}
                </div>
                <input
                  type="text"
                  value={newProjectMapsUrl}
                  onChange={(e) => setNewProjectMapsUrl(e.target.value)}
                  placeholder="Pegar link de WhatsApp / Maps (ej: https://maps.app.goo.gl/...)"
                  className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 font-mono text-foreground focus:outline-none focus:border-primary"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Capataz / Encargado</label>
                  <input
                    type="text"
                    value={newProjectContact}
                    onChange={(e) => setNewProjectContact(e.target.value)}
                    placeholder="Ej: Arq. Carlos Vera"
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground focus:outline-none focus:border-primary"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-mono text-muted-foreground mb-1">Teléfono en Obra</label>
                  <input
                    type="text"
                    value={newProjectPhone}
                    onChange={(e) => setNewProjectPhone(e.target.value)}
                    placeholder="Ej: 0981 123456"
                    className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-1.5 text-foreground focus:outline-none focus:border-primary"
                  />
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-3 border-t border-card-border">
                <button
                  type="button"
                  onClick={() => setShowNewProjectModal(false)}
                  className="px-3 py-1.5 rounded-md border border-card-border text-muted-foreground hover:bg-muted/20"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingProject}
                  className="px-4 py-1.5 rounded-md bg-primary hover:bg-primary-hover text-white font-medium flex items-center gap-1.5 shadow-md"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{savingProject ? 'Guardando...' : 'Crear Obra'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
      {/* Modal de Autorización de Descuento / Cambio de Precio */}
      <PriceAuthModal
        isOpen={!!authModalProduct}
        product={authModalProduct}
        onClose={() => setAuthModalProduct(null)}
        onSuccess={(productId) => {
          setUnlockedProductIds((prev) => [...prev, productId]);
        }}
      />
    </div>
  );
}
