import { useEffect, useState } from 'react';
import { Printer, Receipt, UtensilsCrossed, X } from 'lucide-react';
import type { Language, OrderRecord } from '../types';
import { formatNpr } from '../utils/pricing';
import { ORDER_STATUS_LABELS, t } from '../utils/i18n';

interface ThermalReceiptModalProps {
  order: OrderRecord;
  initialMode?: 'kot' | 'bill';
  allowKot?: boolean;
  shopAddress?: string;
  shopPhone?: string;
  lang?: Language;
  onClose: () => void;
}

export function ThermalReceiptModal({
  order,
  initialMode = 'kot',
  allowKot = true,
  shopAddress = 'Adarsh Nagar, Birgunj, Parsa',
  shopPhone = '+977-9801151000',
  lang = 'en',
  onClose,
}: ThermalReceiptModalProps) {
  const [mode, setMode] = useState<'kot' | 'bill'>(allowKot ? initialMode : 'bill');

  useEffect(() => {
    const cleanup = () => {
      document.body.classList.remove('print-thermal');
    };
    window.addEventListener('afterprint', cleanup);
    return () => {
      cleanup();
      window.removeEventListener('afterprint', cleanup);
    };
  }, []);

  const handlePrint80mm = () => {
    document.body.classList.add('print-thermal');
    setTimeout(() => {
      window.print();
    }, 60);
  };

  const totalCups = order.items.reduce((sum, i) => sum + i.quantity, 0);
  const couponOnlyDiscount = Math.max(
    0,
    order.discountNpr - (order.bulkDiscountNpr ?? 0) - (order.loyaltyDiscountNpr ?? 0),
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-4 thermal-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={mode === 'kot' ? '80mm Kitchen Order Ticket' : '80mm Customer Thermal Bill'}
    >
      <div className="bg-[#FAF8F4] rounded-2xl border border-[#E2D8C7] max-w-md w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl thermal-modal-shell">
        {/* Controls (Hidden in Print) */}
        <div className="px-5 py-3.5 bg-white border-b border-[#E6DEC8] flex items-center justify-between gap-2 no-print">
          {allowKot ? (
            <div className="inline-flex p-0.5 rounded-lg bg-[#EFE8DC] text-xs font-medium">
              <button
                type="button"
                onClick={() => setMode('kot')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 ${
                  mode === 'kot' ? 'bg-white text-[#231710] shadow-xs font-semibold' : 'text-[#6B584B]'
                }`}
              >
                <UtensilsCrossed className="w-3.5 h-3.5" />
                Kitchen KOT
              </button>
              <button
                type="button"
                onClick={() => setMode('bill')}
                className={`px-3 py-1.5 rounded-md inline-flex items-center gap-1.5 ${
                  mode === 'bill' ? 'bg-white text-[#231710] shadow-xs font-semibold' : 'text-[#6B584B]'
                }`}
              >
                <Receipt className="w-3.5 h-3.5" />
                80mm Bill
              </button>
            </div>
          ) : (
            <div className="inline-flex items-center gap-2 text-xs font-semibold text-[#231710]">
              <Receipt className="w-4 h-4 text-[#2D5A3D]" />
              80mm Customer Bill
            </div>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close print preview"
            className="p-1.5 rounded-lg text-[#6B584B] hover:bg-[#F2EDE4]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 80mm Printable Sheet */}
        <div className="flex-1 overflow-y-auto p-5 flex justify-center bg-[#EFE8DC]/60 thermal-scroll-wrap">
          <div className="thermal-ticket-sheet w-[78mm] bg-white text-[#111111] font-mono text-[11px] leading-snug p-4 border border-dashed border-[#C7B9A5] shadow-xs">
            {mode === 'kot' ? (
              <div className="space-y-2.5">
                <div className="text-center border-b border-dashed border-black pb-2">
                  <p className="text-sm font-bold tracking-wider">*** KITCHEN KOT ***</p>
                  <p className="text-xs font-bold mt-0.5">SIYA CHIYA · BIRGUNJ</p>
                  <p className="text-[10px]">{new Date(order.createdAt).toLocaleString()}</p>
                </div>

                <div className="flex items-center justify-between text-xs font-bold border-b border-dashed border-black pb-2">
                  <span>{order.orderNumber}</span>
                  <span>{totalCups} ITEMS</span>
                </div>

                {order.isScheduled && order.scheduledFor && (
                  <div className="p-1.5 border border-black text-center font-bold text-xs">
                    SCHEDULED: {order.scheduledFor}
                  </div>
                )}

                <div className="text-[11px] border-b border-dashed border-black pb-2 space-y-0.5">
                  <p>
                    <strong>Zone:</strong> {order.zoneName}
                  </p>
                  <p>
                    <strong>Customer:</strong> {order.customerName}
                  </p>
                </div>

                <div className="space-y-2.5 border-b border-dashed border-black pb-2.5">
                  {order.items.map((item, idx) => (
                    <div key={idx} className="space-y-0.5">
                      <p className="text-xs font-bold">
                        {item.quantity}x {item.historicalProductName}
                      </p>
                      <p className="text-[11px] pl-3">
                        Size: <strong>{item.historicalVariantLabel}</strong>
                      </p>
                      {item.customizationsSummary && (
                        <p className="text-[11px] pl-3 font-bold uppercase">
                          &gt; {item.customizationsSummary}
                        </p>
                      )}
                    </div>
                  ))}
                </div>

                {order.deliveryInstructions && (
                  <div className="border-b border-dashed border-black pb-2">
                    <p className="font-bold">NOTE:</p>
                    <p>{order.deliveryInstructions}</p>
                  </div>
                )}

                <p className="text-center text-[10px] pt-1">
                  Brew Fresh · Seal Lid Tightly
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <div className="text-center border-b border-dashed border-black pb-2">
                  <p className="text-sm font-bold">SIYA CHIYA</p>
                  <p className="text-[10px]">{shopAddress}</p>
                  <p className="text-[10px]">Tel: {shopPhone}</p>
                  <p className="text-[10px] mt-1">{t('tagline', lang)}</p>
                </div>

                <div className="border-b border-dashed border-black pb-2 space-y-0.5 text-[10px]">
                  <div className="flex justify-between">
                    <span>{t('receiptOrderNo', lang)}:</span>
                    <span className="font-bold">{order.orderNumber}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Date:</span>
                    <span>{new Date(order.createdAt).toLocaleString()}</span>
                  </div>
                  <div className="flex justify-between">
                    <span>Status:</span>
                    <span>{ORDER_STATUS_LABELS[order.status]?.[lang] || order.status}</span>
                  </div>
                  {order.isScheduled && order.scheduledFor && (
                    <div className="flex justify-between font-bold">
                      <span>{t('scheduledSlot', lang)}:</span>
                      <span>{order.scheduledFor}</span>
                    </div>
                  )}
                  <p className="pt-1">
                    <strong>{order.customerName}</strong> ({order.customerPhone})
                  </p>
                  <p>
                    {order.deliveryAddress}, {order.areaTole} ({order.zoneName})
                  </p>
                </div>

                <table className="w-full text-[10px] border-b border-dashed border-black pb-2">
                  <thead>
                    <tr className="border-b border-dashed border-black text-left">
                      <th className="py-1 pr-2 font-bold">Item</th>
                      <th className="py-1 px-2 text-right font-bold whitespace-nowrap">Qty</th>
                      <th className="py-1 pl-2 text-right font-bold whitespace-nowrap">NPR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {order.items.map((item, idx) => (
                      <tr key={idx} className="align-top">
                        <td className="py-1 pr-2">
                          <div className="font-bold">{item.historicalProductName}</div>
                          <div className="text-[9px]">
                            {item.historicalVariantLabel}
                            {item.customizationsSummary ? ` · ${item.customizationsSummary}` : ''}
                          </div>
                        </td>
                        <td className="py-1 px-2 text-right tabular-nums whitespace-nowrap">{item.quantity}</td>
                        <td className="py-1 pl-2 text-right tabular-nums whitespace-nowrap">
                          {item.lineTotalNpr.toLocaleString('en-NP')}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                <div className="space-y-1 text-[11px] border-b border-dashed border-black pb-2">
                  <div className="flex justify-between">
                    <span>{t('subtotal', lang)}</span>
                    <span className="tabular-nums">{formatNpr(order.subtotalNpr)}</span>
                  </div>
                  {(order.bulkDiscountNpr ?? 0) > 0 && (
                    <div className="flex justify-between">
                      <span>{t('bulkDiscount', lang)}</span>
                      <span className="tabular-nums">-{formatNpr(order.bulkDiscountNpr ?? 0)}</span>
                    </div>
                  )}
                  {couponOnlyDiscount > 0 && (
                    <div className="flex justify-between">
                      <span>
                        {t('couponDiscount', lang)}
                        {order.couponCode ? ` (${order.couponCode})` : ''}
                      </span>
                      <span className="tabular-nums">-{formatNpr(couponOnlyDiscount)}</span>
                    </div>
                  )}
                  {(order.loyaltyDiscountNpr ?? 0) > 0 && (
                    <div className="flex justify-between">
                      <span>{t('loyaltyDiscount', lang)}</span>
                      <span className="tabular-nums">-{formatNpr(order.loyaltyDiscountNpr ?? 0)}</span>
                    </div>
                  )}
                  {order.deliveryChargeNpr > 0 && (
                    <div className="flex justify-between">
                      <span>{t('deliveryCharge', lang)}</span>
                      <span className="tabular-nums">
                        {formatNpr(order.deliveryChargeNpr)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between font-bold text-xs pt-1 border-t border-dashed border-black">
                    <span>{t('grandTotal', lang)}</span>
                    <span className="tabular-nums">{formatNpr(order.grandTotalNpr)}</span>
                  </div>
                </div>

                <div className="text-[10px] space-y-0.5 text-center pt-1">
                  <p>
                    Payment: <strong>{order.paymentMethod.replace(/_/g, ' ')}</strong> (
                    {order.paymentStatus.replace(/_/g, ' ')})
                  </p>
                  <p className="pt-1">{t('thankYouReceipt', lang)}</p>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Print Footer */}
        <div className="px-5 py-3.5 bg-white border-t border-[#E6DEC8] flex items-center justify-end gap-2.5 no-print">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-lg border border-[#D8CCB8] text-xs font-medium text-[#5C4B3E] hover:bg-[#FAF8F4]"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handlePrint80mm}
            className="px-4 py-2 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Printer className="w-4 h-4" />
            Print 80mm {mode === 'kot' ? 'KOT' : 'Bill'}
          </button>
        </div>
      </div>
    </div>
  );
}
