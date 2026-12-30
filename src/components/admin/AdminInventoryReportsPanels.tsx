import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Download, Printer } from 'lucide-react';
import { formatNpr } from '../../utils/pricing';
import { COMPENSATION_MODE_LABELS, type CompensationMode } from '../../utils/payroll';
import { apiRequest } from '../../lib/api';

export interface InventoryItem {
  id: number;
  name: string;
  category: string;
  unit: string;
  currentStock: number;
  lowStockThreshold: number;
  unitCostNpr: number;
  consumptionPerCup: number;
  appliesToAllBeverages: boolean;
}

export function AdminInventoryPanel({
  items,
  onReload,
}: {
  items: InventoryItem[];
  onReload: () => Promise<void>;
}) {
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Spices');
  const [unit, setUnit] = useState('grams');
  const [currentStock, setCurrentStock] = useState('1000');
  const lowThreshold = '200';
  const [adjustById, setAdjustById] = useState<Record<number, string>>({});

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiRequest('/api/admin/inventory', {
      method: 'POST',
      requireToken: true,
      body: JSON.stringify({
        name,
        category,
        unit,
        currentStock: Number(currentStock),
        lowStockThreshold: Number(lowThreshold),
      }),
    });
    setName('');
    await onReload();
  };

  const handleAdjust = async (id: number, sign: 1 | -1) => {
    const raw = Number(adjustById[id] || 100);
    if (!raw) return;
    await apiRequest(`/api/admin/inventory/${id}/adjust`, {
      method: 'PATCH',
      requireToken: true,
      body: JSON.stringify({
        changeAmount: sign * Math.abs(raw),
        notes: sign > 0 ? 'Admin restock' : 'Admin manual deduction',
      }),
    });
    setAdjustById((p) => ({ ...p, [id]: '' }));
    await onReload();
  };

  return (
    <div className="space-y-6">
      <form onSubmit={handleAdd} className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-3">
        <h2 className="font-sans text-base font-semibold text-[#231710]">Add Ingredient / Supply</h2>
        <div className="grid grid-cols-1 sm:grid-cols-6 gap-2.5">
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Item Name (e.g. Cinnamon)"
            className="sm:col-span-2 px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="Category"
            className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="text"
            value={unit}
            onChange={(e) => setUnit(e.target.value)}
            placeholder="Unit (grams/ml/pcs)"
            className="px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <input
            type="number"
            value={currentStock}
            onChange={(e) => setCurrentStock(e.target.value)}
            placeholder="Opening Stock"
            className="px-3 py-2 text-xs font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
          <button type="submit" className="px-3 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold">
            Add Supply
          </button>
        </div>
      </form>

      <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-[#EFE8DC] text-left text-xs text-[#6B584B]">
                <th className="py-3 px-5">Ingredient / Supply</th>
                <th className="py-3 px-4 text-right">Current Stock</th>
                <th className="py-3 px-4 text-right">Low Alert</th>
                <th className="py-3 px-4 text-right">Auto / Cup</th>
                <th className="py-3 px-5 text-right">Restock / Adjust</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F4EFE6]">
              {items.map((item) => {
                const isLow = item.currentStock <= item.lowStockThreshold;
                return (
                  <tr key={item.id} className={isLow ? 'bg-[#FDF6F0]' : ''}>
                    <td className="py-3 px-5">
                      <p className="font-medium text-[#231710] flex items-center gap-1.5">
                        {isLow && <AlertTriangle className="w-4 h-4 text-[#C25E00]" />}
                        {item.name}
                      </p>
                      <p className="text-xs text-[#6B584B]">{item.category}</p>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-[#231710]">
                      {item.currentStock} {item.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#6B584B]">
                      ≤ {item.lowStockThreshold} {item.unit}
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-[#6B584B]">
                      {item.consumptionPerCup > 0 ? `${item.consumptionPerCup} ${item.unit}` : 'Manual'}
                    </td>
                    <td className="py-3 px-5 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <input
                          type="number"
                          value={adjustById[item.id] || ''}
                          onChange={(e) => setAdjustById((p) => ({ ...p, [item.id]: e.target.value }))}
                          placeholder="100"
                          className="w-20 px-2 py-1 text-xs font-mono rounded border border-[#D8CCB8] bg-white"
                        />
                        <button
                          type="button"
                          onClick={() => handleAdjust(item.id, 1)}
                          className="px-2.5 py-1 rounded bg-[#2D5A3D] text-white text-xs font-semibold"
                        >
                          + Add
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdjust(item.id, -1)}
                          className="px-2.5 py-1 rounded border border-[#D8CCB8] text-[#3B2314] text-xs font-semibold"
                        >
                          − Use
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

interface ReportData {
  range: string;
  summary: {
    orderCount: number;
    activeOrderCount: number;
    deliveredCount: number;
    cancelledCount: number;
    totalRevenueNpr: number;
    totalChaiSubtotalNpr?: number;
    totalDeliveryFeeNpr: number;
    totalDiscountNpr: number;
    averageOrderValueNpr: number;
  };
  payrollSummary?: {
    totalAccruedSalaryNpr: number;
    totalAccruedDeliveryCommNpr: number;
    totalAccruedChaiCommNpr: number;
    totalRiderPayrollCostNpr: number;
    totalPaidPayoutsNpr: number;
    netRevenueAfterDeliveryPayrollNpr: number;
    deliveryCostPercentOfRevenue: number;
  };
  riderPerformance?: Array<{
    riderId: number;
    riderName: string;
    riderPhone: string;
    compensationMode: CompensationMode;
    deliveredOrders: number;
    cupsDelivered: number;
    chaiSalesNpr: number;
    deliveryFeesCollectedNpr: number;
    baseSalaryNpr: number;
    deliveryFeeCommissionNpr: number;
    chaiCommissionNpr: number;
    totalAccruedNpr: number;
    paidInWindowNpr: number;
  }>;
  productSales: Array<{ name: string; category: string; units: number; revenueNpr: number }>;
  categorySales: Array<{ category: string; units: number; revenueNpr: number }>;
  paymentBreakdown: Array<{ method: string; count: number; totalNpr: number }>;
  deliveryPerformance: Array<{ zone: string; total: number; delivered: number; failed: number }>;
}

export function AdminReportsPanel() {
  const [range, setRange] = useState<'daily' | 'weekly' | 'monthly' | 'yearly'>('monthly');
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(false);

  const loadReport = useCallback(async (r: string) => {
    setLoading(true);
    try {
      const data = await apiRequest<ReportData>(`/api/admin/reports?range=${r}`, {
        requireToken: true,
      });
      setReport(data);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadReport(range);
  }, [range, loadReport]);

  const handleExportCsv = () => {
    if (!report) return;
    const rows = [
      ['Siya Chiya Birgunj Sales, Delivery & Payroll Report', `Range: ${report.range}`],
      ['Total Orders', String(report.summary.orderCount)],
      ['Total Revenue (NPR)', String(report.summary.totalRevenueNpr)],
      ['Delivery Charges Collected (NPR)', String(report.summary.totalDeliveryFeeNpr)],
      ['Total Discounts (NPR)', String(report.summary.totalDiscountNpr)],
      ['Average Order Value (NPR)', String(report.summary.averageOrderValueNpr)],
      ...(report.payrollSummary
        ? [
            ['Rider Salaries Accrued (NPR)', String(report.payrollSummary.totalAccruedSalaryNpr)],
            ['Delivery Charge Commissions (NPR)', String(report.payrollSummary.totalAccruedDeliveryCommNpr)],
            ['Chai Rate Commissions (NPR)', String(report.payrollSummary.totalAccruedChaiCommNpr)],
            ['Total Rider Payroll Cost (NPR)', String(report.payrollSummary.totalRiderPayrollCostNpr)],
            ['Net Revenue After Delivery Payroll (NPR)', String(report.payrollSummary.netRevenueAfterDeliveryPayrollNpr)],
          ]
        : []),
      [],
      ['Rider Payroll & Commission Performance'],
      [
        'Rider',
        'Pay Mode',
        'Orders',
        'Cups',
        'Base Salary',
        'Delivery Comm',
        'Chai Comm',
        'Total Accrued',
        'Paid in Period',
      ],
      ...(report.riderPerformance ?? []).map((r) => [
        r.riderName,
        r.compensationMode,
        String(r.deliveredOrders),
        String(r.cupsDelivered),
        String(r.baseSalaryNpr),
        String(r.deliveryFeeCommissionNpr),
        String(r.chaiCommissionNpr),
        String(r.totalAccruedNpr),
        String(r.paidInWindowNpr),
      ]),
      [],
      ['Product Name', 'Category', 'Units Sold', 'Revenue (NPR)'],
      ...report.productSales.map((p) => [p.name, p.category, String(p.units), String(p.revenueNpr)]),
      [],
      ['Payment Method', 'Orders', 'Total (NPR)'],
      ...report.paymentBreakdown.map((p) => [p.method, String(p.count), String(p.totalNpr)]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `siya-chiya-${report.range}-report.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex p-1 bg-[#EFE8DC] rounded-lg text-xs font-medium">
          {(['daily', 'weekly', 'monthly', 'yearly'] as const).map((r) => (
            <button
              key={r}
              type="button"
              onClick={() => setRange(r)}
              className={`px-3.5 py-1.5 rounded-md capitalize ${
                range === r ? 'bg-white text-[#231710] shadow-xs' : 'text-[#6B584B]'
              }`}
            >
              {r}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2 no-print">
          <button
            type="button"
            onClick={handleExportCsv}
            className="px-4 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            Export Excel / CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="px-4 py-2 rounded-lg border border-[#D8CCB8] bg-white text-xs font-semibold text-[#231710] inline-flex items-center gap-1.5"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / Save PDF
          </button>
        </div>
      </div>

      {loading || !report ? (
        <p className="text-sm text-[#6B584B]">Calculating analytics from PostgreSQL...</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
              <p className="text-xs text-[#6B584B]">Period Revenue</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#231710] mt-1">
                {formatNpr(report.summary.totalRevenueNpr)}
              </p>
              <p className="text-[11px] text-[#8B7564] mt-0.5">
                Delivery fees: {formatNpr(report.summary.totalDeliveryFeeNpr)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
              <p className="text-xs text-[#6B584B]">Orders Placed</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#231710] mt-1">
                {report.summary.orderCount}
              </p>
              <p className="text-[11px] text-[#8B7564] mt-0.5">
                {report.summary.deliveredCount} delivered · {report.summary.cancelledCount} cancelled
              </p>
            </div>
            <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
              <p className="text-xs text-[#6B584B]">Rider Payroll & Commission Cost</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#8B5A2B] mt-1">
                {formatNpr(report.payrollSummary?.totalRiderPayrollCostNpr ?? 0)}
              </p>
              <p className="text-[11px] text-[#8B7564] mt-0.5">
                {report.payrollSummary?.deliveryCostPercentOfRevenue ?? 0}% of revenue · Paid{' '}
                {formatNpr(report.payrollSummary?.totalPaidPayoutsNpr ?? 0)}
              </p>
            </div>
            <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
              <p className="text-xs text-[#6B584B]">Net After Delivery Payroll</p>
              <p className="font-mono tabular-nums text-2xl font-semibold text-[#2D5A3D] mt-1">
                {formatNpr(
                  report.payrollSummary?.netRevenueAfterDeliveryPayrollNpr ??
                    report.summary.totalRevenueNpr,
                )}
              </p>
              <p className="text-[11px] text-[#8B7564] mt-0.5">
                Avg order: {formatNpr(report.summary.averageOrderValueNpr)}
              </p>
            </div>
          </div>

          {/* Delivery Rider Salary & Commission Report */}
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="font-sans text-sm font-semibold text-[#231710]">
                  Delivery Partner Salary, Delivery Charge & Chai Commission Report
                </h3>
                <p className="text-xs text-[#6B584B]">
                  Breakdown of fixed salaries, delivery charge shares, and chai rate commissions across all riders.
                </p>
              </div>
              {report.payrollSummary && (
                <div className="text-xs font-mono text-[#4A3B31] flex flex-wrap gap-3">
                  <span>Salaries: {formatNpr(report.payrollSummary.totalAccruedSalaryNpr)}</span>
                  <span>Deliv Comm: {formatNpr(report.payrollSummary.totalAccruedDeliveryCommNpr)}</span>
                  <span>Chai Comm: {formatNpr(report.payrollSummary.totalAccruedChaiCommNpr)}</span>
                </div>
              )}
            </div>

            {!report.riderPerformance || report.riderPerformance.length === 0 ? (
              <p className="text-xs text-[#6B584B]">
                No delivery partners registered yet. Add riders under Birgunj Delivery to track salary & commission performance.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#EFE8DC] text-left text-[#6B584B]">
                      <th className="py-2 pr-3">Rider & Pay Plan</th>
                      <th className="py-2 px-2 text-right">Orders</th>
                      <th className="py-2 px-2 text-right">Cups</th>
                      <th className="py-2 px-2 text-right">Base Salary</th>
                      <th className="py-2 px-2 text-right">Deliv. Comm</th>
                      <th className="py-2 px-2 text-right">Chai Comm</th>
                      <th className="py-2 px-2 text-right">Total Accrued</th>
                      <th className="py-2 pl-2 text-right">Paid</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4EFE6]">
                    {report.riderPerformance.map((r) => (
                      <tr key={r.riderId}>
                        <td className="py-2.5 pr-3">
                          <div className="font-semibold text-[#231710]">{r.riderName}</div>
                          <div className="text-[11px] text-[#6B584B]">
                            {COMPENSATION_MODE_LABELS[r.compensationMode] || r.compensationMode}
                          </div>
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{r.deliveredOrders}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{r.cupsDelivered}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums">{formatNpr(r.baseSalaryNpr)}</td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#2D5A3D]">
                          {formatNpr(r.deliveryFeeCommissionNpr)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums text-[#8B5A2B]">
                          {formatNpr(r.chaiCommissionNpr)}
                        </td>
                        <td className="py-2.5 px-2 text-right font-mono tabular-nums font-semibold text-[#231710]">
                          {formatNpr(r.totalAccruedNpr)}
                        </td>
                        <td className="py-2.5 pl-2 text-right font-mono tabular-nums text-[#2D5A3D]">
                          {formatNpr(r.paidInWindowNpr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="bg-white rounded-xl border border-[#E6DEC8] p-5">
              <h3 className="font-sans text-sm font-semibold text-[#231710] mb-3">Product-Wise Sales</h3>
              {report.productSales.length === 0 ? (
                <p className="text-xs text-[#6B584B]">No orders recorded in this period yet.</p>
              ) : (
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-[#EFE8DC] text-left text-[#6B584B]">
                      <th className="py-2">Product</th>
                      <th className="py-2 text-right">Qty</th>
                      <th className="py-2 text-right">Revenue</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F4EFE6]">
                    {report.productSales.map((p) => (
                      <tr key={p.name}>
                        <td className="py-2 font-medium text-[#231710]">{p.name}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{p.units}</td>
                        <td className="py-2 text-right font-mono tabular-nums">{formatNpr(p.revenueNpr)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-5">
              <div>
                <h3 className="font-sans text-sm font-semibold text-[#231710] mb-3">Payment Methods</h3>
                {report.paymentBreakdown.length === 0 ? (
                  <p className="text-xs text-[#6B584B]">No payment data yet.</p>
                ) : (
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-[#F4EFE6]">
                      {report.paymentBreakdown.map((p) => (
                        <tr key={p.method}>
                          <td className="py-2 font-medium text-[#231710]">{p.method.replace(/_/g, ' ')}</td>
                          <td className="py-2 text-right font-mono tabular-nums">{p.count} orders</td>
                          <td className="py-2 text-right font-mono tabular-nums font-semibold">
                            {formatNpr(p.totalNpr)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>

              <div className="pt-4 border-t border-[#EFE8DC]">
                <h3 className="font-sans text-sm font-semibold text-[#231710] mb-3">Birgunj Zone Delivery Performance</h3>
                {report.deliveryPerformance.length === 0 ? (
                  <p className="text-xs text-[#6B584B]">No deliveries recorded yet.</p>
                ) : (
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-[#F4EFE6]">
                      {report.deliveryPerformance.map((z) => (
                        <tr key={z.zone}>
                          <td className="py-2 font-medium text-[#231710]">{z.zone}</td>
                          <td className="py-2 text-right font-mono tabular-nums">{z.total} total</td>
                          <td className="py-2 text-right font-mono tabular-nums text-[#2D5A3D]">
                            {z.delivered} delivered
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function AdminSettingsPanel({ onSaved }: { onSaved: () => Promise<void> }) {
  const [form, setForm] = useState<Record<string, string>>({});
  const [envStatus, setEnvStatus] = useState<Record<string, boolean>>({});
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    apiRequest<{ settings: Record<string, string>; envStatus: Record<string, boolean> }>(
      '/api/admin/settings',
      { requireToken: true },
    )
      .then((res) => {
        setForm(res.settings);
        setEnvStatus(res.envStatus);
      })
      .catch(() => {});
  }, []);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMsg(null);
    try {
      await apiRequest('/api/admin/settings', {
        method: 'PUT',
        requireToken: true,
        body: JSON.stringify(form),
      });
      setMsg('Business settings saved and updated across the live storefront.');
      await onSaved();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : 'Failed to save settings.');
    } finally {
      setSaving(false);
    }
  };

  const handleQrFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setMsg('Please choose a PNG, JPG, or WebP QR code image.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const maxSide = 600;
        const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return;
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        setForm((p) => ({ ...p, payment_qr_image: dataUrl }));
        setMsg('QR image loaded — click "Save Business Settings" to publish it on checkout.');
      };
      img.src = String(reader.result || '');
    };
    reader.readAsDataURL(file);
  };

  return (
    <form onSubmit={handleSave} className="space-y-6">
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-4">
        <h2 className="font-sans text-base font-semibold text-[#231710]">
          Shop Contact, Location & Storefront Settings
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            ['shop_address', 'Birgunj Shop Address'],
            ['contact_phone', 'Contact Phone Number'],
            ['whatsapp_number', 'WhatsApp Number (with 977)'],
            ['contact_email', 'Contact Email'],
            ['opening_hours', 'Opening Hours'],
            ['promo_banner_text', 'Top Promotional Notice'],
            ['facebook_url', 'Facebook Page URL'],
            ['instagram_url', 'Instagram Page URL'],
            ['map_lat', 'Shop Latitude (GPS)'],
            ['map_lng', 'Shop Longitude (GPS)'],
          ].map(([key, label]) => (
            <div key={key}>
              <label htmlFor={`set-${key}`} className="block text-xs font-medium text-[#4A3B31] mb-1">
                {label}
              </label>
              <input
                id={`set-${key}`}
                type="text"
                value={form[key] || ''}
                onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.value }))}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>
          ))}
        </div>

        <div className="flex flex-wrap gap-6 pt-2 text-xs text-[#4A3B31]">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form['map_confirmed'] === 'true'}
              onChange={(e) => setForm((p) => ({ ...p, map_confirmed: e.target.checked ? 'true' : 'false' }))}
              className="accent-[#2D5A3D]"
            />
            Confirm exact Birgunj shop GPS pin on Contact map
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={form['promo_banner_active'] === 'true'}
              onChange={(e) =>
                setForm((p) => ({ ...p, promo_banner_active: e.target.checked ? 'true' : 'false' }))
              }
              className="accent-[#2D5A3D]"
            />
            Show promotional notice banner on storefront
          </label>
        </div>
      </div>

      {/* Live Shop Open / Busy / Closed & Automatic Discounts */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-4">
        <h3 className="font-sans text-base font-semibold text-[#231710]">
          Shop Status, Busy Hours, Bulk & Loyalty Rules
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <div>
            <label htmlFor="set-shop_status" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Live Shop Mode
            </label>
            <select
              id="set-shop_status"
              value={form['shop_status'] || 'OPEN'}
              onChange={(e) => setForm((p) => ({ ...p, shop_status: e.target.value }))}
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            >
              <option value="OPEN">OPEN (Normal Orders)</option>
              <option value="BUSY">BUSY (Add Extra Prep Time)</option>
              <option value="CLOSED">CLOSED (Pause New Orders)</option>
            </select>
          </div>
          <div>
            <label htmlFor="set-busy_extra_minutes" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Busy Extra Minutes
            </label>
            <input
              id="set-busy_extra_minutes"
              type="number"
              min={5}
              max={60}
              value={form['busy_extra_minutes'] || '15'}
              onChange={(e) => setForm((p) => ({ ...p, busy_extra_minutes: e.target.value }))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>
          <div>
            <label htmlFor="set-loyalty_redeem_max_percent" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Max Loyalty Discount (% of Subtotal)
            </label>
            <input
              id="set-loyalty_redeem_max_percent"
              type="number"
              min={5}
              max={50}
              value={form['loyalty_redeem_max_percent'] || '25'}
              onChange={(e) => setForm((p) => ({ ...p, loyalty_redeem_max_percent: e.target.value }))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>
          <div>
            <label htmlFor="set-bulk_discount_min_cups" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Office Bulk Min Cups
            </label>
            <input
              id="set-bulk_discount_min_cups"
              type="number"
              min={2}
              value={form['bulk_discount_min_cups'] || '10'}
              onChange={(e) => setForm((p) => ({ ...p, bulk_discount_min_cups: e.target.value }))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>
          <div>
            <label htmlFor="set-bulk_discount_percent" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Office Bulk Discount (%)
            </label>
            <input
              id="set-bulk_discount_percent"
              type="number"
              min={0}
              max={40}
              value={form['bulk_discount_percent'] || '10'}
              onChange={(e) => setForm((p) => ({ ...p, bulk_discount_percent: e.target.value }))}
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>
          <div>
            <label htmlFor="set-shop_status_message" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Custom Busy / Closed Notice
            </label>
            <input
              id="set-shop_status_message"
              type="text"
              value={form['shop_status_message'] || ''}
              onChange={(e) => setForm((p) => ({ ...p, shop_status_message: e.target.value }))}
              placeholder="e.g. Back at 4:00 PM for evening tea!"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>
        </div>
      </div>

      {/* Direct Nepal Payments — Admin Can Add, Edit, or Toggle Anytime */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-4">
        <div>
          <h3 className="font-sans text-base font-semibold text-[#231710]">
            Direct Nepal Payments (Change Anytime — No API Keys Needed)
          </h3>
          <p className="text-xs text-[#6B584B] mt-1">
            Turn any payment method ON or OFF anytime, and add or update your eSewa ID, Khalti ID, Bank details, or QR code whenever you want. Changes go live on checkout immediately.
          </p>
        </div>

        <div className="p-3.5 rounded-lg border border-[#EFE8DC] bg-[#FAF8F4] space-y-2">
          <p className="text-xs font-semibold text-[#231710]">Active Payment Options at Checkout</p>
          <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-[#4A3B31]">
            {[
              ['enable_cod', 'Cash on Delivery (COD)'],
              ['enable_fonepay_qr', 'Scan & Pay QR'],
              ['enable_esewa', 'eSewa Wallet'],
              ['enable_khalti', 'Khalti Wallet'],
              ['enable_bank_transfer', 'Bank Transfer'],
            ].map(([key, label]) => (
              <label key={key} className="flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form[key] !== 'false'}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, [key]: e.target.checked ? 'true' : 'false' }))
                  }
                  className="accent-[#2D5A3D]"
                />
                {label}
              </label>
            ))}
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {[
            ['payment_account_name', 'Account / Shop Name (shown at checkout)'],
            ['fonepay_merchant_label', 'Fonepay / QR Display Label'],
            ['esewa_id', 'Your eSewa Number / ID (Optional)'],
            ['khalti_id', 'Your Khalti Number / ID (Optional)'],
          ].map(([key, label]) => (
            <div key={key}>
              <label htmlFor={`set-${key}`} className="block text-xs font-medium text-[#4A3B31] mb-1">
                {label}
              </label>
              <input
                id={`set-${key}`}
                type="text"
                value={form[key] || ''}
                onChange={(e) => setForm((p) => ({ ...p, [key]: e.target.value }))}
                placeholder={key.includes('_id') ? 'e.g. 98XXXXXXXX' : ''}
                className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>
          ))}
        </div>

        <div>
          <label htmlFor="set-bank_transfer_details" className="block text-xs font-medium text-[#4A3B31] mb-1">
            Nepal Bank Transfer Details (Bank Name, Account Name, Account Number, Branch)
          </label>
          <textarea
            id="set-bank_transfer_details"
            rows={2}
            value={form['bank_transfer_details'] || ''}
            onChange={(e) => setForm((p) => ({ ...p, bank_transfer_details: e.target.value }))}
            placeholder="e.g. NIC Asia Bank · Siya Chiya Birgunj · A/C: 0123456789012345 · Adarsh Nagar Branch"
            className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
        </div>

        <div className="p-4 rounded-lg border border-[#EFE8DC] bg-[#FAF8F4] flex flex-col sm:flex-row items-start sm:items-center gap-4">
          {form['payment_qr_image'] ? (
            <img
              src={form['payment_qr_image']}
              alt="Shop Payment QR preview"
              className="w-28 h-28 object-contain rounded-lg border border-[#D8CCB8] bg-white p-1 shrink-0"
            />
          ) : (
            <div className="w-28 h-28 rounded-lg border border-dashed border-[#C7B8A1] bg-white flex items-center justify-center text-[11px] text-[#8B7564] text-center p-2 shrink-0">
              No QR uploaded yet
            </div>
          )}
          <div className="space-y-2 text-xs">
            <p className="font-semibold text-[#231710]">Upload Shop QR Code (Fonepay / eSewa / Khalti)</p>
            <p className="text-[#6B584B]">
              Upload a photo or screenshot of your shop QR code. Customers will scan it directly at checkout and on the order tracking page.
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <label className="px-3.5 py-2 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white font-semibold cursor-pointer">
                Upload QR Image
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleQrFileChange} className="hidden" />
              </label>
              {form['payment_qr_image'] && (
                <button
                  type="button"
                  onClick={() => setForm((p) => ({ ...p, payment_qr_image: '' }))}
                  className="px-3 py-2 rounded-lg border border-[#D8CCB8] bg-white text-[#9E3A2F] font-semibold"
                >
                  Remove QR
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="pt-2 flex flex-wrap items-center gap-4">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold"
          >
            {saving ? 'Saving...' : 'Save Business Settings'}
          </button>
          {msg && <p className="text-xs font-medium text-[#2D5A3D]">{msg}</p>}
        </div>

        {(envStatus.esewaConfigured || envStatus.khaltiConfigured || envStatus.fonepayConfigured) && (
          <p className="text-[11px] text-[#2D5A3D]">
            Automated merchant gateway keys are also active on the server.
          </p>
        )}
      </div>

      {/* App Version & Direct In-App Auto-Update Setup */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-6 space-y-4">
        <div>
          <h3 className="font-sans text-base font-semibold text-[#231710]">
            Direct In-App Auto-Update (No External Browser Required)
          </h3>
          <p className="text-xs text-[#6B584B] mt-1">
            Installed PWA apps automatically download and apply new updates inside the app. If you also distribute an Android APK from GitHub Releases, paste the direct https:// .apk link below so Android apps download and install updates in-app.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label htmlFor="set-app_latest_version" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Latest App Version (e.g. 1.0.1)
            </label>
            <input
              id="set-app_latest_version"
              type="text"
              value={form['app_latest_version'] || '1.0.0'}
              onChange={(e) => setForm((p) => ({ ...p, app_latest_version: e.target.value }))}
              placeholder="1.0.0"
              className="w-full px-3 py-2 text-sm font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>
          <div>
            <label htmlFor="set-android_apk_url" className="block text-xs font-medium text-[#4A3B31] mb-1">
              Direct Android APK Download URL (Optional, https://)
            </label>
            <input
              id="set-android_apk_url"
              type="url"
              value={form['android_apk_url'] || ''}
              onChange={(e) => setForm((p) => ({ ...p, android_apk_url: e.target.value }))}
              placeholder="https://github.com/your-org/siya-chiya/releases/download/v1.0.1/siya-chiya.apk"
              className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
            />
          </div>
        </div>

        <div>
          <label htmlFor="set-app_release_notes" className="block text-xs font-medium text-[#4A3B31] mb-1">
            What&apos;s New (Shown Inside App Update Prompt)
          </label>
          <input
            id="set-app_release_notes"
            type="text"
            value={form['app_release_notes'] || ''}
            onChange={(e) => setForm((p) => ({ ...p, app_release_notes: e.target.value }))}
            placeholder="e.g. Faster order tracking, updated Birgunj tea menu & instant in-app updates."
            className="w-full px-3 py-2 text-sm rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
          />
        </div>

        <label className="flex items-center gap-2 text-xs text-[#4A3B31] cursor-pointer">
          <input
            type="checkbox"
            checked={form['app_force_update'] === 'true'}
            onChange={(e) =>
              setForm((p) => ({ ...p, app_force_update: e.target.checked ? 'true' : 'false' }))
            }
            className="accent-[#2D5A3D]"
          />
          Require immediate update (hide dismiss button until updated)
        </label>

        <div className="pt-1">
          <button
            type="submit"
            disabled={saving}
            className="px-5 py-2.5 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white text-xs font-semibold"
          >
            {saving ? 'Publishing...' : 'Save & Notify Connected Apps'}
          </button>
        </div>
      </div>
    </form>
  );
}
