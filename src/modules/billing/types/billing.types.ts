import { PaymentCondition, PaymentMethod, VatRate } from '@prisma/client';
import type { PaymentSplitItem } from '@/shared/utils/payment-breakdown';

export interface CreateSaleItemInput {
  productId: string;
  quantity: number;
  unitPrice: number;
  discount?: number;
  vatRate: VatRate;
}

export interface CreateSaleInput {
  userId: string;
  cashShiftId?: string | null;
  customerName: string;
  customerRuc: string;
  customerEmail?: string | null;
  customerAddress?: string | null;
  googleMapsUrl?: string | null;
  isQuotation?: boolean;
  paymentCondition: PaymentCondition;
  paymentMethod: PaymentMethod;
  paymentReference?: string | null;
  paymentBreakdown?: PaymentSplitItem[] | null;
  creditTermDays?: number;
  projectId?: string | null;
  driverId?: string | null;
  helperIds?: string[];
  vehiclePlate?: string | null;
  deliveryStatus?: string;
  deliveryNotes?: string | null;
  isScheduled?: boolean;
  scheduledDeliveryDate?: Date | string | null;
  deliveryTimeSlot?: string | null;
  downPayment?: number;
  balanceDue?: number;
  secondaryDriverId?: string | null;
  secondaryHelperIds?: string[];
  secondaryVehiclePlate?: string | null;
  items: CreateSaleItemInput[];
  issueInvoiceImmediately?: boolean;
}

export interface SaleFilterParams {
  search?: string;
  status?: string;
  startDate?: Date;
  endDate?: Date;
  page?: number;
  limit?: number;
}

