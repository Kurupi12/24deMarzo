'use client';

import React, { useState, useEffect, useRef } from 'react';
import { Search, Plus, Trash2, Package } from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { VatRateInput } from '@/shared/utils/vat-calculator';

export interface EditableReservationItem {
  productId: string;
  sku?: string;
  name: string;
  unitOfMeasure?: string;
  vatRate: VatRateInput;
  quantity: number;
  unitPrice: number;
}

export function mapSaleItemsToEditable(items: any[] = []): EditableReservationItem[] {
  return items.map((it: any) => ({
    productId: it.productId,
    sku: it.product?.sku || '',
    name: it.product?.name || 'Producto',
    unitOfMeasure: it.product?.unitOfMeasure || 'UNID',
    vatRate: (it.product?.vatRate || 'IVA_10') as VatRateInput,
    quantity: Number(it.quantity) || 1,
    unitPrice: Number(it.unitPrice) || 0,
  }));
}

interface ReservationItemsEditorProps {
  items: EditableReservationItem[];
  onChange: (items: EditableReservationItem[]) => void;
  title?: string;
}

export function ReservationItemsEditor({
  items,
  onChange,
  title = 'Productos de la Reserva',
}: ReservationItemsEditorProps) {
  const [searchTerm, setSearchTerm] = useState('');
  const [results, setResults] = useState<any[]>([]);
  const [searching, setSearching] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (ev: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(ev.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  useEffect(() => {
    const q = searchTerm.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }

    const timer = setTimeout(async () => {
      setSearching(true);
      try {
        const res = await fetch(
          `/api/v1/inventory/products?search=${encodeURIComponent(q)}&limit=15`,
          { cache: 'no-store' }
        );
        const data = await res.json();
        if (data.success && Array.isArray(data.data)) {
          setResults(data.data);
          setDropdownOpen(true);
        }
      } catch (err) {
        console.error('Error buscando productos para reserva:', err);
      } finally {
        setSearching(false);
      }
    }, 250);

    return () => clearTimeout(timer);
  }, [searchTerm]);

  const handleAddProduct = (prod: any) => {
    const existingIdx = items.findIndex((it) => it.productId === prod.id);
    if (existingIdx >= 0) {
      const next = items.map((it, idx) =>
        idx === existingIdx ? { ...it, quantity: Number((it.quantity + 1).toFixed(3)) } : it
      );
      onChange(next);
    } else {
      const nextItem: EditableReservationItem = {
        productId: prod.id,
        sku: prod.sku || '',
        name: prod.name,
        unitOfMeasure: prod.unitOfMeasure || 'UNID',
        vatRate: (prod.vatRate || 'IVA_10') as VatRateInput,
        quantity: 1,
        unitPrice: Number(prod.salePrice) || 0,
      };
      onChange([...items, nextItem]);
    }
    setSearchTerm('');
    setResults([]);
    setDropdownOpen(false);
  };

  const handleQuantityChange = (idx: number, rawVal: string) => {
    const parsed = parseFloat(rawVal);
    const next = items.map((it, i) =>
      i === idx ? { ...it, quantity: Number.isFinite(parsed) && parsed > 0 ? parsed : 0 } : it
    );
    onChange(next);
  };

  const handleUnitPriceChange = (idx: number, rawVal: string) => {
    const clean = rawVal.replace(/[^\d.]/g, '');
    const parsed = parseFloat(clean);
    const next = items.map((it, i) =>
      i === idx ? { ...it, unitPrice: Number.isFinite(parsed) && parsed >= 0 ? parsed : 0 } : it
    );
    onChange(next);
  };

  const handleRemoveItem = (idx: number) => {
    if (items.length <= 1) return;
    onChange(items.filter((_, i) => i !== idx));
  };

  return (
    <div className="space-y-2.5">
      <div className="flex items-center justify-between">
        <span className="text-[11px] font-mono font-semibold text-foreground flex items-center gap-1.5">
          <Package className="w-3.5 h-3.5 text-amber-400" />
          <span>{title}</span>
        </span>
        <span className="text-[10px] font-mono text-muted-foreground">
          {items.length} ítem(s)
        </span>
      </div>

      {/* Buscador para agregar productos */}
      <div className="relative" ref={containerRef}>
        <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-2.5 top-2.5 pointer-events-none" />
        <input
          type="text"
          value={searchTerm}
          onFocus={() => {
            if (results.length > 0) setDropdownOpen(true);
          }}
          onChange={(e) => setSearchTerm(e.target.value)}
          placeholder="Buscar producto por nombre o SKU para agregar..."
          className="w-full pl-8 pr-3 py-1.5 bg-[#0d121c] border border-card-border rounded text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:border-amber-500"
        />

        {dropdownOpen && (searchTerm.trim().length > 0) && (
          <div className="absolute z-50 left-0 right-0 mt-1 max-h-52 overflow-y-auto rounded-lg border border-card-border bg-[#0b1019] shadow-2xl divide-y divide-card-border/40">
            {searching ? (
              <div className="p-2.5 text-[11px] font-mono text-muted-foreground text-center">
                Buscando en inventario...
              </div>
            ) : results.length === 0 ? (
              <div className="p-2.5 text-[11px] font-mono text-muted-foreground text-center">
                Sin coincidencias para &ldquo;{searchTerm}&rdquo;
              </div>
            ) : (
              results.map((prod) => {
                const stock = prod.stockItem ? Number(prod.stockItem.currentStock) : null;
                const reserved = prod.stockItem ? Number(prod.stockItem.reservedStock) : 0;
                return (
                  <button
                    key={prod.id}
                    type="button"
                    onClick={() => handleAddProduct(prod)}
                    className="w-full px-3 py-2 text-left hover:bg-amber-500/10 flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-foreground truncate">{prod.name}</div>
                      <div className="text-[10px] font-mono text-muted-foreground flex items-center gap-2">
                        <span>{prod.sku}</span>
                        <span>•</span>
                        <span>{prod.unitOfMeasure}</span>
                        {stock !== null && (
                          <>
                            <span>•</span>
                            <span className={stock - reserved > 0 ? 'text-emerald-400' : 'text-amber-400'}>
                              Disp: {stock - reserved}
                            </span>
                          </>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-xs font-mono font-bold text-amber-300">
                        {formatCurrencyPYG(Number(prod.salePrice))}
                      </span>
                      <Plus className="w-3.5 h-3.5 text-emerald-400" />
                    </div>
                  </button>
                );
              })
            )}
          </div>
        )}
      </div>

      {/* Lista editable de ítems */}
      <div className="border border-card-border rounded-lg overflow-hidden divide-y divide-card-border/40 bg-[#0b0e14]/60">
        {items.map((item, idx) => {
          const lineTotal = Math.round((Number(item.quantity) || 0) * (Number(item.unitPrice) || 0));
          return (
            <div key={`${item.productId}-${idx}`} className="p-2.5 space-y-1.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-foreground leading-snug">{item.name}</div>
                  <div className="text-[10px] font-mono text-muted-foreground">
                    {item.sku ? `${item.sku} • ` : ''}{item.unitOfMeasure || 'UNID'}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => handleRemoveItem(idx)}
                  disabled={items.length <= 1}
                  title={
                    items.length <= 1
                      ? 'La reserva debe tener al menos 1 producto'
                      : 'Quitar este producto de la reserva'
                  }
                  className={`p-1 rounded transition-colors shrink-0 ${
                    items.length <= 1
                      ? 'text-muted-foreground/30 cursor-not-allowed'
                      : 'text-red-400 hover:bg-red-500/15'
                  }`}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2 items-end font-mono text-[11px]">
                <div>
                  <label className="block text-[10px] text-muted-foreground mb-0.5">Cantidad</label>
                  <input
                    type="number"
                    step="any"
                    min="0.001"
                    value={item.quantity || ''}
                    onChange={(e) => handleQuantityChange(idx, e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded px-2 py-1 text-foreground text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div>
                  <label className="block text-[10px] text-muted-foreground mb-0.5">Precio Unit.</label>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    value={item.unitPrice}
                    onChange={(e) => handleUnitPriceChange(idx, e.target.value)}
                    className="w-full bg-[#0d121c] border border-card-border rounded px-2 py-1 text-foreground text-xs focus:outline-none focus:border-amber-500"
                  />
                </div>
                <div className="text-right">
                  <div className="text-[10px] text-muted-foreground mb-0.5">Subtotal</div>
                  <div className="text-xs font-bold text-foreground py-1">
                    {formatCurrencyPYG(lineTotal)}
                  </div>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
