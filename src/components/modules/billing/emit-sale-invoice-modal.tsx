'use client';

import React, { useState, useEffect } from 'react';
import {
  X,
  ShieldCheck,
  Search,
  Loader2,
  CheckCircle2,
  AlertCircle,
  PackageCheck,
} from 'lucide-react';
import { formatCurrencyPYG } from '@/shared/utils/currency';
import { validateParaguayRuc } from '@/shared/utils/ruc-validator';
import { useCustomDialog } from '@/components/common/custom-dialog-provider';

interface EmitSaleInvoiceModalProps {
  sale: any | null;
  isOpen: boolean;
  onClose: () => void;
  onInvoiced: (updatedSale: any) => void;
}

export function EmitSaleInvoiceModal({
  sale,
  isOpen,
  onClose,
  onInvoiced,
}: EmitSaleInvoiceModalProps) {
  const { alert: customAlert } = useCustomDialog();
  const [customerRuc, setCustomerRuc] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [lookupFeedback, setLookupFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  useEffect(() => {
    if (sale) {
      const rawRuc = String(sale.customerRuc || '').trim();
      // Si salió con código ocasional OC-, dejar campo limpio para facilitar cargar su RUC/CI real
      setCustomerRuc(rawRuc.startsWith('OC-') ? '' : rawRuc);
      setCustomerName(sale.customerName || '');
      setCustomerAddress(sale.customerAddress || sale.project?.address || '');
      setLookupFeedback(null);
    }
  }, [sale]);

  if (!isOpen || !sale) return null;

  const rucCheck = validateParaguayRuc(customerRuc);
  const isAnonymous = customerRuc.trim() === '44444401-7';
  const saleDateStr = (() => {
    try {
      return new Date(sale.createdAt).toLocaleDateString('es-PY', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    } catch {
      return '';
    }
  })();

  const handleDnitLookup = async () => {
    const doc = customerRuc.trim();
    if (!doc || doc.length < 4) return;
    setLookingUp(true);
    setLookupFeedback(null);
    try {
      const res = await fetch(`/api/v1/billing/customers/lookup?doc=${encodeURIComponent(doc)}`);
      const json = await res.json();
      if (json.success && json.data) {
        const d = json.data;
        if (d.found) {
          setCustomerRuc(d.ruc);
          setCustomerName(d.name);
          if (d.address && !customerAddress) setCustomerAddress(d.address);
          setLookupFeedback({ ok: true, msg: d.message });
        } else {
          setLookupFeedback({ ok: false, msg: d.message });
        }
      } else {
        setLookupFeedback({ ok: false, msg: json.error?.message || 'No se pudo consultar el documento.' });
      }
    } catch {
      setLookupFeedback({ ok: false, msg: 'Error de conexión al consultar DNIT.' });
    } finally {
      setLookingUp(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    const cleanRuc = customerRuc.trim();
    const cleanName = customerName.trim();

    if (!cleanRuc) {
      await customAlert({
        title: 'RUC Requerido',
        message: 'Ingresá el RUC o C.I. con Dígito Verificador (o elegí Consumidor Final 44444401-7).',
        variant: 'warning',
      });
      return;
    }

    if (!isAnonymous && !rucCheck.isValid) {
      await customAlert({
        title: 'RUC Inválido',
        message: 'El RUC debe tener su Dígito Verificador válido (ej: 80012345-6).',
        variant: 'warning',
      });
      return;
    }

    if (!isAnonymous && (!cleanName || cleanName.toLowerCase() === 'sin nombre (consumidor final)')) {
      await customAlert({
        title: 'Razón Social Requerida',
        message: 'Ingresá el Nombre o Razón Social del cliente para emitir la factura.',
        variant: 'warning',
      });
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch(`/api/v1/billing/sales/${sale.id}/invoice`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customerRuc: cleanRuc,
          customerName: cleanName || 'Sin Nombre (Consumidor Final)',
          customerAddress: customerAddress.trim() || null,
        }),
      });
      const json = await res.json();
      if (json.success && json.data) {
        onInvoiced(json.data);
      } else {
        await customAlert({
          title: 'No se pudo emitir la factura',
          message: json.error?.message || 'Ocurrió un error al emitir la Factura Electrónica.',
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

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/80 backdrop-blur-sm p-4">
      <div className="bg-card border border-primary/30 rounded-xl shadow-2xl max-w-lg w-full overflow-hidden">
        <div className="px-5 py-4 border-b border-card-border bg-[#0b0e14] flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-primary/15 border border-primary/30 text-primary">
              <ShieldCheck className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">
                Emitir Factura Posterior &bull; {sale.saleNumber}
              </h3>
              <p className="text-[11px] font-mono text-muted-foreground">
                Total: <strong className="text-emerald-400">{formatCurrencyPYG(Number(sale.grandTotal || 0))}</strong>
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1 rounded text-muted-foreground hover:text-foreground"
            title="Cerrar"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4 text-xs">
          <div className="p-3 rounded-lg bg-cyan-500/10 border border-cyan-500/30 text-cyan-200 flex items-start gap-2.5 leading-relaxed">
            <PackageCheck className="w-4 h-4 text-cyan-400 shrink-0 mt-0.5" />
            <span>
              <strong>Sin doble descuento de stock:</strong> El stock de esta venta ya salió del sistema el{' '}
              <strong>{saleDateStr}</strong> al confirmarse el acuse. Al emitir esta factura no se vuelve a descontar mercadería ni se duplica el cobro en caja, y el botón desaparecerá para evitar emitir dos veces.
            </span>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-[11px] font-mono text-muted-foreground font-semibold">
                RUC / C.I. con Dígito Verificador *
              </label>
              <button
                type="button"
                onClick={() => {
                  setCustomerRuc('44444401-7');
                  setCustomerName('Sin Nombre (Consumidor Final)');
                  setLookupFeedback(null);
                }}
                className="text-[10px] font-mono text-primary hover:underline"
              >
                Usar Consumidor Final (44444401-7)
              </button>
            </div>
            <div className="flex gap-1.5">
              <input
                type="text"
                value={customerRuc}
                onChange={(e) => {
                  setCustomerRuc(e.target.value);
                  setLookupFeedback(null);
                }}
                placeholder="Ej: 80134022-5 o 4512345-2"
                className="flex-1 bg-[#0d121c] border border-card-border rounded-md px-3 py-2 font-mono font-bold text-foreground focus:outline-none focus:border-primary"
              />
              <button
                type="button"
                onClick={handleDnitLookup}
                disabled={lookingUp}
                className="px-3 py-2 rounded-md bg-primary/15 border border-primary/40 text-primary hover:bg-primary/25 font-mono font-semibold flex items-center gap-1.5 shrink-0"
              >
                {lookingUp ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
                <span>DNIT</span>
              </button>
            </div>
            {customerRuc.trim() && !isAnonymous && (
              <p className={`text-[10px] font-mono mt-1 ${rucCheck.isValid ? 'text-emerald-400' : 'text-amber-400'}`}>
                {rucCheck.isValid ? 'RUC válido con Dígito Verificador correcto.' : 'Formato esperado: XXXXXX-DV'}
              </p>
            )}
          </div>

          {lookupFeedback && (
            <div
              className={`px-3 py-2 rounded-md text-[11px] flex items-center gap-1.5 border ${
                lookupFeedback.ok
                  ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
              }`}
            >
              {lookupFeedback.ok ? (
                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>{lookupFeedback.msg}</span>
            </div>
          )}

          <div>
            <label className="block text-[11px] font-mono text-muted-foreground mb-1 font-semibold">
              Nombre / Razón Social Oficial *
            </label>
            <input
              type="text"
              value={customerName}
              onChange={(e) => setCustomerName(e.target.value)}
              placeholder="Razón Social para la Factura"
              className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-2 text-foreground font-semibold focus:outline-none focus:border-primary"
            />
          </div>

          <div>
            <label className="block text-[11px] font-mono text-muted-foreground mb-1 font-semibold">
              Dirección (Opcional)
            </label>
            <input
              type="text"
              value={customerAddress}
              onChange={(e) => setCustomerAddress(e.target.value)}
              placeholder="Dirección del cliente u obra"
              className="w-full bg-[#0d121c] border border-card-border rounded-md px-3 py-2 text-foreground focus:outline-none focus:border-primary"
            />
          </div>

          <div className="flex justify-end gap-2 pt-3 border-t border-card-border">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="px-3.5 py-2 rounded-lg border border-card-border text-muted-foreground hover:text-foreground text-xs font-medium"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-primary hover:bg-primary-hover text-white text-xs font-semibold flex items-center gap-1.5 shadow disabled:opacity-50"
            >
              {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              <span>{submitting ? 'Emitiendo Factura...' : 'Emitir Factura SIFEN'}</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
