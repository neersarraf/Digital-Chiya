import { useCallback, useEffect, useState } from 'react';
import {
  CheckCircle2,
  Download,
  MessageCircle,
  Printer,
  Wallet,
  X,
} from 'lucide-react';
import { apiRequest } from '../../lib/api';
import { formatNpr } from '../../utils/pricing';
import {
  COMPENSATION_MODE_LABELS,
  summarizeCompensationPlan,
  type CompensationMode,
  type PayoutPaymentMethod,
  type RiderCompensationPlan,
  type RiderPeriodPayrollResult,
} from '../../utils/payroll';

interface PreviewRiderRow {
  riderId: number;
  riderName: string;
  riderPhone: string;
  vehicleType: string;
  vehicleNumber: string;
  plan: RiderCompensationPlan;
  metrics: RiderPeriodPayrollResult;
  alreadyPaidNpr: number;
  remainingBalanceNpr: number;
}

export interface RiderPayoutRecord {
  id: number;
  deliveryPersonnelId: number;
  riderName: string;
  riderPhone: string;
  periodLabel: string;
  periodStart: string;
  periodEnd: string;
  compensationModeSnapshot: CompensationMode;
  workingDays: number;
  daysInPeriod: number;
  deliveredOrdersCount: number;
  totalCupsDelivered: number;
  totalChaiSalesNpr: number;
  totalDeliveryFeesCollectedNpr: number;
  baseSalaryNpr: number;
  deliveryFeeCommissionNpr: number;
  chaiCommissionNpr: number;
  bonusNpr: number;
  deductionNpr: number;
  netPayableNpr: number;
  status: 'DRAFT' | 'PAID';
  paymentMethod: PayoutPaymentMethod;
  paymentReference: string;
  notes: string;
  paidAt: string | null;
  createdAt: string;
}

interface PayrollPreviewResponse {
  period: {
    label: string;
    startIso: string;
    endIso: string;
    daysInPeriod: number;
  };
  totals: {
    totalBaseSalaryNpr: number;
    totalDeliveryCommissionNpr: number;
    totalChaiCommissionNpr: number;
    totalGrossPayrollNpr: number;
    totalAlreadyPaidNpr: number;
    totalRemainingNpr: number;
    totalDeliveredOrders: number;
    totalCupsDelivered: number;
    totalDeliveryFeesCollectedNpr: number;
    totalChaiSalesNpr: number;
  };
  riders: PreviewRiderRow[];
  payoutHistory: RiderPayoutRecord[];
}

function getDefaultMonthDates(): { startDate: string; endDate: string } {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();
  const start = new Date(year, month, 1);
  const end = new Date(year, month + 1, 0);
  const fmt = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return { startDate: fmt(start), endDate: fmt(end) };
}

function buildWhatsAppPayslipUrl(p: RiderPayoutRecord): string {
  const digits = p.riderPhone.replace(/\D/g, '');
  const phone = digits.length === 10 ? `977${digits}` : digits;
  const text = [
    `Namaste ${p.riderName}! Siya Chiya Birgunj Salary & Commission Slip (${p.periodLabel}):`,
    `• Deliveries: ${p.deliveredOrdersCount} orders (${p.totalCupsDelivered} cups)`,
    p.baseSalaryNpr > 0 ? `• Base Salary (${p.workingDays}/${p.daysInPeriod}d): ${formatNpr(p.baseSalaryNpr)}` : null,
    p.deliveryFeeCommissionNpr > 0 ? `• Delivery Charge Commission: ${formatNpr(p.deliveryFeeCommissionNpr)}` : null,
    p.chaiCommissionNpr > 0 ? `• Chai Rate Commission: ${formatNpr(p.chaiCommissionNpr)}` : null,
    p.bonusNpr > 0 ? `• Bonus: +${formatNpr(p.bonusNpr)}` : null,
    p.deductionNpr > 0 ? `• Deduction/Advance: -${formatNpr(p.deductionNpr)}` : null,
    `• Net Paid: ${formatNpr(p.netPayableNpr)} via ${p.paymentMethod.replace(/_/g, ' ')}${p.paymentReference ? ` (Ref: ${p.paymentReference})` : ''}`,
    `Thank you for delivering fresh Siya Chiya across Birgunj!`,
  ]
    .filter(Boolean)
    .join('\n');
  return `https://wa.me/${phone}?text=${encodeURIComponent(text)}`;
}

export function AdminPayrollPanel({
  refreshSignal,
  onJumpToDeliverySetup,
}: {
  refreshSignal?: number;
  onJumpToDeliverySetup?: () => void;
}) {
  const defaults = getDefaultMonthDates();
  const [startDate, setStartDate] = useState(defaults.startDate);
  const [endDate, setEndDate] = useState(defaults.endDate);
  const [data, setData] = useState<PayrollPreviewResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Distribute payout modal state
  const [selectedRider, setSelectedRider] = useState<PreviewRiderRow | null>(null);
  const [workingDays, setWorkingDays] = useState('30');
  const [bonusNpr, setBonusNpr] = useState('0');
  const [deductionNpr, setDeductionNpr] = useState('0');
  const [paymentMethod, setPaymentMethod] = useState<PayoutPaymentMethod>('CASH');
  const [paymentReference, setPaymentReference] = useState('');
  const [notes, setNotes] = useState('');
  const [payoutStatus, setPayoutStatus] = useState<'PAID' | 'DRAFT'>('PAID');
  const [submitting, setSubmitting] = useState(false);

  // Printable payslip modal
  const [activeSlip, setActiveSlip] = useState<RiderPayoutRecord | null>(null);

  const loadPayroll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await apiRequest<PayrollPreviewResponse>(
        `/api/admin/payroll/preview?startDate=${encodeURIComponent(startDate)}&endDate=${encodeURIComponent(endDate)}`,
        { requireToken: true },
      );
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load payroll calculations.');
    } finally {
      setLoading(false);
    }
  }, [startDate, endDate]);

  useEffect(() => {
    loadPayroll();
  }, [loadPayroll, refreshSignal]);

  const applyQuickRange = (preset: 'thisMonth' | 'lastMonth' | 'last15' | 'last7') => {
    const now = new Date();
    const fmt = (d: Date) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (preset === 'thisMonth') {
      setStartDate(fmt(new Date(now.getFullYear(), now.getMonth(), 1)));
      setEndDate(fmt(new Date(now.getFullYear(), now.getMonth() + 1, 0)));
    } else if (preset === 'lastMonth') {
      setStartDate(fmt(new Date(now.getFullYear(), now.getMonth() - 1, 1)));
      setEndDate(fmt(new Date(now.getFullYear(), now.getMonth(), 0)));
    } else if (preset === 'last15') {
      const s = new Date(now.getTime() - 14 * 24 * 60 * 60 * 1000);
      setStartDate(fmt(s));
      setEndDate(fmt(now));
    } else {
      const s = new Date(now.getTime() - 6 * 24 * 60 * 60 * 1000);
      setStartDate(fmt(s));
      setEndDate(fmt(now));
    }
  };

  const openDistribute = (row: PreviewRiderRow) => {
    setSelectedRider(row);
    setWorkingDays(String(data?.period.daysInPeriod ?? 30));
    setBonusNpr('0');
    setDeductionNpr('0');
    setPaymentMethod('CASH');
    setPaymentReference('');
    setNotes('');
    setPayoutStatus('PAID');
    setFeedback(null);
    setError(null);
  };

  const handleDistributeSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRider || !data) return;
    setSubmitting(true);
    setError(null);
    try {
      const res = await apiRequest<{ payout: RiderPayoutRecord }>('/api/admin/payroll/distribute', {
        method: 'POST',
        requireToken: true,
        body: JSON.stringify({
          deliveryPersonnelId: selectedRider.riderId,
          startDate,
          endDate,
          periodLabel: data.period.label,
          daysInPeriod: data.period.daysInPeriod,
          workingDays: Number(workingDays),
          bonusNpr: Number(bonusNpr) || 0,
          deductionNpr: Number(deductionNpr) || 0,
          paymentMethod,
          paymentReference,
          notes,
          status: payoutStatus,
        }),
      });
      setSelectedRider(null);
      setFeedback(
        `${payoutStatus === 'PAID' ? 'Salary & commission distributed' : 'Draft payout saved'} for ${selectedRider.riderName} (${formatNpr(res.payout.netPayableNpr)}).`,
      );
      await loadPayroll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save payout.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkDraftPaid = async (p: RiderPayoutRecord) => {
    try {
      await apiRequest(`/api/admin/payroll/payouts/${p.id}`, {
        method: 'PATCH',
        requireToken: true,
        body: JSON.stringify({ status: 'PAID' }),
      });
      setFeedback(`Marked payout #${p.id} (${p.riderName}) as Paid.`);
      await loadPayroll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to mark payout paid.');
    }
  };

  const handleExportPayrollCsv = () => {
    if (!data) return;
    const rows = [
      ['Siya Chiya Birgunj — Delivery Salary & Commission Payroll Report', `Period: ${data.period.label}`],
      [],
      [
        'Rider Name',
        'Phone',
        'Pay Mode',
        'Orders Delivered',
        'Cups Delivered',
        'Base Salary (NPR)',
        'Delivery Charge Comm (NPR)',
        'Chai Rate Comm (NPR)',
        'Total Accrued (NPR)',
        'Already Paid (NPR)',
        'Remaining Balance (NPR)',
      ],
      ...data.riders.map((r) => [
        r.riderName,
        r.riderPhone,
        r.plan.compensationMode,
        String(r.metrics.deliveredOrdersCount),
        String(r.metrics.totalCupsDelivered),
        String(r.metrics.baseSalaryNpr),
        String(r.metrics.deliveryFeeCommissionNpr),
        String(r.metrics.chaiCommissionNpr),
        String(r.metrics.grossEarningsNpr),
        String(r.alreadyPaidNpr),
        String(r.remainingBalanceNpr),
      ]),
      [],
      ['Distributed Payout History'],
      [
        'Payout ID',
        'Period',
        'Rider',
        'Mode',
        'Working Days',
        'Base Salary',
        'Delivery Comm',
        'Chai Comm',
        'Bonus',
        'Deduction',
        'Net Paid (NPR)',
        'Method',
        'Reference',
        'Status',
      ],
      ...data.payoutHistory.map((p) => [
        String(p.id),
        p.periodLabel,
        p.riderName,
        p.compensationModeSnapshot,
        `${p.workingDays}/${p.daysInPeriod}`,
        String(p.baseSalaryNpr),
        String(p.deliveryFeeCommissionNpr),
        String(p.chaiCommissionNpr),
        String(p.bonusNpr),
        String(p.deductionNpr),
        String(p.netPayableNpr),
        p.paymentMethod,
        p.paymentReference,
        p.status,
      ]),
    ];
    const csv = rows.map((r) => r.map((v) => `"${String(v).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `siya-chiya-payroll-${data.period.label.replace(/\s+/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  // Live modal preview numbers
  const modalDays = data?.period.daysInPeriod ?? 30;
  const modalWorking = Math.max(0, Math.min(modalDays, Math.round(Number(workingDays) || 0)));
  const modalSalaryEnabled =
    selectedRider &&
    (selectedRider.plan.compensationMode === 'SALARY' ||
      selectedRider.plan.compensationMode === 'SALARY_PLUS_COMMISSION');
  const modalBaseSalary =
    selectedRider && modalSalaryEnabled
      ? Math.round(selectedRider.plan.monthlySalaryNpr * Math.min(1, modalWorking / 30))
      : 0;
  const modalDeliveryComm = selectedRider ? selectedRider.metrics.deliveryFeeCommissionNpr : 0;
  const modalChaiComm = selectedRider ? selectedRider.metrics.chaiCommissionNpr : 0;
  const modalBonus = Math.max(0, Math.round(Number(bonusNpr) || 0));
  const modalDeduction = Math.max(0, Math.round(Number(deductionNpr) || 0));
  const modalNetPayable = Math.max(
    0,
    modalBaseSalary + modalDeliveryComm + modalChaiComm + modalBonus - modalDeduction,
  );

  return (
    <div className="space-y-6">
      {/* Period Selector & Actions */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] p-5 space-y-4 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-sans text-base font-semibold text-[#231710]">
              Delivery Boy Salary & Commission Distribution
            </h2>
            <p className="text-xs text-[#6B584B] mt-0.5">
              Supports Fixed Salary, Delivery Charge & Chai Rate Commission, or Salary + Commission hybrid plans.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {onJumpToDeliverySetup && (
              <button
                type="button"
                onClick={onJumpToDeliverySetup}
                className="px-3 py-2 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] text-xs font-semibold text-[#231710] hover:bg-[#EFE8DC]"
              >
                Edit Rider Pay Plans
              </button>
            )}
            <button
              type="button"
              onClick={handleExportPayrollCsv}
              disabled={!data}
              className="px-3.5 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Payroll CSV
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-end gap-3 pt-1">
          <div className="inline-flex p-1 bg-[#EFE8DC] rounded-lg text-xs font-medium">
            {(
              [
                ['thisMonth', 'This Month'],
                ['lastMonth', 'Last Month'],
                ['last15', 'Last 15 Days'],
                ['last7', 'Last 7 Days'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => applyQuickRange(id)}
                className="px-3 py-1.5 rounded-md text-[#4A3B31] hover:bg-white hover:text-[#231710]"
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs">
            <label className="text-[#6B584B]">
              From
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="ml-1.5 px-2.5 py-1.5 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] font-mono text-xs"
              />
            </label>
            <label className="text-[#6B584B]">
              To
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="ml-1.5 px-2.5 py-1.5 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4] font-mono text-xs"
              />
            </label>
          </div>
        </div>
      </div>

      {feedback && (
        <div className="p-3.5 rounded-lg bg-[#F4FAF6] border border-[#CBE0D1] text-xs font-medium text-[#2D5A3D] no-print">
          {feedback}
        </div>
      )}
      {error && (
        <div role="alert" className="p-3.5 rounded-lg bg-[#FDF2F0] border border-[#E6BDB7] text-xs text-[#9E3A2F] no-print">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      {data && (
        <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 no-print">
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
            <p className="text-xs text-[#6B584B]">Total Accrued Payroll</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#231710] mt-1">
              {formatNpr(data.totals.totalGrossPayrollNpr)}
            </p>
            <p className="text-[11px] text-[#8B7564] mt-0.5">
              {data.totals.totalDeliveredOrders} orders · {data.totals.totalCupsDelivered} cups
            </p>
          </div>
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
            <p className="text-xs text-[#6B584B]">Base Salaries</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#3B2314] mt-1">
              {formatNpr(data.totals.totalBaseSalaryNpr)}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
            <p className="text-xs text-[#6B584B]">Delivery Charge Comm.</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#2D5A3D] mt-1">
              {formatNpr(data.totals.totalDeliveryCommissionNpr)}
            </p>
            <p className="text-[11px] text-[#8B7564] mt-0.5">
              Fees collected: {formatNpr(data.totals.totalDeliveryFeesCollectedNpr)}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
            <p className="text-xs text-[#6B584B]">Chai Rate Comm.</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#8B5A2B] mt-1">
              {formatNpr(data.totals.totalChaiCommissionNpr)}
            </p>
            <p className="text-[11px] text-[#8B7564] mt-0.5">
              Chai sales: {formatNpr(data.totals.totalChaiSalesNpr)}
            </p>
          </div>
          <div className="bg-white rounded-xl border border-[#E6DEC8] p-4">
            <p className="text-xs text-[#6B584B]">Distributed / Remaining</p>
            <p className="font-mono tabular-nums text-lg font-semibold text-[#2D5A3D] mt-1">
              {formatNpr(data.totals.totalAlreadyPaidNpr)}
            </p>
            <p className="text-[11px] text-[#9E3A2F] mt-0.5">
              Due: {formatNpr(data.totals.totalRemainingNpr)}
            </p>
          </div>
        </div>
      )}

      {/* Rider Live Earnings & Payout Table */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden no-print">
        <div className="px-5 py-4 border-b border-[#E6DEC8] flex items-center justify-between">
          <h3 className="font-sans text-sm font-semibold text-[#231710]">
            Rider Earnings Breakdown ({data?.period.label || '...'})
          </h3>
          {loading && <span className="text-xs text-[#6B584B]">Recalculating...</span>}
        </div>

        {!data || data.riders.length === 0 ? (
          <div className="p-8 text-center text-sm text-[#6B584B]">
            No delivery boys registered yet. Register a rider in <strong>Birgunj Delivery</strong> to configure their salary or commission plan.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#EFE8DC] text-left text-[#6B584B]">
                  <th className="py-3 px-4">Delivery Partner & Plan</th>
                  <th className="py-3 px-3 text-right">Delivered</th>
                  <th className="py-3 px-3 text-right">Base Salary</th>
                  <th className="py-3 px-3 text-right">Delivery Comm.</th>
                  <th className="py-3 px-3 text-right">Chai Comm.</th>
                  <th className="py-3 px-3 text-right">Total Accrued</th>
                  <th className="py-3 px-3 text-right">Paid / Due</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EFE6]">
                {data.riders.map((r) => (
                  <tr key={r.riderId} className="hover:bg-[#FAF8F4]">
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#231710] text-sm">{r.riderName}</p>
                      <p className="text-[11px] font-medium text-[#2D5A3D]">
                        {COMPENSATION_MODE_LABELS[r.plan.compensationMode]} · {r.plan.payoutCycle}
                      </p>
                      <p className="text-[11px] text-[#6B584B]">{summarizeCompensationPlan(r.plan)}</p>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="font-semibold text-[#231710]">{r.metrics.deliveredOrdersCount} ord</div>
                      <div className="text-[11px] text-[#6B584B]">{r.metrics.totalCupsDelivered} cups</div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      {formatNpr(r.metrics.baseSalaryNpr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap text-[#2D5A3D]">
                      {formatNpr(r.metrics.deliveryFeeCommissionNpr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap text-[#8B5A2B]">
                      {formatNpr(r.metrics.chaiCommissionNpr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold text-[#231710]">
                      {formatNpr(r.metrics.grossEarningsNpr)}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap">
                      <div className="text-[#2D5A3D]">{formatNpr(r.alreadyPaidNpr)}</div>
                      {r.remainingBalanceNpr > 0 && (
                        <div className="text-[11px] text-[#9E3A2F]">Due {formatNpr(r.remainingBalanceNpr)}</div>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openDistribute(r)}
                        className="px-3 py-1.5 rounded-lg bg-[#3B2314] hover:bg-[#231710] text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Wallet className="w-3.5 h-3.5" />
                        Distribute Pay
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Distributed Payout History Ledger */}
      <div className="bg-white rounded-xl border border-[#E6DEC8] overflow-hidden no-print">
        <div className="px-5 py-4 border-b border-[#E6DEC8]">
          <h3 className="font-sans text-sm font-semibold text-[#231710]">
            Distributed Salary & Commission Ledger
          </h3>
        </div>
        {!data || data.payoutHistory.length === 0 ? (
          <p className="p-6 text-xs text-[#6B584B]">
            No salary or commission payouts recorded yet. Click <strong>Distribute Pay</strong> above to issue your first payslip.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-[#EFE8DC] text-left text-[#6B584B]">
                  <th className="py-3 px-4">Period & Rider</th>
                  <th className="py-3 px-3">Breakdown</th>
                  <th className="py-3 px-3 text-right">Net Payable</th>
                  <th className="py-3 px-3">Payment</th>
                  <th className="py-3 px-4 text-right">Payslip</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F4EFE6]">
                {data.payoutHistory.map((p) => (
                  <tr key={p.id}>
                    <td className="py-3 px-4">
                      <p className="font-semibold text-[#231710]">{p.riderName}</p>
                      <p className="text-[11px] text-[#6B584B]">
                        {p.periodLabel} · {COMPENSATION_MODE_LABELS[p.compensationModeSnapshot] || p.compensationModeSnapshot}
                      </p>
                    </td>
                    <td className="py-3 px-3 text-[11px] text-[#4A3B31]">
                      <div>
                        Salary: <strong>{formatNpr(p.baseSalaryNpr)}</strong> ({p.workingDays}/{p.daysInPeriod}d) ·
                        Deliv Comm: <strong>{formatNpr(p.deliveryFeeCommissionNpr)}</strong> · Chai Comm:{' '}
                        <strong>{formatNpr(p.chaiCommissionNpr)}</strong>
                      </div>
                      {(p.bonusNpr > 0 || p.deductionNpr > 0) && (
                        <div className="text-[#6B584B]">
                          {p.bonusNpr > 0 && `Bonus +${formatNpr(p.bonusNpr)} `}
                          {p.deductionNpr > 0 && `Deduction -${formatNpr(p.deductionNpr)}`}
                        </div>
                      )}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums whitespace-nowrap font-semibold text-[#231710]">
                      {formatNpr(p.netPayableNpr)}
                    </td>
                    <td className="py-3 px-3">
                      <span
                        className={`inline-block px-2 py-0.5 rounded text-[11px] font-semibold ${
                          p.status === 'PAID'
                            ? 'bg-[#E9F5EE] text-[#2D5A3D]'
                            : 'bg-[#FFF5E6] text-[#B25400]'
                        }`}
                      >
                        {p.status} · {p.paymentMethod.replace(/_/g, ' ')}
                      </span>
                      {p.paymentReference && (
                        <p className="text-[11px] font-mono text-[#6B584B] mt-0.5">Ref: {p.paymentReference}</p>
                      )}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        {p.status === 'DRAFT' && (
                          <button
                            type="button"
                            onClick={() => handleMarkDraftPaid(p)}
                            className="px-2.5 py-1 rounded bg-[#2D5A3D] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                          >
                            <CheckCircle2 className="w-3 h-3" />
                            Mark Paid
                          </button>
                        )}
                        <a
                          href={buildWhatsAppPayslipUrl(p)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="px-2 py-1 rounded bg-[#25D366] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <MessageCircle className="w-3 h-3" />
                          WhatsApp
                        </a>
                        <button
                          type="button"
                          onClick={() => setActiveSlip(p)}
                          className="px-2.5 py-1 rounded border border-[#D8CCB8] text-[#231710] text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Printer className="w-3 h-3" />
                          Slip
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

      {/* Distribute Salary & Commission Modal */}
      {selectedRider && data && (
        <div
          className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4 no-print"
          role="dialog"
          aria-modal="true"
          aria-label="Distribute Rider Salary and Commission"
        >
          <form
            onSubmit={handleDistributeSubmit}
            className="bg-white rounded-2xl border border-[#E6DEC8] max-w-lg w-full p-6 space-y-4 shadow-2xl max-h-[92vh] overflow-y-auto"
          >
            <div className="flex items-start justify-between gap-2 border-b border-[#EFE8DC] pb-3">
              <div>
                <p className="text-xs text-[#6B584B]">Payroll Period: {data.period.label}</p>
                <h3 className="text-lg font-semibold text-[#231710]">
                  Distribute Pay — {selectedRider.riderName}
                </h3>
                <p className="text-xs text-[#2D5A3D]">{summarizeCompensationPlan(selectedRider.plan)}</p>
              </div>
              <button
                type="button"
                onClick={() => setSelectedRider(null)}
                aria-label="Close distribution dialog"
                className="p-1.5 rounded-lg text-[#6B584B] hover:bg-[#FAF8F4]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label htmlFor="pay-working-days" className="block font-medium text-[#4A3B31] mb-1">
                  Working Days (out of {modalDays})
                </label>
                <input
                  id="pay-working-days"
                  type="number"
                  min={0}
                  max={modalDays}
                  value={workingDays}
                  onChange={(e) => setWorkingDays(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="pay-method" className="block font-medium text-[#4A3B31] mb-1">
                  Payment Method
                </label>
                <select
                  id="pay-method"
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PayoutPaymentMethod)}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                >
                  <option value="CASH">Cash Handover</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="ESEWA">eSewa Wallet</option>
                  <option value="KHALTI">Khalti Wallet</option>
                </select>
              </div>
              <div>
                <label htmlFor="pay-bonus" className="block font-medium text-[#4A3B31] mb-1">
                  Bonus / Incentive (NPR)
                </label>
                <input
                  id="pay-bonus"
                  type="number"
                  min={0}
                  value={bonusNpr}
                  onChange={(e) => setBonusNpr(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="pay-deduction" className="block font-medium text-[#4A3B31] mb-1">
                  Deduction / Advance (NPR)
                </label>
                <input
                  id="pay-deduction"
                  type="number"
                  min={0}
                  value={deductionNpr}
                  onChange={(e) => setDeductionNpr(e.target.value)}
                  className="w-full px-3 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="pay-ref" className="block font-medium text-[#4A3B31] mb-1">
                  Payment Ref / Txn ID (Optional)
                </label>
                <input
                  id="pay-ref"
                  type="text"
                  value={paymentReference}
                  onChange={(e) => setPaymentReference(e.target.value)}
                  placeholder="e.g. Voucher #14 / eSewa Ref"
                  className="w-full px-3 py-2 font-mono rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                />
              </div>
              <div>
                <label htmlFor="pay-status" className="block font-medium text-[#4A3B31] mb-1">
                  Record Status
                </label>
                <select
                  id="pay-status"
                  value={payoutStatus}
                  onChange={(e) => setPayoutStatus(e.target.value as 'PAID' | 'DRAFT')}
                  className="w-full px-3 py-2 rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
                >
                  <option value="PAID">Paid Now (Distribute & Notify)</option>
                  <option value="DRAFT">Save as Draft (Approve Later)</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="pay-notes" className="block text-xs font-medium text-[#4A3B31] mb-1">
                Notes / Remarks
              </label>
              <input
                id="pay-notes"
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="e.g. Festival bonus included, fuel allowance adjusted"
                className="w-full px-3 py-2 text-xs rounded-lg border border-[#D8CCB8] bg-[#FAF8F4]"
              />
            </div>

            {/* Live Calculation Summary Box */}
            <div className="p-4 rounded-xl bg-[#FAF8F4] border border-[#E6DEC8] space-y-1.5 text-xs">
              <div className="flex justify-between text-[#5C4B3E]">
                <span>Base Salary ({modalWorking}/{modalDays} days)</span>
                <span className="font-mono tabular-nums">{formatNpr(modalBaseSalary)}</span>
              </div>
              <div className="flex justify-between text-[#2D5A3D]">
                <span>Delivery Charge Commission ({selectedRider.metrics.deliveredOrdersCount} orders)</span>
                <span className="font-mono tabular-nums">+{formatNpr(modalDeliveryComm)}</span>
              </div>
              <div className="flex justify-between text-[#8B5A2B]">
                <span>Chai Rate Commission ({selectedRider.metrics.totalCupsDelivered} cups)</span>
                <span className="font-mono tabular-nums">+{formatNpr(modalChaiComm)}</span>
              </div>
              {modalBonus > 0 && (
                <div className="flex justify-between text-[#2D5A3D]">
                  <span>Bonus / Incentive</span>
                  <span className="font-mono tabular-nums">+{formatNpr(modalBonus)}</span>
                </div>
              )}
              {modalDeduction > 0 && (
                <div className="flex justify-between text-[#9E3A2F]">
                  <span>Deduction / Advance</span>
                  <span className="font-mono tabular-nums">−{formatNpr(modalDeduction)}</span>
                </div>
              )}
              <div className="flex justify-between pt-2 border-t border-[#DFD4C2] text-sm font-semibold text-[#231710]">
                <span>Net Payable Amount</span>
                <span className="font-mono tabular-nums">{formatNpr(modalNetPayable)}</span>
              </div>
            </div>

            <div className="flex justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => setSelectedRider(null)}
                className="px-4 py-2 rounded-lg border border-[#D8CCB8] text-xs font-medium text-[#5C4B3E]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="px-5 py-2 rounded-lg bg-[#2D5A3D] hover:bg-[#234730] text-white text-xs font-semibold disabled:opacity-50"
              >
                {submitting
                  ? 'Saving...'
                  : payoutStatus === 'PAID'
                    ? `Confirm & Pay ${formatNpr(modalNetPayable)}`
                    : 'Save Draft Payout'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Salary & Commission Payslip Modal */}
      {activeSlip && (
        <div
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Rider Salary and Commission Payslip"
        >
          <div className="bg-white rounded-2xl border border-[#E6DEC8] max-w-md w-full overflow-hidden shadow-2xl">
            <div className="px-5 py-3.5 border-b border-[#EFE8DC] flex items-center justify-between no-print">
              <span className="text-xs font-semibold text-[#231710]">Salary & Commission Payslip</span>
              <button
                type="button"
                onClick={() => setActiveSlip(null)}
                aria-label="Close payslip preview"
                className="p-1 text-[#6B584B] hover:bg-[#FAF8F4] rounded-lg"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4 text-xs text-[#231710]">
              <div className="text-center border-b border-dashed border-[#C7B9A5] pb-3">
                <p className="font-serif text-lg font-semibold">SIYA CHIYA · BIRGUNJ</p>
                <p className="text-[11px] text-[#6B584B]">Delivery Partner Salary & Commission Slip</p>
                <p className="text-[11px] font-mono mt-1">
                  Slip #{activeSlip.id} · Period: {activeSlip.periodLabel}
                </p>
              </div>

              <div className="grid grid-cols-2 gap-2 text-[11px] border-b border-dashed border-[#C7B9A5] pb-3">
                <div>
                  <span className="text-[#6B584B]">Rider:</span>{' '}
                  <strong>{activeSlip.riderName}</strong>
                </div>
                <div className="text-right font-mono">{activeSlip.riderPhone}</div>
                <div>
                  <span className="text-[#6B584B]">Plan:</span>{' '}
                  <strong>{COMPENSATION_MODE_LABELS[activeSlip.compensationModeSnapshot]}</strong>
                </div>
                <div className="text-right">
                  Days: <strong>{activeSlip.workingDays}/{activeSlip.daysInPeriod}</strong>
                </div>
                <div>
                  Deliveries: <strong>{activeSlip.deliveredOrdersCount} orders</strong> ({activeSlip.totalCupsDelivered} cups)
                </div>
                <div className="text-right">
                  Status: <strong className="text-[#2D5A3D]">{activeSlip.status}</strong>
                </div>
              </div>

              <div className="space-y-1.5 border-b border-dashed border-[#C7B9A5] pb-3">
                <div className="flex justify-between">
                  <span>Base Salary</span>
                  <span className="font-mono tabular-nums">{formatNpr(activeSlip.baseSalaryNpr)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Delivery Charge Commission</span>
                  <span className="font-mono tabular-nums">{formatNpr(activeSlip.deliveryFeeCommissionNpr)}</span>
                </div>
                <div className="flex justify-between">
                  <span>Chai Rate Commission</span>
                  <span className="font-mono tabular-nums">{formatNpr(activeSlip.chaiCommissionNpr)}</span>
                </div>
                {activeSlip.bonusNpr > 0 && (
                  <div className="flex justify-between text-[#2D5A3D]">
                    <span>Bonus / Incentive</span>
                    <span className="font-mono tabular-nums">+{formatNpr(activeSlip.bonusNpr)}</span>
                  </div>
                )}
                {activeSlip.deductionNpr > 0 && (
                  <div className="flex justify-between text-[#9E3A2F]">
                    <span>Deduction / Advance</span>
                    <span className="font-mono tabular-nums">−{formatNpr(activeSlip.deductionNpr)}</span>
                  </div>
                )}
                <div className="flex justify-between pt-2 border-t border-dashed border-[#C7B9A5] font-bold text-sm">
                  <span>Net Payable</span>
                  <span className="font-mono tabular-nums">{formatNpr(activeSlip.netPayableNpr)}</span>
                </div>
              </div>

              <div className="text-[11px] text-[#6B584B] space-y-0.5">
                <p>
                  Method: <strong className="text-[#231710]">{activeSlip.paymentMethod.replace(/_/g, ' ')}</strong>
                  {activeSlip.paymentReference ? ` · Ref: ${activeSlip.paymentReference}` : ''}
                </p>
                {activeSlip.notes && <p>Notes: {activeSlip.notes}</p>}
                <p className="pt-2 text-center text-[10px]">
                  Issued {new Date(activeSlip.paidAt || activeSlip.createdAt).toLocaleString()} · Siya Chiya Birgunj
                </p>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-[#FAF8F4] border-t border-[#EFE8DC] flex justify-end gap-2 no-print">
              <button
                type="button"
                onClick={() => setActiveSlip(null)}
                className="px-3.5 py-2 rounded-lg border border-[#D8CCB8] bg-white text-xs font-medium text-[#5C4B3E]"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="px-4 py-2 rounded-lg bg-[#2D5A3D] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Printer className="w-3.5 h-3.5" />
                Print Payslip
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
