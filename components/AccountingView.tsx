import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { LorryReceipt, CompanyDetails, SavedParty, LedgerEntry, Voucher, PaymentReceipt, SavedTruck, LedgerStatement } from '../types';
import { IndianNumberPlate } from './TruckGarage';
import {
    getLedgerEntries, addLedgerEntry, updateLedgerEntry, deleteLedgerEntry,
    getVouchers, addVoucher, updateVoucher, deleteVoucher,
    getPaymentReceipts, savePaymentReceipt, deletePaymentReceipt,
    saveLedgerStatement, getLedgerStatements, deleteLedgerStatement
} from '../services/supabaseService';
import {
    fetchDailyFuelPrices, findDieselPrice, findFuelPrice, getAvailableFuelLocations,
    calculateTripFuel, estimateRouteDistance, calculateLRTripFuel, getResolvedDistance,
    getIndianApiKey, saveIndianApiKey, testIndianApiConnection,
    FuelPriceResponse, FuelType
} from '../services/fuelPriceService';
import { toast } from 'react-hot-toast';
import { openWhatsAppDirect } from '../utils/whatsapp';
import {
    AccountingReportConfig,
    exportAccountingExcel,
    exportAccountingMultiSheetExcel,
    exportAccountingPDF,
    printAccountingReport,
    buildPaymentReceiptConfig,
    buildExpenseVoucherConfig,
} from '../utils/accountingExport';

// ─── Types ────────────────────────────────────────────────────────────────────
interface AccountingViewProps {
    lorryReceipts: LorryReceipt[];
    companyDetails: CompanyDetails;
    savedParties: SavedParty[];
    savedTrucks?: SavedTruck[];
    onBack: () => void;
    onGoHome?: () => void;
    onOpenGarage?: (truckNo?: string) => void;
    initialTab?: AccTab;
    onTabChange?: (tab: AccTab) => void;
}

type AccTab = 'overview' | 'truck-pnl' | 'gst' | 'ledger' | 'invoices' | 'payments' | 'expenses' | 'reports';

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmt = (n: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(n);
const fmtNum = (n: number) => new Intl.NumberFormat('en-IN', { maximumFractionDigits: 0 }).format(n);
const today = () => new Date().toISOString().split('T')[0];
const parseDate = (d: string) => new Date(d);
const isExpenseVoucher = (v: Voucher) => !v.voucher_no?.startsWith('VCH-');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ─── Mini Components ─────────────────────────────────────────────────────────
const Badge = ({ children, color }: { children: React.ReactNode; color: string }) => (
    <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-bold ${color}`}>{children}</span>
);

const StatCard = ({ label, value, sub, color, icon }: { label: string; value: string; sub?: string; color: string; icon: string }) => (
    <div className={`bg-white rounded-2xl border border-gray-100 p-5 shadow-sm hover:shadow-md transition-shadow`}>
        <div className="flex items-start justify-between mb-3">
            <div className={`w-11 h-11 rounded-xl flex items-center justify-center text-xl ${color}`}>{icon}</div>
        </div>
        <div className="text-2xl font-black text-gray-800 leading-tight">{value}</div>
        <div className="text-sm font-semibold text-gray-500 mt-1">{label}</div>
        {sub && <div className="text-xs text-gray-400 mt-0.5">{sub}</div>}
    </div>
);

/**
 * Unified Excel (.xlsx), PDF, and Print action bar reused across every Accounting tab.
 */
const ExportActionBar = ({
    getConfig,
    compact = false,
}: {
    getConfig: () => AccountingReportConfig;
    compact?: boolean;
}) => {
    const [busy, setBusy] = useState<'excel' | 'pdf' | null>(null);
    const pad = compact ? 'px-2.5 py-1.5 text-xs' : 'px-3 py-2 text-xs';

    const handleExcel = async () => {
        setBusy('excel');
        try {
            await exportAccountingExcel(getConfig());
            toast.success('Excel (.xlsx) downloaded!');
        } catch (err: any) {
            toast.error('Excel export failed: ' + (err?.message || 'Error'));
        } finally {
            setBusy(null);
        }
    };

    const handlePdf = async () => {
        setBusy('pdf');
        const tId = toast.loading('Generating PDF...');
        try {
            await exportAccountingPDF(getConfig());
            toast.success('PDF downloaded!', { id: tId });
        } catch (err: any) {
            toast.error('PDF export failed: ' + (err?.message || 'Error'), { id: tId });
        } finally {
            setBusy(null);
        }
    };

    const handlePrint = () => {
        try {
            printAccountingReport(getConfig());
        } catch (err: any) {
            toast.error('Print failed: ' + (err?.message || 'Error'));
        }
    };

    return (
        <div className="flex items-center gap-1.5 flex-wrap">
            <button
                type="button"
                onClick={handleExcel}
                disabled={busy !== null}
                className={`${pad} bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold shadow-xs transition active:scale-95 disabled:opacity-50 flex items-center gap-1 cursor-pointer`}
                title="Download Excel (.xlsx)"
            >
                <span>📊</span>
                <span>{busy === 'excel' ? 'Exporting...' : 'Excel'}</span>
            </button>
            <button
                type="button"
                onClick={handlePdf}
                disabled={busy !== null}
                className={`${pad} bg-rose-600 hover:bg-rose-700 text-white rounded-xl font-bold shadow-xs transition active:scale-95 disabled:opacity-50 flex items-center gap-1 cursor-pointer`}
                title="Download PDF"
            >
                <span>📄</span>
                <span>{busy === 'pdf' ? 'Creating...' : 'PDF'}</span>
            </button>
            <button
                type="button"
                onClick={handlePrint}
                className={`${pad} bg-slate-800 hover:bg-black text-white rounded-xl font-bold shadow-xs transition active:scale-95 flex items-center gap-1 cursor-pointer`}
                title="Print cleanly"
            >
                <span>🖨️</span>
                <span>Print</span>
            </button>
        </div>
    );
};

// Simple bar chart
const BarChart = ({ data }: { data: { month: string; revenue: number; expenses: number }[] }) => {
    const max = Math.max(...data.map(d => Math.max(d.revenue, d.expenses)), 1);
    return (
        <div className="flex items-end gap-2 h-40 px-2">
            {data.map((d, i) => (
                <div key={i} className="flex-1 flex flex-col items-center gap-1">
                    <div className="w-full flex gap-0.5 items-end" style={{ height: 120 }}>
                        <div
                            className="flex-1 bg-blue-500 rounded-t-sm opacity-80"
                            style={{ height: `${(d.revenue / max) * 100}%`, minHeight: d.revenue > 0 ? 4 : 0 }}
                            title={`Revenue: ${fmt(d.revenue)}`}
                        />
                        <div
                            className="flex-1 bg-red-400 rounded-t-sm opacity-80"
                            style={{ height: `${(d.expenses / max) * 100}%`, minHeight: d.expenses > 0 ? 4 : 0 }}
                            title={`Expenses: ${fmt(d.expenses)}`}
                        />
                    </div>
                    <span className="text-[10px] text-gray-500 font-medium">{d.month}</span>
                </div>
            ))}
        </div>
    );
};

// ─── OVERVIEW TAB ─────────────────────────────────────────────────────────────
const OverviewTab = ({ lorryReceipts, vouchers, payments, ledgerEntries, companyDetails }: {
    lorryReceipts: LorryReceipt[];
    vouchers: Voucher[];
    payments: PaymentReceipt[];
    ledgerEntries: LedgerEntry[];
    companyDetails?: CompanyDetails;
}) => {
    const invoicedLRs = lorryReceipts.filter(lr => lr.isInvoiceGenerated);
    const totalRevenue = invoicedLRs.reduce((s, lr) => s + (lr.freight || 0), 0);
    const totalReceived = payments.reduce((s, p) => s + p.amount, 0);
    const totalOutstanding = Math.max(0, totalRevenue - totalReceived);
    const expenseVouchers = useMemo(() => vouchers.filter(isExpenseVoucher), [vouchers]);
    const totalExpenses = expenseVouchers.reduce((s, v) => s + v.amount, 0);
    const netProfit = totalRevenue - totalExpenses;

    // Chart data — last 6 months
    const chartData = useMemo(() => {
        const now = new Date();
        return Array.from({ length: 6 }, (_, i) => {
            const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
            const label = MONTHS[d.getMonth()];
            const monthStr = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
            const revenue = invoicedLRs.filter(lr => lr.date?.startsWith(monthStr)).reduce((s, lr) => s + (lr.freight || 0), 0);
            const expenses = expenseVouchers.filter(v => v.date?.startsWith(monthStr)).reduce((s, v) => s + v.amount, 0);
            return { month: label, revenue, expenses };
        });
    }, [invoicedLRs, expenseVouchers]);

    // Recent transactions
    const recentTx = useMemo(() => {
        const txs: { date: string; label: string; amount: number; type: 'credit' | 'debit' }[] = [];
        payments.slice(0, 5).forEach(p => txs.push({ date: p.date, label: `Received from ${p.party_name}`, amount: p.amount, type: 'credit' }));
        expenseVouchers.slice(0, 5).forEach(v => txs.push({ date: v.date, label: v.description, amount: v.amount, type: 'debit' }));
        return txs.sort((a, b) => b.date.localeCompare(a.date)).slice(0, 8);
    }, [payments, expenseVouchers]);

    const getOverviewExportConfig = (): AccountingReportConfig => ({
        title: 'Accounting Financial Overview',
        subtitle: `As of ${today()} • ${invoicedLRs.length} Invoices • ${payments.length} Receipts • ${expenseVouchers.length} Expenses`,
        filenameBase: `Accounting_Overview_${today()}`,
        sheetName: 'Financial Overview',
        companyDetails,
        summaryCards: [
            { label: 'Total Revenue', value: fmt(totalRevenue) },
            { label: 'Amount Received', value: fmt(totalReceived) },
            { label: 'Outstanding', value: fmt(totalOutstanding) },
            { label: 'Net Profit', value: fmt(netProfit) },
        ],
        columns: [
            { header: 'Month', align: 'left' },
            { header: 'Freight Revenue (₹)', align: 'right' },
            { header: 'Expenses (₹)', align: 'right' },
            { header: 'Net Margin (₹)', align: 'right' },
        ],
        rows: chartData.map(c => [c.month, c.revenue, c.expenses, c.revenue - c.expenses]),
        totalsRow: [
            '6-MONTH TOTAL',
            chartData.reduce((s, c) => s + c.revenue, 0),
            chartData.reduce((s, c) => s + c.expenses, 0),
            chartData.reduce((s, c) => s + (c.revenue - c.expenses), 0),
        ],
    });

    return (
        <div className="space-y-6">
            {/* Overview Export Bar */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-xs px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                    <h3 className="font-black text-gray-800 text-sm">Financial Overview & Cashflow Summary</h3>
                    <p className="text-xs text-gray-500">Export or print complete overview in Excel, PDF, or A4 Print</p>
                </div>
                <ExportActionBar getConfig={getOverviewExportConfig} />
            </div>

            {/* Stats */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatCard label="Total Revenue" value={fmt(totalRevenue)} sub={`${invoicedLRs.length} invoices`} color="bg-blue-100 text-blue-600" icon="💰" />
                <StatCard label="Amount Received" value={fmt(totalReceived)} sub={`${payments.length} payments`} color="bg-green-100 text-green-600" icon="✅" />
                <StatCard label="Outstanding" value={fmt(totalOutstanding)} sub="Pending collection" color="bg-orange-100 text-orange-600" icon="⏳" />
                <StatCard label="Net Profit" value={fmt(netProfit)} sub={`Expenses: ${fmt(totalExpenses)}`} color={netProfit >= 0 ? "bg-emerald-100 text-emerald-600" : "bg-red-100 text-red-600"} icon="📈" />
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                {/* Chart */}
                <div className="lg:col-span-2 bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="font-bold text-gray-800">Revenue vs Expenses (6 months)</h3>
                        <div className="flex gap-3 text-xs">
                            <span className="flex items-center gap-1"><span className="w-3 h-3 bg-blue-500 rounded-sm inline-block" /> Revenue</span>
                            <span className="flex items-center gap-1"><span className="w-3 h-3 bg-red-400 rounded-sm inline-block" /> Expenses</span>
                        </div>
                    </div>
                    <BarChart data={chartData} />
                </div>

                {/* Quick Stats */}
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <h3 className="font-bold text-gray-800 mb-4">Business Health</h3>
                    <div className="space-y-4">
                        {[
                            { label: 'Collection Rate', value: totalRevenue > 0 ? `${Math.round((totalReceived / totalRevenue) * 100)}%` : '0%', color: 'text-green-600' },
                            { label: 'Total LRs', value: `${lorryReceipts.length}`, color: 'text-blue-600' },
                            { label: 'Invoiced LRs', value: `${invoicedLRs.length}`, color: 'text-purple-600' },
                            { label: 'Expense Count', value: `${expenseVouchers.length}`, color: 'text-red-600' },
                        ].map(s => (
                            <div key={s.label} className="flex justify-between items-center">
                                <span className="text-sm text-gray-600">{s.label}</span>
                                <span className={`font-bold ${s.color}`}>{s.value}</span>
                            </div>
                        ))}
                    </div>
                </div>
            </div>

            {/* Recent Transactions */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                <h3 className="font-bold text-gray-800 mb-4">Recent Transactions</h3>
                {recentTx.length === 0 ? (
                    <p className="text-gray-400 text-center py-6">No transactions yet. Add payments or expenses.</p>
                ) : (
                    <div className="divide-y divide-gray-50">
                        {recentTx.map((tx, i) => (
                            <div key={i} className="flex items-center justify-between py-3">
                                <div className="flex items-center gap-3">
                                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-sm ${tx.type === 'credit' ? 'bg-green-100 text-green-600' : 'bg-red-100 text-red-600'}`}>
                                        {tx.type === 'credit' ? '↓' : '↑'}
                                    </div>
                                    <div>
                                        <div className="text-sm font-semibold text-gray-700">{tx.label}</div>
                                        <div className="text-xs text-gray-400">{tx.date}</div>
                                    </div>
                                </div>
                                <span className={`font-bold text-sm ${tx.type === 'credit' ? 'text-green-600' : 'text-red-500'}`}>
                                    {tx.type === 'credit' ? '+' : '-'}{fmt(tx.amount)}
                                </span>
                            </div>
                        ))}
                    </div>
                )}
            </div>
        </div>
    );
};

// ─── LEDGER TAB ───────────────────────────────────────────────────────────────
const LedgerTab = ({
    lorryReceipts,
    ledgerEntries,
    payments,
    companyDetails,
    savedParties = [],
    onRefresh
}: {
    lorryReceipts: LorryReceipt[];
    ledgerEntries: LedgerEntry[];
    payments: PaymentReceipt[];
    companyDetails: CompanyDetails;
    savedParties?: SavedParty[];
    onRefresh: () => void;
}) => {
    const [selectedParty, setSelectedParty] = useState<string>('');
    const [fromDate, setFromDate] = useState('');
    const [toDate, setToDate] = useState('');
    const [searchQuery, setSearchQuery] = useState('');
    const [includeUninvoiced, setIncludeUninvoiced] = useState(false);
    const [isExporting, setIsExporting] = useState(false);

    // Ledger sub-view toggle: 'current' (Statement Builder) vs 'saved' (Saved Statements Register)
    const [activeLedgerView, setActiveLedgerView] = useState<'current' | 'saved'>('current');
    const [savedStatements, setSavedStatements] = useState<LedgerStatement[]>([]);
    const [isSavingStatement, setIsSavingStatement] = useState(false);
    const [loadingSaved, setLoadingSaved] = useState(false);
    const [savedSearchQuery, setSavedSearchQuery] = useState('');

    const loadSavedStatements = async () => {
        setLoadingSaved(true);
        try {
            const list = await getLedgerStatements();
            setSavedStatements(list || []);
        } catch (err) {
            console.error("Failed to load saved ledger statements:", err);
        } finally {
            setLoadingSaved(false);
        }
    };

    useEffect(() => {
        loadSavedStatements();
    }, []);

    // Modal state for adding a new manual line
    const [showAddModal, setShowAddModal] = useState(false);
    const [addForm, setAddForm] = useState({
        date: today(),
        particulars: '',
        voucher_no: '',
        amount: '',
        type: 'debit' as 'debit' | 'credit',
        payment_mode: 'Bank Transfer'
    });

    // Modal state for editing any ledger row
    const [editingRow, setEditingRow] = useState<{
        dbId?: string;
        isInvoice?: boolean;
        voucherNo?: string;
        date: string;
        particulars: string;
        debit: number;
        credit: number;
        payment_mode?: string;
    } | null>(null);

    const [isSaving, setIsSaving] = useState(false);

    // 1. Build comprehensive party list (from saved parties + invoiced LRs + LRs + ledger entries + payments)
    const parties = useMemo(() => {
        const set = new Set<string>();
        savedParties.forEach(p => { if (p.name) set.add(p.name); });
        lorryReceipts.forEach(lr => {
            if (lr.billingTo?.name) set.add(lr.billingTo.name);
            if (lr.consignor?.name) set.add(lr.consignor.name);
            if (lr.consignee?.name) set.add(lr.consignee.name);
        });
        ledgerEntries.forEach(e => { if (e.party_name) set.add(e.party_name); });
        payments.forEach(p => { if (p.party_name) set.add(p.party_name); });
        return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
    }, [savedParties, lorryReceipts, ledgerEntries, payments]);

    // Party Details (for Header & PDF info box)
    const partyDetails = useMemo(() => {
        if (!selectedParty) return null;
        const matched = savedParties.find(p => p.name.trim().toLowerCase() === selectedParty.trim().toLowerCase());
        if (matched) return matched;
        const sampleLR = lorryReceipts.find(lr =>
            lr.billingTo?.name === selectedParty || lr.consignor?.name === selectedParty || lr.consignee?.name === selectedParty
        );
        if (sampleLR) {
            if (sampleLR.billingTo?.name === selectedParty) return sampleLR.billingTo;
            if (sampleLR.consignor?.name === selectedParty) return sampleLR.consignor;
            if (sampleLR.consignee?.name === selectedParty) return sampleLR.consignee;
        }
        return { name: selectedParty, address: '', city: '', gst: '', contact: '' };
    }, [selectedParty, savedParties, lorryReceipts]);

    // 2. Build transactions strictly per user requirement:
    // "when party select to uska invoice uthana chaie complete bss invoice uthana chaie company ka jo b invoice bna h or uska total ammount included gst usme dekhan chaie"
    const rawTransactions = useMemo(() => {
        if (!selectedParty) return [];

        type TxItem = {
            id: string;
            dbId?: string;
            date: string;
            particulars: string;
            gstInfo?: string;
            voucherNo: string;
            type: string;
            debit: number;
            credit: number;
            source: 'Invoice' | 'Payment' | 'Manual' | 'LR';
            isInvoice?: boolean;
            isManual?: boolean;
            payment_mode?: string;
            lrs?: LorryReceipt[];
        };

        const txs: TxItem[] = [];
        const processedInvoiceNos = new Set<string>();

        // A. Group all Invoiced LRs for this company
        const partyLRs = lorryReceipts.filter(lr =>
            lr.billingTo?.name === selectedParty ||
            lr.consignor?.name === selectedParty ||
            lr.consignee?.name === selectedParty
        );

        const invoicedGroups: { [invNo: string]: LorryReceipt[] } = {};
        const uninvoicedLRs: LorryReceipt[] = [];

        partyLRs.forEach(lr => {
            const billNo = (lr.freightBillNo || lr.invoiceNo || lr.charges?.freightBillNo || '').trim();
            if (lr.isInvoiceGenerated && billNo) {
                if (!invoicedGroups[billNo]) invoicedGroups[billNo] = [];
                invoicedGroups[billNo].push(lr);
            } else {
                uninvoicedLRs.push(lr);
            }
        });

        // B. Generate 1 clean Debit row per Invoice with Total Amount Included GST
        Object.entries(invoicedGroups).forEach(([billNo, lrs]) => {
            processedInvoiceNos.add(billNo);
            const firstLR = lrs[0];
            const invDate = firstLR.freightBillDate || firstLR.invoiceDate || firstLR.charges?.freightBillDate || firstLR.date;

            // Subtotal = Freight + All LR Charges (hamali, extraPoint, detention, toll, statistical, etc.)
            const subtotal = lrs.reduce((sum, lr) => {
                const fr = Number(lr.freight) || 0;
                const ep = Number(lr.charges?.extraPoint || 0);
                const dt = Number(lr.charges?.detention || 0);
                const hm = Number(lr.charges?.hamail || 0);
                const dd = Number(lr.charges?.ddCharge || 0);
                const st = Number(lr.charges?.stCharge || 0);
                const tl = Number(lr.charges?.tollTax || lr.charges?.otherCharge || 0);
                return sum + fr + ep + dt + hm + dd + st + tl;
            }, 0);

            // GST on Invoice
            const explicitGst = lrs.reduce((sum, lr) => sum + (Number(lr.charges?.gstAmount) || 0), 0);
            const isExempt = lrs.some(lr =>
                lr.gstLiability === 'EXEMPTED' ||
                (lr.gstPaidBy || '').toLowerCase().includes('exempt')
            );
            const gstRate = isExempt ? 0 : 0.18; // standard 18% GST on transport freight invoice
            const calculatedGst = explicitGst > 0 ? explicitGst : Math.round(subtotal * gstRate);
            const totalWithGst = Math.round(subtotal + calculatedGst);

            // Check if user has an override/saved edit for this invoice in ledger_entries
            const manualOverride = ledgerEntries.find(e =>
                e.party_name === selectedParty &&
                e.voucher_no === billNo &&
                e.entry_type === 'invoice'
            );

            const lrListStr = lrs.map(l => l.lrNo).filter(Boolean).join(', ');

            txs.push({
                id: manualOverride ? `db-${manualOverride.id}` : `inv-${billNo}`,
                dbId: manualOverride?.id,
                date: manualOverride?.date || invDate,
                particulars: manualOverride?.description || `Freight Invoice #${billNo} (${lrs.length} LR${lrs.length > 1 ? 's' : ''}: ${lrListStr})`,
                gstInfo: calculatedGst > 0
                    ? `(Subtotal ₹${subtotal.toLocaleString('en-IN')} + 18% GST ₹${calculatedGst.toLocaleString('en-IN')})`
                    : undefined,
                voucherNo: billNo,
                type: 'Freight Invoice',
                debit: manualOverride ? Number(manualOverride.debit || 0) : totalWithGst,
                credit: manualOverride ? Number(manualOverride.credit || 0) : 0,
                source: 'Invoice',
                isInvoice: true,
                lrs: lrs
            });
        });

        // C. Optional: Uninvoiced LRs (Only shown if user explicitly enables the toggle)
        if (includeUninvoiced) {
            uninvoicedLRs.forEach(lr => {
                txs.push({
                    id: `lr-${lr.lrNo}`,
                    date: lr.date,
                    particulars: `LR# ${lr.lrNo} — ${lr.fromPlace} to ${lr.toPlace} (${lr.truckNo || 'Vehicle'}) [Pending Invoice]`,
                    voucherNo: lr.lrNo,
                    type: 'LR Pending Invoice',
                    debit: Number(lr.freight) || 0,
                    credit: 0,
                    source: 'LR',
                    isInvoice: false
                });
            });
        }

        // D. Payments Received for this party
        payments.filter(p => p.party_name === selectedParty).forEach(p => {
            const netAmt = Number(p.amount) || 0;
            const tdsAmt = Number(p.tds_amount) || 0;
            const grossTot = Number(p.total_amount) || (netAmt + tdsAmt);

            txs.push({
                id: `pay-${p.id}`,
                date: p.date,
                particulars: `Payment Received (${p.payment_mode || 'Bank'})${tdsAmt > 0 ? ` [Net: ₹${netAmt.toLocaleString('en-IN')} + TDS: ₹${tdsAmt.toLocaleString('en-IN')}]` : ''}${p.notes ? ' • ' + p.notes : ''}`,
                voucherNo: p.receipt_no || '--',
                type: tdsAmt > 0 ? 'Payment + TDS' : 'Payment',
                debit: 0,
                credit: grossTot,
                source: 'Payment',
                payment_mode: p.payment_mode
            });
        });

        // E. Manual Ledger Entries (Excluding already-linked invoice overrides)
        ledgerEntries.filter(e => e.party_name === selectedParty).forEach(e => {
            if (e.entry_type === 'invoice' && e.voucher_no && processedInvoiceNos.has(e.voucher_no)) {
                // already applied as override above
                return;
            }
            txs.push({
                id: `manual-${e.id}`,
                dbId: e.id,
                date: e.date,
                particulars: e.description,
                voucherNo: e.voucher_no || '--',
                type: e.entry_type === 'manual' ? 'Manual Entry' : (e.entry_type || 'Adjustment'),
                debit: Number(e.debit) || 0,
                credit: Number(e.credit) || 0,
                source: 'Manual',
                isManual: true,
                payment_mode: e.payment_mode
            });
        });

        // Sort chronologically by date ascending
        txs.sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime());

        return txs;
    }, [selectedParty, lorryReceipts, payments, ledgerEntries, includeUninvoiced]);

    // Apply date range & search filter
    const filteredTransactions = useMemo(() => {
        return rawTransactions.filter(tx => {
            if (fromDate && tx.date < fromDate) return false;
            if (toDate && tx.date > toDate) return false;
            if (searchQuery) {
                const q = searchQuery.toLowerCase();
                const matchDesc = (tx.particulars || '').toLowerCase().includes(q);
                const matchRef = (tx.voucherNo || '').toLowerCase().includes(q);
                const matchType = (tx.type || '').toLowerCase().includes(q);
                if (!matchDesc && !matchRef && !matchType) return false;
            }
            return true;
        });
    }, [rawTransactions, fromDate, toDate, searchQuery]);

    // Running Balance Calculation
    const balance = useMemo(() => {
        let running = 0;
        return filteredTransactions.map(tx => {
            running += (tx.debit - tx.credit);
            return { ...tx, balance: running };
        });
    }, [filteredTransactions]);

    const totalDebit = useMemo(() => balance.reduce((s, t) => s + t.debit, 0), [balance]);
    const totalCredit = useMemo(() => balance.reduce((s, t) => s + t.credit, 0), [balance]);
    const closingBalance = totalDebit - totalCredit;

    // Filter saved ledger statements by search keyword
    const filteredSavedStatements = useMemo(() => {
        if (!savedSearchQuery) return savedStatements;
        const q = savedSearchQuery.toLowerCase();
        return savedStatements.filter(s =>
            (s.party_name || '').toLowerCase().includes(q) ||
            (s.statement_date || '').toLowerCase().includes(q) ||
            (s.from_date || '').toLowerCase().includes(q) ||
            (s.to_date || '').toLowerCase().includes(q)
        );
    }, [savedStatements, savedSearchQuery]);

    // ── Save New Manual Line ──
    const handleAddEntry = async (e: React.FormEvent) => {
        e.preventDefault();
        const amt = Number(addForm.amount);
        if (!addForm.particulars.trim()) return toast.error('Please enter description/particulars');
        if (!amt || amt <= 0) return toast.error('Please enter a valid amount');
        if (!selectedParty) return toast.error('Please select a party first');

        setIsSaving(true);
        const toastId = toast.loading('Adding ledger entry...');
        try {
            await addLedgerEntry({
                party_name: selectedParty,
                date: addForm.date,
                description: addForm.particulars.trim(),
                voucher_no: addForm.voucher_no.trim() || undefined,
                debit: addForm.type === 'debit' ? amt : 0,
                credit: addForm.type === 'credit' ? amt : 0,
                payment_mode: addForm.payment_mode,
                entry_type: 'manual'
            });

            toast.success('Line added to ledger successfully! ✅', { id: toastId });
            setShowAddModal(false);
            setAddForm({
                date: today(),
                particulars: '',
                voucher_no: '',
                amount: '',
                type: 'debit',
                payment_mode: 'Bank Transfer'
            });
            onRefresh();
        } catch (err: any) {
            console.error('Error adding ledger entry:', err);
            toast.error('Failed to add entry: ' + (err.message || 'Error'), { id: toastId });
        } finally {
            setIsSaving(false);
        }
    };

    // ── Save Edited Line ──
    const handleSaveEdit = async (e: React.FormEvent) => {
        e.preventDefault();
        if (!editingRow) return;
        if (!editingRow.particulars.trim()) return toast.error('Please enter description');

        setIsSaving(true);
        const toastId = toast.loading('Updating ledger entry...');
        try {
            if (editingRow.dbId) {
                // Update existing database entry
                await updateLedgerEntry(editingRow.dbId, {
                    date: editingRow.date,
                    description: editingRow.particulars.trim(),
                    voucher_no: editingRow.voucherNo?.trim() || undefined,
                    debit: Number(editingRow.debit) || 0,
                    credit: Number(editingRow.credit) || 0,
                    payment_mode: editingRow.payment_mode
                });
            } else if (editingRow.isInvoice) {
                // Create an invoice override entry in ledger_entries to persist custom amount/date
                await addLedgerEntry({
                    party_name: selectedParty,
                    voucher_no: editingRow.voucherNo,
                    entry_type: 'invoice',
                    date: editingRow.date,
                    description: editingRow.particulars.trim(),
                    debit: Number(editingRow.debit) || 0,
                    credit: Number(editingRow.credit) || 0,
                    payment_mode: editingRow.payment_mode || 'Invoice'
                });
            }

            toast.success('Ledger line updated successfully! ✅', { id: toastId });
            setEditingRow(null);
            onRefresh();
        } catch (err: any) {
            console.error('Error updating ledger entry:', err);
            toast.error('Failed to update entry: ' + (err.message || 'Error'), { id: toastId });
        } finally {
            setIsSaving(false);
        }
    };

    // ── Delete Manual Line ──
    const handleDeleteRow = async (entry: any) => {
        if (!entry.dbId) return;
        if (!window.confirm(`Are you sure you want to delete this entry: "${entry.particulars}"?`)) return;

        const toastId = toast.loading('Deleting entry...');
        try {
            await deleteLedgerEntry(entry.dbId);
            toast.success('Entry deleted from ledger! 🗑️', { id: toastId });
            onRefresh();
        } catch (err: any) {
            console.error('Delete error:', err);
            toast.error('Failed to delete entry: ' + (err.message || 'Error'), { id: toastId });
        }
    };

    // Date display helper (DD/MM/YYYY) matching Statement of Accounts format
    const formatDisplayDate = (d?: string) => {
        if (!d) return '';
        const parts = d.split('-');
        if (parts.length === 3 && parts[0].length === 4) {
            return `${parts[2]}/${parts[1]}/${parts[0]}`;
        }
        return d;
    };

    // ── High Quality PDF Generator matching "Statement of Accounts" Exactly ──
    const generateLedgerDoc = async () => {
        if (!selectedParty) throw new Error('Please select a party first');

        const { default: jsPDF } = await import('jspdf');
        const { default: autoTable } = await import('jspdf-autotable');

        const doc = new jsPDF({
            orientation: 'portrait',
            unit: 'mm',
            format: 'a4',
            compress: true
        });

        const pageWidth = doc.internal.pageSize.getWidth();
        const pageHeight = doc.internal.pageSize.getHeight();
        const margin = 14;

        // 1. Company Header (Top-Left)
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(13);
        doc.setTextColor(20, 20, 20);
        doc.text((companyDetails.name || 'SSK INDIA LOGISTICS').toUpperCase(), margin, 18);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(70, 70, 70);
        let compY = 22.5;
        if (companyDetails.address) {
            const splitAddress = doc.splitTextToSize(companyDetails.address, 75);
            doc.text(splitAddress, margin, compY);
            compY += (splitAddress.length * 3.8);
        }
        if (companyDetails.gstn) {
            doc.text(`GSTIN ${companyDetails.gstn}`, margin, compY);
            compY += 3.8;
        }

        // 2. Party Box "To" (Below Company Header on Left)
        const toY = Math.max(compY + 3, 34);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(80, 80, 80);
        doc.text('To', margin, toY);

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.setTextColor(20, 20, 20);
        const partySplit = doc.splitTextToSize(selectedParty, 75);
        doc.text(partySplit, margin, toY + 4.5);
        let partyNextY = toY + 4.5 + (partySplit.length * 4);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(70, 70, 70);
        if (partyDetails?.gst) {
            doc.text(`GSTIN ${partyDetails.gst}`, margin, partyNextY);
            partyNextY += 3.8;
        }
        if (partyDetails?.address) {
            const addrSplit = doc.splitTextToSize(partyDetails.address, 75);
            doc.text(addrSplit, margin, partyNextY);
            partyNextY += (addrSplit.length * 3.5);
        }

        // 3. Statement of Accounts Title & Period (Top Center / Right)
        const rightEdge = pageWidth - margin;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(15);
        doc.setTextColor(20, 20, 20);
        doc.text('Statement of Accounts', rightEdge, 22, { align: 'right' });

        // Divider underline below title
        doc.setDrawColor(40, 40, 40);
        doc.setLineWidth(0.35);
        doc.line(rightEdge - 72, 25, rightEdge, 25);

        // Period Date Range
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(60, 60, 60);
        const periodStr = `${formatDisplayDate(fromDate) || '01/04/2025'} To ${formatDisplayDate(toDate) || formatDisplayDate(today())}`;
        doc.text(periodStr, rightEdge, 29.5, { align: 'right' });

        // 4. Account Summary Box (Top Right, matching exact template)
        const boxX = rightEdge - 72;
        const boxY = 34;
        const boxW = 72;
        const boxH = 31;

        // Box border & header background
        doc.setFillColor(242, 242, 242);
        doc.setDrawColor(220, 220, 220);
        doc.setLineWidth(0.2);
        doc.rect(boxX, boxY, boxW, boxH, 'D');
        doc.rect(boxX, boxY, boxW, 6.5, 'FD');

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(30, 30, 30);
        doc.text('Account Summary', boxX + 3, boxY + 4.5);

        // Account Summary Rows
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(60, 60, 60);

        // Row 1: Opening Balance
        doc.text('Opening Balance', boxX + 3, boxY + 11.5);
        doc.text(`Rs. 0.00`, rightEdge - 3, boxY + 11.5, { align: 'right' });

        // Row 2: Invoiced Amount
        doc.text('Invoiced Amount', boxX + 3, boxY + 16.5);
        doc.text(`Rs. ${totalDebit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightEdge - 3, boxY + 16.5, { align: 'right' });

        // Row 3: Amount Received
        doc.text('Amount Received', boxX + 3, boxY + 21.5);
        doc.text(`Rs. ${totalCredit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`, rightEdge - 3, boxY + 21.5, { align: 'right' });

        // Divider in summary
        doc.setDrawColor(220, 220, 220);
        doc.line(boxX, boxY + 23.5, rightEdge, boxY + 23.5);

        // Row 4: Balance Due (Bold)
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(closingBalance > 0 ? 30 : 20, 30, 30);
        doc.text('Balance Due', boxX + 3, boxY + 28);
        const formattedBalDue = (closingBalance < 0 ? '-' : '') + Math.abs(closingBalance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        doc.text(`Rs. ${formattedBalDue}`, rightEdge - 3, boxY + 28, { align: 'right' });

        // 5. Table Rows matching exact PDF structure: Date | Transactions | Details | Amount | Payments | Balance
        const tableStartY = Math.max(partyNextY + 5, boxY + boxH + 6);

        const tableData = balance.map(t => {
            const isInv = t.source === 'Invoice';
            const isPay = t.source === 'Payment';
            const txType = isInv ? 'Invoice' : isPay ? 'Payment Received' : (t.type || 'Manual Entry');

            let detailStr = t.particulars || '';
            if (isInv && t.voucherNo) {
                detailStr = `INV-${t.voucherNo.replace(/^INV-?/i, '')} - due on ${formatDisplayDate(t.date)}\n${t.particulars}`;
            } else if (isPay && t.voucherNo && t.voucherNo !== '--') {
                detailStr = `${t.voucherNo}\n${t.particulars}`;
            }
            if (t.gstInfo) {
                detailStr += `\n${t.gstInfo}`;
            }

            const amtStr = t.debit > 0
                ? t.debit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                : '';
            const payStr = t.credit > 0
                ? t.credit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                : '';
            const balStr = (t.balance < 0 ? '-' : '') + Math.abs(t.balance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

            return [
                formatDisplayDate(t.date),
                txType,
                detailStr,
                amtStr,
                payStr,
                balStr
            ];
        });

        autoTable(doc, {
            startY: tableStartY,
            head: [['Date', 'Transactions', 'Details', 'Amount', 'Payments', 'Balance']],
            body: tableData,
            theme: 'grid',
            styles: {
                fontSize: 7.5,
                cellPadding: 2.5,
                textColor: [30, 30, 30],
                lineColor: [235, 235, 235],
                lineWidth: 0.15,
                overflow: 'linebreak'
            },
            headStyles: {
                fillColor: [45, 45, 45], // Dark charcoal header exactly as in sample
                textColor: [255, 255, 255],
                fontStyle: 'bold',
                fontSize: 8,
                cellPadding: 3
            },
            alternateRowStyles: {
                fillColor: [250, 250, 250]
            },
            columnStyles: {
                0: { cellWidth: 22 },
                1: { cellWidth: 25 },
                2: { cellWidth: 'auto', minCellWidth: 50 },
                3: { cellWidth: 26, halign: 'right' }, // Amount (Invoice)
                4: { cellWidth: 26, halign: 'right' }, // Payments
                5: { cellWidth: 28, halign: 'right' }  // Balance
            },
            foot: [[
                '', '', '', '', 'Balance Due',
                `Rs. ${(closingBalance < 0 ? '-' : '') + Math.abs(closingBalance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
            ]],
            footStyles: {
                fillColor: [255, 255, 255],
                textColor: [20, 20, 20],
                fontStyle: 'bold',
                fontSize: 8.5,
                halign: 'right',
                lineColor: [255, 255, 255]
            },
            didDrawPage: (data) => {
                const pageNo = doc.internal.getNumberOfPages();
                doc.setFontSize(7);
                doc.setTextColor(140, 140, 140);
                doc.text(
                    `Page ${pageNo} • Statement of Accounts • ${companyDetails.name || 'SSK INDIA LOGISTICS'}`,
                    pageWidth / 2,
                    pageHeight - 6,
                    { align: 'center' }
                );
            }
        });

        const cleanParty = selectedParty.replace(/[^a-zA-Z0-9]/g, '_');
        const filename = `Statement_of_Accounts_${cleanParty}_${today()}.pdf`;
        return { doc, filename };
    };

    const handleDownloadPDF = async () => {
        if (!selectedParty) return;
        setIsExporting(true);
        const toastId = toast.loading('Generating Perfect Ledger PDF (No word overlapping)...');

        try {
            const { doc, filename } = await generateLedgerDoc();
            doc.save(filename);
            toast.success('Ledger Statement PDF downloaded! ✅', { id: toastId });
        } catch (err: any) {
            console.error('PDF generation error:', err);
            toast.error('Failed to generate PDF: ' + (err.message || 'Error'), { id: toastId });
        } finally {
            setIsExporting(false);
        }
    };

    // ── Save Ledger Statement (लेजर सेव करें) ──
    const handleSaveLedgerStatement = async () => {
        if (!selectedParty) {
            return toast.error('Please select a party first to save ledger');
        }
        if (balance.length === 0) {
            return toast.error('No ledger entries to save for this party');
        }

        setIsSavingStatement(true);
        const toastId = toast.loading('Saving Ledger Statement & snapshot...');
        try {
            const { doc } = await generateLedgerDoc();
            const pdfBlob = doc.output('blob');

            await saveLedgerStatement({
                party_name: selectedParty,
                statement_date: today(),
                from_date: fromDate || undefined,
                to_date: toDate || undefined,
                total_debit: totalDebit,
                total_credit: totalCredit,
                closing_balance: closingBalance,
                entries_count: balance.length
            }, pdfBlob);

            await loadSavedStatements();
            toast.success(`Ledger for ${selectedParty} saved successfully! 💾✅`, { id: toastId });
        } catch (err: any) {
            console.error('Save ledger statement error:', err);
            toast.error('Failed to save ledger: ' + (err.message || 'Error'), { id: toastId });
        } finally {
            setIsSavingStatement(false);
        }
    };

    const handleDeleteSavedStatement = async (st: LedgerStatement) => {
        if (!window.confirm(`Delete saved ledger statement for "${st.party_name}" from ${st.statement_date}?`)) return;
        const toastId = toast.loading('Deleting saved ledger...');
        try {
            await deleteLedgerStatement(st.id);
            await loadSavedStatements();
            toast.success('Saved ledger deleted! 🗑️', { id: toastId });
        } catch (err: any) {
            toast.error('Delete error: ' + (err.message || 'Error'), { id: toastId });
        }
    };

    const handleOpenSavedStatement = (st: LedgerStatement) => {
        setSelectedParty(st.party_name);
        if (st.from_date) setFromDate(st.from_date);
        else setFromDate('');
        if (st.to_date) setToDate(st.to_date);
        else setToDate('');
        setActiveLedgerView('current');
        toast.success(`Opened ledger for ${st.party_name} 📊`);
    };

    const handleDownloadSavedPdf = async (st: LedgerStatement) => {
        if (st.pdf_url) {
            const a = document.createElement('a');
            a.href = st.pdf_url;
            a.download = `Ledger_${st.party_name.replace(/[^a-zA-Z0-9]/g, '_')}_${st.statement_date}.pdf`;
            a.target = '_blank';
            a.click();
        } else {
            // Switch to it and download
            setSelectedParty(st.party_name);
            if (st.from_date) setFromDate(st.from_date);
            if (st.to_date) setToDate(st.to_date);
            setActiveLedgerView('current');
            setTimeout(() => {
                handleDownloadPDF();
            }, 300);
        }
    };

    const handleExportLedgerExcel = async () => {
        if (!selectedParty) return toast.error('Please select a party first');
        try {
            await exportAccountingExcel({
                title: `Statement of Accounts — ${selectedParty}`,
                subtitle: `${formatDisplayDate(fromDate) || 'Beginning'} to ${formatDisplayDate(toDate) || formatDisplayDate(today())}`,
                filenameBase: `Ledger_${selectedParty.replace(/[^a-zA-Z0-9]/g, '_')}_${today()}`,
                sheetName: 'Party Ledger',
                companyDetails,
                summaryCards: [
                    { label: 'Party Name', value: selectedParty },
                    { label: 'Invoiced Amount (Debit)', value: fmt(totalDebit) },
                    { label: 'Amount Received (Credit)', value: fmt(totalCredit) },
                    { label: 'Balance Due', value: fmt(closingBalance) },
                ],
                columns: [
                    { header: 'Date', align: 'left' },
                    { header: 'Transactions', align: 'left' },
                    { header: 'Voucher / Ref No', align: 'left' },
                    { header: 'Details', align: 'left' },
                    { header: 'Amount (Debit ₹)', align: 'right' },
                    { header: 'Payments (Credit ₹)', align: 'right' },
                    { header: 'Balance (₹)', align: 'right' },
                ],
                rows: balance.map(t => [
                    formatDisplayDate(t.date),
                    t.source === 'Invoice' ? 'Invoice' : t.source === 'Payment' ? 'Payment Received' : (t.type || 'Manual Entry'),
                    t.voucherNo || '--',
                    t.particulars || '',
                    t.debit > 0 ? t.debit : 0,
                    t.credit > 0 ? t.credit : 0,
                    t.balance,
                ]),
                totalsRow: ['TOTAL', '', '', `${balance.length} entries`, totalDebit, totalCredit, closingBalance],
            });
            toast.success('Party Ledger exported to Excel (.xlsx)!');
        } catch (err: any) {
            toast.error('Excel export failed: ' + (err?.message || 'Error'));
        }
    };

    // ── Direct Browser Print (matching Statement of Accounts exactly) ──
    const handlePrint = () => {
        const win = window.open('', '_blank');
        if (!win) return;
        const balDueFormatted = (closingBalance < 0 ? '-' : '') + Math.abs(closingBalance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        win.document.write(`
            <!DOCTYPE html>
            <html>
            <head>
                <title>Statement of Accounts - ${selectedParty}</title>
                <style>
                    body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; font-size: 11px; padding: 24px; color: #1e293b; margin: 0; }
                    .header-container { display: flex; justify-content: space-between; align-items: flex-start; margin-bottom: 20px; }
                    .left-col { flex: 1; max-width: 50%; }
                    .company-name { font-size: 18px; font-weight: 900; text-transform: uppercase; color: #0f172a; margin-bottom: 4px; }
                    .company-meta { font-size: 10px; color: #64748b; line-height: 1.4; margin-bottom: 12px; }
                    .to-box { font-size: 11px; color: #334155; }
                    .to-label { font-size: 10px; color: #64748b; }
                    .party-title { font-size: 14px; font-weight: 800; color: #0f172a; margin: 2px 0; }
                    .right-col { width: 280px; text-align: right; }
                    .statement-title { font-size: 20px; font-weight: 900; color: #0f172a; margin-bottom: 4px; }
                    .period-line { font-size: 11px; color: #475569; border-top: 1px solid #0f172a; padding-top: 4px; margin-bottom: 12px; }
                    .summary-card { border: 1px solid #cbd5e1; border-radius: 4px; overflow: hidden; text-align: left; background: #fff; }
                    .summary-header { background: #f1f5f9; padding: 6px 10px; font-weight: 800; font-size: 11px; color: #0f172a; border-bottom: 1px solid #cbd5e1; }
                    .summary-row { display: flex; justify-content: space-between; padding: 5px 10px; font-size: 10.5px; color: #334155; }
                    .summary-row.total { border-top: 1px solid #cbd5e1; font-weight: 800; color: #0f172a; background: #fafafa; }
                    table { width: 100%; border-collapse: collapse; margin-top: 14px; }
                    th, td { border: 1px solid #e2e8f0; padding: 8px 10px; text-align: left; }
                    th { background: #2d2d2d; color: #ffffff; font-size: 10px; font-weight: 800; text-transform: uppercase; }
                    .num-col { text-align: right; font-family: monospace; font-size: 11px; font-weight: 600; }
                    .footer-due { text-align: right; font-size: 12px; font-weight: 900; padding: 12px 10px; }
                    @media print {
                        body { padding: 0; }
                        button { display: none; }
                    }
                </style>
            </head>
            <body>
                <div class="header-container">
                    <div class="left-col">
                        <div class="company-name">${companyDetails.name || 'SSK INDIA LOGISTICS'}</div>
                        <div class="company-meta">
                            ${companyDetails.address || 'Delhi, India'}<br/>
                            GSTIN ${companyDetails.gstn || '--'}
                        </div>
                        <div class="to-box">
                            <div class="to-label">To</div>
                            <div class="party-title">${selectedParty}</div>
                            ${partyDetails?.gst ? `<div>GSTIN ${partyDetails.gst}</div>` : ''}
                            ${partyDetails?.address ? `<div>${partyDetails.address}</div>` : ''}
                        </div>
                    </div>
                    <div class="right-col">
                        <div class="statement-title">Statement of Accounts</div>
                        <div class="period-line">${formatDisplayDate(fromDate) || '01/04/2025'} To ${formatDisplayDate(toDate) || formatDisplayDate(today())}</div>
                        <div class="summary-card">
                            <div class="summary-header">Account Summary</div>
                            <div class="summary-row">
                                <span>Opening Balance</span>
                                <span>₹ 0.00</span>
                            </div>
                            <div class="summary-row">
                                <span>Invoiced Amount</span>
                                <span>₹ ${totalDebit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                            </div>
                            <div class="summary-row">
                                <span>Amount Received</span>
                                <span>₹ ${totalCredit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                            </div>
                            <div class="summary-row total">
                                <span>Balance Due</span>
                                <span>₹ ${balDueFormatted}</span>
                            </div>
                        </div>
                    </div>
                </div>

                <table>
                    <thead>
                        <tr>
                            <th style="width: 14%;">Date</th>
                            <th style="width: 18%;">Transactions</th>
                            <th style="width: 32%;">Details</th>
                            <th style="width: 12%; text-align: right;">Amount</th>
                            <th style="width: 12%; text-align: right;">Payments</th>
                            <th style="width: 12%; text-align: right;">Balance</th>
                        </tr>
                    </thead>
                    <tbody>
                        ${balance.map(t => {
            const isInv = t.source === 'Invoice';
            const isPay = t.source === 'Payment';
            const txType = isInv ? 'Invoice' : isPay ? 'Payment Received' : (t.type || 'Manual Entry');
            let detailStr = t.particulars || '';
            if (isInv && t.voucherNo) {
                detailStr = `<strong>INV-${t.voucherNo.replace(/^INV-?/i, '')}</strong> - due on ${formatDisplayDate(t.date)}${t.particulars ? `<div style="font-size: 9.5px; color: #64748b;">${t.particulars}</div>` : ''}`;
            } else if (isPay && t.voucherNo && t.voucherNo !== '--') {
                detailStr = `<strong>${t.voucherNo}</strong>${t.particulars ? `<div style="font-size: 9.5px; color: #64748b;">${t.particulars}</div>` : ''}`;
            }
            const amtStr = t.debit > 0 ? t.debit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
            const payStr = t.credit > 0 ? t.credit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '';
            const balStr = (t.balance < 0 ? '-' : '') + Math.abs(t.balance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
            return `
                                <tr>
                                    <td>${formatDisplayDate(t.date)}</td>
                                    <td><strong>${txType}</strong></td>
                                    <td>${detailStr}</td>
                                    <td class="num-col">${amtStr}</td>
                                    <td class="num-col">${payStr}</td>
                                    <td class="num-col">${balStr}</td>
                                </tr>
                            `;
        }).join('')}
                    </tbody>
                    <tfoot>
                        <tr>
                            <td colspan="5" class="footer-due">Balance Due</td>
                            <td class="num-col" style="font-size: 12px; font-weight: 900;">₹ ${balDueFormatted}</td>
                        </tr>
                    </tfoot>
                </table>
            </body>
            </html>
        `);
        win.document.close();
        win.focus();
        win.print();
    };

    // ── Direct WhatsApp Sharing ──
    const handleShareWhatsApp = () => {
        if (!selectedParty) return;
        const partyPhone = (partyDetails as any)?.contact || (partyDetails as any)?.phone || '';

        const summaryText = `📊 *ACCOUNT STATEMENT / LEDGER*
🏢 Client: *${selectedParty}*
💼 Transporter: *${companyDetails.name || 'Speedway Logistics'}*
📅 Period: *${fromDate || 'Beginning'} to ${toDate || 'Till Date'}*
━━━━━━━━━━━━━━━━━━━━
💰 Total Billed / Debit: *₹ ${totalDebit.toLocaleString('en-IN')}* (Incl. GST)
💵 Total Received / Credit: *₹ ${totalCredit.toLocaleString('en-IN')}*
⚖️ *Net Balance: ₹ ${Math.abs(closingBalance).toLocaleString('en-IN')} ${closingBalance > 0 ? 'DR (To Pay)' : 'CR (Advance)'}*
━━━━━━━━━━━━━━━━━━━━
${companyDetails.contact?.[0] ? `Helpline: ${companyDetails.contact[0]}` : ''}`;

        openWhatsAppDirect(summaryText, partyPhone);
        toast.success('Opening WhatsApp Share...');
    };

    return (
        <div className="space-y-5 animate-fadeIn">
            {/* ── Sub-tab Switcher: Active Statement vs Saved Ledgers ── */}
            <div className="flex items-center justify-between flex-wrap gap-3 pb-1 border-b border-slate-200">
                <div className="flex items-center gap-2 bg-slate-100 p-1.5 rounded-2xl border border-slate-200 shadow-inner">
                    <button
                        type="button"
                        onClick={() => setActiveLedgerView('current')}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${activeLedgerView === 'current'
                                ? 'bg-white text-blue-700 shadow-sm border border-slate-200/80 scale-[1.02]'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                    >
                        <span>📊</span>
                        <span>Active Statement (सक्रिय लेजर)</span>
                    </button>
                    <button
                        type="button"
                        onClick={() => {
                            setActiveLedgerView('saved');
                            loadSavedStatements();
                        }}
                        className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-black transition-all cursor-pointer ${activeLedgerView === 'saved'
                                ? 'bg-white text-blue-700 shadow-sm border border-slate-200/80 scale-[1.02]'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                    >
                        <span>📁</span>
                        <span>Saved Ledgers (सेव किए गए लेजर)</span>
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${activeLedgerView === 'saved' ? 'bg-blue-100 text-blue-800' : 'bg-slate-200 text-slate-700'
                            }`}>
                            {savedStatements.length}
                        </span>
                    </button>
                </div>

                {activeLedgerView === 'saved' && (
                    <button
                        type="button"
                        onClick={loadSavedStatements}
                        disabled={loadingSaved}
                        className="px-3.5 py-2 bg-white border border-slate-200 hover:border-slate-300 rounded-xl text-xs font-bold text-slate-700 shadow-xs flex items-center gap-1.5 transition-all active:scale-95 cursor-pointer"
                    >
                        <span className={loadingSaved ? 'animate-spin' : ''}>🔄</span>
                        <span>Refresh List</span>
                    </button>
                )}
            </div>

            {activeLedgerView === 'saved' ? (
                /* ── SAVED LEDGERS REGISTER VIEW ── */
                <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                    {/* Header + Search bar */}
                    <div className="p-4 sm:p-5 border-b border-slate-200 bg-slate-50/70 flex flex-wrap justify-between items-center gap-3">
                        <div>
                            <h3 className="text-base font-black text-slate-900 flex items-center gap-2 uppercase tracking-tight">
                                <span>📁</span> Saved Party Statements ({filteredSavedStatements.length})
                            </h3>
                            <p className="text-xs text-slate-500 font-medium mt-0.5">
                                Archive of saved company statements. Open in builder or download PDF anytime.
                            </p>
                        </div>
                        <div className="w-full sm:w-72">
                            <input
                                type="text"
                                placeholder="Search by party, date, period..."
                                value={savedSearchQuery}
                                onChange={(e) => setSavedSearchQuery(e.target.value)}
                                className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs font-medium focus:outline-none focus:border-blue-600 shadow-inner"
                            />
                        </div>
                    </div>

                    {/* Table of Saved Statements */}
                    <div className="overflow-x-auto">
                        <table className="w-full text-xs text-left border-collapse">
                            <thead>
                                <tr className="bg-[#0b192c] text-white text-[10px] uppercase font-bold tracking-wider">
                                    <th className="px-3 py-3 border-r border-slate-700 text-center w-10">#</th>
                                    <th className="px-4 py-3 border-r border-slate-700">Saved Date</th>
                                    <th className="px-4 py-3 border-r border-slate-700">Company / Party</th>
                                    <th className="px-3.5 py-3 border-r border-slate-700">Statement Period</th>
                                    <th className="px-3 py-3 border-r border-slate-700 text-center">Entries</th>
                                    <th className="px-3.5 py-3 border-r border-slate-700 text-right">Total Debit (₹)</th>
                                    <th className="px-3.5 py-3 border-r border-slate-700 text-right">Total Credit (₹)</th>
                                    <th className="px-3.5 py-3 border-r border-slate-700 text-right">Net Balance (₹)</th>
                                    <th className="px-4 py-3 text-center">Actions</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-200">
                                {loadingSaved ? (
                                    <tr>
                                        <td colSpan={9} className="text-center py-12 text-slate-400">
                                            <div className="animate-spin text-2xl mb-2">⏳</div>
                                            <div className="font-bold text-xs">Loading saved ledgers...</div>
                                        </td>
                                    </tr>
                                ) : filteredSavedStatements.length === 0 ? (
                                    <tr>
                                        <td colSpan={9} className="text-center py-16 text-slate-400">
                                            <div className="text-4xl mb-3">📭</div>
                                            <div className="font-black text-slate-700 text-sm">No Saved Ledgers Found</div>
                                            <p className="text-xs text-slate-400 mt-1 max-w-sm mx-auto">
                                                Switch to "Active Statement", select any party, and click the <strong>"💾 Save Ledger"</strong> button to save statements here permanently.
                                            </p>
                                        </td>
                                    </tr>
                                ) : (
                                    filteredSavedStatements.map((st, idx) => (
                                        <tr key={st.id} className="hover:bg-blue-50/40 transition-colors">
                                            <td className="px-3 py-3 text-center font-bold text-slate-500 border-r border-slate-200">
                                                {idx + 1}
                                            </td>
                                            <td className="px-4 py-3 font-mono font-bold text-slate-600 whitespace-nowrap align-middle border-r border-slate-200">
                                                {st.statement_date || '--'}
                                            </td>
                                            <td className="px-4 py-3 font-black text-slate-900 align-middle border-r border-slate-200">
                                                {st.party_name}
                                            </td>
                                            <td className="px-3.5 py-3 text-slate-600 whitespace-nowrap align-middle border-r border-slate-200">
                                                {st.from_date || 'Start'} ➔ {st.to_date || 'Till Date'}
                                            </td>
                                            <td className="px-3 py-3 text-center font-bold text-slate-700 align-middle border-r border-slate-200">
                                                <span className="px-2 py-0.5 rounded-full bg-slate-100 border border-slate-300 text-[10px]">
                                                    {st.entries_count || '--'}
                                                </span>
                                            </td>
                                            <td className="px-3.5 py-3 text-right font-mono font-bold text-red-600 align-middle border-r border-slate-200 whitespace-nowrap">
                                                ₹ {Number(st.total_debit || 0).toLocaleString('en-IN')}
                                            </td>
                                            <td className="px-3.5 py-3 text-right font-mono font-bold text-emerald-700 align-middle border-r border-slate-200 whitespace-nowrap">
                                                ₹ {Number(st.total_credit || 0).toLocaleString('en-IN')}
                                            </td>
                                            <td className="px-3.5 py-3 text-right font-mono font-black text-slate-900 align-middle border-r border-slate-200 whitespace-nowrap">
                                                ₹ {Math.abs(Number(st.closing_balance || 0)).toLocaleString('en-IN')}
                                                <span className={`ml-1 text-[9px] font-bold ${Number(st.closing_balance || 0) > 0 ? 'text-red-500' : 'text-emerald-600'}`}>
                                                    {Number(st.closing_balance || 0) >= 0 ? 'DR' : 'CR'}
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-center align-middle whitespace-nowrap">
                                                <div className="flex items-center justify-center gap-1.5">
                                                    <button
                                                        type="button"
                                                        onClick={() => handleOpenSavedStatement(st)}
                                                        className="px-2.5 py-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 rounded-lg text-xs font-bold transition-all border border-blue-200 flex items-center gap-1 cursor-pointer"
                                                        title="Open in statement builder"
                                                    >
                                                        <span>👁️</span>
                                                        <span>Open</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDownloadSavedPdf(st)}
                                                        className="px-2.5 py-1.5 bg-emerald-50 hover:bg-emerald-100 text-emerald-700 rounded-lg text-xs font-bold transition-all border border-emerald-200 flex items-center gap-1 cursor-pointer"
                                                        title="Download statement PDF"
                                                    >
                                                        <span>📥</span>
                                                        <span>PDF</span>
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => handleDeleteSavedStatement(st)}
                                                        className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-50 rounded-lg transition-all border border-red-100 cursor-pointer"
                                                        title="Delete saved statement"
                                                    >
                                                        <span>🗑️</span>
                                                    </button>
                                                </div>
                                            </td>
                                        </tr>
                                    ))
                                )}
                            </tbody>
                        </table>
                    </div>
                </div>
            ) : (
                /* ── ACTIVE STATEMENT BUILDER & PREVIEW ── */
                <>
                    {/* Top Filter & Action Toolbar */}
                    <div className="bg-white rounded-2xl border border-gray-200 shadow-sm p-4 sm:p-5">
                        <div className="flex flex-wrap gap-3 items-end">
                            {/* Party Selector */}
                            <div className="flex-1 min-w-[240px]">
                                <label className="block text-xs font-black text-slate-700 uppercase tracking-wider mb-1.5 flex items-center gap-1.5">
                                    <span>🏢</span> SELECT PARTY (COMPANY / CUSTOMER)
                                </label>
                                <select
                                    value={selectedParty}
                                    onChange={(e) => setSelectedParty(e.target.value)}
                                    className="w-full border-2 border-slate-300 focus:border-blue-600 rounded-xl px-3.5 py-2.5 text-sm font-bold text-slate-800 focus:outline-none bg-slate-50/50 shadow-inner"
                                >
                                    <option value="">— Select a Company / Party —</option>
                                    {parties.map((p) => (
                                        <option key={p} value={p}>
                                            {p}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            {/* From Date */}
                            <div className="w-36">
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
                                    FROM DATE
                                </label>
                                <input
                                    type="date"
                                    value={fromDate}
                                    onChange={(e) => setFromDate(e.target.value)}
                                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-500 bg-slate-50"
                                />
                            </div>

                            {/* To Date */}
                            <div className="w-36">
                                <label className="block text-xs font-bold text-slate-500 uppercase tracking-wider mb-1">
                                    TO DATE
                                </label>
                                <input
                                    type="date"
                                    value={toDate}
                                    onChange={(e) => setToDate(e.target.value)}
                                    className="w-full border border-slate-200 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-500 bg-slate-50"
                                />
                            </div>

                            {/* Uninvoiced LRs Toggle */}
                            <div className="flex items-center gap-2 bg-slate-50 border border-slate-200 px-3 py-2.5 rounded-xl shadow-xs">
                                <input
                                    type="checkbox"
                                    id="uninvoiced-toggle"
                                    checked={includeUninvoiced}
                                    onChange={(e) => setIncludeUninvoiced(e.target.checked)}
                                    className="w-4 h-4 text-blue-600 rounded border-slate-300 focus:ring-blue-500 cursor-pointer"
                                />
                                <label htmlFor="uninvoiced-toggle" className="text-xs font-semibold text-slate-700 cursor-pointer select-none">
                                    Include Uninvoiced LRs
                                </label>
                            </div>

                            {/* Action Buttons */}
                            {selectedParty && (
                                <div className="flex items-center flex-wrap gap-2 ml-auto">
                                    <button
                                        type="button"
                                        onClick={() => setShowAddModal(true)}
                                        className="flex items-center gap-1.5 px-3.5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer"
                                        title="Add manual line to this ledger"
                                    >
                                        <span className="text-base leading-none">+</span>
                                        <span>Add Line</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={handleSaveLedgerStatement}
                                        disabled={isSavingStatement || isExporting}
                                        className="flex items-center gap-1.5 px-3.5 py-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                                        title="Save this ledger statement (लेजर सेव करें)"
                                    >
                                        <span>{isSavingStatement ? '⏳' : '💾'}</span>
                                        <span>{isSavingStatement ? 'Saving...' : 'Save Ledger'}</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={handleExportLedgerExcel}
                                        className="flex items-center gap-1.5 px-3.5 py-2.5 bg-teal-600 hover:bg-teal-700 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer"
                                        title="Download Party Ledger as Excel (.xlsx)"
                                    >
                                        <span>📊</span>
                                        <span>Excel</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={handleDownloadPDF}
                                        disabled={isExporting}
                                        className="flex items-center gap-1.5 px-3.5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 disabled:opacity-50 cursor-pointer"
                                        title="Download PDF with clean formatting (no words overlapping)"
                                    >
                                        <span>📄</span>
                                        <span>Download PDF</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={handlePrint}
                                        className="flex items-center gap-1.5 px-3 py-2.5 bg-slate-800 hover:bg-black text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer"
                                        title="Print Statement"
                                    >
                                        <span>🖨️</span>
                                        <span>Print</span>
                                    </button>

                                    <button
                                        type="button"
                                        onClick={handleShareWhatsApp}
                                        className="flex items-center gap-1.5 px-3 py-2.5 bg-green-600 hover:bg-green-700 text-white rounded-xl text-xs font-bold shadow-md transition-all active:scale-95 cursor-pointer"
                                        title="Share summary via WhatsApp"
                                    >
                                        <span>💬</span>
                                        <span>WhatsApp</span>
                                    </button>
                                </div>
                            )}
                        </div>
                    </div>

                    {/* Main Ledger Display (Matching Statement of Accounts Layout) */}
                    {selectedParty ? (
                        <div className="space-y-4">
                            {/* Top Statement Header & Account Summary Card */}
                            <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-xs flex flex-wrap justify-between items-start gap-5">
                                {/* Left: Party Details */}
                                <div className="space-y-1">
                                    <div className="text-[11px] font-bold text-slate-400 uppercase tracking-wider">
                                        TO (CLIENT / PARTY)
                                    </div>
                                    <h3 className="text-xl font-black text-slate-900 tracking-tight">
                                        {selectedParty}
                                    </h3>
                                    {partyDetails?.gst && (
                                        <div className="text-xs font-mono font-bold text-slate-700">
                                            GSTIN: <span className="text-blue-700">{partyDetails.gst}</span>
                                        </div>
                                    )}
                                    {partyDetails?.address && (
                                        <div className="text-xs text-slate-500 max-w-md">
                                            {partyDetails.address}
                                        </div>
                                    )}
                                </div>

                                {/* Center / Right: Statement of Accounts Title + Account Summary */}
                                <div className="flex flex-col items-end gap-2.5 w-full sm:w-auto">
                                    <div className="text-right">
                                        <h2 className="text-2xl font-black text-slate-900 tracking-tight">
                                            Statement of Accounts
                                        </h2>
                                        <div className="text-xs text-slate-500 font-medium border-t border-slate-300 pt-1 mt-0.5">
                                            {formatDisplayDate(fromDate) || '01/04/2025'} To {formatDisplayDate(toDate) || formatDisplayDate(today())}
                                        </div>
                                    </div>

                                    {/* Account Summary Box */}
                                    <div className="w-full sm:w-72 bg-slate-50 rounded-xl border border-slate-200 overflow-hidden shadow-xs text-xs">
                                        <div className="bg-slate-200/80 px-3 py-1.5 font-bold text-slate-800 text-[11px]">
                                            Account Summary
                                        </div>
                                        <div className="p-3 space-y-1.5">
                                            <div className="flex justify-between text-slate-600">
                                                <span>Opening Balance</span>
                                                <span className="font-mono font-bold">₹ 0.00</span>
                                            </div>
                                            <div className="flex justify-between text-slate-600">
                                                <span>Invoiced Amount</span>
                                                <span className="font-mono font-bold text-slate-900">
                                                    ₹ {totalDebit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                            <div className="flex justify-between text-slate-600">
                                                <span>Amount Received</span>
                                                <span className="font-mono font-bold text-emerald-700">
                                                    ₹ {totalCredit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                            <div className="flex justify-between border-t border-slate-200 pt-1.5 font-black text-slate-900">
                                                <span>Balance Due</span>
                                                <span className={`font-mono text-sm ${closingBalance > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                                                    ₹ {(closingBalance < 0 ? '-' : '') + Math.abs(closingBalance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>

                            {/* Search Filter Bar */}
                            <div className="bg-white rounded-xl border border-slate-200 px-4 py-3 flex items-center justify-between gap-3 shadow-xs">
                                <span className="text-xs font-bold text-slate-600 flex items-center gap-1.5">
                                    <span>🔍</span> Search Statement:
                                </span>
                                <input
                                    type="text"
                                    placeholder="Search by Invoice No, Ref, description..."
                                    value={searchQuery}
                                    onChange={(e) => setSearchQuery(e.target.value)}
                                    className="w-full sm:w-80 bg-slate-50 border border-slate-200 rounded-lg px-3 py-1.5 text-xs focus:outline-none focus:border-blue-500 shadow-inner"
                                />
                            </div>

                            {/* Statement Table matching exact PDF format */}
                            <div className="bg-white rounded-2xl border border-slate-200 shadow-md overflow-hidden">
                                <div className="overflow-x-auto">
                                    <table className="w-full text-xs text-left border-collapse">
                                        <thead>
                                            <tr className="bg-[#2d2d2d] text-white text-[11px] font-bold tracking-wide">
                                                <th className="px-3 py-3 border-r border-neutral-700 text-center w-10">#</th>
                                                <th className="px-4 py-3 border-r border-neutral-700 w-28">Date</th>
                                                <th className="px-4 py-3 border-r border-neutral-700 w-36">Transactions</th>
                                                <th className="px-4 py-3 border-r border-neutral-700">Details</th>
                                                <th className="px-4 py-3 border-r border-neutral-700 text-right w-32">Amount (₹)</th>
                                                <th className="px-4 py-3 border-r border-neutral-700 text-right w-32">Payments (₹)</th>
                                                <th className="px-4 py-3 border-r border-neutral-700 text-right w-32">Balance (₹)</th>
                                                <th className="px-3 py-3 text-center w-20">Actions</th>
                                            </tr>
                                        </thead>
                                        <tbody className="divide-y divide-slate-200">
                                            {balance.length === 0 ? (
                                                <tr>
                                                    <td colSpan={8} className="text-center py-12 text-slate-400">
                                                        <div className="text-3xl mb-2">📭</div>
                                                        <div className="font-bold text-sm">No transactions found for this party.</div>
                                                        <div className="text-xs mt-1">Generate an invoice from Invoices tab or click <strong>+ Add Line</strong> above to enter transactions.</div>
                                                    </td>
                                                </tr>
                                            ) : (
                                                balance.map((tx, idx) => {
                                                    const isInv = tx.source === 'Invoice';
                                                    const isPay = tx.source === 'Payment';
                                                    const txType = isInv ? 'Invoice' : isPay ? 'Payment Received' : (tx.type || 'Manual Entry');

                                                    return (
                                                        <tr key={tx.id || idx} className="hover:bg-slate-50 transition-colors">
                                                            {/* Row Index */}
                                                            <td className="px-3 py-3 text-center font-bold text-slate-500 border-r border-slate-200">
                                                                {idx + 1}
                                                            </td>
                                                            {/* Date */}
                                                            <td className="px-4 py-3 text-slate-700 whitespace-nowrap align-top border-r border-slate-200 font-medium">
                                                                {formatDisplayDate(tx.date)}
                                                            </td>

                                                            {/* Transactions */}
                                                            <td className="px-4 py-3 text-slate-900 whitespace-nowrap align-top border-r border-slate-200 font-bold">
                                                                {txType}
                                                            </td>

                                                            {/* Details */}
                                                            <td className="px-4 py-3 text-slate-800 align-top border-r border-slate-200">
                                                                {isInv && tx.voucherNo && (
                                                                    <div className="font-bold text-slate-900">
                                                                        INV-{tx.voucherNo.replace(/^INV-?/i, '')} - due on {formatDisplayDate(tx.date)}
                                                                    </div>
                                                                )}
                                                                {isPay && tx.voucherNo && tx.voucherNo !== '--' && (
                                                                    <div className="font-mono font-bold text-slate-800">
                                                                        {tx.voucherNo}
                                                                    </div>
                                                                )}
                                                                <div className="text-[11px] text-slate-600 mt-0.5">
                                                                    {tx.particulars}
                                                                </div>
                                                                {tx.gstInfo && (
                                                                    <div className="text-[10px] text-emerald-700 font-medium mt-0.5">
                                                                        {tx.gstInfo}
                                                                    </div>
                                                                )}
                                                            </td>

                                                            {/* Amount (Invoice / Debit) */}
                                                            <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 align-top border-r border-slate-200 whitespace-nowrap">
                                                                {tx.debit > 0 ? tx.debit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                                            </td>

                                                            {/* Payments (Payment Received / Credit) */}
                                                            <td className="px-4 py-3 text-right font-mono font-bold text-emerald-700 align-top border-r border-slate-200 whitespace-nowrap">
                                                                {tx.credit > 0 ? tx.credit.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ''}
                                                            </td>

                                                            {/* Balance */}
                                                            <td className="px-4 py-3 text-right font-mono font-bold text-slate-900 align-top border-r border-slate-200 whitespace-nowrap">
                                                                {(tx.balance < 0 ? '-' : '') + Math.abs(tx.balance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                            </td>

                                                            {/* Actions */}
                                                            <td className="px-3 py-3 text-center align-top whitespace-nowrap">
                                                                <div className="flex items-center justify-center gap-1.5">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setEditingRow({
                                                                            dbId: tx.dbId,
                                                                            isInvoice: tx.isInvoice,
                                                                            voucherNo: tx.voucherNo,
                                                                            date: tx.date,
                                                                            particulars: tx.particulars,
                                                                            debit: tx.debit,
                                                                            credit: tx.credit,
                                                                            payment_mode: tx.payment_mode
                                                                        })}
                                                                        className="p-1 text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded-md transition-colors cursor-pointer"
                                                                        title="Edit this line"
                                                                    >
                                                                        ✏️
                                                                    </button>
                                                                    {tx.isManual && tx.dbId && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => handleDeleteRow(tx)}
                                                                            className="p-1 text-red-500 hover:text-red-700 hover:bg-red-100 rounded-md transition-colors cursor-pointer"
                                                                            title="Delete this manual line"
                                                                        >
                                                                            🗑️
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>
                                                    );
                                                })
                                            )}
                                        </tbody>

                                        {/* Footer Total Bar */}
                                        <tfoot>
                                            <tr className="bg-slate-50 border-t-2 border-slate-300 font-bold text-slate-900 text-xs">
                                                <td colSpan={6} className="px-4 py-3 text-right font-black uppercase tracking-wider">
                                                    Balance Due:
                                                </td>
                                                <td className={`px-4 py-3 text-right font-mono font-black text-sm whitespace-nowrap ${closingBalance > 0 ? 'text-red-600' : 'text-emerald-700'}`}>
                                                    ₹ {(closingBalance < 0 ? '-' : '') + Math.abs(closingBalance).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                                                </td>
                                                <td></td>
                                            </tr>
                                        </tfoot>
                                    </table>
                                </div>
                            </div>
                        </div>
                    ) : (
                        /* Empty state when no party is chosen */
                        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-16 text-center text-slate-400">
                            <div className="text-5xl mb-4">📒</div>
                            <div className="font-black text-slate-800 text-lg">Select a Party to view Company Ledger</div>
                            <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                                Choose any company or customer from the dropdown above. Their complete generated invoices with total amount including GST, payments, and running balance will load instantly.
                            </p>
                        </div>
                    )}
                </>
            )}

            {/* ══ MODAL: ADD MANUAL LINE TO LEDGER ══ */}
            {showAddModal && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs animate-fadeIn">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
                        <div className="p-4 bg-[#0b192c] text-white flex justify-between items-center">
                            <div>
                                <h3 className="font-bold text-base flex items-center gap-2">
                                    <span>➕</span> Add Line to Ledger
                                </h3>
                                <p className="text-xs text-slate-300">Party: <strong>{selectedParty}</strong></p>
                            </div>
                            <button
                                onClick={() => setShowAddModal(false)}
                                className="text-slate-400 hover:text-white p-1 rounded-lg"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleAddEntry} className="p-5 space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
                                    <input
                                        type="date"
                                        required
                                        value={addForm.date}
                                        onChange={(e) => setAddForm({ ...addForm, date: e.target.value })}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-600"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Ref / Voucher No</label>
                                    <input
                                        type="text"
                                        placeholder="e.g. NEFT-1049, CN-01"
                                        value={addForm.voucher_no}
                                        onChange={(e) => setAddForm({ ...addForm, voucher_no: e.target.value })}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-600"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Particulars / Description *</label>
                                <input
                                    type="text"
                                    required
                                    placeholder="e.g. Payment received via Bank, Freight Adjustment, Opening Balance"
                                    value={addForm.particulars}
                                    onChange={(e) => setAddForm({ ...addForm, particulars: e.target.value })}
                                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-600"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Entry Type *</label>
                                    <select
                                        value={addForm.type}
                                        onChange={(e) => setAddForm({ ...addForm, type: e.target.value as 'debit' | 'credit' })}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:border-blue-600 bg-white"
                                    >
                                        <option value="debit">🔴 Debit (Charge / Invoice / Receivable)</option>
                                        <option value="credit">🟢 Credit (Payment / Advance / Receipt)</option>
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Amount (₹) *</label>
                                    <input
                                        type="number"
                                        required
                                        min="1"
                                        step="any"
                                        placeholder="₹ 0.00"
                                        value={addForm.amount}
                                        onChange={(e) => setAddForm({ ...addForm, amount: e.target.value })}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold focus:outline-none focus:border-blue-600"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Payment Mode / Category</label>
                                <select
                                    value={addForm.payment_mode}
                                    onChange={(e) => setAddForm({ ...addForm, payment_mode: e.target.value })}
                                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-600 bg-white"
                                >
                                    {['Bank Transfer', 'Cash', 'Cheque', 'UPI', 'NEFT', 'RTGS', 'Adjustment', 'TDS Deduction'].map((m) => (
                                        <option key={m} value={m}>{m}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="flex gap-2 justify-end pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setShowAddModal(false)}
                                    className="px-4 py-2 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSaving}
                                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-md disabled:opacity-50"
                                >
                                    {isSaving ? 'Adding...' : 'Save Line'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}

            {/* ══ MODAL: EDIT LEDGER ROW ══ */}
            {editingRow && (
                <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4 backdrop-blur-xs animate-fadeIn">
                    <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden border border-slate-200">
                        <div className="p-4 bg-slate-900 text-white flex justify-between items-center">
                            <div>
                                <h3 className="font-bold text-base flex items-center gap-2">
                                    <span>✏️</span> Edit Ledger Line
                                </h3>
                                <p className="text-xs text-slate-300">
                                    Ref: <strong>{editingRow.voucherNo || 'Manual'}</strong> • Party: {selectedParty}
                                </p>
                            </div>
                            <button
                                onClick={() => setEditingRow(null)}
                                className="text-slate-400 hover:text-white p-1 rounded-lg"
                            >
                                ✕
                            </button>
                        </div>

                        <form onSubmit={handleSaveEdit} className="p-5 space-y-4">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Date *</label>
                                    <input
                                        type="date"
                                        required
                                        value={editingRow.date}
                                        onChange={(e) => setEditingRow({ ...editingRow, date: e.target.value })}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-600"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-slate-700 mb-1">Ref / Invoice No</label>
                                    <input
                                        type="text"
                                        value={editingRow.voucherNo || ''}
                                        onChange={(e) => setEditingRow({ ...editingRow, voucherNo: e.target.value })}
                                        className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-600"
                                    />
                                </div>
                            </div>

                            <div>
                                <label className="block text-xs font-bold text-slate-700 mb-1">Particulars / Description *</label>
                                <textarea
                                    required
                                    rows={2}
                                    value={editingRow.particulars}
                                    onChange={(e) => setEditingRow({ ...editingRow, particulars: e.target.value })}
                                    className="w-full border border-slate-300 rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-blue-600"
                                />
                            </div>

                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-bold text-red-700 mb-1">Debit Amount (₹)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={editingRow.debit}
                                        onChange={(e) => setEditingRow({ ...editingRow, debit: Number(e.target.value) || 0 })}
                                        className="w-full border border-red-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-red-700 focus:outline-none focus:border-red-600"
                                    />
                                </div>
                                <div>
                                    <label className="block text-xs font-bold text-emerald-700 mb-1">Credit Amount (₹)</label>
                                    <input
                                        type="number"
                                        min="0"
                                        step="any"
                                        value={editingRow.credit}
                                        onChange={(e) => setEditingRow({ ...editingRow, credit: Number(e.target.value) || 0 })}
                                        className="w-full border border-emerald-200 rounded-xl px-3 py-2 text-xs font-mono font-bold text-emerald-700 focus:outline-none focus:border-emerald-600"
                                    />
                                </div>
                            </div>

                            <div className="flex gap-2 justify-end pt-2 border-t border-slate-100">
                                <button
                                    type="button"
                                    onClick={() => setEditingRow(null)}
                                    className="px-4 py-2 border border-slate-300 text-slate-700 font-bold text-xs rounded-xl hover:bg-slate-50"
                                >
                                    Cancel
                                </button>
                                <button
                                    type="submit"
                                    disabled={isSaving}
                                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-xl shadow-md disabled:opacity-50"
                                >
                                    {isSaving ? 'Saving...' : 'Save Changes'}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </div>
    );
};

// ─── INVOICES TAB ─────────────────────────────────────────────────────────────
const InvoicesTab = ({ lorryReceipts, payments, companyDetails }: { lorryReceipts: LorryReceipt[]; payments: PaymentReceipt[]; companyDetails?: CompanyDetails }) => {
    const [filter, setFilter] = useState<'all' | 'paid' | 'unpaid' | 'partial'>('all');
    const [search, setSearch] = useState('');

    const invoicedLRs = useMemo(() => {
        const grouped: Record<string, LorryReceipt[]> = {};
        lorryReceipts.filter(lr => lr.isInvoiceGenerated && lr.invoiceNo).forEach(lr => {
            const key = lr.invoiceNo!;
            if (!grouped[key]) grouped[key] = [];
            grouped[key].push(lr);
        });
        return grouped;
    }, [lorryReceipts]);

    const invoices = useMemo(() => {
        return (Object.entries(invoicedLRs) as [string, LorryReceipt[]][]).map(([invoiceNo, lrs]) => {
            const totalFreight = lrs.reduce((s, lr) => s + (lr.freight || 0), 0);
            const received = payments.filter(p => p.invoice_nos?.includes(invoiceNo)).reduce((s, p) => s + p.amount, 0);
            const outstanding = Math.max(0, totalFreight - received);
            const date = lrs[0].invoiceDate || lrs[0].date;
            const daysOld = Math.floor((Date.now() - parseDate(date).getTime()) / 86400000);
            const party = lrs[0].billingTo?.name || lrs[0].consignor?.name || '—';
            const status: 'paid' | 'partial' | 'unpaid' = received >= totalFreight ? 'paid' : received > 0 ? 'partial' : 'unpaid';
            return { invoiceNo, lrs, totalFreight, received, outstanding, date, daysOld, party, status };
        }).sort((a, b) => b.date.localeCompare(a.date));
    }, [invoicedLRs, payments]);

    const filtered = useMemo(() => {
        return invoices.filter(inv => {
            if (filter !== 'all' && inv.status !== filter) return false;
            if (search && !inv.invoiceNo.toLowerCase().includes(search.toLowerCase()) && !inv.party.toLowerCase().includes(search.toLowerCase())) return false;
            return true;
        });
    }, [invoices, filter, search]);

    // Aging buckets
    const aging = useMemo(() => {
        const unpaid = invoices.filter(i => i.status !== 'paid');
        return {
            '0-30': unpaid.filter(i => i.daysOld <= 30).reduce((s, i) => s + i.outstanding, 0),
            '31-60': unpaid.filter(i => i.daysOld > 30 && i.daysOld <= 60).reduce((s, i) => s + i.outstanding, 0),
            '61-90': unpaid.filter(i => i.daysOld > 60 && i.daysOld <= 90).reduce((s, i) => s + i.outstanding, 0),
            '90+': unpaid.filter(i => i.daysOld > 90).reduce((s, i) => s + i.outstanding, 0),
        };
    }, [invoices]);

    const getInvoicesExportConfig = (): AccountingReportConfig => {
        const totFreight = filtered.reduce((s, i) => s + i.totalFreight, 0);
        const totRec = filtered.reduce((s, i) => s + i.received, 0);
        const totOut = filtered.reduce((s, i) => s + i.outstanding, 0);
        return {
            title: 'Invoice Register & Aging Report',
            subtitle: `Filter: ${filter.toUpperCase()} • ${filtered.length} Invoices`,
            filenameBase: `Invoices_Aging_${today()}`,
            sheetName: 'Invoices & Aging',
            companyDetails,
            orientation: 'landscape',
            summaryCards: [
                { label: '0-30 Days Due', value: fmt(aging['0-30']) },
                { label: '31-60 Days Due', value: fmt(aging['31-60']) },
                { label: '61-90 Days Due', value: fmt(aging['61-90']) },
                { label: '90+ Days Due', value: fmt(aging['90+']) },
            ],
            columns: [
                { header: '#', align: 'center' },
                { header: 'Invoice No', align: 'left' },
                { header: 'Party', align: 'left' },
                { header: 'Date', align: 'left' },
                { header: 'Age (Days)', align: 'right' },
                { header: 'LRs', align: 'center' },
                { header: 'Total Freight (₹)', align: 'right' },
                { header: 'Received (₹)', align: 'right' },
                { header: 'Outstanding (₹)', align: 'right' },
                { header: 'Status', align: 'center' },
            ],
            rows: filtered.map((inv, idx) => [
                idx + 1,
                inv.invoiceNo,
                inv.party,
                inv.date,
                inv.daysOld,
                inv.lrs.length,
                inv.totalFreight,
                inv.received,
                inv.outstanding,
                inv.status.toUpperCase(),
            ]),
            totalsRow: ['', 'TOTAL', `${filtered.length} invoices`, '', '', '', totFreight, totRec, totOut, ''],
        };
    };

    return (
        <div className="space-y-5">
            {/* Aging Summary */}
            <div className="grid grid-cols-4 gap-3">
                {(Object.entries(aging) as [string, number][]).map(([bucket, amount]) => (
                    <div key={bucket} className={`bg-white rounded-xl border p-4 shadow-sm text-center ${amount > 0 ? 'border-orange-200' : 'border-gray-100'}`}>
                        <div className="text-xs font-bold text-gray-500 mb-1">{bucket} Days</div>
                        <div className={`text-lg font-black ${amount > 0 ? 'text-orange-600' : 'text-gray-400'}`}>{fmt(amount)}</div>
                    </div>
                ))}
            </div>

            {/* Filters & Export Bar */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                <div className="flex flex-wrap gap-3 items-center justify-between">
                    <div className="flex flex-wrap gap-2 items-center flex-1 min-w-[240px]">
                        <input value={search} onChange={e => setSearch(e.target.value)}
                            placeholder="Search invoice / party..." className="flex-1 min-w-40 border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-blue-500 bg-gray-50" />
                        {(['all', 'unpaid', 'partial', 'paid'] as const).map(f => (
                            <button key={f} onClick={() => setFilter(f)}
                                className={`px-4 py-2 rounded-xl text-sm font-bold transition capitalize ${filter === f ? 'bg-blue-600 text-white' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'}`}>
                                {f}
                            </button>
                        ))}
                    </div>
                    <ExportActionBar getConfig={getInvoicesExportConfig} />
                </div>
            </div>

            {/* Invoice Table */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="bg-gray-50">
                                {['#', 'Invoice No', 'Party', 'Date', 'Days', 'LRs', 'Total Freight', 'Received', 'Outstanding', 'Status'].map(h => (
                                    <th key={h} className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase whitespace-nowrap">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {filtered.length === 0 ? (
                                <tr><td colSpan={10} className="text-center py-12 text-gray-400">No invoices found</td></tr>
                            ) : filtered.map((inv, idx) => (
                                <tr key={inv.invoiceNo} className="hover:bg-gray-50 transition-colors">
                                    <td className="px-4 py-3 text-center font-bold text-gray-500 text-xs">{idx + 1}</td>
                                    <td className="px-4 py-3 font-bold text-blue-700">{inv.invoiceNo}</td>
                                    <td className="px-4 py-3 text-gray-700 font-medium">{inv.party}</td>
                                    <td className="px-4 py-3 text-gray-600">{inv.date}</td>
                                    <td className="px-4 py-3">
                                        <span className={`font-bold ${inv.daysOld > 60 ? 'text-red-600' : inv.daysOld > 30 ? 'text-orange-600' : 'text-gray-700'}`}>{inv.daysOld}d</span>
                                    </td>
                                    <td className="px-4 py-3 text-gray-600">{inv.lrs.length}</td>
                                    <td className="px-4 py-3 font-bold text-gray-800">{fmt(inv.totalFreight)}</td>
                                    <td className="px-4 py-3 font-bold text-green-600">{fmt(inv.received)}</td>
                                    <td className="px-4 py-3 font-bold text-red-600">{fmt(inv.outstanding)}</td>
                                    <td className="px-4 py-3">
                                        <Badge color={inv.status === 'paid' ? 'bg-green-100 text-green-700' : inv.status === 'partial' ? 'bg-yellow-100 text-yellow-700' : 'bg-red-100 text-red-700'}>
                                            {inv.status === 'paid' ? '✓ Paid' : inv.status === 'partial' ? '◑ Partial' : '○ Unpaid'}
                                        </Badge>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                        {filtered.length > 0 && (
                            <tfoot>
                                <tr className="bg-gray-50 border-t-2 border-gray-200">
                                    <td colSpan={6} className="px-4 py-3 font-black text-gray-700">TOTAL ({filtered.length} invoices)</td>
                                    <td className="px-4 py-3 font-black text-gray-800">{fmt(filtered.reduce((s, i) => s + i.totalFreight, 0))}</td>
                                    <td className="px-4 py-3 font-black text-green-700">{fmt(filtered.reduce((s, i) => s + i.received, 0))}</td>
                                    <td className="px-4 py-3 font-black text-red-700">{fmt(filtered.reduce((s, i) => s + i.outstanding, 0))}</td>
                                    <td />
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            </div>
        </div>
    );
};

// ─── PAYMENTS TAB ─────────────────────────────────────────────────────────────
const PaymentsTab = ({ payments, lorryReceipts, companyDetails, onRefresh }: {
    payments: PaymentReceipt[];
    lorryReceipts: LorryReceipt[];
    companyDetails?: CompanyDetails;
    onRefresh: () => void;
}) => {
    const [showForm, setShowForm] = useState(false);
    const [editingPaymentId, setEditingPaymentId] = useState<string | null>(null);

    const initialFormState = {
        date: today(),
        receipt_no: `RCP-${Date.now().toString().slice(-6)}`,
        party_name: '',
        amount: 0,
        tds_amount: 0,
        total_amount: 0,
        payment_mode: 'Bank Transfer' as any,
        invoice_nos: [] as string[],
        notes: ''
    };

    const [form, setForm] = useState<Partial<PaymentReceipt>>(initialFormState);
    const [saving, setSaving] = useState(false);

    const parties = useMemo(() => {
        const set = new Set<string>();
        lorryReceipts.forEach(lr => {
            if (lr.billingTo?.name) set.add(lr.billingTo.name);
            if (lr.consignor?.name) set.add(lr.consignor.name);
            if (lr.consignee?.name) set.add(lr.consignee.name);
        });
        payments.forEach(p => { if (p.party_name) set.add(p.party_name); });
        return Array.from(set).filter(Boolean).sort();
    }, [lorryReceipts, payments]);

    const invoiceOptions = useMemo(() => {
        if (!form.party_name) return [];
        return lorryReceipts
            .filter(lr => lr.isInvoiceGenerated && (lr.freightBillNo || lr.invoiceNo || lr.charges?.freightBillNo) &&
                (lr.billingTo?.name === form.party_name || lr.consignor?.name === form.party_name || lr.consignee?.name === form.party_name)
            )
            .map(lr => (lr.freightBillNo || lr.invoiceNo || lr.charges?.freightBillNo || '').trim())
            .filter((v, i, a) => v && a.indexOf(v) === i);
    }, [form.party_name, lorryReceipts]);

    // Live calculation: Net Amount + TDS = Total Gross Amount
    const calculatedTotal = useMemo(() => {
        const amt = Number(form.amount) || 0;
        const tds = Number(form.tds_amount) || 0;
        return amt + tds;
    }, [form.amount, form.tds_amount]);

    const handleOpenCreate = () => {
        setEditingPaymentId(null);
        setForm({
            ...initialFormState,
            receipt_no: `RCP-${Date.now().toString().slice(-6)}`
        });
        setShowForm(true);
    };

    const handleOpenEdit = (p: PaymentReceipt) => {
        const netAmt = Number(p.amount) || 0;
        const tdsAmt = Number(p.tds_amount) || 0;
        const totAmt = Number(p.total_amount) || (netAmt + tdsAmt);

        setEditingPaymentId(p.id || null);
        setForm({
            ...p,
            amount: netAmt,
            tds_amount: tdsAmt,
            total_amount: totAmt
        });
        setShowForm(true);
    };

    const handleSave = async () => {
        if (!form.party_name?.trim()) return toast.error('Party name is required');
        const netAmt = Number(form.amount);
        const tdsAmt = Number(form.tds_amount) || 0;
        if (!netAmt && !tdsAmt) return toast.error('Please enter payment amount or TDS');

        const totAmt = netAmt + tdsAmt;
        setSaving(true);
        const toastId = toast.loading(editingPaymentId ? 'Updating payment receipt...' : 'Saving payment receipt...');
        try {
            const payload: PaymentReceipt = {
                ...(form as any),
                id: editingPaymentId || undefined,
                amount: netAmt,
                tds_amount: tdsAmt,
                total_amount: totAmt
            };

            await savePaymentReceipt(payload);
            toast.success(editingPaymentId ? 'Payment receipt updated! ✅' : 'Payment receipt saved! ✅', { id: toastId });
            setShowForm(false);
            setEditingPaymentId(null);
            setForm(initialFormState);
            onRefresh();
        } catch (e: any) {
            console.error('Error saving payment receipt:', e);
            toast.error(e.message || 'Failed to save receipt', { id: toastId });
        } finally {
            setSaving(false);
        }
    };

    const handleDelete = async (id: string, rcpNo?: string) => {
        if (!confirm(`Are you sure you want to delete payment receipt "${rcpNo || id}"?`)) return;
        const toastId = toast.loading('Deleting payment receipt...');
        try {
            await deletePaymentReceipt(id);
            toast.success('Payment receipt deleted! 🗑️', { id: toastId });
            onRefresh();
        } catch (e: any) {
            toast.error(e.message || 'Failed to delete', { id: toastId });
        }
    };

    const totalNetReceived = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
    const totalTdsDeducted = payments.reduce((s, p) => s + (Number(p.tds_amount) || 0), 0);
    const totalGrossSettled = payments.reduce((s, p) => s + (Number(p.total_amount) || ((Number(p.amount) || 0) + (Number(p.tds_amount) || 0))), 0);

    const getPaymentsExportConfig = (): AccountingReportConfig => ({
        title: 'Payment Receipts Register',
        subtitle: `Total ${payments.length} Receipts • Generated ${today()}`,
        filenameBase: `Payment_Receipts_${today()}`,
        sheetName: 'Payments Register',
        companyDetails,
        orientation: 'landscape',
        summaryCards: [
            { label: 'Net Received', value: fmt(totalNetReceived) },
            { label: 'TDS Deducted', value: fmt(totalTdsDeducted) },
            { label: 'Total Gross Settled', value: fmt(totalGrossSettled) },
            { label: 'Receipts Count', value: String(payments.length) },
        ],
        columns: [
            { header: '#', align: 'center' },
            { header: 'Date', align: 'left' },
            { header: 'Receipt No', align: 'left' },
            { header: 'Party Name', align: 'left' },
            { header: 'Net Amount (₹)', align: 'right' },
            { header: 'TDS (₹)', align: 'right' },
            { header: 'Total Settled (₹)', align: 'right' },
            { header: 'Mode', align: 'center' },
            { header: 'Linked Invoices', align: 'left' },
            { header: 'Notes', align: 'left' },
        ],
        rows: payments.map((p, idx) => {
            const netAmt = Number(p.amount) || 0;
            const tdsAmt = Number(p.tds_amount) || 0;
            const totAmt = Number(p.total_amount) || (netAmt + tdsAmt);
            return [
                idx + 1,
                p.date,
                p.receipt_no || '--',
                p.party_name || '--',
                netAmt,
                tdsAmt,
                totAmt,
                p.payment_mode || '--',
                (p.invoice_nos || []).join(', ') || '--',
                p.notes || '--',
            ];
        }),
        totalsRow: ['', 'TOTAL', `${payments.length} receipts`, '', totalNetReceived, totalTdsDeducted, totalGrossSettled, '', '', ''],
    });

    return (
        <div className="space-y-5 animate-fadeIn">
            {/* KPI Summary Cards */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 flex-1">
                    <div className="bg-white rounded-xl border border-slate-200 shadow-xs px-4 py-3">
                        <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">NET RECEIVED</div>
                        <div className="text-xl font-black text-emerald-700 mt-0.5">{fmt(totalNetReceived)}</div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 shadow-xs px-4 py-3">
                        <div className="text-[10px] text-amber-700 font-bold uppercase tracking-wider">TDS DEDUCTED</div>
                        <div className="text-xl font-black text-amber-600 mt-0.5">{fmt(totalTdsDeducted)}</div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 shadow-xs px-4 py-3">
                        <div className="text-[10px] text-blue-800 font-bold uppercase tracking-wider">TOTAL SETTLED (GROSS)</div>
                        <div className="text-xl font-black text-blue-900 mt-0.5">{fmt(totalGrossSettled)}</div>
                    </div>
                    <div className="bg-white rounded-xl border border-slate-200 shadow-xs px-4 py-3">
                        <div className="text-[10px] text-slate-500 font-bold uppercase tracking-wider">TOTAL RECEIPTS</div>
                        <div className="text-xl font-black text-slate-800 mt-0.5">{payments.length}</div>
                    </div>
                </div>

                <div className="flex items-center gap-2 flex-wrap">
                    <ExportActionBar getConfig={getPaymentsExportConfig} />
                    <button
                        onClick={handleOpenCreate}
                        className="flex items-center gap-1.5 px-5 py-2.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold shadow-md transition-all active:scale-95 cursor-pointer whitespace-nowrap text-xs sm:text-sm"
                    >
                        <span className="text-lg leading-none">+</span>
                        <span>Record Payment</span>
                    </button>
                </div>
            </div>

            {/* Payment Entry / Edit Form */}
            {showForm && (
                <div className="bg-emerald-50/60 border-2 border-emerald-300 rounded-2xl p-5 shadow-sm animate-fadeIn">
                    <div className="flex justify-between items-center mb-4 pb-2 border-b border-emerald-200">
                        <h3 className="font-black text-emerald-900 text-base flex items-center gap-2">
                            <span>{editingPaymentId ? '✏️' : '💵'}</span>
                            <span>{editingPaymentId ? `Edit Payment Receipt (${form.receipt_no})` : 'Record New Payment Receipt'}</span>
                        </h3>
                        <button
                            onClick={() => { setShowForm(false); setEditingPaymentId(null); }}
                            className="text-slate-400 hover:text-slate-700 font-bold text-sm"
                        >
                            ✕ Cancel
                        </button>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4">
                        {/* Date */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Payment Date *</label>
                            <input
                                type="date"
                                value={form.date}
                                onChange={e => setForm(f => ({ ...f, date: e.target.value }))}
                                className="w-full border border-slate-300 bg-white rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-emerald-600 shadow-xs"
                            />
                        </div>

                        {/* Receipt No */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Receipt / Ref No *</label>
                            <input
                                value={form.receipt_no}
                                onChange={e => setForm(f => ({ ...f, receipt_no: e.target.value }))}
                                className="w-full border border-slate-300 bg-white rounded-xl px-3 py-2 text-xs font-mono font-bold focus:outline-none focus:border-emerald-600 shadow-xs"
                            />
                        </div>

                        {/* Payment Mode */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Payment Mode *</label>
                            <select
                                value={form.payment_mode}
                                onChange={e => setForm(f => ({ ...f, payment_mode: e.target.value as any }))}
                                className="w-full border border-slate-300 bg-white rounded-xl px-3 py-2 text-xs font-bold text-slate-800 focus:outline-none focus:border-emerald-600 shadow-xs"
                            >
                                {['Bank Transfer', 'NEFT', 'RTGS', 'UPI', 'Cheque', 'Cash'].map(m => (
                                    <option key={m} value={m}>{m}</option>
                                ))}
                            </select>
                        </div>

                        {/* Party Name */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">Party / Company Name *</label>
                            <input
                                value={form.party_name}
                                onChange={e => setForm(f => ({ ...f, party_name: e.target.value }))}
                                list="pay-party-list"
                                placeholder="Choose or type party"
                                className="w-full border border-slate-300 bg-white rounded-xl px-3 py-2 text-xs font-bold text-slate-900 focus:outline-none focus:border-emerald-600 shadow-xs"
                            />
                            <datalist id="pay-party-list">{parties.map(p => <option key={p} value={p} />)}</datalist>
                        </div>

                        {/* Net Received Amount */}
                        <div>
                            <label className="block text-xs font-bold text-slate-700 mb-1">
                                Net Received Amount (₹) *
                            </label>
                            <input
                                type="number"
                                min="0"
                                step="any"
                                value={form.amount || ''}
                                onChange={e => setForm(f => ({ ...f, amount: +e.target.value }))}
                                placeholder="e.g. 5000"
                                className="w-full border border-slate-300 bg-white rounded-xl px-3 py-2 text-xs font-mono font-bold text-emerald-800 focus:outline-none focus:border-emerald-600 shadow-xs"
                            />
                        </div>

                        {/* TDS Amount (User requested option) */}
                        <div>
                            <label className="block text-xs font-bold text-amber-800 mb-1 flex items-center justify-between">
                                <span>TDS Deducted (₹)</span>
                                <span className="text-[10px] text-amber-600 font-semibold">(Tax Deducted at Source)</span>
                            </label>
                            <input
                                type="number"
                                min="0"
                                step="any"
                                value={form.tds_amount || ''}
                                onChange={e => setForm(f => ({ ...f, tds_amount: +e.target.value }))}
                                placeholder="e.g. 1000"
                                className="w-full border border-amber-300 bg-white rounded-xl px-3 py-2 text-xs font-mono font-bold text-amber-700 focus:outline-none focus:border-amber-600 shadow-xs"
                            />
                        </div>

                        {/* Live Total Amount Box: e.g. 5000 + 1000 = 6000 */}
                        <div className="col-span-1 sm:col-span-2 md:col-span-3 bg-white border-2 border-emerald-400 rounded-xl p-3 flex flex-wrap justify-between items-center shadow-xs">
                            <div>
                                <span className="text-xs font-black text-emerald-900 uppercase tracking-wider block">
                                    TOTAL GROSS SETTLEMENT AMOUNT:
                                </span>
                                <span className="text-xs text-slate-500 font-medium mt-0.5 block">
                                    Amount Received (₹{Number(form.amount || 0).toLocaleString('en-IN')}) + TDS Deducted (₹{Number(form.tds_amount || 0).toLocaleString('en-IN')})
                                </span>
                            </div>
                            <div className="text-2xl font-black text-emerald-700 font-mono">
                                ₹ {calculatedTotal.toLocaleString('en-IN')}
                            </div>
                        </div>

                        {/* Linked Invoices */}
                        <div className="col-span-1 sm:col-span-2">
                            <label className="block text-xs font-bold text-slate-700 mb-1 flex items-center justify-between">
                                <span>Link Invoices (Optional)</span>
                                <span className="text-[10px] text-slate-400">Hold Ctrl / Cmd to select multiple</span>
                            </label>
                            <select
                                multiple
                                value={form.invoice_nos || []}
                                onChange={e => setForm(f => ({ ...f, invoice_nos: Array.from(e.target.selectedOptions, (o: HTMLOptionElement) => o.value) }))}
                                className="w-full border border-slate-300 bg-white rounded-xl px-3 py-2 text-xs font-medium h-20 shadow-xs"
                            >
                                {invoiceOptions.map(inv => (
                                    <option key={inv} value={inv}>{inv}</option>
                                ))}
                            </select>
                        </div>

                        {/* Notes */}
                        <div className="col-span-1">
                            <label className="block text-xs font-bold text-slate-700 mb-1">Notes / Remarks</label>
                            <textarea
                                rows={3}
                                value={form.notes || ''}
                                onChange={e => setForm(f => ({ ...f, notes: e.target.value }))}
                                placeholder="Bank UTR, Cheque No, TDS details, etc."
                                className="w-full border border-slate-300 bg-white rounded-xl px-3 py-2 text-xs font-medium focus:outline-none focus:border-emerald-600 shadow-xs"
                            />
                        </div>
                    </div>

                    <div className="flex gap-2.5 justify-end mt-4 pt-3 border-t border-emerald-200">
                        <button
                            type="button"
                            onClick={() => { setShowForm(false); setEditingPaymentId(null); }}
                            className="px-4 py-2 border border-slate-300 rounded-xl text-xs font-bold text-slate-700 hover:bg-slate-100 transition-colors"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={handleSave}
                            disabled={saving}
                            className="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-black shadow-md transition-all active:scale-95 disabled:opacity-60 cursor-pointer"
                        >
                            {saving ? 'Saving...' : editingPaymentId ? 'Update Payment Receipt' : 'Save Payment Receipt'}
                        </button>
                    </div>
                </div>
            )}

            {/* Payments Table */}
            <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                        <thead>
                            <tr className="bg-[#0b192c] text-white text-[10px] uppercase font-bold tracking-wider">
                                <th className="px-3 py-3 border-r border-slate-700 text-center w-10">#</th>
                                <th className="px-3.5 py-3 border-r border-slate-700 w-24">Date</th>
                                <th className="px-3.5 py-3 border-r border-slate-700 w-28">Receipt No</th>
                                <th className="px-4 py-3 border-r border-slate-700">Party Name</th>
                                <th className="px-3.5 py-3 border-r border-slate-700 text-right w-28">Net Amount (₹)</th>
                                <th className="px-3.5 py-3 border-r border-slate-700 text-right w-28 text-amber-300">TDS (₹)</th>
                                <th className="px-3.5 py-3 border-r border-slate-700 text-right w-32 text-emerald-300">Total (₹)</th>
                                <th className="px-3 py-3 border-r border-slate-700 w-24">Mode</th>
                                <th className="px-3.5 py-3 border-r border-slate-700">Linked Invoices</th>
                                <th className="px-3.5 py-3 border-r border-slate-700">Notes</th>
                                <th className="px-3 py-3 text-center w-24">Actions</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-200">
                            {payments.length === 0 ? (
                                <tr>
                                    <td colSpan={11} className="text-center py-14 text-slate-400">
                                        <div className="text-3xl mb-2">💵</div>
                                        <div className="font-bold text-sm">No payment receipts recorded yet.</div>
                                        <div className="text-xs mt-1">Click <strong>+ Record Payment</strong> above to add customer payments with TDS and gross settlement.</div>
                                    </td>
                                </tr>
                            ) : payments.map((p, idx) => {
                                const netAmt = Number(p.amount) || 0;
                                const tdsAmt = Number(p.tds_amount) || 0;
                                const totAmt = Number(p.total_amount) || (netAmt + tdsAmt);

                                return (
                                    <tr key={p.id} className="hover:bg-blue-50/40 transition-colors">
                                        {/* Row Index */}
                                        <td className="px-3 py-2.5 text-center font-bold text-slate-500 border-r border-slate-200">
                                            {idx + 1}
                                        </td>
                                        {/* Date */}
                                        <td className="px-3.5 py-2.5 font-medium text-slate-600 whitespace-nowrap border-r border-slate-200">
                                            {p.date}
                                        </td>

                                        {/* Receipt No */}
                                        <td className="px-3.5 py-2.5 font-mono font-bold text-blue-900 whitespace-nowrap border-r border-slate-200">
                                            {p.receipt_no}
                                        </td>

                                        {/* Party */}
                                        <td className="px-4 py-2.5 text-slate-900 font-bold border-r border-slate-200">
                                            {p.party_name}
                                        </td>

                                        {/* Net Amount */}
                                        <td className="px-3.5 py-2.5 text-right font-mono font-bold text-slate-800 border-r border-slate-200">
                                            ₹ {netAmt.toLocaleString('en-IN')}
                                        </td>

                                        {/* TDS */}
                                        <td className="px-3.5 py-2.5 text-right font-mono font-bold text-amber-700 border-r border-slate-200">
                                            {tdsAmt > 0 ? `₹ ${tdsAmt.toLocaleString('en-IN')}` : '--'}
                                        </td>

                                        {/* Total Amount = Net + TDS */}
                                        <td className="px-3.5 py-2.5 text-right font-mono font-black text-emerald-700 border-r border-slate-200 whitespace-nowrap">
                                            ₹ {totAmt.toLocaleString('en-IN')}
                                        </td>

                                        {/* Mode */}
                                        <td className="px-3 py-2.5 border-r border-slate-200 whitespace-nowrap">
                                            <span className="inline-block px-2 py-0.5 rounded-full text-[9px] font-bold bg-blue-100 text-blue-800 border border-blue-200">
                                                {p.payment_mode}
                                            </span>
                                        </td>

                                        {/* Linked Invoices */}
                                        <td className="px-3.5 py-2.5 text-slate-600 text-[11px] font-mono border-r border-slate-200">
                                            {(p.invoice_nos || []).join(', ') || '--'}
                                        </td>

                                        {/* Notes */}
                                        <td className="px-3.5 py-2.5 text-slate-500 text-[11px] border-r border-slate-200">
                                            {p.notes || '--'}
                                        </td>

                                        {/* Actions: Print, PDF, Edit & Delete */}
                                        <td className="px-3 py-2.5 text-center whitespace-nowrap">
                                            <div className="flex items-center justify-center gap-1">
                                                <button
                                                    onClick={() => printAccountingReport(buildPaymentReceiptConfig(p, companyDetails))}
                                                    className="p-1.5 text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg transition-colors cursor-pointer"
                                                    title="Print this payment receipt voucher"
                                                >
                                                    🖨️
                                                </button>
                                                <button
                                                    onClick={() => exportAccountingPDF(buildPaymentReceiptConfig(p, companyDetails)).then(() => toast.success('Receipt PDF downloaded!')).catch(e => toast.error(e?.message || 'PDF failed'))}
                                                    className="p-1.5 text-rose-600 hover:text-rose-800 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                                    title="Download receipt voucher PDF"
                                                >
                                                    📄
                                                </button>
                                                <button
                                                    onClick={() => handleOpenEdit(p)}
                                                    className="p-1.5 text-blue-600 hover:text-blue-800 hover:bg-blue-100 rounded-lg transition-colors cursor-pointer"
                                                    title="Edit this payment receipt"
                                                >
                                                    ✏️
                                                </button>
                                                <button
                                                    onClick={() => handleDelete(p.id!, p.receipt_no)}
                                                    className="p-1.5 text-red-500 hover:text-red-700 hover:bg-red-100 rounded-lg transition-colors cursor-pointer"
                                                    title="Delete this payment receipt"
                                                >
                                                    🗑️
                                                </button>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>

                        {/* Footer Total Bar */}
                        <tfoot>
                            <tr className="bg-slate-100 border-t-2 border-slate-800 font-black text-slate-900 text-xs">
                                <td colSpan={3} className="px-4 py-3 text-right uppercase tracking-wider">
                                    TOTAL PAYMENTS RECEIVED:
                                </td>
                                <td className="px-3.5 py-3 text-right font-mono text-slate-900 font-black">
                                    ₹ {totalNetReceived.toLocaleString('en-IN')}
                                </td>
                                <td className="px-3.5 py-3 text-right font-mono text-amber-700 font-black">
                                    ₹ {totalTdsDeducted.toLocaleString('en-IN')}
                                </td>
                                <td className="px-3.5 py-3 text-right font-mono text-emerald-700 font-black">
                                    ₹ {totalGrossSettled.toLocaleString('en-IN')}
                                </td>
                                <td colSpan={4}></td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>
        </div>
    );
};

// ─── TRUCK EXPENSE TYPES ─────────────────────────────────────────────────────
interface TruckExpenseEntry {
    category: string;
    amount: number;
    note: string;
}

const TRUCK_EXPENSE_CATEGORIES = [
    { key: 'Fuel', icon: '⛽', label: 'Fuel' },
    { key: 'Toll', icon: '🛣️', label: 'Toll' },
    { key: 'Driver Payment', icon: '👨‍✈️', label: 'Driver Payment' },
    { key: 'Driver Advance', icon: '💵', label: 'Driver Advance' },
    { key: 'Hamali', icon: '🏋️', label: 'Hamali / Loading' },
    { key: 'Maintenance', icon: '🔧', label: 'Maintenance / Repair' },
    { key: 'Tyre', icon: '🔄', label: 'Tyre / Puncture' },
    { key: 'Police / RTO', icon: '🚔', label: 'Police / RTO' },
    { key: 'Cleaning', icon: '🧹', label: 'Cleaning / Dhulai' },
    { key: 'Commission', icon: '🤝', label: 'Commission' },
    { key: 'Extra', icon: '➕', label: 'Extra / Misc' },
];

// ─── EXPENSES TAB ─────────────────────────────────────────────────────────────
const ExpensesTab = ({ vouchers, lorryReceipts, savedTrucks, companyDetails, onRefresh }: {
    vouchers: Voucher[];
    lorryReceipts: LorryReceipt[];
    savedTrucks?: SavedTruck[];
    companyDetails?: CompanyDetails;
    onRefresh: () => void;
}) => {
    // ── Truck Expense Form state ────────────────────────────────────────────────
    const [showTruckForm, setShowTruckForm] = useState(false);
    const [showGenForm, setShowGenForm] = useState(false);
    const [selectedTruck, setSelectedTruck] = useState('');
    const [selectedLR, setSelectedLR] = useState('');
    const [expDate, setExpDate] = useState(today());
    const [payMode, setPayMode] = useState('Cash');
    const [expenses, setExpenses] = useState<TruckExpenseEntry[]>(
        TRUCK_EXPENSE_CATEGORIES.map(c => ({ category: c.key, amount: 0, note: '' }))
    );
    const [saving, setSaving] = useState(false);

    // ── Live Fuel Price & Auto-Calculator State ─────────────────────────────────
    const [fuelPrices, setFuelPrices] = useState<FuelPriceResponse | null>(null);
    const [loadingFuel, setLoadingFuel] = useState(false);
    const [selectedFuelType, setSelectedFuelType] = useState<FuelType>('Diesel');
    const [selectedFuelCity, setSelectedFuelCity] = useState('Delhi');
    const [customDieselRate, setCustomDieselRate] = useState<number | ''>('');
    const [showFuelCalc, setShowFuelCalc] = useState(false);
    const [fuelCalcMode, setFuelCalcMode] = useState<'liters' | 'distance'>('distance');
    const [fuelLiters, setFuelLiters] = useState<number | ''>('');
    const [fuelDistanceKm, setFuelDistanceKm] = useState<number | ''>('');
    const [fuelMileageKmpl, setFuelMileageKmpl] = useState<number>(6.0);

    // ── Quick Fuel Modal State ─────────────────────────────────────────────────
    const [showQuickFuelModal, setShowQuickFuelModal] = useState(false);
    const [quickTruck, setQuickTruck] = useState('');
    const [quickLR, setQuickLR] = useState('');
    const [quickFuelType, setQuickFuelType] = useState<FuelType>('Petrol');
    const [quickDate, setQuickDate] = useState(today());
    const [quickPayMode, setQuickPayMode] = useState('Cash');
    const [quickCity, setQuickCity] = useState('Delhi');
    const [quickLiters, setQuickLiters] = useState<number | ''>('');
    const [quickDistanceKm, setQuickDistanceKm] = useState<number | ''>('');
    const [quickMileageKmpl, setQuickMileageKmpl] = useState<number>(6.0);
    const [quickMode, setQuickMode] = useState<'liters' | 'distance'>('distance');
    const [quickCustomRate, setQuickCustomRate] = useState<number | ''>('');
    const [quickSaving, setQuickSaving] = useState(false);

    // ── Petrol Expense Tracker (Per LR & Truck - View Only, No Ledger) ────────
    const [showAutoLRFuelModal, setShowAutoLRFuelModal] = useState(false);
    const [petrolViewTab, setPetrolViewTab] = useState<'truck' | 'lr'>('truck');
    const [petrolRateInput, setPetrolRateInput] = useState<number>(94.77);
    const [petrolMileageInput, setPetrolMileageInput] = useState<number>(6.0);
    const [autoLRSearch, setAutoLRSearch] = useState('');

    const truckPetrolSummary = useMemo(() => {
        const map = new Map<string, { truckNo: string; trips: number; totalKm: number; litres: number; cost: number; routes: string[] }>();
        lorryReceipts.forEach(lr => {
            const truck = (lr.truckNo || 'Unassigned').trim().toUpperCase();
            const dist = lr.distanceKm && lr.distanceKm > 0 ? lr.distanceKm : getResolvedDistance(lr.fromPlace, lr.toPlace).distanceKm;
            const entry = map.get(truck) || { truckNo: truck, trips: 0, totalKm: 0, litres: 0, cost: 0, routes: [] };
            entry.trips += 1;
            entry.totalKm += dist;
            if (lr.fromPlace && lr.toPlace && entry.routes.length < 2) {
                entry.routes.push(`${lr.fromPlace}→${lr.toPlace}`);
            }
            map.set(truck, entry);
        });

        return Array.from(map.values()).map(t => {
            const litres = Math.round((t.totalKm / (petrolMileageInput || 6.0)) * 10) / 10;
            const cost = Math.round(litres * (petrolRateInput || 94.77));
            return { ...t, litres, cost };
        }).sort((a, b) => b.cost - a.cost);
    }, [lorryReceipts, petrolMileageInput, petrolRateInput]);

    const totalFleetKm = useMemo(() => truckPetrolSummary.reduce((sum, t) => sum + t.totalKm, 0), [truckPetrolSummary]);
    const totalFleetPetrolLitres = useMemo(() => Math.round((totalFleetKm / (petrolMileageInput || 6.0)) * 10) / 10, [totalFleetKm, petrolMileageInput]);
    const totalFleetPetrolCost = useMemo(() => Math.round(totalFleetPetrolLitres * (petrolRateInput || 94.77)), [totalFleetPetrolLitres, petrolRateInput]);

    // ── IndianAPI Key Settings Modal State ──────────────────────────────────────
    const [showApiKeyModal, setShowApiKeyModal] = useState(false);
    const [inputApiKey, setInputApiKey] = useState('');
    const [testingApiKey, setTestingApiKey] = useState(false);
    const [apiTestStatus, setApiTestStatus] = useState<{ checked: boolean; success: boolean; message: string } | null>(null);

    // ── Helper: Get Truck Specs (Fuel Type & Mileage) ───────────────────────────
    const getTruckDetails = useCallback((truckNo: string) => {
        const clean = (truckNo || '').replace(/[\s-]/g, '').toUpperCase();
        const trk = savedTrucks?.find(t => t.truckNo && t.truckNo.replace(/[\s-]/g, '').toUpperCase() === clean);
        const fType: FuelType = trk?.fuelType || 'Diesel';
        const defaultMil = 6.0; // Default mileage 6.0 km/l or km/kg
        return {
            fuelType: fType,
            mileage: trk?.mileage && trk.mileage > 0 ? trk.mileage : defaultMil,
            tankCapacity: trk?.tankCapacity,
            ownerName: trk?.ownerName,
            driverName: trk?.driverName
        };
    }, [savedTrucks]);

    // ── Helper: Check if Fuel expense is already logged for an LR ───────────────
    const isLRFuelLogged = useCallback((lrNo: string) => {
        if (!lrNo) return false;
        return vouchers.some(v =>
            (v.voucher_no?.includes(lrNo) || v.description?.includes(lrNo) || v.description?.includes(`LR# ${lrNo}`)) &&
            /fuel|diesel|cng|petrol/i.test(v.description || '')
        );
    }, [vouchers]);

    // ── Fetch Daily Fuel Prices (IndianAPI or OpenFuel) ─────────────────────────
    const loadFuelPrices = useCallback(async (force = false) => {
        setLoadingFuel(true);
        try {
            const res = await fetchDailyFuelPrices(force);
            setFuelPrices(res);
            const defaultRate = findFuelPrice(res, selectedFuelType, selectedFuelCity).price;
            setCustomDieselRate(defaultRate);
            setQuickCustomRate(defaultRate);
            if (force) toast.success(`Live ${selectedFuelType} rates refreshed! ⛽`);
        } catch (e: any) {
            console.warn('Fuel price load error:', e);
        } finally {
            setLoadingFuel(false);
        }
    }, [selectedFuelType, selectedFuelCity]);

    useEffect(() => {
        loadFuelPrices();
        setInputApiKey(getIndianApiKey());
    }, [loadFuelPrices]);

    const currentFuel = useMemo(() => {
        return findFuelPrice(fuelPrices, selectedFuelType, selectedFuelCity);
    }, [fuelPrices, selectedFuelType, selectedFuelCity]);

    const quickCurrentFuel = useMemo(() => {
        return findFuelPrice(fuelPrices, quickFuelType, quickCity);
    }, [fuelPrices, quickFuelType, quickCity]);

    useEffect(() => {
        if (currentFuel?.price) setCustomDieselRate(currentFuel.price);
    }, [currentFuel]);

    useEffect(() => {
        if (quickCurrentFuel?.price) setQuickCustomRate(quickCurrentFuel.price);
    }, [quickCurrentFuel]);

    // When selectedTruck changes, sync fuel type & mileage
    useEffect(() => {
        if (selectedTruck) {
            const trk = getTruckDetails(selectedTruck);
            setSelectedFuelType(trk.fuelType);
            setFuelMileageKmpl(trk.mileage);
        }
    }, [selectedTruck, getTruckDetails]);

    // Auto-detect route distance & location from selected LR (From Place / To Place)
    useEffect(() => {
        if (selectedLR && lorryReceipts) {
            const lr = lorryReceipts.find(l => l.lrNo === selectedLR);
            if (lr) {
                if (lr.truckNo) {
                    setSelectedTruck(lr.truckNo);
                    const trk = getTruckDetails(lr.truckNo);
                    setSelectedFuelType(trk.fuelType);
                    setFuelMileageKmpl(trk.mileage);
                }
                const distRes = estimateRouteDistance(lr.fromPlace, lr.toPlace);
                setFuelDistanceKm(distRes.distanceKm);
                setFuelCalcMode('distance');

                if (fuelPrices?.diesel) {
                    const match = fuelPrices.diesel.find(d =>
                        (lr.fromPlace && (lr.fromPlace.toLowerCase().includes(d.city.toLowerCase()) || d.city.toLowerCase().includes(lr.fromPlace.toLowerCase()))) ||
                        (lr.toPlace && (lr.toPlace.toLowerCase().includes(d.city.toLowerCase()) || d.city.toLowerCase().includes(lr.toPlace.toLowerCase())))
                    );
                    if (match) setSelectedFuelCity(match.city);
                }
            }
        }
    }, [selectedLR, lorryReceipts, fuelPrices, getTruckDetails]);

    // Apply auto-calculated fuel expense to Truck Expense form
    const handleApplyFuelCalc = () => {
        const rate = Number(customDieselRate) || currentFuel.price;
        const fuelIdx = TRUCK_EXPENSE_CATEGORIES.findIndex(c => c.key === 'Fuel');
        if (fuelIdx === -1) return;
        const unit = currentFuel.unit;
        const unitLabel = unit.includes('kg') ? 'Kg' : 'L';

        if (fuelCalcMode === 'liters') {
            const ltr = Number(fuelLiters) || 0;
            if (ltr <= 0) return toast.error(`Kripya quantity daalo (${unitLabel})`);
            const total = Math.round(ltr * rate);
            const note = `Fuel: ${ltr} ${unitLabel} @ ₹${rate.toFixed(2)}/${unitLabel} (${selectedFuelCity}) [${selectedFuelType}]`;
            setExpenses(prev => prev.map((e, i) => i === fuelIdx ? { ...e, amount: total, note } : e));
            toast.success(`Fuel auto-filled: ₹${total.toLocaleString('en-IN')} (${ltr} ${unitLabel} @ ₹${rate}) ⛽`);
            setShowFuelCalc(false);
        } else {
            const dist = Number(fuelDistanceKm) || 0;
            const mil = Number(fuelMileageKmpl) || 6.0;
            if (dist <= 0) return toast.error('Kripya Trip Distance (KM) daalo');
            const res = calculateTripFuel(dist, mil, rate);
            const note = `Trip Fuel: ${dist} km @ ${mil} km/${unitLabel} (${res.liters} ${unitLabel} @ ₹${rate.toFixed(2)}/${unitLabel} - ${selectedFuelCity}) [${selectedFuelType}]`;
            setExpenses(prev => prev.map((e, i) => i === fuelIdx ? { ...e, amount: res.totalCost, note } : e));
            toast.success(`Trip Fuel auto-filled: ₹${res.totalCost.toLocaleString('en-IN')} (${res.liters} ${unitLabel}) ⛽`);
            setShowFuelCalc(false);
        }
    };

    // Quick Fuel Voucher Direct Save
    const handleQuickFuelSave = async () => {
        if (!quickTruck) return toast.error('Pehle truck select karo');
        const rate = Number(quickCustomRate) || quickCurrentFuel.price;
        const unit = quickCurrentFuel.unit;
        const unitLabel = unit.includes('kg') ? 'Kg' : 'L';
        let amount = 0;
        let note = '';

        if (quickMode === 'liters') {
            const ltr = Number(quickLiters) || 0;
            if (ltr <= 0) return toast.error(`Kripya quantity daalo (${unitLabel})`);
            amount = Math.round(ltr * rate);
            note = `Fuel: ${ltr} ${unitLabel} @ ₹${rate.toFixed(2)}/${unitLabel} (${quickCity}) [${quickFuelType}]`;
        } else {
            const dist = Number(quickDistanceKm) || 0;
            const mil = Number(quickMileageKmpl) || 6.0;
            if (dist <= 0) return toast.error('Kripya Distance (KM) daalo');
            const res = calculateTripFuel(dist, mil, rate);
            amount = res.totalCost;
            note = `Trip Fuel: ${dist} km @ ${mil} km/${unitLabel} (${res.liters} ${unitLabel} @ ₹${rate.toFixed(2)}/${unitLabel} - ${quickCity}) [${quickFuelType}]`;
        }

        const lr = lorryReceipts.find(l => l.lrNo === quickLR);
        const lrTag = lr ? ` | LR# ${lr.lrNo} (${lr.fromPlace}→${lr.toPlace})` : '';

        setQuickSaving(true);
        try {
            await addVoucher({
                date: quickDate,
                voucher_no: `FUEL-${quickTruck}-${Date.now().toString().slice(-5)}`,
                description: `[Truck: ${quickTruck}] Fuel${lrTag} | ${note}`,
                amount,
                payment_mode: quickPayMode,
                party_name: quickTruck
            });
            toast.success(`Fuel expense ₹${amount.toLocaleString('en-IN')} saved for ${quickTruck} ⛽✅`);
            setShowQuickFuelModal(false);
            setQuickLiters('');
            setQuickDistanceKm('');
            setQuickLR('');
            onRefresh();
        } catch (e: any) {
            toast.error(e.message);
        } finally {
            setQuickSaving(false);
        }
    };

    // Save individual LR Fuel Expense
    const handleSaveSingleLRFuel = async (lr: LorryReceipt, customDist?: number, fuelTypeOverride?: FuelType) => {
        const trk = getTruckDetails(lr.truckNo || '');
        const chosenFuelType: FuelType = fuelTypeOverride || customLRFuelTypes[lr.lrNo] || (autoSyncFuelType === 'Auto' ? trk.fuelType : autoSyncFuelType);
        const chosenMileage: number = autoSyncMileage || trk.mileage || 6.0;

        const fuelCalc = calculateLRTripFuel({
            fromPlace: lr.fromPlace,
            toPlace: lr.toPlace,
            truck: { fuelType: chosenFuelType, mileage: chosenMileage },
            fuelPrices,
            customDistanceKm: customDist || lr.distanceKm
        });

        try {
            await addVoucher({
                date: lr.date || today(),
                voucher_no: `FUEL-${lr.truckNo || 'TRK'}-${lr.lrNo}`,
                description: `[Truck: ${lr.truckNo || 'Fleet'}] ${chosenFuelType} Fuel | LR# ${lr.lrNo} (${lr.fromPlace}→${lr.toPlace}) | ${fuelCalc.description}`,
                amount: fuelCalc.totalCost,
                payment_mode: 'Cash',
                party_name: lr.truckNo || 'Fleet'
            });
            toast.success(`LR# ${lr.lrNo} ${chosenFuelType} expense ₹${fuelCalc.totalCost.toLocaleString('en-IN')} added! ⛽✅`);
            onRefresh();
        } catch (e: any) {
            toast.error(e.message || 'Error saving fuel expense');
        }
    };

    // Bulk Auto-Sync All Pending LRs Fuel
    const handleAutoSyncAllPendingLRs = async () => {
        const pending = lorryReceipts.filter(lr => !isLRFuelLogged(lr.lrNo));
        if (pending.length === 0) {
            toast.success('Sabhi LRs ka fuel expense pehle se recorded hai! ✅');
            return;
        }

        setAutoSyncSaving(true);
        let successCount = 0;
        let totalCost = 0;

        for (const lr of pending) {
            try {
                const trk = getTruckDetails(lr.truckNo || '');
                const cDist = customLRDistances[lr.lrNo];
                const chosenFuelType: FuelType = customLRFuelTypes[lr.lrNo] || (autoSyncFuelType === 'Auto' ? trk.fuelType : autoSyncFuelType);
                const chosenMileage: number = autoSyncMileage || trk.mileage || 6.0;

                const fuelCalc = calculateLRTripFuel({
                    fromPlace: lr.fromPlace,
                    toPlace: lr.toPlace,
                    truck: { fuelType: chosenFuelType, mileage: chosenMileage },
                    fuelPrices,
                    customDistanceKm: cDist || lr.distanceKm
                });

                await addVoucher({
                    date: lr.date || today(),
                    voucher_no: `FUEL-${lr.truckNo || 'TRK'}-${lr.lrNo}`,
                    description: `[Truck: ${lr.truckNo || 'Fleet'}] ${chosenFuelType} Fuel | LR# ${lr.lrNo} (${lr.fromPlace}→${lr.toPlace}) | ${fuelCalc.description}`,
                    amount: fuelCalc.totalCost,
                    payment_mode: 'Cash',
                    party_name: lr.truckNo || 'Fleet'
                });
                successCount++;
                totalCost += fuelCalc.totalCost;
            } catch (err) {
                console.warn(`Failed syncing fuel for LR ${lr.lrNo}:`, err);
            }
        }

        setAutoSyncSaving(false);
        toast.success(`🎉 ${successCount} LRs ka ${autoSyncFuelType} fuel expense (Total ₹${totalCost.toLocaleString('en-IN')} @ ${autoSyncMileage} km/L) successfully sync ho gaya! ⛽`);
        setShowAutoLRFuelModal(false);
        onRefresh();
    };

    // Test IndianAPI connection
    const handleTestApiKey = async () => {
        setTestingApiKey(true);
        setApiTestStatus(null);
        try {
            const res = await testIndianApiConnection(inputApiKey);
            setApiTestStatus({ checked: true, success: res.success, message: res.message });
            if (res.success) {
                saveIndianApiKey(inputApiKey);
                toast.success('IndianAPI key connected & saved! 🚀');
                loadFuelPrices(true);
            } else {
                toast.error(res.message);
            }
        } catch (e: any) {
            setApiTestStatus({ checked: true, success: false, message: e.message });
        } finally {
            setTestingApiKey(false);
        }
    };


    // ── General form state ──────────────────────────────────────────────────────
    const [genForm, setGenForm] = useState<Partial<Voucher>>({
        date: today(), description: '', amount: 0, payment_mode: 'Cash',
        voucher_no: `EXP-${Date.now().toString().slice(-6)}`, party_name: ''
    });
    const [genSaving, setGenSaving] = useState(false);
    const [filterCat, setFilterCat] = useState('All');

    const GEN_CATEGORIES = ['All', 'Fuel', 'Toll', 'Driver Payment', 'Hamali', 'Maintenance', 'Commission', 'Office', 'Other'];

    // ── Filter only real expenses (exclude VCH- vouchers from LR List) ─────────────
    const expenseList = useMemo(() => {
        return vouchers.filter(isExpenseVoucher);
    }, [vouchers]);

    // ── Derived ─────────────────────────────────────────────────────────────────
    const trucks = useMemo(() => {
        const set = new Set<string>();
        lorryReceipts.forEach(lr => { if (lr.truckNo) set.add(lr.truckNo.trim().toUpperCase()); });
        return Array.from(set).sort();
    }, [lorryReceipts]);

    const truckLRs = useMemo(() =>
        selectedTruck
            ? lorryReceipts
                .filter(lr => lr.truckNo?.trim().toUpperCase() === selectedTruck)
                .sort((a, b) => b.date.localeCompare(a.date))
            : [],
        [selectedTruck, lorryReceipts]);

    const filtered = filterCat === 'All'
        ? expenseList
        : expenseList.filter(v =>
            v.description?.toLowerCase().includes(filterCat.toLowerCase()) ||
            v.party_name?.toLowerCase().includes(filterCat.toLowerCase()));

    const totalExpAll = expenseList.reduce((s, v) => s + v.amount, 0);
    const totalExpFiltered = filtered.reduce((s, v) => s + v.amount, 0);
    const truckExpTotal = expenses.reduce((s, e) => s + (Number(e.amount) || 0), 0);

    const breakdown = GEN_CATEGORIES.slice(1).map(cat => ({
        cat,
        total: expenseList.filter(v => v.description?.toLowerCase().includes(cat.toLowerCase())).reduce((s, v) => s + v.amount, 0)
    })).filter(b => b.total > 0);

    // Build Excel / PDF / Print config for Expense Register
    const getExpensesExportConfig = (): AccountingReportConfig => {
        const rows = filtered.map((v, i) => {
            const truckMatch = v.description?.match(/\[Truck:\s*([^\]]+)\]/);
            const truckNo = truckMatch ? truckMatch[1] : (v.party_name && /^[A-Z]{2}\s*\d/.test(v.party_name) ? v.party_name : 'General');
            const cleanDesc = v.description
                ?.replace(/\[Truck:[^\]]+\]\s*/, '')
                ?.trim() || 'Expense';
            const vendor = (truckNo !== 'General' && v.party_name === truckNo) ? '--' : (v.party_name || '--');
            return [
                i + 1,
                v.date,
                v.voucher_no || '--',
                truckNo,
                cleanDesc,
                vendor,
                v.payment_mode || 'Cash',
                Number(v.amount) || 0,
            ];
        });
        return {
            title: `Expense Register (${filterCat})`,
            subtitle: `${filtered.length} Entries • Total: ${fmt(totalExpFiltered)}`,
            filenameBase: `Expense_Register_${today()}`,
            sheetName: 'Expenses',
            companyDetails,
            orientation: 'landscape',
            summaryCards: [
                { label: 'Total Filtered Expenses', value: fmt(totalExpFiltered) },
                { label: 'Total All Expenses', value: fmt(totalExpAll) },
                { label: 'Entries Count', value: String(filtered.length) },
                { label: 'Filter Category', value: filterCat },
            ],
            columns: [
                { header: '#', align: 'center' },
                { header: 'Date', align: 'left' },
                { header: 'Voucher No', align: 'left' },
                { header: 'Truck / Type', align: 'left' },
                { header: 'Description', align: 'left' },
                { header: 'Vendor / Paid To', align: 'left' },
                { header: 'Mode', align: 'center' },
                { header: 'Amount (₹)', align: 'right' },
            ],
            rows,
            totalsRow: ['', 'TOTAL', `${filtered.length} entries`, '', '', '', '', totalExpFiltered],
        };
    };

    // Build Excel / PDF / Print config for Auto LR Petrol Expense Tracker Modal
    const getPetrolExportConfig = (): AccountingReportConfig => {
        if (petrolViewTab === 'truck') {
            const rows = truckPetrolSummary
                .filter(t => !autoLRSearch || t.truckNo.toLowerCase().includes(autoLRSearch.toLowerCase()))
                .map((t, idx) => [
                    idx + 1,
                    t.truckNo,
                    t.trips,
                    t.totalKm,
                    t.litres,
                    t.cost,
                    t.trips > 0 ? Math.round(t.cost / t.trips) : 0,
                ]);
            return {
                title: 'Live Petrol Expense Summary (Per Truck)',
                subtitle: `Mileage: ${petrolMileageInput} km/L • Fuel Rate: ₹${petrolRateInput}/L`,
                filenameBase: `Petrol_Expense_Per_Truck_${today()}`,
                sheetName: 'Truck Petrol',
                companyDetails,
                orientation: 'landscape',
                columns: [
                    { header: '#', align: 'center' },
                    { header: 'Truck Number', align: 'left' },
                    { header: 'Trips (LRs)', align: 'center' },
                    { header: 'Total Distance (KM)', align: 'right' },
                    { header: 'Petrol (Litres)', align: 'right' },
                    { header: 'Petrol Cost (₹)', align: 'right' },
                    { header: 'Avg Cost / Trip (₹)', align: 'right' },
                ],
                rows,
                totalsRow: [
                    '',
                    'TOTAL',
                    rows.reduce((s, r) => s + Number(r[2]), 0),
                    rows.reduce((s, r) => s + Number(r[3]), 0),
                    Math.round(rows.reduce((s, r) => s + Number(r[4]), 0) * 10) / 10,
                    rows.reduce((s, r) => s + Number(r[5]), 0),
                    '',
                ],
            };
        }

        const lrRows = lorryReceipts
            .filter(lr => {
                if (!autoLRSearch) return true;
                const q = autoLRSearch.toLowerCase();
                return (
                    (lr.lrNo && lr.lrNo.toLowerCase().includes(q)) ||
                    (lr.truckNo && lr.truckNo.toLowerCase().includes(q)) ||
                    (lr.fromPlace && lr.fromPlace.toLowerCase().includes(q)) ||
                    (lr.toPlace && lr.toPlace.toLowerCase().includes(q))
                );
            })
            .map((lr, idx) => {
                const dist = lr.distanceKm && lr.distanceKm > 0 ? lr.distanceKm : getResolvedDistance(lr.fromPlace, lr.toPlace).distanceKm;
                const litres = Math.round((dist / (petrolMileageInput || 6.0)) * 10) / 10;
                const cost = Math.round(litres * (petrolRateInput || 94.77));
                return [
                    idx + 1,
                    `LR #${lr.lrNo}`,
                    lr.date || '--',
                    lr.truckNo || 'Unassigned',
                    `${lr.fromPlace || 'Origin'} -> ${lr.toPlace || 'Dest'}`,
                    dist,
                    litres,
                    cost,
                ];
            });
        return {
            title: 'Live Petrol Expense Report (Per LR)',
            subtitle: `Mileage: ${petrolMileageInput} km/L • Fuel Rate: ₹${petrolRateInput}/L`,
            filenameBase: `Petrol_Expense_Per_LR_${today()}`,
            sheetName: 'LR Petrol',
            companyDetails,
            orientation: 'landscape',
            columns: [
                { header: '#', align: 'center' },
                { header: 'LR No', align: 'left' },
                { header: 'Date', align: 'left' },
                { header: 'Truck No', align: 'left' },
                { header: 'Route', align: 'left' },
                { header: 'Distance (KM)', align: 'right' },
                { header: 'Petrol (L)', align: 'right' },
                { header: 'Expense (₹)', align: 'right' },
            ],
            rows: lrRows,
            totalsRow: [
                '',
                'TOTAL',
                `${lrRows.length} LRs`,
                '',
                '',
                lrRows.reduce((s, r) => s + Number(r[5]), 0),
                Math.round(lrRows.reduce((s, r) => s + Number(r[6]), 0) * 10) / 10,
                lrRows.reduce((s, r) => s + Number(r[7]), 0),
            ],
        };
    };

    // Expenses grouped by truck
    const byTruck = useMemo(() => {
        const map: Record<string, { amount: number; count: number }> = {};
        expenseList.forEach(v => {
            const match = v.description?.match(/\[Truck:\s*([^\]]+)\]/);
            const key = match ? match[1] : (v.party_name && (v.party_name.startsWith('HR') || v.party_name.startsWith('DL') || v.party_name.match(/^[A-Z]{2}\s*\d/)) ? v.party_name : '(General)');
            if (!map[key]) map[key] = { amount: 0, count: 0 };
            map[key].amount += v.amount;
            map[key].count += 1;
        });
        return Object.entries(map).sort((a, b) => b[1].amount - a[1].amount);
    }, [expenseList]);

    // ── Handlers ────────────────────────────────────────────────────────────────
    const updateExpense = (idx: number, field: keyof TruckExpenseEntry, value: string | number) =>
        setExpenses(prev => prev.map((e, i) => i === idx ? { ...e, [field]: value } : e));

    const handleTruckExpenseSave = async () => {
        if (!selectedTruck) return toast.error('Pehle truck select karo');
        const active = expenses.filter(e => Number(e.amount) > 0);
        if (active.length === 0) return toast.error('Kam se kam ek expense amount daalo');
        setSaving(true);
        try {
            const lr = truckLRs.find(l => l.lrNo === selectedLR);
            const lrTag = lr ? ` | LR# ${lr.lrNo} (${lr.fromPlace}→${lr.toPlace})` : '';
            await Promise.all(active.map((e, i) =>
                addVoucher({
                    date: expDate,
                    voucher_no: `TRK-${selectedTruck}-${Date.now().toString().slice(-5)}-${i}`,
                    description: `[Truck: ${selectedTruck}] ${e.category}${lrTag}${e.note ? ' | ' + e.note : ''}`,
                    amount: Number(e.amount),
                    payment_mode: payMode,
                    party_name: selectedTruck,
                })
            ));
            toast.success(`${active.length} expense(s) saved for ${selectedTruck} ✅`);
            setShowTruckForm(false);
            setExpenses(TRUCK_EXPENSE_CATEGORIES.map(c => ({ category: c.key, amount: 0, note: '' })));
            setSelectedLR('');
            onRefresh();
        } catch (e: any) { toast.error(e.message); }
        finally { setSaving(false); }
    };

    const handleGenSave = async () => {
        if (!genForm.description || !genForm.amount) return toast.error('Description and amount required');
        setGenSaving(true);
        try {
            await addVoucher(genForm);
            toast.success('Expense saved');
            setShowGenForm(false);
            setGenForm({ date: today(), description: '', amount: 0, payment_mode: 'Cash', voucher_no: `EXP-${Date.now().toString().slice(-6)}`, party_name: '' });
            onRefresh();
        } catch (e: any) { toast.error(e.message); }
        finally { setGenSaving(false); }
    };

    return (
        <div className="space-y-5">

            {/* ── OpenFuel & IndianAPI Live Daily Fuel Ticker Banner ── */}
            <div className="bg-gradient-to-r from-amber-500 via-orange-600 to-rose-600 text-white rounded-2xl p-4 shadow-sm">
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                        <div className="w-11 h-11 rounded-xl bg-white/20 backdrop-blur-md flex items-center justify-center text-2xl shadow-inner">
                            {selectedFuelType === 'CNG' ? '🌿' : '⛽'}
                        </div>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <span className="font-black text-sm uppercase tracking-wider">
                                    DAILY LIVE {selectedFuelType.toUpperCase()} PRICES (INDIA)
                                </span>
                                <span className="inline-flex items-center gap-1.5 text-[10px] bg-white/25 backdrop-blur px-2.5 py-0.5 rounded-full font-bold">
                                    <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                                    {fuelPrices?.source || 'OpenFuel & IndianAPI (Daily 06:00 AM)'}
                                </span>
                            </div>

                            {/* Corridor Rates for selected fuel type */}
                            <div className="text-xs text-white/95 mt-1 flex items-center gap-2.5 flex-wrap font-medium">
                                <span>Delhi: <strong>₹{(findFuelPrice(fuelPrices, selectedFuelType, 'Delhi').price).toFixed(2)}{currentFuel.unit.replace('₹', '')}</strong></span>
                                <span className="text-white/40">•</span>
                                <span>Haryana: <strong>₹{(findFuelPrice(fuelPrices, selectedFuelType, 'Haryana').price).toFixed(2)}{currentFuel.unit.replace('₹', '')}</strong></span>
                                <span className="text-white/40">•</span>
                                <span>UP: <strong>₹{(findFuelPrice(fuelPrices, selectedFuelType, 'Uttar Pradesh').price).toFixed(2)}{currentFuel.unit.replace('₹', '')}</strong></span>
                                <span className="text-white/40">•</span>
                                <span>Rajasthan: <strong>₹{(findFuelPrice(fuelPrices, selectedFuelType, 'Rajasthan').price).toFixed(2)}{currentFuel.unit.replace('₹', '')}</strong></span>
                                <span className="text-white/40">•</span>
                                <span>Maharashtra: <strong>₹{(findFuelPrice(fuelPrices, selectedFuelType, 'Maharashtra').price).toFixed(2)}{currentFuel.unit.replace('₹', '')}</strong></span>
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap">
                        {/* Fuel Type Switcher */}
                        <div className="flex items-center bg-black/25 backdrop-blur-md p-1 rounded-xl border border-white/20 text-xs font-bold">
                            {(['Diesel', 'CNG', 'Petrol'] as FuelType[]).map(ft => (
                                <button
                                    key={ft}
                                    type="button"
                                    onClick={() => setSelectedFuelType(ft)}
                                    className={`px-2.5 py-1 rounded-lg transition cursor-pointer flex items-center gap-1 ${selectedFuelType === ft
                                            ? 'bg-white text-orange-900 font-black shadow-xs'
                                            : 'text-white/80 hover:text-white'
                                        }`}
                                >
                                    <span>{ft === 'CNG' ? '🌿' : '⛽'}</span>
                                    <span>{ft}</span>
                                </button>
                            ))}
                        </div>

                        <button
                            type="button"
                            onClick={() => setShowApiKeyModal(true)}
                            className="px-2.5 py-1.5 text-xs bg-white/20 hover:bg-white/30 rounded-xl font-bold backdrop-blur transition cursor-pointer flex items-center gap-1 text-white"
                            title="Configure IndianAPI Key (x-api-key)"
                        >
                            <span>🔑</span>
                            <span className="hidden sm:inline">API Key</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => loadFuelPrices(true)}
                            disabled={loadingFuel}
                            className="px-3 py-1.5 text-xs bg-white/20 hover:bg-white/30 rounded-xl font-bold backdrop-blur transition cursor-pointer flex items-center gap-1.5"
                            title="Fetch latest rates from OpenFuel / IndianAPI"
                        >
                            <span>{loadingFuel ? '⌛' : '↻'}</span>
                            <span className="hidden sm:inline">Refresh</span>
                        </button>

                        <button
                            type="button"
                            onClick={() => {
                                setQuickTruck(selectedTruck || (trucks[0] || ''));
                                setShowQuickFuelModal(true);
                            }}
                            className="px-3.5 py-1.5 text-xs bg-white text-orange-700 hover:bg-amber-50 rounded-xl font-black shadow-sm transition cursor-pointer flex items-center gap-1.5"
                        >
                            <span>⚡</span>
                            <span>+ Quick Refuel</span>
                        </button>
                    </div>
                </div>
            </div>

            {/* ── Top Row ── */}
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex gap-3 flex-wrap">
                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm px-5 py-3">
                        <div className="text-xs text-gray-500 font-bold">TOTAL EXPENSES</div>
                        <div className="text-xl font-black text-red-600">{fmt(totalExpAll)}</div>
                    </div>
                    <div className="bg-white rounded-xl border border-gray-100 shadow-sm px-5 py-3">
                        <div className="text-xs text-gray-500 font-bold">TOTAL ENTRIES</div>
                        <div className="text-xl font-black text-orange-600">{expenseList.length}</div>
                    </div>
                </div>
                <div className="flex gap-2 flex-wrap items-center">
                    {/* Petrol Expense Tracker Button */}
                    <button
                        onClick={() => setShowAutoLRFuelModal(true)}
                        className="px-4 py-2.5 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 text-white rounded-xl font-black shadow-md transition flex items-center gap-2 cursor-pointer"
                        title="View live Petrol expense calculated per LR and per Truck (No ledger entries created)"
                    >
                        <span>⛽</span>
                        <span>Petrol Expense Tracker</span>
                        <span className="bg-amber-100 text-amber-950 text-[10px] font-black px-1.5 py-0.5 rounded-full">
                            {lorryReceipts.length} LRs
                        </span>
                    </button>

                    <button onClick={() => {
                        setQuickTruck(selectedTruck || (trucks[0] || ''));
                        setShowQuickFuelModal(true);
                    }}
                        className="px-4 py-2.5 bg-amber-600 text-white rounded-xl font-bold shadow hover:bg-amber-700 transition flex items-center gap-2 cursor-pointer">
                        <span>⛽</span>
                        <span>+ Quick Fuel</span>
                    </button>
                    <ExportActionBar getConfig={getExpensesExportConfig} />

                    <button onClick={() => { setShowTruckForm(v => !v); setShowGenForm(false); }}
                        className="px-4 py-2.5 bg-orange-600 text-white rounded-xl font-bold shadow hover:bg-orange-700 transition flex items-center gap-2">
                        🚛 Truck Expense
                    </button>
                    <button onClick={() => { setShowGenForm(v => !v); setShowTruckForm(false); }}
                        className="px-4 py-2.5 bg-red-600 text-white rounded-xl font-bold shadow hover:bg-red-700 transition">
                        + General Expense
                    </button>
                </div>
            </div>

            {/* ── Real-Time Petrol Expense by Truck Banner (Pure Analytics - No Ledger) ── */}
            <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-600 rounded-2xl p-4 text-white shadow-md flex items-center justify-between gap-4 flex-wrap">
                <div className="flex items-center gap-3">
                    <div className="w-12 h-12 rounded-2xl bg-white/20 backdrop-blur-xs flex items-center justify-center text-2xl">
                        ⛽
                    </div>
                    <div>
                        <div className="text-xs font-black uppercase tracking-wider text-amber-100">
                            LIVE PETROL EXPENSE (PER TRUCK & LR @ {petrolMileageInput} KM/L)
                        </div>
                        <div className="text-2xl font-black mt-0.5">
                            ₹{totalFleetPetrolCost.toLocaleString('en-IN')}{' '}
                            <span className="text-xs font-normal text-amber-100">
                                ({totalFleetPetrolLitres.toLocaleString('en-IN')} L across {totalFleetKm.toLocaleString('en-IN')} KM)
                            </span>
                        </div>
                        <div className="text-[11px] text-amber-100/90 mt-0.5">
                            🛡️ Calculated distance-wise • Ledger me koi entry nahi jaati (Ledger 100% clean)
                        </div>
                    </div>
                </div>
                <button
                    onClick={() => setShowAutoLRFuelModal(true)}
                    className="px-4 py-2 bg-white text-amber-900 hover:bg-amber-50 rounded-xl font-black text-xs shadow-sm transition cursor-pointer flex items-center gap-1.5"
                >
                    <span>🔍</span>
                    <span>View Per Truck & LR Details</span>
                </button>
            </div>

            {/* ── Truck-wise summary ── */}
            {byTruck.length > 0 && (
                <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
                    {byTruck.map(([truck, data]) => (
                        <div key={truck} className="bg-white rounded-xl border border-orange-100 shadow-sm p-3 text-center">
                            <div className="text-xs font-bold text-orange-700 truncate mb-1">🚛 {truck}</div>
                            <div className="font-black text-red-600 text-sm">{fmt(data.amount)}</div>
                            <div className="text-xs text-gray-400">{data.count} entries</div>
                        </div>
                    ))}
                </div>
            )}

            {/* ══ TRUCK EXPENSE FORM ══ */}
            {showTruckForm && (
                <div className="bg-orange-50 border-2 border-orange-300 rounded-2xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                        <h3 className="font-black text-orange-800 text-lg">🚛 Truck Expense Entry</h3>
                        <button onClick={() => setShowTruckForm(false)} className="text-gray-400 hover:text-gray-700 text-2xl font-bold leading-none">&times;</button>
                    </div>

                    {/* Truck / LR / Date / Mode */}
                    <div className="grid grid-cols-1 md:grid-cols-4 gap-3 bg-white rounded-xl p-4 border border-orange-100">
                        <div>
                            <label className="block text-xs font-black text-orange-700 mb-1">🚛 TRUCK NO *</label>
                            <select value={selectedTruck} onChange={e => { setSelectedTruck(e.target.value); setSelectedLR(''); }}
                                className="w-full border-2 border-orange-300 rounded-lg px-3 py-2.5 text-sm font-bold bg-orange-50 focus:outline-none focus:border-orange-500">
                                <option value="">— Select Truck —</option>
                                {trucks.map(t => <option key={t} value={t}>{t}</option>)}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-black text-orange-700 mb-1">📋 LINK LR (Optional)</label>
                            <select value={selectedLR} onChange={e => setSelectedLR(e.target.value)} disabled={!selectedTruck}
                                className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-orange-400 disabled:bg-gray-100 disabled:text-gray-400">
                                <option value="">— No LR —</option>
                                {truckLRs.map(lr => (
                                    <option key={lr.lrNo} value={lr.lrNo}>
                                        LR# {lr.lrNo} | {lr.date} | {lr.fromPlace}→{lr.toPlace}
                                    </option>
                                ))}
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-black text-orange-700 mb-1">📅 DATE *</label>
                            <input type="date" value={expDate} onChange={e => setExpDate(e.target.value)}
                                className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-orange-400" />
                        </div>
                        <div>
                            <label className="block text-xs font-black text-orange-700 mb-1">💳 PAYMENT MODE</label>
                            <select value={payMode} onChange={e => setPayMode(e.target.value)}
                                className="w-full border border-gray-200 rounded-lg px-3 py-2.5 text-sm focus:outline-none focus:border-orange-400">
                                {['Cash', 'Bank Transfer', 'UPI', 'Cheque', 'NEFT', 'RTGS', 'Fuel Card'].map(m => <option key={m}>{m}</option>)}
                            </select>
                        </div>
                    </div>

                    {/* Expense category grid */}
                    <div>
                        <div className="text-xs font-black text-orange-700 mb-3 uppercase tracking-wider flex items-center justify-between">
                            <span>💰 Expense Categories — Jo bhi hua daalo (0 wale skip ho jaayenge)</span>
                            <span className="text-[11px] text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full font-bold">
                                ⛽ Fuel me Live Diesel Auto-Calculator active hai
                            </span>
                        </div>
                        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                            {TRUCK_EXPENSE_CATEGORIES.map((cat, idx) => (
                                <div key={cat.key}
                                    className={`bg-white rounded-xl border p-3 transition-all ${Number(expenses[idx].amount) > 0 ? 'border-orange-400 shadow-md' : 'border-gray-200'} ${cat.key === 'Fuel' ? 'ring-1 ring-amber-300' : ''}`}>
                                    <div className="flex items-center gap-2 mb-2 flex-wrap">
                                        <span className="text-base">{cat.icon}</span>
                                        <span className="text-sm font-bold text-gray-700">{cat.label}</span>

                                        {/* Smart Live Diesel calculator toggle for Fuel */}
                                        {cat.key === 'Fuel' && (
                                            <button
                                                type="button"
                                                onClick={() => setShowFuelCalc(v => !v)}
                                                className="ml-auto text-[10px] bg-amber-500 hover:bg-amber-600 text-white px-2 py-0.5 rounded-md font-bold transition flex items-center gap-1 cursor-pointer shadow-xs"
                                                title="Open OpenFuel live rate calculator"
                                            >
                                                <span>⚡ Live ₹{(Number(customDieselRate) || currentFuel.price).toFixed(2)}/{currentFuel.unit === '₹/kg' ? 'kg' : 'L'}</span>
                                                <span>{showFuelCalc ? '▲' : '▼'}</span>
                                            </button>
                                        )}

                                        {cat.key !== 'Fuel' && Number(expenses[idx].amount) > 0 && (
                                            <span className="ml-auto text-xs font-black text-orange-600">
                                                ₹{Number(expenses[idx].amount).toLocaleString('en-IN')}
                                            </span>
                                        )}
                                    </div>

                                    {/* Inline Live Fuel Calculator (OpenFuel API) */}
                                    {cat.key === 'Fuel' && showFuelCalc && (
                                        <div className="bg-amber-50/90 border border-amber-300 rounded-xl p-3 mb-2.5 text-xs space-y-2.5 animate-fadeIn">
                                            <div className="flex items-center justify-between">
                                                <span className="font-black text-amber-900 flex items-center gap-1">
                                                    <span>⛽ Live Fuel Calculator</span>
                                                    <span className="text-[9px] bg-amber-200 text-amber-800 px-1 py-0.5 rounded font-black">OpenFuel</span>
                                                </span>
                                                <div className="flex bg-amber-200/80 rounded p-0.5 text-[10px] font-bold">
                                                    <button
                                                        type="button"
                                                        onClick={() => setFuelCalcMode('liters')}
                                                        className={`px-2 py-0.5 rounded cursor-pointer transition ${fuelCalcMode === 'liters' ? 'bg-amber-600 text-white font-black' : 'text-amber-900'}`}
                                                    >
                                                        By Litres
                                                    </button>
                                                    <button
                                                        type="button"
                                                        onClick={() => setFuelCalcMode('distance')}
                                                        className={`px-2 py-0.5 rounded cursor-pointer transition ${fuelCalcMode === 'distance' ? 'bg-amber-600 text-white font-black' : 'text-amber-900'}`}
                                                    >
                                                        By Distance (KM)
                                                    </button>
                                                </div>
                                            </div>

                                            {/* Location & Rate */}
                                            <div className="grid grid-cols-2 gap-2">
                                                <div>
                                                    <label className="block text-[10px] font-bold text-amber-800 mb-0.5">Location (City/State)</label>
                                                    <select
                                                        value={selectedFuelCity}
                                                        onChange={e => setSelectedFuelCity(e.target.value)}
                                                        className="w-full bg-white border border-amber-300 rounded px-1.5 py-1 text-xs font-bold text-gray-800"
                                                    >
                                                        {getAvailableFuelLocations(fuelPrices || { last_updated_ist: '', petrol: [], diesel: [] }).map(c => (
                                                            <option key={c} value={c}>{c}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                                <div>
                                                    <label className="block text-[10px] font-bold text-amber-800 mb-0.5">Diesel Rate (₹/L)</label>
                                                    <input
                                                        type="number"
                                                        step="0.01"
                                                        value={customDieselRate}
                                                        onChange={e => setCustomDieselRate(e.target.value ? +e.target.value : '')}
                                                        className="w-full bg-white border border-amber-300 rounded px-1.5 py-1 text-xs font-black text-amber-900"
                                                    />
                                                </div>
                                            </div>

                                            {/* Mode Inputs */}
                                            {fuelCalcMode === 'liters' ? (
                                                <div>
                                                    <label className="block text-[10px] font-bold text-amber-800 mb-0.5">Litres Filled (L)</label>
                                                    <div className="flex items-center gap-1.5">
                                                        <input
                                                            type="number"
                                                            placeholder="e.g. 150"
                                                            value={fuelLiters}
                                                            onChange={e => setFuelLiters(e.target.value ? +e.target.value : '')}
                                                            className="flex-1 bg-white border border-amber-300 rounded px-2 py-1 text-xs font-black text-gray-900"
                                                        />
                                                        <div className="flex gap-1 text-[10px]">
                                                            {[50, 100, 150, 200].map(l => (
                                                                <button
                                                                    key={l}
                                                                    type="button"
                                                                    onClick={() => setFuelLiters(l)}
                                                                    className="bg-amber-200/90 hover:bg-amber-300 text-amber-900 px-1.5 py-0.5 rounded font-bold cursor-pointer"
                                                                >
                                                                    +{l}L
                                                                </button>
                                                            ))}
                                                        </div>
                                                    </div>
                                                </div>
                                            ) : (
                                                <div className="grid grid-cols-2 gap-2">
                                                    <div>
                                                        <label className="block text-[10px] font-bold text-amber-800 mb-0.5">Trip Distance (KM)</label>
                                                        <input
                                                            type="number"
                                                            placeholder="e.g. 450"
                                                            value={fuelDistanceKm}
                                                            onChange={e => setFuelDistanceKm(e.target.value ? +e.target.value : '')}
                                                            className="w-full bg-white border border-amber-300 rounded px-2 py-1 text-xs font-black text-gray-900"
                                                        />
                                                    </div>
                                                    <div>
                                                        <label className="block text-[10px] font-bold text-amber-800 mb-0.5">Truck Mileage ({selectedFuelType === 'CNG' ? 'KM/kg' : 'KM/L'})</label>
                                                        <input
                                                            type="number"
                                                            step="0.1"
                                                            placeholder="e.g. 6.0"
                                                            value={fuelMileageKmpl}
                                                            onChange={e => setFuelMileageKmpl(+e.target.value || 6.0)}
                                                            className="w-full bg-white border border-amber-300 rounded px-2 py-1 text-xs font-black text-gray-900"
                                                        />
                                                    </div>
                                                </div>
                                            )}

                                            {/* Preview & Apply button */}
                                            <div className="flex items-center justify-between pt-1.5 border-t border-amber-200">
                                                <div>
                                                    <span className="text-[10px] text-amber-700 block">Auto Calculated Total</span>
                                                    <span className="text-sm font-black text-amber-900">
                                                        ₹{fuelCalcMode === 'liters'
                                                            ? Math.round((Number(fuelLiters) || 0) * (Number(customDieselRate) || currentFuel.price)).toLocaleString('en-IN')
                                                            : calculateTripFuel(Number(fuelDistanceKm) || 0, Number(fuelMileageKmpl) || 6.0, Number(customDieselRate) || currentFuel.price).totalCost.toLocaleString('en-IN')
                                                        }
                                                    </span>
                                                </div>
                                                <button
                                                    type="button"
                                                    onClick={handleApplyFuelCalc}
                                                    className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg text-xs font-black shadow-xs cursor-pointer flex items-center gap-1"
                                                >
                                                    <span>✓</span>
                                                    <span>Apply to Fuel</span>
                                                </button>
                                            </div>
                                        </div>
                                    )}

                                    <div className="flex gap-2">
                                        <input type="number" placeholder="Amount (₹)"
                                            value={expenses[idx].amount || ''}
                                            onChange={e => updateExpense(idx, 'amount', +e.target.value)}
                                            className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-orange-400 min-w-0" />
                                        <input type="text" placeholder="Note (optional)"
                                            value={expenses[idx].note}
                                            onChange={e => updateExpense(idx, 'note', e.target.value)}
                                            className="flex-1 border border-gray-200 rounded-lg px-2 py-1.5 text-sm focus:outline-none focus:border-orange-400 min-w-0" />
                                    </div>
                                </div>
                            ))}
                        </div>
                    </div>

                    {/* Total + Save */}
                    <div className="flex items-center justify-between bg-orange-100 rounded-xl px-5 py-4 border border-orange-200">
                        <div>
                            <div className="text-xs font-bold text-orange-700">TOTAL — {selectedTruck || 'TRUCK'}</div>
                            <div className="text-2xl font-black text-orange-800">{fmt(truckExpTotal)}</div>
                            <div className="text-xs text-orange-600">{expenses.filter(e => Number(e.amount) > 0).length} categories active</div>
                        </div>
                        <div className="flex gap-3">
                            <button onClick={() => setExpenses(TRUCK_EXPENSE_CATEGORIES.map(c => ({ category: c.key, amount: 0, note: '' })))}
                                className="px-4 py-2 border border-orange-300 rounded-xl text-sm font-semibold text-orange-700 hover:bg-orange-50">
                                Clear All
                            </button>
                            <button onClick={handleTruckExpenseSave}
                                disabled={saving || !selectedTruck || truckExpTotal === 0}
                                className="px-6 py-2.5 bg-orange-600 text-white rounded-xl text-sm font-black shadow hover:bg-orange-700 disabled:opacity-60 disabled:cursor-not-allowed">
                                {saving ? 'Saving...' : `💾 Save ${expenses.filter(e => Number(e.amount) > 0).length} Expense(s)`}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ══ QUICK FUEL ENTRY MODAL (OpenFuel & IndianAPI) ══ */}
            {showQuickFuelModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fadeIn">
                    <div className="bg-white rounded-3xl max-w-lg w-full p-6 shadow-2xl border border-amber-200 space-y-4 max-h-[90vh] overflow-y-auto">
                        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                            <div className="flex items-center gap-2">
                                <div className="w-9 h-9 rounded-xl bg-amber-500 text-white flex items-center justify-center text-xl shadow-xs">
                                    {quickFuelType === 'CNG' ? '🌿' : '⛽'}
                                </div>
                                <div>
                                    <h3 className="font-black text-gray-900 text-base">Quick Fuel Expense Entry</h3>
                                    <div className="text-xs text-gray-500 font-medium">Real-time daily fuel pricing ({quickFuelType})</div>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowQuickFuelModal(false)}
                                className="text-gray-400 hover:text-gray-700 text-2xl font-bold leading-none cursor-pointer"
                            >
                                &times;
                            </button>
                        </div>

                        {/* Truck & Fuel Type */}
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-black text-gray-700 mb-1">🚛 TRUCK NO *</label>
                                <select
                                    value={quickTruck}
                                    onChange={e => {
                                        const tNo = e.target.value;
                                        setQuickTruck(tNo);
                                        setQuickLR('');
                                        if (tNo) {
                                            const trk = getTruckDetails(tNo);
                                            setQuickFuelType(trk.fuelType);
                                            setQuickMileageKmpl(trk.mileage);
                                        }
                                    }}
                                    className="w-full border-2 border-amber-300 rounded-xl px-3 py-2 text-sm font-bold bg-amber-50/50 focus:outline-none focus:border-amber-500"
                                >
                                    <option value="">— Select Truck —</option>
                                    {trucks.map(t => <option key={t} value={t}>{t}</option>)}
                                </select>
                            </div>

                            <div>
                                <label className="block text-xs font-black text-gray-700 mb-1">⛽ FUEL TYPE</label>
                                <select
                                    value={quickFuelType}
                                    onChange={e => {
                                        const fType = e.target.value as FuelType;
                                        setQuickFuelType(fType);
                                        setQuickMileageKmpl(6.0);
                                    }}
                                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm font-bold text-gray-800 focus:outline-none focus:border-amber-500"
                                >
                                    <option value="Diesel">⛽ Diesel</option>
                                    <option value="CNG">🌿 CNG</option>
                                    <option value="Petrol">⚡ Petrol</option>
                                </select>
                            </div>
                        </div>

                        {/* Link LR */}
                        <div>
                            <label className="block text-xs font-black text-gray-700 mb-1">📋 LINK TRIP LR (Auto-Fills Route & KM)</label>
                            <select
                                value={quickLR}
                                onChange={e => {
                                    const lrNo = e.target.value;
                                    setQuickLR(lrNo);
                                    const lr = lorryReceipts.find(l => l.lrNo === lrNo);
                                    if (lr) {
                                        if (lr.truckNo) {
                                            setQuickTruck(lr.truckNo);
                                            const trk = getTruckDetails(lr.truckNo);
                                            setQuickFuelType(trk.fuelType);
                                            setQuickMileageKmpl(trk.mileage);
                                        }
                                        const distRes = estimateRouteDistance(lr.fromPlace, lr.toPlace);
                                        setQuickDistanceKm(distRes.distanceKm);
                                        setQuickMode('distance');
                                        if (lr.fromPlace) {
                                            const match = getAvailableFuelLocations(fuelPrices).find(c =>
                                                c.toLowerCase().includes(lr.fromPlace.toLowerCase()) || lr.fromPlace.toLowerCase().includes(c.toLowerCase())
                                            );
                                            if (match) setQuickCity(match);
                                        }
                                    }
                                }}
                                className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-amber-400"
                            >
                                <option value="">— Select Trip LR (Optional) —</option>
                                {lorryReceipts
                                    .filter(lr => !quickTruck || lr.truckNo?.trim().toUpperCase() === quickTruck.trim().toUpperCase())
                                    .slice(0, 15)
                                    .map(lr => (
                                        <option key={lr.lrNo} value={lr.lrNo}>
                                            LR# {lr.lrNo} | {lr.fromPlace} → {lr.toPlace} ({lr.truckNo || 'No Truck'})
                                        </option>
                                    ))
                                }
                            </select>
                        </div>

                        {/* Location & Live Fuel Rate */}
                        <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3.5 space-y-3">
                            <div className="grid grid-cols-2 gap-3">
                                <div>
                                    <label className="block text-xs font-black text-amber-900 mb-1">📍 FUEL LOCATION</label>
                                    <select
                                        value={quickCity}
                                        onChange={e => setQuickCity(e.target.value)}
                                        className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-sm font-bold text-gray-800 focus:outline-none focus:border-amber-500"
                                    >
                                        {getAvailableFuelLocations(fuelPrices).map(c => (
                                            <option key={c} value={c}>{c}</option>
                                        ))}
                                    </select>
                                </div>
                                <div>
                                    <label className="block text-xs font-black text-amber-900 mb-1">
                                        LIVE RATE ({quickCurrentFuel.unit})
                                    </label>
                                    <input
                                        type="number"
                                        step="0.01"
                                        value={quickCustomRate}
                                        onChange={e => setQuickCustomRate(e.target.value ? +e.target.value : '')}
                                        className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-sm font-black text-amber-900 focus:outline-none focus:border-amber-500"
                                    />
                                </div>
                            </div>

                            {/* Mode tabs */}
                            <div className="flex bg-amber-200/60 rounded-xl p-1 text-xs font-bold">
                                <button
                                    type="button"
                                    onClick={() => setQuickMode('distance')}
                                    className={`flex-1 py-1.5 rounded-lg transition cursor-pointer ${quickMode === 'distance' ? 'bg-amber-600 text-white font-black shadow-xs' : 'text-amber-900 hover:text-amber-950'}`}
                                >
                                    🗺️ By Route Distance & Mileage
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setQuickMode('liters')}
                                    className={`flex-1 py-1.5 rounded-lg transition cursor-pointer ${quickMode === 'liters' ? 'bg-amber-600 text-white font-black shadow-xs' : 'text-amber-900 hover:text-amber-950'}`}
                                >
                                    ⛽ By Quantity ({quickFuelType === 'CNG' ? 'Kg' : 'Litres'})
                                </button>
                            </div>

                            {/* Mode input fields */}
                            {quickMode === 'distance' ? (
                                <div className="grid grid-cols-2 gap-3">
                                    <div>
                                        <label className="block text-xs font-black text-amber-900 mb-1">TRIP DISTANCE (KM) *</label>
                                        <input
                                            type="number"
                                            placeholder="e.g. 1420"
                                            value={quickDistanceKm}
                                            onChange={e => setQuickDistanceKm(e.target.value ? +e.target.value : '')}
                                            className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-sm font-black text-gray-900 focus:outline-none focus:border-amber-500"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-black text-amber-900 mb-1">
                                            MILEAGE ({quickFuelType === 'CNG' ? 'KM/kg' : 'KM/L'})
                                        </label>
                                        <input
                                            type="number"
                                            step="0.1"
                                            value={quickMileageKmpl}
                                            onChange={e => setQuickMileageKmpl(+e.target.value || 6.0)}
                                            className="w-full bg-white border border-amber-300 rounded-xl px-3 py-2 text-sm font-black text-gray-900 focus:outline-none focus:border-amber-500"
                                        />
                                    </div>
                                </div>
                            ) : (
                                <div>
                                    <label className="block text-xs font-black text-amber-900 mb-1">
                                        TOTAL {quickFuelType === 'CNG' ? 'KG' : 'LITRES'} *
                                    </label>
                                    <div className="flex gap-2 items-center">
                                        <input
                                            type="number"
                                            placeholder={`Enter ${quickFuelType === 'CNG' ? 'kg' : 'litres'} (e.g. 150)`}
                                            value={quickLiters}
                                            onChange={e => setQuickLiters(e.target.value ? +e.target.value : '')}
                                            className="flex-1 bg-white border border-amber-300 rounded-xl px-3 py-2 text-sm font-black text-gray-900 focus:outline-none focus:border-amber-500"
                                        />
                                        <div className="flex gap-1 text-xs">
                                            {[50, 100, 150, 200, 300].map(l => (
                                                <button
                                                    key={l}
                                                    type="button"
                                                    onClick={() => setQuickLiters(l)}
                                                    className="bg-amber-200 hover:bg-amber-300 text-amber-900 px-2 py-1 rounded-lg font-bold cursor-pointer text-xs"
                                                >
                                                    +{l}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                </div>
                            )}

                            {/* Live calculation banner */}
                            <div className="bg-white rounded-xl p-3 border border-amber-200 flex items-center justify-between">
                                <div>
                                    <div className="text-[10px] font-bold text-gray-500 uppercase">CALCULATED FUEL EXPENSE</div>
                                    <div className="text-xl font-black text-amber-900">
                                        ₹{quickMode === 'liters'
                                            ? Math.round((Number(quickLiters) || 0) * (Number(quickCustomRate) || quickCurrentFuel.price)).toLocaleString('en-IN')
                                            : calculateTripFuel(Number(quickDistanceKm) || 0, Number(quickMileageKmpl) || 6.0, Number(quickCustomRate) || quickCurrentFuel.price).totalCost.toLocaleString('en-IN')
                                        }
                                    </div>
                                    <div className="text-[11px] text-amber-700 font-semibold">
                                        {quickMode === 'liters'
                                            ? `${Number(quickLiters) || 0} ${quickFuelType === 'CNG' ? 'kg' : 'L'} @ ₹${(Number(quickCustomRate) || quickCurrentFuel.price).toFixed(2)} [${quickFuelType}]`
                                            : `${calculateTripFuel(Number(quickDistanceKm) || 0, Number(quickMileageKmpl) || 6.0, Number(quickCustomRate) || quickCurrentFuel.price).liters} ${quickFuelType === 'CNG' ? 'kg' : 'L'} needed (${Number(quickDistanceKm) || 0} km @ ${quickMileageKmpl} ${quickFuelType === 'CNG' ? 'km/kg' : 'km/L'})`
                                        }
                                    </div>
                                </div>
                                <div className="text-right text-xs text-gray-500">
                                    <span className="font-bold text-gray-800">{quickCity}</span>
                                    <div className="text-[10px] text-emerald-600 font-bold">● Live Daily Rate</div>
                                </div>
                            </div>
                        </div>

                        {/* Date and Payment Mode */}
                        <div className="grid grid-cols-2 gap-3">
                            <div>
                                <label className="block text-xs font-black text-gray-700 mb-1">📅 DATE *</label>
                                <input
                                    type="date"
                                    value={quickDate}
                                    onChange={e => setQuickDate(e.target.value)}
                                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-amber-400"
                                />
                            </div>
                            <div>
                                <label className="block text-xs font-black text-gray-700 mb-1">💳 PAYMENT MODE</label>
                                <select
                                    value={quickPayMode}
                                    onChange={e => setQuickPayMode(e.target.value)}
                                    className="w-full border border-gray-200 rounded-xl px-3 py-2 text-sm focus:outline-none focus:border-amber-400"
                                >
                                    {['Cash', 'UPI', 'Fuel Card', 'Bank Transfer', 'NEFT'].map(m => <option key={m}>{m}</option>)}
                                </select>
                            </div>
                        </div>

                        {/* Actions */}
                        <div className="flex gap-3 pt-2">
                            <button
                                type="button"
                                onClick={() => setShowQuickFuelModal(false)}
                                className="flex-1 py-2.5 border border-gray-200 rounded-xl text-sm font-semibold text-gray-600 hover:bg-gray-50 cursor-pointer"
                            >
                                Cancel
                            </button>
                            <button
                                type="button"
                                onClick={handleQuickFuelSave}
                                disabled={quickSaving || !quickTruck || (quickMode === 'liters' ? !quickLiters : !quickDistanceKm)}
                                className="flex-1 py-2.5 bg-gradient-to-r from-amber-600 to-orange-600 text-white rounded-xl text-sm font-black shadow-md hover:from-amber-700 hover:to-orange-700 transition disabled:opacity-50 disabled:cursor-not-allowed cursor-pointer"
                            >
                                {quickSaving ? 'Saving...' : '💾 Save Fuel Expense'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {/* ══ PETROL EXPENSE TRACKER MODAL (PER LR & TRUCK - VIEW ONLY, NO LEDGER) ══ */}
            {showAutoLRFuelModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-3 sm:p-4 animate-fadeIn">
                    <div className="bg-white rounded-3xl max-w-4xl w-full p-5 sm:p-6 shadow-2xl border border-amber-200 space-y-4 max-h-[92vh] flex flex-col">
                        {/* Header */}
                        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                            <div className="flex items-center gap-3">
                                <div className="w-11 h-11 rounded-2xl bg-gradient-to-br from-amber-500 to-orange-600 text-white flex items-center justify-center text-2xl shadow-sm">
                                    ⛽
                                </div>
                                <div>
                                    <h3 className="font-black text-gray-900 text-lg flex items-center gap-2">
                                        <span>Petrol Expense Tracker</span>
                                        <span className="text-[10px] bg-amber-100 text-amber-900 px-2 py-0.5 rounded-full font-bold">
                                            Per LR & Truck
                                        </span>
                                    </h3>
                                    <p className="text-xs text-slate-500">
                                        🛡️ Pure Analytics View — Ledger me koi voucher add nahi hota. Main accounts 100% clean rahenge.
                                    </p>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowAutoLRFuelModal(false)}
                                className="text-gray-400 hover:text-gray-700 text-2xl font-bold leading-none cursor-pointer p-1"
                            >
                                &times;
                            </button>
                        </div>

                        {/* Summary Metrics */}
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            <div className="bg-slate-50 border border-slate-200 rounded-2xl p-3 text-center">
                                <div className="text-[10px] font-bold text-slate-500 uppercase">ACTIVE TRUCKS</div>
                                <div className="text-xl font-black text-slate-900 mt-0.5">{truckPetrolSummary.length}</div>
                            </div>
                            <div className="bg-blue-50 border border-blue-200 rounded-2xl p-3 text-center">
                                <div className="text-[10px] font-bold text-blue-700 uppercase">TOTAL FLEET DISTANCE</div>
                                <div className="text-xl font-black text-blue-900 mt-0.5">{totalFleetKm.toLocaleString('en-IN')} KM</div>
                            </div>
                            <div className="bg-amber-50 border border-amber-200 rounded-2xl p-3 text-center">
                                <div className="text-[10px] font-bold text-amber-700 uppercase">PETROL REQUIRED (@ {petrolMileageInput} KM/L)</div>
                                <div className="text-xl font-black text-amber-900 mt-0.5">{totalFleetPetrolLitres.toLocaleString('en-IN')} L</div>
                            </div>
                            <div className="bg-gradient-to-br from-emerald-50 to-teal-50 border border-emerald-200 rounded-2xl p-3 text-center">
                                <div className="text-[10px] font-bold text-emerald-800 uppercase">TOTAL PETROL EXPENSE</div>
                                <div className="text-xl font-black text-emerald-800 mt-0.5">₹{totalFleetPetrolCost.toLocaleString('en-IN')}</div>
                            </div>
                        </div>

                        {/* Controls Bar: Rate, Mileage, Search & Tabs */}
                        <div className="bg-amber-50/70 border border-amber-200 rounded-2xl p-3 flex items-center justify-between gap-3 flex-wrap">
                            <div className="flex items-center gap-1.5 bg-white p-1 rounded-xl border border-amber-200 shadow-2xs">
                                <button
                                    type="button"
                                    onClick={() => setPetrolViewTab('truck')}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${petrolViewTab === 'truck'
                                            ? 'bg-amber-600 text-white shadow-xs'
                                            : 'text-slate-700 hover:bg-amber-100'
                                        }`}
                                >
                                    <span>🚛 By Truck ({truckPetrolSummary.length})</span>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setPetrolViewTab('lr')}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-black transition cursor-pointer flex items-center gap-1.5 ${petrolViewTab === 'lr'
                                            ? 'bg-amber-600 text-white shadow-xs'
                                            : 'text-slate-700 hover:bg-amber-100'
                                        }`}
                                >
                                    <span>📋 By LR ({lorryReceipts.length})</span>
                                </button>
                            </div>

                            <div className="flex items-center gap-2.5 flex-wrap">
                                <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-amber-200 shadow-2xs">
                                    <span className="text-xs font-bold text-slate-600">⚡ Mileage:</span>
                                    <input
                                        type="number"
                                        step="0.1"
                                        min="1"
                                        max="30"
                                        value={petrolMileageInput}
                                        onChange={e => setPetrolMileageInput(parseFloat(e.target.value) || 6.0)}
                                        className="w-12 font-mono font-black text-amber-900 text-xs text-center border-b border-amber-400 outline-none"
                                    />
                                    <span className="text-[10px] font-bold text-slate-500">KM/L</span>
                                </div>

                                <div className="flex items-center gap-1.5 bg-white px-2.5 py-1.5 rounded-xl border border-amber-200 shadow-2xs">
                                    <span className="text-xs font-bold text-slate-600">⛽ Rate: ₹</span>
                                    <input
                                        type="number"
                                        step="0.01"
                                        min="50"
                                        max="150"
                                        value={petrolRateInput}
                                        onChange={e => setPetrolRateInput(parseFloat(e.target.value) || 94.77)}
                                        className="w-16 font-mono font-black text-amber-900 text-xs text-center border-b border-amber-400 outline-none"
                                    />
                                    <span className="text-[10px] font-bold text-slate-500">/L</span>
                                </div>

                                <input
                                    type="text"
                                    placeholder="Search Truck#, LR#, or City..."
                                    value={autoLRSearch}
                                    onChange={e => setAutoLRSearch(e.target.value)}
                                    className="px-3 py-1.5 bg-white border border-amber-200 rounded-xl text-xs w-48 focus:outline-none focus:border-amber-500 shadow-2xs"
                                />
                            </div>
                        </div>

                        {/* Content Area: Truck-wise or LR-wise */}
                        <div className="flex-1 overflow-y-auto border border-gray-200 rounded-2xl divide-y divide-gray-100 min-h-[300px]">
                            {petrolViewTab === 'truck' ? (
                                <table className="w-full text-xs text-left">
                                    <thead className="bg-slate-50 text-slate-700 font-black uppercase text-[10px] tracking-wider sticky top-0 border-b border-gray-200">
                                        <tr>
                                            <th className="p-3 text-center w-10">#</th>
                                            <th className="p-3">Truck Number</th>
                                            <th className="p-3 text-center">Trips (LRs)</th>
                                            <th className="p-3 text-right">Total Distance</th>
                                            <th className="p-3 text-right">Petrol (@ {petrolMileageInput} km/L)</th>
                                            <th className="p-3 text-right">Petrol Expense</th>
                                            <th className="p-3 text-right">Avg / Trip</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {truckPetrolSummary
                                            .filter(t => !autoLRSearch || t.truckNo.toLowerCase().includes(autoLRSearch.toLowerCase()))
                                            .map((t, idx) => (
                                                <tr key={t.truckNo} className="hover:bg-amber-50/50 transition">
                                                    <td className="p-3 text-center font-bold text-slate-500">{idx + 1}</td>
                                                    <td className="p-3 font-mono font-black text-slate-900 text-xs flex items-center gap-1.5">
                                                        <span>🚛</span>
                                                        <span>{t.truckNo}</span>
                                                    </td>
                                                    <td className="p-3 text-center font-bold text-slate-700">
                                                        <span className="bg-blue-50 text-blue-800 px-2 py-0.5 rounded-full font-mono text-[11px]">
                                                            {t.trips} trips
                                                        </span>
                                                    </td>
                                                    <td className="p-3 text-right font-mono font-bold text-slate-800">
                                                        {t.totalKm.toLocaleString('en-IN')} KM
                                                    </td>
                                                    <td className="p-3 text-right font-mono font-bold text-amber-800">
                                                        {t.litres.toLocaleString('en-IN')} Litres
                                                    </td>
                                                    <td className="p-3 text-right font-black text-sm text-emerald-700">
                                                        ₹{t.cost.toLocaleString('en-IN')}
                                                    </td>
                                                    <td className="p-3 text-right font-mono text-slate-500">
                                                        ₹{t.trips > 0 ? Math.round(t.cost / t.trips).toLocaleString('en-IN') : 0}
                                                    </td>
                                                </tr>
                                            ))}
                                    </tbody>
                                </table>
                            ) : (
                                <table className="w-full text-xs text-left">
                                    <thead className="bg-slate-50 text-slate-700 font-black uppercase text-[10px] tracking-wider sticky top-0 border-b border-gray-200">
                                        <tr>
                                            <th className="p-3 text-center w-10">#</th>
                                            <th className="p-3">LR # & Date</th>
                                            <th className="p-3">Truck</th>
                                            <th className="p-3">Route (Origin ➔ Destination)</th>
                                            <th className="p-3 text-right">Distance</th>
                                            <th className="p-3 text-right">Petrol (@ {petrolMileageInput} km/L)</th>
                                            <th className="p-3 text-right">Expense (₹)</th>
                                        </tr>
                                    </thead>
                                    <tbody className="divide-y divide-gray-100">
                                        {lorryReceipts
                                            .filter(lr => {
                                                if (!autoLRSearch) return true;
                                                const q = autoLRSearch.toLowerCase();
                                                return (
                                                    (lr.lrNo && lr.lrNo.toLowerCase().includes(q)) ||
                                                    (lr.truckNo && lr.truckNo.toLowerCase().includes(q)) ||
                                                    (lr.fromPlace && lr.fromPlace.toLowerCase().includes(q)) ||
                                                    (lr.toPlace && lr.toPlace.toLowerCase().includes(q))
                                                );
                                            })
                                            .map((lr, idx) => {
                                                const dist = lr.distanceKm && lr.distanceKm > 0 ? lr.distanceKm : getResolvedDistance(lr.fromPlace, lr.toPlace).distanceKm;
                                                const litres = Math.round((dist / (petrolMileageInput || 6.0)) * 10) / 10;
                                                const cost = Math.round(litres * (petrolRateInput || 94.77));
                                                return (
                                                    <tr key={lr.lrNo} className="hover:bg-amber-50/50 transition">
                                                        <td className="p-3 text-center font-bold text-slate-500">{idx + 1}</td>
                                                        <td className="p-3">
                                                            <div className="font-mono font-black text-slate-900">LR #{lr.lrNo}</div>
                                                            <div className="text-[10px] text-slate-400">{lr.date}</div>
                                                        </td>
                                                        <td className="p-3 font-mono font-bold text-slate-700">
                                                            🚛 {lr.truckNo || 'Unassigned'}
                                                        </td>
                                                        <td className="p-3 font-bold text-slate-800">
                                                            {lr.fromPlace || 'Origin'} → {lr.toPlace || 'Destination'}
                                                        </td>
                                                        <td className="p-3 text-right font-mono font-bold text-blue-900">
                                                            {dist} KM
                                                        </td>
                                                        <td className="p-3 text-right font-mono font-bold text-amber-800">
                                                            {litres} L <span className="text-[10px] text-slate-400 font-normal">(@ ₹{petrolRateInput.toFixed(2)})</span>
                                                        </td>
                                                        <td className="p-3 text-right font-black text-sm text-emerald-700">
                                                            ₹{cost.toLocaleString('en-IN')}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                    </tbody>
                                </table>
                            )}
                        </div>

                        {/* Modal Footer: Informative & Safe (No Ledger Modifications) */}
                        <div className="flex items-center justify-between pt-2 border-t border-gray-100 flex-wrap gap-3">
                            <div className="text-xs text-slate-500 flex items-center gap-1.5">
                                <span className="text-emerald-600 font-bold">🛡️ Ledger Safe:</span>
                                <span>Ledger me koi entry nahi jaati. Yeh pure calculation & tracking report hai.</span>
                            </div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <ExportActionBar getConfig={getPetrolExportConfig} compact />
                                <button
                                    type="button"
                                    onClick={() => setShowAutoLRFuelModal(false)}
                                    className="px-5 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold shadow-xs cursor-pointer"
                                >
                                    Close
                                </button>
                            </div>
                        </div>
                    </div>
                </div>
            )}

            {/* ══ INDIAN API KEY CONFIGURATION MODAL ══ */}
            {showApiKeyModal && (
                <div className="fixed inset-0 bg-black/60 backdrop-blur-xs flex items-center justify-center z-50 p-4 animate-fadeIn">
                    <div className="bg-white rounded-3xl max-w-md w-full p-6 shadow-2xl border border-amber-200 space-y-4">
                        <div className="flex items-center justify-between border-b border-gray-100 pb-3">
                            <div className="flex items-center gap-2">
                                <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center text-xl shadow-xs">
                                    🔑
                                </div>
                                <div>
                                    <h3 className="font-black text-gray-900 text-base">IndianAPI Fuel Settings</h3>
                                    <div className="text-xs text-gray-500 font-medium">Server: https://fuel.indianapi.in</div>
                                </div>
                            </div>
                            <button
                                onClick={() => setShowApiKeyModal(false)}
                                className="text-gray-400 hover:text-gray-700 text-2xl font-bold leading-none cursor-pointer"
                            >
                                &times;
                            </button>
                        </div>

                        <div className="space-y-3">
                            <div>
                                <label className="block text-xs font-black text-gray-700 mb-1">
                                    X-API-KEY (Header: <code className="text-orange-700">x-api-key</code>)
                                </label>
                                <input
                                    type="text"
                                    value={inputApiKey}
                                    onChange={e => setInputApiKey(e.target.value)}
                                    placeholder="Enter your IndianAPI key..."
                                    className="w-full font-mono text-xs border border-gray-300 rounded-xl px-3 py-2.5 focus:outline-none focus:border-amber-500 bg-slate-50"
                                />
                            </div>

                            {apiTestStatus?.checked && (
                                <div className={`p-3 rounded-xl text-xs font-bold border ${apiTestStatus.success ? 'bg-emerald-50 text-emerald-800 border-emerald-200' : 'bg-rose-50 text-rose-800 border-rose-200'
                                    }`}>
                                    {apiTestStatus.success ? '✅ ' : '❌ '}
                                    {apiTestStatus.message}
                                </div>
                            )}

                            <div className="bg-amber-50 rounded-2xl p-3 border border-amber-200 text-xs text-amber-900 space-y-1">
                                <div className="font-black flex items-center gap-1">
                                    <span>ℹ️</span>
                                    <span>Zero-Cost Fallback Active</span>
                                </div>
                                <p className="text-[11px] text-amber-800 leading-relaxed">
                                    Agar aapke paas IndianAPI key nahi hai ya API quota finish ho jaye, tab bhi <strong>OpenFuel automated scraper</strong> subah 6:00 AM par India ke sabhi states ke diesel, CNG aur petrol rates automatically update karta rahega!
                                </p>
                            </div>
                        </div>

                        <div className="flex gap-2 pt-2">
                            <button
                                type="button"
                                onClick={handleTestApiKey}
                                disabled={testingApiKey || !inputApiKey}
                                className="flex-1 py-2.5 bg-slate-800 hover:bg-slate-900 text-white rounded-xl text-xs font-black transition disabled:opacity-50 cursor-pointer"
                            >
                                {testingApiKey ? 'Testing...' : 'Test Connection (/states)'}
                            </button>
                            <button
                                type="button"
                                onClick={() => {
                                    saveIndianApiKey(inputApiKey);
                                    toast.success('API Key saved!');
                                    setShowApiKeyModal(false);
                                    loadFuelPrices(true);
                                }}
                                className="flex-1 py-2.5 bg-amber-600 hover:bg-amber-700 text-white rounded-xl text-xs font-black transition cursor-pointer"
                            >
                                Save Key
                            </button>
                        </div>
                    </div>
                </div>
            )}


            {/* ══ GENERAL EXPENSE FORM ══ */}
            {showGenForm && (
                <div className="bg-red-50 border border-red-200 rounded-2xl p-5">
                    <div className="flex items-center justify-between mb-4">
                        <h3 className="font-bold text-red-800">Add General Expense</h3>
                        <button onClick={() => setShowGenForm(false)} className="text-gray-400 hover:text-gray-700 text-2xl font-bold leading-none">&times;</button>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1">Date *</label>
                            <input type="date" value={genForm.date} onChange={e => setGenForm(f => ({ ...f, date: e.target.value }))} className="w-full border rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1">Voucher No</label>
                            <input value={genForm.voucher_no} onChange={e => setGenForm(f => ({ ...f, voucher_no: e.target.value }))} className="w-full border rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1">Payment Mode</label>
                            <select value={genForm.payment_mode} onChange={e => setGenForm(f => ({ ...f, payment_mode: e.target.value }))} className="w-full border rounded-lg px-3 py-2 text-sm">
                                {['Cash', 'Bank Transfer', 'Cheque', 'UPI', 'NEFT', 'RTGS'].map(m => <option key={m}>{m}</option>)}
                            </select>
                        </div>
                        <div className="col-span-2">
                            <label className="block text-xs font-bold text-gray-600 mb-1">Description *</label>
                            <input value={genForm.description} onChange={e => setGenForm(f => ({ ...f, description: e.target.value }))}
                                list="gen-exp-cats" placeholder="Expense description / category" className="w-full border rounded-lg px-3 py-2 text-sm" />
                            <datalist id="gen-exp-cats">{GEN_CATEGORIES.slice(1).map(c => <option key={c} value={c} />)}</datalist>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1">Amount (₹) *</label>
                            <input type="number" value={genForm.amount || ''} onChange={e => setGenForm(f => ({ ...f, amount: +e.target.value }))}
                                placeholder="0" className="w-full border rounded-lg px-3 py-2 text-sm" />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-600 mb-1">Party / Vendor</label>
                            <input value={genForm.party_name || ''} onChange={e => setGenForm(f => ({ ...f, party_name: e.target.value }))}
                                placeholder="Optional vendor name" className="w-full border rounded-lg px-3 py-2 text-sm" />
                        </div>
                    </div>
                    <div className="flex gap-3 mt-4">
                        <button onClick={handleGenSave} disabled={genSaving} className="px-5 py-2 bg-red-600 text-white rounded-xl text-sm font-bold shadow hover:bg-red-700 disabled:opacity-60">
                            {genSaving ? 'Saving...' : 'Save Expense'}
                        </button>
                        <button onClick={() => setShowGenForm(false)} className="px-5 py-2 border border-gray-300 rounded-xl text-sm font-semibold text-gray-700 hover:bg-gray-50">Cancel</button>
                    </div>
                </div>
            )}

            {/* ── Filter pills ── */}
            <div className="flex gap-2 flex-wrap">
                {GEN_CATEGORIES.map(cat => (
                    <button key={cat} onClick={() => setFilterCat(cat)}
                        className={`px-3 py-1.5 rounded-xl text-xs font-bold transition ${filterCat === cat ? 'bg-red-600 text-white' : 'bg-white border border-gray-200 text-gray-600 hover:bg-gray-50'}`}>
                        {cat}
                    </button>
                ))}
            </div>

            {/* ── Category breakdown ── */}
            {breakdown.length > 0 && (
                <div className="grid grid-cols-3 md:grid-cols-6 gap-3">
                    {breakdown.map(b => (
                        <div key={b.cat} className="bg-white rounded-xl border border-gray-100 shadow-sm p-3 text-center">
                            <div className="text-xs text-gray-500 mb-1 truncate">{b.cat}</div>
                            <div className="font-bold text-red-600 text-sm">{fmt(b.total)}</div>
                        </div>
                    ))}
                </div>
            )}

            {/* ── Expense Table ── */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="bg-gray-50">
                                {['#', 'Date', 'Truck / Vehicle', 'Expense / Description', 'Vendor / Paid To', 'Mode', 'Amount', ''].map(h => (
                                    <th key={h} className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">{h}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-50">
                            {filtered.length === 0 ? (
                                <tr><td colSpan={8} className="text-center py-12 text-gray-400">No expenses recorded</td></tr>
                            ) : filtered.map((v, i) => {
                                const truckMatch = v.description?.match(/\[Truck:\s*([^\]]+)\]/);
                                const truckNo = truckMatch ? truckMatch[1] : (v.party_name && (v.party_name.startsWith('HR') || v.party_name.startsWith('DL') || v.party_name.match(/^[A-Z]{2}\s*\d/)) ? v.party_name : null);
                                const lrMatch = v.description?.match(/LR#\s*([^\s|)]+)/);
                                const lrNo = lrMatch ? lrMatch[1] : null;

                                const cleanDesc = v.description
                                    ?.replace(/\[Truck:[^\]]+\]\s*/, '')
                                    ?.replace(/\|\s*LR#[^|]+(\||$)/, '')
                                    ?.trim() || 'Expense';

                                const vendor = (truckNo && v.party_name === truckNo) ? '—' : (v.party_name || '—');

                                return (
                                    <tr key={v.id || i} className="hover:bg-gray-50 transition-colors">
                                        <td className="px-4 py-3 text-center font-bold text-gray-500 text-xs">{i + 1}</td>
                                        <td className="px-4 py-3 font-medium text-gray-600 whitespace-nowrap">{v.date}</td>
                                        <td className="px-4 py-3 whitespace-nowrap">
                                            {truckNo ? (
                                                <div>
                                                    <span className="font-bold text-gray-800 text-xs">🚛 {truckNo}</span>
                                                    {lrNo && <span className="block text-[11px] text-blue-600 font-semibold">LR #{lrNo}</span>}
                                                </div>
                                            ) : (
                                                <span className="text-xs text-gray-400 font-medium">General</span>
                                            )}
                                        </td>
                                        <td className="px-4 py-3 text-gray-700 max-w-sm truncate" title={v.description}>
                                            <span className="font-medium">{cleanDesc}</span>
                                        </td>
                                        <td className="px-4 py-3 text-gray-500 whitespace-nowrap">{vendor}</td>
                                        <td className="px-4 py-3"><Badge color="bg-gray-100 text-gray-600">{v.payment_mode}</Badge></td>
                                        <td className="px-4 py-3 font-black text-red-600 whitespace-nowrap">{fmt(v.amount)}</td>
                                        <td className="px-4 py-3 text-right whitespace-nowrap">
                                            <div className="inline-flex items-center gap-1">
                                                <button
                                                    type="button"
                                                    onClick={() => printAccountingReport(buildExpenseVoucherConfig(v, companyDetails))}
                                                    className="text-slate-500 hover:text-slate-900 p-1 rounded transition text-xs font-semibold cursor-pointer"
                                                    title="Print expense voucher"
                                                >
                                                    🖨️
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={() => exportAccountingPDF(buildExpenseVoucherConfig(v, companyDetails)).then(() => toast.success('Voucher PDF downloaded!')).catch(e => toast.error(e?.message || 'PDF failed'))}
                                                    className="text-rose-500 hover:text-rose-700 p-1 rounded transition text-xs font-semibold cursor-pointer"
                                                    title="Download voucher PDF"
                                                >
                                                    📄
                                                </button>
                                                {v.id && (
                                                    <button
                                                        onClick={async () => {
                                                            if (window.confirm(`Kya aap ye expense (${cleanDesc} - ${fmt(v.amount)}) delete karna chahte hain?`)) {
                                                                try {
                                                                    await deleteVoucher(v.id!);
                                                                    toast.success('Expense deleted ✅');
                                                                    onRefresh();
                                                                } catch (err: any) {
                                                                    toast.error('Delete failed: ' + err.message);
                                                                }
                                                            }
                                                        }}
                                                        className="text-gray-400 hover:text-red-600 p-1 rounded transition text-xs font-semibold cursor-pointer"
                                                        title="Delete expense"
                                                    >
                                                        🗑️
                                                    </button>
                                                )}
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                        {filtered.length > 0 && (
                            <tfoot>
                                <tr className="bg-gray-50 border-t-2 border-gray-200">
                                    <td colSpan={6} className="px-4 py-3 font-black text-gray-700">TOTAL ({filtered.length} entries)</td>
                                    <td className="px-4 py-3 font-black text-red-700">{fmt(totalExpFiltered)}</td>
                                    <td></td>
                                </tr>
                            </tfoot>
                        )}
                    </table>
                </div>
            </div>
        </div>
    );
};

// ─── REPORTS TAB ──────────────────────────────────────────────────────────────
const ReportsTab = ({ lorryReceipts, vouchers, payments, companyDetails }: {
    lorryReceipts: LorryReceipt[];
    vouchers: Voucher[];
    payments: PaymentReceipt[];
    companyDetails?: CompanyDetails;
}) => {
    const [reportType, setReportType] = useState<'pl' | 'daybook' | 'outstanding' | 'gst' | 'trial'>('pl');
    const [fromDate, setFromDate] = useState(() => {
        const d = new Date(); d.setDate(1); return d.toISOString().split('T')[0];
    });
    const [toDate, setToDate] = useState(today());

    const invoicedLRs = lorryReceipts.filter(lr => lr.isInvoiceGenerated);

    const filteredLRs = useMemo(() =>
        invoicedLRs.filter(lr => lr.date >= fromDate && lr.date <= toDate), [invoicedLRs, fromDate, toDate]);
    const filteredVouchers = useMemo(() =>
        vouchers.filter(v => isExpenseVoucher(v) && v.date >= fromDate && v.date <= toDate), [vouchers, fromDate, toDate]);
    const filteredPayments = useMemo(() =>
        payments.filter(p => p.date >= fromDate && p.date <= toDate), [payments, fromDate, toDate]);

    const totalRevenue = filteredLRs.reduce((s, lr) => s + (lr.freight || 0), 0);
    const totalExpenses = filteredVouchers.reduce((s, v) => s + v.amount, 0);
    const netProfit = totalRevenue - totalExpenses;
    const received = filteredPayments.reduce((s, p) => s + p.amount, 0);

    // Outstanding by party
    const outstandingByParty = useMemo(() => {
        const map: Record<string, { debit: number; credit: number }> = {};
        invoicedLRs.forEach(lr => {
            const party = lr.billingTo?.name || lr.consignor?.name || 'Unknown';
            if (!map[party]) map[party] = { debit: 0, credit: 0 };
            map[party].debit += lr.freight || 0;
        });
        payments.forEach(p => {
            if (!map[p.party_name]) map[p.party_name] = { debit: 0, credit: 0 };
            map[p.party_name].credit += p.amount;
        });
        return Object.entries(map).map(([party, { debit, credit }]) => ({ party, debit, credit, outstanding: Math.max(0, debit - credit) })).filter(r => r.outstanding > 0).sort((a, b) => b.outstanding - a.outstanding);
    }, [invoicedLRs, payments]);

    // GST Summary from LRs (18% GST: 9% CGST + 9% SGST)
    const gstSummary = useMemo(() => {
        return filteredLRs.reduce((acc, lr) => {
            const taxable = lr.freight || 0;
            const cgst = (taxable * 9) / 100;
            const sgst = (taxable * 9) / 100;
            return { taxable: acc.taxable + taxable, cgst: acc.cgst + cgst, sgst: acc.sgst + sgst, igst: acc.igst + 0 };
        }, { taxable: 0, cgst: 0, sgst: 0, igst: 0 });
    }, [filteredLRs]);

    // Day book
    const dayBook = useMemo(() => {
        const entries: { date: string; type: string; desc: string; debit: number; credit: number }[] = [];
        filteredLRs.forEach(lr => entries.push({ date: lr.date, type: 'LR Invoice', desc: `LR# ${lr.lrNo} — ${lr.invoiceNo}`, debit: lr.freight || 0, credit: 0 }));
        filteredVouchers.forEach(v => entries.push({ date: v.date, type: 'Expense', desc: v.description, debit: 0, credit: v.amount }));
        filteredPayments.forEach(p => entries.push({ date: p.date, type: 'Payment Received', desc: `${p.party_name} — ${p.receipt_no}`, debit: 0, credit: p.amount }));
        return entries.sort((a, b) => a.date.localeCompare(b.date));
    }, [filteredLRs, filteredVouchers, filteredPayments]);

    const getReportExportConfig = (): AccountingReportConfig => {
        const periodSub = `Period: ${fromDate} to ${toDate}`;
        if (reportType === 'pl') {
            return {
                title: 'Profit & Loss Statement',
                subtitle: `${periodSub} • ${filteredLRs.length} Invoices • ${filteredVouchers.length} Expense Vouchers`,
                filenameBase: `Profit_And_Loss_${fromDate}_to_${toDate}`,
                sheetName: 'Profit & Loss',
                companyDetails,
                orientation: 'portrait',
                summaryCards: [
                    { label: 'Gross Revenue', value: fmt(totalRevenue) },
                    { label: 'Total Expenses', value: fmt(totalExpenses) },
                    { label: netProfit >= 0 ? 'Net Profit' : 'Net Loss', value: fmt(Math.abs(netProfit)) },
                    { label: 'Cash Received', value: fmt(received) },
                ],
                columns: [
                    { header: 'Category / Particulars', align: 'left' },
                    { header: 'Type', align: 'center' },
                    { header: 'Amount (₹)', align: 'right' },
                ],
                rows: [
                    [`Freight Revenue (${filteredLRs.length} Invoiced LRs)`, 'INCOME', totalRevenue],
                    ...filteredVouchers.map(v => [`${v.date} - ${v.description}${v.party_name ? ` (${v.party_name})` : ''}`, 'EXPENSE', v.amount]),
                ],
                totalsRow: [netProfit >= 0 ? 'NET PROFIT' : 'NET LOSS', '', netProfit],
            };
        }
        if (reportType === 'daybook') {
            const totDeb = dayBook.reduce((s, e) => s + e.debit, 0);
            const totCred = dayBook.reduce((s, e) => s + e.credit, 0);
            return {
                title: 'Day Book Report',
                subtitle: `${periodSub} • ${dayBook.length} Transactions`,
                filenameBase: `Day_Book_${fromDate}_to_${toDate}`,
                sheetName: 'Day Book',
                companyDetails,
                orientation: 'landscape',
                columns: [
                    { header: '#', align: 'center' },
                    { header: 'Date', align: 'left' },
                    { header: 'Type', align: 'center' },
                    { header: 'Description', align: 'left' },
                    { header: 'Debit (₹)', align: 'right' },
                    { header: 'Credit (₹)', align: 'right' },
                ],
                rows: dayBook.map((e, i) => [i + 1, e.date, e.type, e.desc, e.debit, e.credit]),
                totalsRow: ['', 'TOTAL', `${dayBook.length} entries`, '', totDeb, totCred],
            };
        }
        if (reportType === 'outstanding') {
            const totDeb = outstandingByParty.reduce((s, r) => s + r.debit, 0);
            const totCred = outstandingByParty.reduce((s, r) => s + r.credit, 0);
            const totOut = outstandingByParty.reduce((s, r) => s + r.outstanding, 0);
            return {
                title: 'Party-wise Outstanding Report',
                subtitle: `${outstandingByParty.length} Parties with Pending Balance • As of ${toDate}`,
                filenameBase: `Outstanding_Report_${today()}`,
                sheetName: 'Outstanding',
                companyDetails,
                orientation: 'portrait',
                summaryCards: [
                    { label: 'Total Invoiced', value: fmt(totDeb) },
                    { label: 'Total Received', value: fmt(totCred) },
                    { label: 'Total Outstanding', value: fmt(totOut) },
                ],
                columns: [
                    { header: '#', align: 'center' },
                    { header: 'Party Name', align: 'left' },
                    { header: 'Total Invoiced (₹)', align: 'right' },
                    { header: 'Received (₹)', align: 'right' },
                    { header: 'Outstanding (₹)', align: 'right' },
                ],
                rows: outstandingByParty.map((r, i) => [i + 1, r.party, r.debit, r.credit, r.outstanding]),
                totalsRow: ['', 'TOTAL OUTSTANDING', totDeb, totCred, totOut],
            };
        }
        if (reportType === 'gst') {
            return {
                title: 'GST Summary Report (18%)',
                subtitle: `${periodSub} • ${filteredLRs.length} Invoiced LRs`,
                filenameBase: `GST_Summary_${fromDate}_to_${toDate}`,
                sheetName: 'GST Summary',
                companyDetails,
                orientation: 'landscape',
                summaryCards: [
                    { label: 'Taxable Value', value: fmt(gstSummary.taxable) },
                    { label: 'CGST @9%', value: fmt(gstSummary.cgst) },
                    { label: 'SGST @9%', value: fmt(gstSummary.sgst) },
                    { label: 'Total GST (18%)', value: fmt(gstSummary.cgst + gstSummary.sgst) },
                ],
                columns: [
                    { header: '#', align: 'center' },
                    { header: 'Invoice No', align: 'left' },
                    { header: 'LR No', align: 'left' },
                    { header: 'Date', align: 'left' },
                    { header: 'Party', align: 'left' },
                    { header: 'Taxable (₹)', align: 'right' },
                    { header: 'CGST 9% (₹)', align: 'right' },
                    { header: 'SGST 9% (₹)', align: 'right' },
                    { header: 'Total GST (₹)', align: 'right' },
                ],
                rows: filteredLRs.map((lr, i) => {
                    const taxable = lr.freight || 0;
                    const cgst = (taxable * 9) / 100;
                    const sgst = (taxable * 9) / 100;
                    return [i + 1, lr.invoiceNo || '--', lr.lrNo, lr.date, lr.billingTo?.name || lr.consignor?.name || '--', taxable, cgst, sgst, cgst + sgst];
                }),
                totalsRow: ['', 'TOTAL', '', '', `${filteredLRs.length} LRs`, gstSummary.taxable, gstSummary.cgst, gstSummary.sgst, gstSummary.cgst + gstSummary.sgst],
            };
        }

        return {
            title: 'Trial Balance',
            subtitle: periodSub,
            filenameBase: `Trial_Balance_${fromDate}_to_${toDate}`,
            sheetName: 'Trial Balance',
            companyDetails,
            orientation: 'portrait',
            columns: [
                { header: 'Account Head', align: 'left' },
                { header: 'Debit (₹)', align: 'right' },
                { header: 'Credit (₹)', align: 'right' },
            ],
            rows: [
                ['Freight Revenue (Trade Receivables)', totalRevenue, 0],
                ['Payments Received (Cash/Bank)', 0, received],
                ['Operating Expenses', totalExpenses, 0],
            ],
            totalsRow: [`Closing Balance (Net ${netProfit >= 0 ? 'Profit' : 'Loss'}: ${fmt(Math.abs(netProfit))})`, totalRevenue + totalExpenses, received],
        };
    };

    return (
        <div className="space-y-5">
            {/* Report Selector & Export Bar */}
            <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-4">
                <div className="flex flex-wrap gap-3 items-end justify-between">
                    <div className="flex flex-wrap gap-3 items-end">
                        <div>
                            <label className="block text-xs font-bold text-gray-500 mb-1">REPORT TYPE</label>
                            <select value={reportType} onChange={e => setReportType(e.target.value as any)}
                                className="border border-gray-200 rounded-xl px-4 py-2.5 text-sm focus:outline-none focus:border-blue-500 bg-gray-50 font-semibold">
                                <option value="pl">📊 Profit & Loss</option>
                                <option value="daybook">📅 Day Book</option>
                                <option value="outstanding">⏳ Outstanding Report</option>
                                <option value="gst">🧾 GST Summary</option>
                                <option value="trial">⚖️ Trial Balance</option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 mb-1">FROM</label>
                            <input type="date" value={fromDate} onChange={e => setFromDate(e.target.value)}
                                className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 bg-gray-50" />
                        </div>
                        <div>
                            <label className="block text-xs font-bold text-gray-500 mb-1">TO</label>
                            <input type="date" value={toDate} onChange={e => setToDate(e.target.value)}
                                className="border border-gray-200 rounded-xl px-3 py-2.5 text-sm focus:outline-none focus:border-blue-500 bg-gray-50" />
                        </div>
                    </div>
                    <ExportActionBar getConfig={getReportExportConfig} />
                </div>
            </div>

            {/* P&L Report */}
            {reportType === 'pl' && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
                    <h3 className="font-black text-gray-800 text-lg mb-1">Profit & Loss Statement</h3>
                    <p className="text-sm text-gray-500 mb-6">Period: {fromDate} to {toDate}</p>
                    <div className="space-y-6">
                        {/* Income */}
                        <div>
                            <div className="flex justify-between items-center py-2 border-b-2 border-blue-600">
                                <span className="font-black text-blue-700 text-sm uppercase tracking-wider">Income</span>
                            </div>
                            <div className="flex justify-between py-3 px-2">
                                <span className="text-gray-700">Freight Revenue ({filteredLRs.length} LRs)</span>
                                <span className="font-bold text-gray-800">{fmt(totalRevenue)}</span>
                            </div>
                            <div className="flex justify-between py-2 px-2 bg-blue-50 rounded-lg">
                                <span className="font-black text-blue-700">Gross Income</span>
                                <span className="font-black text-blue-700">{fmt(totalRevenue)}</span>
                            </div>
                        </div>
                        {/* Expenses */}
                        <div>
                            <div className="flex justify-between items-center py-2 border-b-2 border-red-500">
                                <span className="font-black text-red-600 text-sm uppercase tracking-wider">Expenses</span>
                            </div>
                            {filteredVouchers.slice(0, 10).map(v => (
                                <div key={v.id} className="flex justify-between py-2 px-2 text-gray-600">
                                    <span>{v.description}</span>
                                    <span className="font-semibold">{fmt(v.amount)}</span>
                                </div>
                            ))}
                            {filteredVouchers.length > 10 && <div className="text-xs text-gray-400 px-2">... and {filteredVouchers.length - 10} more</div>}
                            <div className="flex justify-between py-2 px-2 bg-red-50 rounded-lg mt-1">
                                <span className="font-black text-red-600">Total Expenses</span>
                                <span className="font-black text-red-600">{fmt(totalExpenses)}</span>
                            </div>
                        </div>
                        {/* Net */}
                        <div className={`flex justify-between py-4 px-4 rounded-2xl ${netProfit >= 0 ? 'bg-green-50 border border-green-200' : 'bg-red-50 border border-red-200'}`}>
                            <span className={`font-black text-xl ${netProfit >= 0 ? 'text-green-700' : 'text-red-700'}`}>Net {netProfit >= 0 ? 'Profit' : 'Loss'}</span>
                            <span className={`font-black text-xl ${netProfit >= 0 ? 'text-green-700' : 'text-red-700'}`}>{fmt(Math.abs(netProfit))}</span>
                        </div>
                    </div>
                </div>
            )}

            {/* Day Book */}
            {reportType === 'daybook' && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                    <div className="px-5 py-4 border-b border-gray-100">
                        <h3 className="font-black text-gray-800">Day Book — {fromDate} to {toDate}</h3>
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead><tr className="bg-gray-50">
                                {['#', 'Date', 'Type', 'Description', 'Debit', 'Credit'].map(h => (
                                    <th key={h} className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">{h}</th>
                                ))}
                            </tr></thead>
                            <tbody className="divide-y divide-gray-50">
                                {dayBook.map((e, i) => (
                                    <tr key={i} className="hover:bg-gray-50">
                                        <td className="px-4 py-3 text-center font-bold text-gray-500 text-xs">{i + 1}</td>
                                        <td className="px-4 py-3 text-gray-600">{e.date}</td>
                                        <td className="px-4 py-3"><Badge color={e.type === 'LR Invoice' ? 'bg-blue-100 text-blue-700' : e.type === 'Payment Received' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}>{e.type}</Badge></td>
                                        <td className="px-4 py-3 text-gray-700">{e.desc}</td>
                                        <td className="px-4 py-3 font-bold text-red-600">{e.debit > 0 ? fmt(e.debit) : '—'}</td>
                                        <td className="px-4 py-3 font-bold text-green-600">{e.credit > 0 ? fmt(e.credit) : '—'}</td>
                                    </tr>
                                ))}
                            </tbody>
                            <tfoot>
                                <tr className="bg-gray-50 border-t-2">
                                    <td colSpan={4} className="px-4 py-3 font-black">TOTAL</td>
                                    <td className="px-4 py-3 font-black text-red-700">{fmt(dayBook.reduce((s, e) => s + e.debit, 0))}</td>
                                    <td className="px-4 py-3 font-black text-green-700">{fmt(dayBook.reduce((s, e) => s + e.credit, 0))}</td>
                                </tr>
                            </tfoot>
                        </table>
                    </div>
                </div>
            )}

            {/* Outstanding */}
            {reportType === 'outstanding' && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm overflow-hidden">
                    <div className="px-5 py-4 border-b border-gray-100 flex justify-between">
                        <h3 className="font-black text-gray-800">Party-wise Outstanding Report</h3>
                        <div className="font-black text-orange-600">{fmt(outstandingByParty.reduce((s, r) => s + r.outstanding, 0))} Total Outstanding</div>
                    </div>
                    <table className="w-full text-sm">
                        <thead><tr className="bg-gray-50">
                            {['#', 'Party', 'Total Invoiced', 'Received', 'Outstanding'].map(h => (
                                <th key={h} className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">{h}</th>
                            ))}
                        </tr></thead>
                        <tbody className="divide-y divide-gray-50">
                            {outstandingByParty.length === 0 ? (
                                <tr><td colSpan={5} className="text-center py-10 text-gray-400 font-bold text-green-600">🎉 All invoices paid!</td></tr>
                            ) : outstandingByParty.map((r, i) => (
                                <tr key={r.party} className="hover:bg-gray-50">
                                    <td className="px-4 py-3 text-center font-bold text-gray-500 text-xs">{i + 1}</td>
                                    <td className="px-4 py-3 font-bold text-gray-800">{r.party}</td>
                                    <td className="px-4 py-3 font-semibold text-gray-700">{fmt(r.debit)}</td>
                                    <td className="px-4 py-3 font-semibold text-green-600">{fmt(r.credit)}</td>
                                    <td className="px-4 py-3 font-black text-orange-600">{fmt(r.outstanding)}</td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            )}

            {/* GST Summary */}
            {reportType === 'gst' && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
                    <h3 className="font-black text-gray-800 text-lg mb-1">GST Summary</h3>
                    <p className="text-sm text-gray-500 mb-6">Period: {fromDate} to {toDate} | Based on freight invoices (CGST 9% + SGST 9% = 18% GST)</p>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-6">
                        {[
                            { label: 'Taxable Value', value: fmt(gstSummary.taxable), color: 'text-blue-700' },
                            { label: 'CGST @9.0%', value: fmt(gstSummary.cgst), color: 'text-purple-700' },
                            { label: 'SGST @9.0%', value: fmt(gstSummary.sgst), color: 'text-indigo-700' },
                            { label: 'Total GST (18%)', value: fmt(gstSummary.cgst + gstSummary.sgst), color: 'text-green-700' },
                        ].map(s => (
                            <div key={s.label} className="bg-gray-50 rounded-xl p-4 text-center">
                                <div className="text-xs text-gray-500 font-bold mb-1">{s.label}</div>
                                <div className={`text-xl font-black ${s.color}`}>{s.value}</div>
                            </div>
                        ))}
                    </div>
                    <div className="overflow-x-auto">
                        <table className="w-full text-sm">
                            <thead><tr className="bg-gray-50">
                                {['#', 'Invoice No', 'LR No', 'Date', 'Party', 'Taxable', 'CGST (9%)', 'SGST (9%)', 'Total (18%)'].map(h => (
                                    <th key={h} className="px-3 py-2 text-left text-xs font-bold text-gray-500 uppercase">{h}</th>
                                ))}
                            </tr></thead>
                            <tbody className="divide-y divide-gray-50">
                                {filteredLRs.map((lr, i) => {
                                    const taxable = lr.freight || 0;
                                    const cgst = (taxable * 9) / 100;
                                    const sgst = (taxable * 9) / 100;
                                    return (
                                        <tr key={lr.lrNo} className="hover:bg-gray-50">
                                            <td className="px-3 py-2 text-center font-bold text-gray-500 text-xs">{i + 1}</td>
                                            <td className="px-3 py-2 font-bold text-blue-700">{lr.invoiceNo}</td>
                                            <td className="px-3 py-2 text-gray-600">{lr.lrNo}</td>
                                            <td className="px-3 py-2 text-gray-600">{lr.date}</td>
                                            <td className="px-3 py-2 text-gray-700">{lr.billingTo?.name || lr.consignor?.name}</td>
                                            <td className="px-3 py-2 font-semibold">{fmt(taxable)}</td>
                                            <td className="px-3 py-2 text-purple-600">{fmt(cgst)}</td>
                                            <td className="px-3 py-2 text-indigo-600">{fmt(sgst)}</td>
                                            <td className="px-3 py-2 font-bold">{fmt(cgst + sgst)}</td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                </div>
            )}

            {/* Trial Balance */}
            {reportType === 'trial' && (
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-6">
                    <h3 className="font-black text-gray-800 text-lg mb-1">Trial Balance</h3>
                    <p className="text-sm text-gray-500 mb-6">Period: {fromDate} to {toDate}</p>
                    <table className="w-full text-sm">
                        <thead><tr className="bg-gray-50">
                            <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">Account</th>
                            <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Debit (₹)</th>
                            <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Credit (₹)</th>
                        </tr></thead>
                        <tbody className="divide-y divide-gray-100">
                            <tr className="hover:bg-gray-50">
                                <td className="px-4 py-3 text-gray-700 font-medium">Freight Revenue (Trade Receivables)</td>
                                <td className="px-4 py-3 text-right font-bold text-gray-800">{fmt(totalRevenue)}</td>
                                <td className="px-4 py-3 text-right text-gray-400">—</td>
                            </tr>
                            <tr className="hover:bg-gray-50">
                                <td className="px-4 py-3 text-gray-700 font-medium">Payments Received (Cash/Bank)</td>
                                <td className="px-4 py-3 text-right text-gray-400">—</td>
                                <td className="px-4 py-3 text-right font-bold text-gray-800">{fmt(received)}</td>
                            </tr>
                            <tr className="hover:bg-gray-50">
                                <td className="px-4 py-3 text-gray-700 font-medium">Operating Expenses</td>
                                <td className="px-4 py-3 text-right font-bold text-gray-800">{fmt(totalExpenses)}</td>
                                <td className="px-4 py-3 text-right text-gray-400">—</td>
                            </tr>
                        </tbody>
                        <tfoot>
                            <tr className="border-t-2 border-gray-300 bg-gray-50">
                                <td className="px-4 py-3 font-black text-gray-800">TOTAL</td>
                                <td className="px-4 py-3 text-right font-black text-gray-800">{fmt(totalRevenue + totalExpenses)}</td>
                                <td className="px-4 py-3 text-right font-black text-gray-800">{fmt(received)}</td>
                            </tr>
                        </tfoot>
                    </table>
                    <div className={`mt-4 p-4 rounded-xl ${netProfit >= 0 ? 'bg-green-50 text-green-700' : 'bg-red-50 text-red-700'}`}>
                        <span className="font-black">Closing Balance (Net {netProfit >= 0 ? 'Profit' : 'Loss'}): {fmt(Math.abs(netProfit))}</span>
                    </div>
                </div>
            )}
        </div>
    );
};

// ─── TRUCK P&L / FLEET PROFITABILITY TAB ──────────────────────────────────────
const TruckPnlTab = ({
    lorryReceipts,
    vouchers,
    savedTrucks = [],
    companyDetails,
    onOpenGarage
}: {
    lorryReceipts: LorryReceipt[];
    vouchers: Voucher[];
    savedTrucks?: SavedTruck[];
    companyDetails?: CompanyDetails;
    onOpenGarage?: (truckNo?: string) => void;
}) => {
    // 1. Gather all unique trucks from savedTrucks, LRs, and expense vouchers
    const allTruckNumbers = useMemo(() => {
        const set = new Set<string>();
        savedTrucks.forEach(t => t.truckNo && set.add(t.truckNo.toUpperCase().trim()));
        lorryReceipts.forEach(lr => lr.truckNo && set.add(lr.truckNo.toUpperCase().trim()));
        vouchers.forEach(v => {
            const match = v.description?.match(/\[Truck:\s*([^\]]+)\]/i);
            if (match) set.add(match[1].toUpperCase().trim());
            else if (v.party_name && (v.party_name.startsWith('HR') || v.party_name.startsWith('DL') || v.party_name.match(/^[A-Z]{2}\s*\d/))) {
                set.add(v.party_name.toUpperCase().trim());
            }
        });
        return Array.from(set).filter(Boolean);
    }, [savedTrucks, lorryReceipts, vouchers]);

    // 2. Compute financial performance for every truck
    const fleetMetrics = useMemo(() => {
        return allTruckNumbers.map(truckNo => {
            const saved = savedTrucks.find(t => t.truckNo.toUpperCase().trim() === truckNo);

            // LRs for this truck
            const truckLRs = lorryReceipts.filter(lr => lr.truckNo && lr.truckNo.toUpperCase().trim() === truckNo);
            const totalFreight = truckLRs.reduce((s, lr) => s + (Number(lr.freight) || 0), 0);

            // Expenses for this truck
            const truckExpenses = vouchers.filter(v => {
                const descMatch = v.description && new RegExp(`\\[Truck:\\s*${truckNo}\\]`, 'i').test(v.description);
                const partyMatch = v.party_name && v.party_name.toUpperCase().trim() === truckNo;
                return descMatch || partyMatch;
            });
            const totalExpenses = truckExpenses.reduce((s, v) => s + (Number(v.amount) || 0), 0);

            // Category breakdown
            const catMap: Record<string, number> = {
                'Fuel': 0,
                'Toll': 0,
                'Driver': 0,
                'Maintenance': 0,
                'Tyres': 0,
                'Challan': 0,
                'EMI': 0,
                'Other': 0
            };

            truckExpenses.forEach(v => {
                const desc = (v.description || '').toLowerCase();
                if (/fuel|diesel/i.test(desc)) catMap['Fuel'] += v.amount;
                else if (/toll/i.test(desc)) catMap['Toll'] += v.amount;
                else if (/driver|bhatta|kharcha/i.test(desc)) catMap['Driver'] += v.amount;
                else if (/repair|maintenance|servicing/i.test(desc)) catMap['Maintenance'] += v.amount;
                else if (/tyre|tire/i.test(desc)) catMap['Tyres'] += v.amount;
                else if (/challan|fine/i.test(desc)) catMap['Challan'] += v.amount;
                else if (/emi|finance|loan/i.test(desc)) catMap['EMI'] += v.amount;
                else catMap['Other'] += v.amount;
            });

            const netProfit = totalFreight - totalExpenses;
            const margin = totalFreight > 0 ? (netProfit / totalFreight) * 100 : 0;

            return {
                truckNo,
                make: saved?.make || 'Tata Motors',
                model: saved?.model || 'Heavy Hauler',
                driverName: saved?.driverName || '',
                ownerName: saved?.ownerName || '',
                emiAmount: saved?.emiAmount || 0,
                lrs: truckLRs,
                tripsCount: truckLRs.length,
                totalFreight,
                expenses: truckExpenses,
                totalExpenses,
                catBreakdown: catMap,
                netProfit,
                margin
            };
        }).sort((a, b) => b.netProfit - a.netProfit);
    }, [allTruckNumbers, savedTrucks, lorryReceipts, vouchers]);

    // Selected spotlight truck
    const [selectedTruck, setSelectedTruck] = useState<string>(() => fleetMetrics[0]?.truckNo || '');
    const [searchTruck, setSearchTruck] = useState('');
    const [sortField, setSortField] = useState<'profit' | 'freight' | 'expenses' | 'trips'>('profit');

    const activeTruckData = useMemo(() => {
        return fleetMetrics.find(t => t.truckNo === selectedTruck) || fleetMetrics[0];
    }, [fleetMetrics, selectedTruck]);

    // Fleet Summary Totals
    const totalFleetFreight = fleetMetrics.reduce((s, t) => s + t.totalFreight, 0);
    const totalFleetExpenses = fleetMetrics.reduce((s, t) => s + t.totalExpenses, 0);
    const totalFleetProfit = totalFleetFreight - totalFleetExpenses;
    const avgFleetMargin = totalFleetFreight > 0 ? (totalFleetProfit / totalFleetFreight) * 100 : 0;
    const topTruck = fleetMetrics[0];

    const sortedTrucks = useMemo(() => {
        return [...fleetMetrics]
            .filter(t => t.truckNo.toLowerCase().includes(searchTruck.toLowerCase()) || t.make.toLowerCase().includes(searchTruck.toLowerCase()))
            .sort((a, b) => {
                if (sortField === 'freight') return b.totalFreight - a.totalFreight;
                if (sortField === 'expenses') return b.totalExpenses - a.totalExpenses;
                if (sortField === 'trips') return b.tripsCount - a.tripsCount;
                return b.netProfit - a.netProfit;
            });
    }, [fleetMetrics, searchTruck, sortField]);

    const getFleetExportConfig = (): AccountingReportConfig => ({
        title: 'Fleet Profit & Loss Report',
        subtitle: `${sortedTrucks.length} Trucks • Net Fleet Profit: ${fmt(totalFleetProfit)} (${avgFleetMargin.toFixed(1)}% margin)`,
        filenameBase: `Fleet_Profit_Loss_${today()}`,
        sheetName: 'Fleet P&L',
        companyDetails,
        orientation: 'landscape',
        summaryCards: [
            { label: 'Fleet Freight Revenue', value: fmt(totalFleetFreight) },
            { label: 'Fleet Trip Expenses', value: fmt(totalFleetExpenses) },
            { label: 'Net Operating Profit', value: fmt(totalFleetProfit) },
            { label: 'Average Margin', value: `${avgFleetMargin.toFixed(1)}%` },
        ],
        columns: [
            { header: 'Rank', align: 'center' },
            { header: 'Truck Number', align: 'left' },
            { header: 'Make & Model', align: 'left' },
            { header: 'Trips', align: 'right' },
            { header: 'Freight Revenue (₹)', align: 'right' },
            { header: 'Trip Expenses (₹)', align: 'right' },
            { header: 'Net Profit / Loss (₹)', align: 'right' },
            { header: 'Margin %', align: 'right' },
        ],
        rows: sortedTrucks.map((t, idx) => [
            idx + 1,
            t.truckNo,
            `${t.make} ${t.model}`.trim(),
            t.tripsCount,
            t.totalFreight,
            t.totalExpenses,
            t.netProfit,
            `${t.margin.toFixed(1)}%`,
        ]),
        totalsRow: [
            '',
            'FLEET TOTAL',
            `${sortedTrucks.length} trucks`,
            sortedTrucks.reduce((s, t) => s + t.tripsCount, 0),
            sortedTrucks.reduce((s, t) => s + t.totalFreight, 0),
            sortedTrucks.reduce((s, t) => s + t.totalExpenses, 0),
            sortedTrucks.reduce((s, t) => s + t.netProfit, 0),
            `${avgFleetMargin.toFixed(1)}%`,
        ],
    });

    const getSelectedTruckExportConfig = (): AccountingReportConfig => {
        const t = activeTruckData!;
        return {
            title: `Truck P&L Statement — ${t.truckNo}`,
            subtitle: `${t.make} ${t.model} • ${t.tripsCount} Trips • Margin: ${t.margin.toFixed(1)}%`,
            filenameBase: `Truck_PnL_${t.truckNo.replace(/[^a-zA-Z0-9]/g, '_')}_${today()}`,
            sheetName: t.truckNo,
            companyDetails,
            orientation: 'portrait',
            summaryCards: [
                { label: 'LR Freight Revenue', value: fmt(t.totalFreight) },
                { label: 'Trip Expenses', value: fmt(t.totalExpenses) },
                { label: 'Net Profit / Loss', value: fmt(t.netProfit) },
                { label: 'Avg Freight / Trip', value: t.tripsCount > 0 ? fmt(Math.round(t.totalFreight / t.tripsCount)) : '0' },
            ],
            columns: [
                { header: 'Expense Category', align: 'left' },
                { header: 'Share %', align: 'right' },
                { header: 'Amount (₹)', align: 'right' },
            ],
            rows: (Object.entries(t.catBreakdown) as [string, number][]).map(([cat, amt]) => [
                cat,
                t.totalExpenses > 0 ? `${(((amt || 0) / t.totalExpenses) * 100).toFixed(1)}%` : '0.0%',
                amt || 0,
            ]),
            totalsRow: ['TOTAL TRIP EXPENSES', '100%', t.totalExpenses],
        };
    };

    return (
        <div className="space-y-6">

            {/* ── Top Fleet KPI Cards ── */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatCard
                    label="Fleet Freight Revenue"
                    value={fmt(totalFleetFreight)}
                    sub={`${fleetMetrics.reduce((s, t) => s + t.tripsCount, 0)} Total LRs`}
                    color="bg-blue-100 text-blue-700"
                    icon="🚛"
                />
                <StatCard
                    label="Fleet Trip Expenses"
                    value={fmt(totalFleetExpenses)}
                    sub="Fuel, Toll, Repairs & Drivers"
                    color="bg-rose-100 text-rose-700"
                    icon="⛽"
                />
                <StatCard
                    label="Fleet Net Operating Profit"
                    value={fmt(totalFleetProfit)}
                    sub={`${avgFleetMargin.toFixed(1)}% Fleet Margin`}
                    color={totalFleetProfit >= 0 ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"}
                    icon="💰"
                />
                <StatCard
                    label="Top Performing Truck"
                    value={topTruck ? topTruck.truckNo : '—'}
                    sub={topTruck ? `${fmt(topTruck.netProfit)} profit (${topTruck.tripsCount} trips)` : 'No Data'}
                    color="bg-amber-100 text-amber-700"
                    icon="🏆"
                />
            </div>

            {/* ── Spotlight Selected Truck Card (3D preview & deep P&L) ── */}
            {activeTruckData && (
                <div className="bg-white rounded-3xl border border-gray-200 shadow-sm p-6 sm:p-8 space-y-6">
                    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 pb-4 border-b border-gray-100">
                        <div className="flex items-center gap-4">
                            <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-700 to-indigo-800 text-white flex items-center justify-center text-3xl shadow-md">
                                🚛
                            </div>
                            <div>
                                <div className="flex items-center gap-2 mb-1">
                                    <IndianNumberPlate plateNo={activeTruckData.truckNo} size="md" />
                                    <span className="text-xs font-bold bg-blue-50 text-blue-700 px-2.5 py-0.5 rounded-full border border-blue-200">
                                        {activeTruckData.make} {activeTruckData.model}
                                    </span>
                                </div>
                                <div className="text-xs text-gray-500 font-medium">
                                    {activeTruckData.driverName ? `Driver: ${activeTruckData.driverName}` : 'Self Driven'}
                                    {activeTruckData.ownerName && ` • Owner: ${activeTruckData.ownerName}`}
                                </div>
                            </div>
                        </div>

                        <div className="flex items-center gap-2 w-full sm:w-auto flex-wrap">
                            <ExportActionBar getConfig={getSelectedTruckExportConfig} compact />
                            {onOpenGarage && (
                                <button
                                    onClick={() => onOpenGarage(activeTruckData.truckNo)}
                                    className="flex-1 sm:flex-none px-4 py-2 bg-slate-900 hover:bg-blue-600 text-white rounded-xl font-bold text-xs shadow-md transition flex items-center justify-center gap-2 cursor-pointer"
                                >
                                    <span>🚛 Inspect in 3D Garage</span>
                                    <span>→</span>
                                </button>
                            )}
                        </div>
                    </div>

                    {/* Financial Scoreboard for Selected Truck */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                        <div className="bg-blue-50/70 border border-blue-100 rounded-2xl p-4 text-center">
                            <span className="text-[11px] font-bold text-blue-700 uppercase tracking-wider">LR Freight Revenue</span>
                            <div className="text-xl sm:text-2xl font-black text-blue-900 mt-1">{fmt(activeTruckData.totalFreight)}</div>
                            <span className="text-[10px] text-blue-600 font-semibold">{activeTruckData.tripsCount} Completed LRs</span>
                        </div>

                        <div className="bg-rose-50/70 border border-rose-100 rounded-2xl p-4 text-center">
                            <span className="text-[11px] font-bold text-rose-700 uppercase tracking-wider">Trip Expenses</span>
                            <div className="text-xl sm:text-2xl font-black text-rose-900 mt-1">{fmt(activeTruckData.totalExpenses)}</div>
                            <span className="text-[10px] text-rose-600 font-semibold">{activeTruckData.expenses.length} Expense Entries</span>
                        </div>

                        <div className={`rounded-2xl p-4 text-center border ${activeTruckData.netProfit >= 0 ? 'bg-emerald-50/70 border-emerald-100' : 'bg-red-50/70 border-red-100'}`}>
                            <span className={`text-[11px] font-bold uppercase tracking-wider ${activeTruckData.netProfit >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
                                Net Profit / Loss
                            </span>
                            <div className={`text-xl sm:text-2xl font-black mt-1 ${activeTruckData.netProfit >= 0 ? 'text-emerald-900' : 'text-red-900'}`}>
                                {fmt(activeTruckData.netProfit)}
                            </div>
                            <span className={`text-[10px] font-bold ${activeTruckData.netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                                {activeTruckData.margin.toFixed(1)}% Operating Margin
                            </span>
                        </div>

                        <div className="bg-purple-50/70 border border-purple-100 rounded-2xl p-4 text-center">
                            <span className="text-[11px] font-bold text-purple-700 uppercase tracking-wider">Avg Freight per Trip</span>
                            <div className="text-xl sm:text-2xl font-black text-purple-900 mt-1">
                                {activeTruckData.tripsCount > 0 ? fmt(Math.round(activeTruckData.totalFreight / activeTruckData.tripsCount)) : '—'}
                            </div>
                            <span className="text-[10px] text-purple-600 font-semibold">Per Trip Average</span>
                        </div>
                    </div>

                    {/* Expense Breakdown by Category */}
                    <div>
                        <div className="text-xs font-black uppercase text-gray-500 tracking-wider mb-3">
                            Expense Categories for {activeTruckData.truckNo}
                        </div>
                        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                            {(Object.entries(activeTruckData.catBreakdown) as [string, number][]).map(([cat, amt]) => {
                                const pct = activeTruckData.totalExpenses > 0 ? (((amt || 0) / activeTruckData.totalExpenses) * 100).toFixed(0) : '0';
                                return (
                                    <div key={cat} className="bg-gray-50 rounded-xl p-3 border border-gray-100">
                                        <div className="flex items-center justify-between text-xs mb-1">
                                            <span className="font-bold text-gray-700">{cat}</span>
                                            <span className="text-[10px] text-gray-400 font-semibold">{pct}%</span>
                                        </div>
                                        <div className="text-sm font-black text-gray-900">{fmt(amt || 0)}</div>
                                        <div className="w-full bg-gray-200 h-1.5 rounded-full mt-1.5 overflow-hidden">
                                            <div
                                                className="bg-orange-500 h-full rounded-full transition-all"
                                                style={{ width: `${Math.min(Number(pct), 100)}%` }}
                                            />
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    </div>
                </div>
            )}

            {/* ── FLEET PROFITABILITY COMPARATIVE TABLE ── */}
            <div className="bg-white rounded-3xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                        <h3 className="font-black text-gray-900 text-lg">Fleet Profit & Loss Overview</h3>
                        <p className="text-xs text-gray-500">Every truck's trips, freight earned, trip expenses and net margin</p>
                    </div>

                    <div className="flex items-center gap-2 w-full sm:w-auto">
                        <input
                            type="text"
                            placeholder="Search truck number..."
                            value={searchTruck}
                            onChange={e => setSearchTruck(e.target.value)}
                            className="p-2 border border-gray-200 rounded-xl text-xs font-bold flex-1 sm:w-44 focus:outline-none focus:border-blue-500"
                        />
                        <select
                            value={sortField}
                            onChange={e => setSortField(e.target.value as any)}
                            className="p-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 bg-gray-50 focus:outline-none"
                        >
                            <option value="profit">Sort: Net Profit</option>
                            <option value="freight">Sort: Freight Revenue</option>
                            <option value="expenses">Sort: Trip Expenses</option>
                            <option value="trips">Sort: Total Trips</option>
                        </select>
                        <ExportActionBar getConfig={getFleetExportConfig} compact />
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="bg-gray-50/80 border-b border-gray-100">
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">Rank</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">Truck Number</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">Brand & Model</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Trips</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Freight Revenue</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Trip Expenses</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Net Profit / Loss</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Margin</th>
                                <th className="px-4 py-3 text-center text-xs font-bold text-gray-500 uppercase">Action</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {sortedTrucks.length === 0 ? (
                                <tr>
                                    <td colSpan={9} className="text-center py-12 text-gray-400 font-semibold">
                                        No trucks found matching "{searchTruck}".
                                    </td>
                                </tr>
                            ) : (
                                sortedTrucks.map((truck, idx) => {
                                    const isSelected = truck.truckNo === selectedTruck;
                                    return (
                                        <tr
                                            key={truck.truckNo}
                                            onClick={() => setSelectedTruck(truck.truckNo)}
                                            className={`hover:bg-blue-50/40 transition cursor-pointer ${isSelected ? 'bg-blue-50/70' : ''}`}
                                        >
                                            <td className="px-4 py-3 font-bold text-gray-400 text-xs">
                                                #{idx + 1}
                                            </td>
                                            <td className="px-4 py-3 font-mono font-black text-gray-900">
                                                <div className="flex items-center gap-2">
                                                    <span>🚛</span>
                                                    <span>{truck.truckNo}</span>
                                                </div>
                                            </td>
                                            <td className="px-4 py-3 text-gray-600 text-xs">
                                                <span className="font-bold text-gray-800">{truck.make}</span> {truck.model}
                                            </td>
                                            <td className="px-4 py-3 text-right font-bold text-gray-700">
                                                {truck.tripsCount}
                                            </td>
                                            <td className="px-4 py-3 text-right font-bold text-blue-700">
                                                {fmt(truck.totalFreight)}
                                            </td>
                                            <td className="px-4 py-3 text-right font-bold text-rose-600">
                                                {fmt(truck.totalExpenses)}
                                            </td>
                                            <td className={`px-4 py-3 text-right font-black ${truck.netProfit >= 0 ? 'text-emerald-600' : 'text-red-600'}`}>
                                                {fmt(truck.netProfit)}
                                            </td>
                                            <td className="px-4 py-3 text-right">
                                                <span className={`px-2 py-0.5 rounded-full text-xs font-bold ${truck.netProfit >= 0 ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                                                    {truck.margin.toFixed(1)}%
                                                </span>
                                            </td>
                                            <td className="px-4 py-3 text-center">
                                                {onOpenGarage && (
                                                    <button
                                                        onClick={(e) => {
                                                            e.stopPropagation();
                                                            onOpenGarage(truck.truckNo);
                                                        }}
                                                        className="px-2.5 py-1 bg-slate-900 hover:bg-blue-600 text-white rounded-lg text-xs font-bold transition shadow-xs"
                                                    >
                                                        3D Garage 🚛
                                                    </button>
                                                )}
                                            </td>
                                        </tr>
                                    );
                                })
                            )}
                        </tbody>
                    </table>
                </div>
            </div>

        </div>
    );
};

// ─── ADVANCED GST COLLECTION & TAX DASHBOARD ─────────────────────────────────
const GSTCenterTab = ({
    lorryReceipts,
    companyDetails
}: {
    lorryReceipts: LorryReceipt[];
    companyDetails: CompanyDetails;
}) => {
    const [searchQuery, setSearchQuery] = useState('');
    const [selectedGstRate, setSelectedGstRate] = useState<number>(18);
    const [fromDate, setFromDate] = useState(() => {
        const d = new Date();
        d.setMonth(d.getMonth() - 2);
        return d.toISOString().split('T')[0];
    });
    const [toDate, setToDate] = useState(today());

    // Invoiced LRs calculation
    const invoicedLRs = useMemo(() => {
        return lorryReceipts.filter(lr => lr.isInvoiceGenerated && lr.invoiceNo);
    }, [lorryReceipts]);

    const gstRows = useMemo(() => {
        return invoicedLRs.map(lr => {
            const taxable = Number(lr.freight) || 0;
            // Standard Transport/Logistics invoice GST rate is 18% (9% CGST + 9% SGST / 18% IGST)
            const rate = selectedGstRate;
            // Check if intra-state or inter-state
            const isInterstate = lr.fromPlace && lr.toPlace && lr.fromPlace.split(',')[0].trim().toLowerCase() !== lr.toPlace.split(',')[0].trim().toLowerCase();

            let cgst = 0;
            let sgst = 0;
            let igst = 0;

            if (isInterstate) {
                igst = (taxable * rate) / 100;
            } else {
                cgst = (taxable * (rate / 2)) / 100;
                sgst = (taxable * (rate / 2)) / 100;
            }

            const totalGst = cgst + sgst + igst;
            const invoiceTotal = taxable + totalGst;

            return {
                invoiceNo: lr.invoiceNo,
                invoiceDate: lr.invoiceDate || lr.date,
                lrNo: lr.lrNo,
                party: lr.billingTo?.name || lr.consignor?.name || 'Party',
                partyGst: lr.billingTo?.gst || (lr.billingTo as any)?.gstin || lr.consignor?.gst || (lr.consignor as any)?.gstin || 'Unregistered',
                from: lr.fromPlace,
                to: lr.toPlace,
                taxable,
                rate,
                cgst,
                sgst,
                igst,
                totalGst,
                invoiceTotal,
                isInterstate
            };
        });
    }, [invoicedLRs, selectedGstRate]);

    // Filter by date & search
    const filteredRows = useMemo(() => {
        return gstRows.filter(r => {
            if (fromDate && r.invoiceDate && r.invoiceDate < fromDate) return false;
            if (toDate && r.invoiceDate && r.invoiceDate > toDate) return false;
            if (searchQuery) {
                const q = searchQuery.toLowerCase();
                const matchInv = r.invoiceNo?.toLowerCase().includes(q);
                const matchParty = r.party?.toLowerCase().includes(q);
                const matchGst = r.partyGst?.toLowerCase().includes(q);
                if (!matchInv && !matchParty && !matchGst) return false;
            }
            return true;
        });
    }, [gstRows, fromDate, toDate, searchQuery]);

    // Summary Totals
    const totalTaxable = filteredRows.reduce((s, r) => s + r.taxable, 0);
    const totalCGST = filteredRows.reduce((s, r) => s + r.cgst, 0);
    const totalSGST = filteredRows.reduce((s, r) => s + r.sgst, 0);
    const totalIGST = filteredRows.reduce((s, r) => s + r.igst, 0);
    const totalGST = totalCGST + totalSGST + totalIGST;
    const totalInvoiceValue = totalTaxable + totalGST;

    const getGstExportConfig = (): AccountingReportConfig => ({
        title: 'GST Filing Schedule (GSTR-1)',
        subtitle: `Period: ${fromDate} to ${toDate} • ${filteredRows.length} Invoices • Rate: ${selectedGstRate}%`,
        filenameBase: `GST_Collection_Report_${today()}`,
        sheetName: 'GST Collection',
        companyDetails,
        orientation: 'landscape',
        summaryCards: [
            { label: 'Taxable Turnover', value: fmt(totalTaxable) },
            { label: 'CGST', value: fmt(totalCGST) },
            { label: 'SGST', value: fmt(totalSGST) },
            { label: 'Total GST Collected', value: fmt(totalGST) },
        ],
        columns: [
            { header: '#', align: 'center' },
            { header: 'Invoice No', align: 'left' },
            { header: 'Date', align: 'left' },
            { header: 'LR No', align: 'left' },
            { header: 'Party Name', align: 'left' },
            { header: 'Party GSTIN', align: 'left' },
            { header: 'Taxable (₹)', align: 'right' },
            { header: 'CGST (₹)', align: 'right' },
            { header: 'SGST (₹)', align: 'right' },
            { header: 'IGST (₹)', align: 'right' },
            { header: 'Total GST (₹)', align: 'right' },
            { header: 'Invoice Total (₹)', align: 'right' },
        ],
        rows: filteredRows.map((r, i) => [
            i + 1,
            r.invoiceNo || '--',
            r.invoiceDate || '--',
            r.lrNo,
            r.party,
            r.partyGst,
            r.taxable,
            r.cgst,
            r.sgst,
            r.igst,
            r.totalGst,
            r.invoiceTotal,
        ]),
        totalsRow: ['', 'TOTAL', `${filteredRows.length} invoices`, '', '', '', totalTaxable, totalCGST, totalSGST, totalIGST, totalGST, totalInvoiceValue],
    });

    return (
        <div className="space-y-6">

            {/* ── Top GST Metric Cards ── */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                <StatCard
                    label="Total GST Collected"
                    value={fmt(totalGST)}
                    sub={`${filteredRows.length} Invoices Filed (${selectedGstRate}% Rate)`}
                    color="bg-emerald-100 text-emerald-700"
                    icon="🏛️"
                />
                <StatCard
                    label={`CGST Collected (@${(selectedGstRate / 2).toFixed(1)}%)`}
                    value={fmt(totalCGST)}
                    sub="Central GST Pool"
                    color="bg-blue-100 text-blue-700"
                    icon="📊"
                />
                <StatCard
                    label={`SGST Collected (@${(selectedGstRate / 2).toFixed(1)}%)`}
                    value={fmt(totalSGST)}
                    sub="State GST Pool"
                    color="bg-indigo-100 text-indigo-700"
                    icon="📈"
                />
                <StatCard
                    label={`IGST Collected (@${selectedGstRate.toFixed(1)}%)`}
                    value={fmt(totalIGST)}
                    sub="Inter-state Transport"
                    color="bg-purple-100 text-purple-700"
                    icon="🌐"
                />
            </div>

            {/* ── Secondary Summary Tiles ── */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">TAXABLE TURNOVER</span>
                    <div className="text-2xl font-black text-gray-900 mt-1">{fmt(totalTaxable)}</div>
                    <span className="text-xs text-gray-400 font-medium">Total freight base value before tax</span>
                </div>

                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">TOTAL INVOICE VALUE</span>
                    <div className="text-2xl font-black text-blue-800 mt-1">{fmt(totalInvoiceValue)}</div>
                    <span className="text-xs text-gray-400 font-medium">Grand gross billed including tax</span>
                </div>

                <div className="bg-white rounded-2xl border border-gray-100 shadow-sm p-5">
                    <span className="text-xs font-bold text-gray-500 uppercase tracking-wider">COMPANY GSTIN</span>
                    <div className="text-lg font-mono font-black text-slate-800 mt-1">{companyDetails.gstn || 'NOT SPECIFIED'}</div>
                    <span className="text-xs text-gray-400 font-medium">PAN: {companyDetails.pan || '—'}</span>
                </div>
            </div>

            {/* ── GST Schedule Table (GSTR-1 Ready) ── */}
            <div className="bg-white rounded-3xl border border-gray-200 shadow-sm overflow-hidden">
                <div className="p-5 border-b border-gray-100 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
                    <div>
                        <h3 className="font-black text-gray-900 text-lg">GST Filing Schedule (GSTR-1)</h3>
                        <p className="text-xs text-gray-500">Period: {fromDate} to {toDate} • Detailed itemized tax breakdown</p>
                    </div>

                    <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
                        <div className="flex items-center gap-1.5 bg-emerald-50 border border-emerald-200 rounded-xl px-3 py-1.5 shadow-2xs">
                            <span className="text-[11px] font-black text-emerald-950 uppercase">GST Rate:</span>
                            <span className="text-xs font-black text-emerald-700">18% (9% CGST + 9% SGST / 18% IGST)</span>
                        </div>
                        <input
                            type="date"
                            value={fromDate}
                            onChange={e => setFromDate(e.target.value)}
                            className="p-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 bg-gray-50"
                        />
                        <span className="text-xs text-gray-400">to</span>
                        <input
                            type="date"
                            value={toDate}
                            onChange={e => setToDate(e.target.value)}
                            className="p-2 border border-gray-200 rounded-xl text-xs font-bold text-gray-700 bg-gray-50"
                        />
                        <input
                            type="text"
                            placeholder="Search party or invoice..."
                            value={searchQuery}
                            onChange={e => setSearchQuery(e.target.value)}
                            className="p-2 border border-gray-200 rounded-xl text-xs font-bold flex-1 sm:w-44 focus:outline-none focus:border-blue-500"
                        />
                        <ExportActionBar getConfig={getGstExportConfig} compact />
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                        <thead>
                            <tr className="bg-gray-50/80 border-b border-gray-100">
                                <th className="px-4 py-3 text-center text-xs font-bold text-gray-500 uppercase w-12">#</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">Invoice No</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">Date</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">Party Name</th>
                                <th className="px-4 py-3 text-left text-xs font-bold text-gray-500 uppercase">Party GSTIN</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Taxable (₹)</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">CGST (₹)</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">SGST (₹)</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">IGST (₹)</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Total GST (₹)</th>
                                <th className="px-4 py-3 text-right text-xs font-bold text-gray-500 uppercase">Invoice Total (₹)</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-100">
                            {filteredRows.length === 0 ? (
                                <tr>
                                    <td colSpan={11} className="text-center py-12 text-gray-400 font-semibold">
                                        No invoices found for the selected period.
                                    </td>
                                </tr>
                            ) : (
                                filteredRows.map((r, i) => (
                                    <tr key={r.invoiceNo + r.lrNo} className="hover:bg-gray-50 transition">
                                        <td className="px-4 py-3 text-center font-bold text-gray-500 text-xs">{i + 1}</td>
                                        <td className="px-4 py-3 font-mono font-bold text-blue-700">
                                            {r.invoiceNo}
                                        </td>
                                        <td className="px-4 py-3 text-gray-600 text-xs">
                                            {r.invoiceDate}
                                        </td>
                                        <td className="px-4 py-3 font-bold text-gray-900 truncate max-w-[160px]">
                                            {r.party}
                                        </td>
                                        <td className="px-4 py-3 font-mono text-xs text-gray-500">
                                            {r.partyGst}
                                        </td>
                                        <td className="px-4 py-3 text-right font-semibold text-gray-800">
                                            {fmt(r.taxable)}
                                        </td>
                                        <td className="px-4 py-3 text-right font-semibold text-blue-700">
                                            {fmt(r.cgst)}
                                        </td>
                                        <td className="px-4 py-3 text-right font-semibold text-indigo-700">
                                            {fmt(r.sgst)}
                                        </td>
                                        <td className="px-4 py-3 text-right font-semibold text-purple-700">
                                            {fmt(r.igst)}
                                        </td>
                                        <td className="px-4 py-3 text-right font-bold text-emerald-700">
                                            {fmt(r.totalGst)}
                                        </td>
                                        <td className="px-4 py-3 text-right font-black text-gray-900">
                                            {fmt(r.invoiceTotal)}
                                        </td>
                                    </tr>
                                ))
                            )}
                        </tbody>
                        <tfoot>
                            <tr className="border-t-2 border-gray-300 bg-gray-50 font-black text-gray-900">
                                <td colSpan={5} className="px-4 py-3 uppercase text-xs">TOTALS ({filteredRows.length} INVOICES)</td>
                                <td className="px-4 py-3 text-right text-blue-900">{fmt(totalTaxable)}</td>
                                <td className="px-4 py-3 text-right text-blue-900">{fmt(totalCGST)}</td>
                                <td className="px-4 py-3 text-right text-indigo-900">{fmt(totalSGST)}</td>
                                <td className="px-4 py-3 text-right text-purple-900">{fmt(totalIGST)}</td>
                                <td className="px-4 py-3 text-right text-emerald-900">{fmt(totalGST)}</td>
                                <td className="px-4 py-3 text-right text-slate-950">{fmt(totalInvoiceValue)}</td>
                            </tr>
                        </tfoot>
                    </table>
                </div>
            </div>

        </div>
    );
};

// ─── MAIN COMPONENT ───────────────────────────────────────────────────────────
const AccountingView: React.FC<AccountingViewProps> = ({
    lorryReceipts,
    companyDetails,
    savedParties,
    savedTrucks = [],
    onBack,
    onGoHome,
    onOpenGarage,
    initialTab,
    onTabChange
}) => {
    const [activeTab, setActiveTab] = useState<AccTab>(initialTab || 'overview');

    useEffect(() => {
        if (initialTab && initialTab !== activeTab) {
            setActiveTab(initialTab);
        }
    }, [initialTab]);
    const [ledgerEntries, setLedgerEntries] = useState<LedgerEntry[]>([]);
    const [vouchers, setVouchers] = useState<Voucher[]>([]);
    const [payments, setPayments] = useState<PaymentReceipt[]>([]);
    const [loading, setLoading] = useState(true);

    const loadData = useCallback(async () => {
        setLoading(true);
        try {
            const [les, vs, ps] = await Promise.all([
                getLedgerEntries(),
                getVouchers(),
                getPaymentReceipts().catch(() => []) // graceful fallback if table doesn't exist yet
            ]);
            setLedgerEntries(les);
            setVouchers(vs);
            setPayments(ps);
        } catch (e: any) {
            console.error('Accounting data load error:', e);
            toast.error('Error loading accounting data: ' + e.message);
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { loadData(); }, [loadData]);

    const handleExportAllAccountingExcel = async () => {
        const toastId = toast.loading('Building Complete Accounting Excel Workbook...');
        try {
            const invoicedLRs = lorryReceipts.filter(lr => lr.isInvoiceGenerated);
            const expenseVouchers = vouchers.filter(isExpenseVoucher);
            const totalRev = invoicedLRs.reduce((s, lr) => s + (lr.freight || 0), 0);
            const totalRec = payments.reduce((s, p) => s + (Number(p.amount) || 0), 0);
            const totalExp = expenseVouchers.reduce((s, v) => s + (Number(v.amount) || 0), 0);

            // Invoices grouping
            const invGrouped: Record<string, LorryReceipt[]> = {};
            invoicedLRs.filter(lr => lr.invoiceNo).forEach(lr => {
                const k = lr.invoiceNo!;
                if (!invGrouped[k]) invGrouped[k] = [];
                invGrouped[k].push(lr);
            });
            const invoiceRows = (Object.entries(invGrouped) as [string, LorryReceipt[]][]).map(([invNo, lrs], idx) => {
                const freight = lrs.reduce((s, l) => s + (l.freight || 0), 0);
                const rec = payments.filter(p => p.invoice_nos?.includes(invNo)).reduce((s, p) => s + (Number(p.amount) || 0), 0);
                const out = Math.max(0, freight - rec);
                const party = lrs[0]?.billingTo?.name || lrs[0]?.consignor?.name || '--';
                const dt = lrs[0]?.invoiceDate || lrs[0]?.date || '--';
                const status = rec >= freight ? 'PAID' : rec > 0 ? 'PARTIAL' : 'UNPAID';
                return [idx + 1, invNo, party, dt, lrs.length, freight, rec, out, status];
            });

            // Truck P&L grouping
            const truckSet = new Set<string>();
            savedTrucks.forEach(t => t.truckNo && truckSet.add(t.truckNo.toUpperCase().trim()));
            lorryReceipts.forEach(lr => lr.truckNo && truckSet.add(lr.truckNo.toUpperCase().trim()));
            const truckRows = Array.from(truckSet).map((tNo, idx) => {
                const tLrs = lorryReceipts.filter(l => l.truckNo?.toUpperCase().trim() === tNo && l.status !== 'Cancelled');
                const tFreight = tLrs.reduce((s, l) => s + (Number(l.freight) || 0), 0);
                const tExp = expenseVouchers
                    .filter(v => v.description?.toUpperCase().includes(`[TRUCK: ${tNo}]`) || v.party_name?.toUpperCase().trim() === tNo)
                    .reduce((s, v) => s + (Number(v.amount) || 0), 0);
                const profit = tFreight - tExp;
                return [idx + 1, tNo, tLrs.length, tFreight, tExp, profit, tFreight > 0 ? `${((profit / tFreight) * 100).toFixed(1)}%` : '0.0%'];
            });

            await exportAccountingMultiSheetExcel({
                companyDetails,
                filenameBase: `BiltyBook_Complete_Accounting_${today()}`,
                sheets: [
                    {
                        sheetName: 'Overview',
                        title: 'Accounting Financial Overview',
                        subtitle: `Generated on ${today()}`,
                        columns: ['Metric', 'Value'],
                        rows: [
                            ['Total LRs', lorryReceipts.length],
                            ['Invoiced LRs', invoicedLRs.length],
                            ['Total Invoiced Revenue (₹)', totalRev],
                            ['Total Payments Received (₹)', totalRec],
                            ['Total Outstanding (₹)', Math.max(0, totalRev - totalRec)],
                            ['Total Expenses (₹)', totalExp],
                            ['Net Profit (₹)', totalRev - totalExp],
                        ],
                    },
                    {
                        sheetName: 'Invoices & Aging',
                        title: 'Invoice Register',
                        columns: ['#', 'Invoice No', 'Party', 'Date', 'LRs', 'Total Freight (₹)', 'Received (₹)', 'Outstanding (₹)', 'Status'],
                        rows: invoiceRows,
                        totalsRow: ['', 'TOTAL', `${invoiceRows.length} invoices`, '', '', totalRev, totalRec, Math.max(0, totalRev - totalRec), ''],
                    },
                    {
                        sheetName: 'Payments',
                        title: 'Payment Receipts Register',
                        columns: ['#', 'Date', 'Receipt No', 'Party', 'Net Amount (₹)', 'TDS (₹)', 'Gross Settled (₹)', 'Mode', 'Invoices', 'Notes'],
                        rows: payments.map((p, idx) => {
                            const net = Number(p.amount) || 0;
                            const tds = Number(p.tds_amount) || 0;
                            return [idx + 1, p.date, p.receipt_no || '--', p.party_name, net, tds, Number(p.total_amount) || net + tds, p.payment_mode, (p.invoice_nos || []).join(', ') || '--', p.notes || '--'];
                        }),
                        totalsRow: [
                            '',
                            'TOTAL',
                            `${payments.length} receipts`,
                            '',
                            totalRec,
                            payments.reduce((s, p) => s + (Number(p.tds_amount) || 0), 0),
                            payments.reduce((s, p) => s + (Number(p.total_amount) || (Number(p.amount) || 0) + (Number(p.tds_amount) || 0)), 0),
                            '',
                            '',
                            '',
                        ],
                    },
                    {
                        sheetName: 'Expenses',
                        title: 'Expense Vouchers Register',
                        columns: ['#', 'Date', 'Voucher No', 'Party / Truck', 'Description', 'Mode', 'Amount (₹)'],
                        rows: expenseVouchers.map((v, idx) => [idx + 1, v.date, v.voucher_no || '--', v.party_name || 'General', v.description, v.payment_mode, Number(v.amount) || 0]),
                        totalsRow: ['', 'TOTAL', `${expenseVouchers.length} vouchers`, '', '', '', totalExp],
                    },
                    {
                        sheetName: 'Truck P&L',
                        title: 'Fleet Profit & Loss',
                        columns: ['#', 'Truck Number', 'Trips', 'Freight Revenue (₹)', 'Expenses (₹)', 'Net Profit (₹)', 'Margin %'],
                        rows: truckRows,
                    },
                    {
                        sheetName: 'GST Schedule',
                        title: 'GST Collection Schedule (18% Default)',
                        columns: ['#', 'Invoice No', 'Date', 'LR No', 'Party', 'Party GSTIN', 'Taxable (₹)', 'CGST 9% (₹)', 'SGST 9% (₹)', 'Total GST (₹)'],
                        rows: invoicedLRs.filter(l => l.invoiceNo).map((lr, idx) => {
                            const tax = Number(lr.freight) || 0;
                            return [idx + 1, lr.invoiceNo || '--', lr.invoiceDate || lr.date, lr.lrNo, lr.billingTo?.name || lr.consignor?.name || '--', lr.billingTo?.gst || lr.consignor?.gst || 'Unregistered', tax, tax * 0.09, tax * 0.09, tax * 0.18];
                        }),
                    },
                ],
            });
            toast.success('Complete Accounting Excel Workbook downloaded! ✅', { id: toastId });
        } catch (err: any) {
            toast.error('Export failed: ' + (err?.message || 'Error'), { id: toastId });
        }
    };

    const TABS: { id: AccTab; label: string; icon: string; badge?: string }[] = [
        { id: 'overview', label: 'Overview', icon: '📊' },
        { id: 'truck-pnl', label: 'Truck P&L', icon: '🚛', badge: 'PROFIT' },
        { id: 'gst', label: 'GST Collection', icon: '🏛️', badge: 'TAX' },
        { id: 'ledger', label: 'Ledger', icon: '📒' },
        { id: 'invoices', label: 'Invoices', icon: '🧾' },
        { id: 'payments', label: 'Payments', icon: '💰' },
        { id: 'expenses', label: 'Expenses', icon: '💸' },
        { id: 'reports', label: 'Reports', icon: '📈' },
    ];

    return (
        <div className="min-h-screen bg-gray-50/50">
            {/* Top Bar */}
            <div className="bg-white border-b border-gray-200 sticky top-0 z-20 shadow-sm">
                <div className="max-w-7xl mx-auto px-4 sm:px-6">
                    <div className="flex items-center gap-4 py-3">
                        <button onClick={onBack} className="flex items-center gap-2 text-gray-500 hover:text-gray-800 transition font-semibold text-sm cursor-pointer">
                            <svg className="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
                            Back
                        </button>
                        <div className="h-5 w-px bg-gray-300" />
                        <button
                            type="button"
                            onClick={onGoHome || onBack}
                            title="Go to Home Screen"
                            className="flex items-center gap-2 text-left cursor-pointer group hover:opacity-85 active:scale-[0.98] transition-all focus:outline-none"
                        >
                            {companyDetails.logoUrl ? (
                                <img src={companyDetails.logoUrl} alt="Logo" className="w-8 h-8 rounded-lg object-contain bg-white border border-gray-200 p-0.5 shadow-2xs group-hover:scale-105 transition-transform" />
                            ) : (
                                <div className="w-8 h-8 bg-gradient-to-br from-blue-600 to-indigo-700 rounded-lg flex items-center justify-center text-white font-black text-sm group-hover:scale-105 transition-transform">₹</div>
                            )}
                            <div>
                                <div className="font-black text-gray-800 leading-tight group-hover:text-blue-700 transition-colors">Advanced Accounting</div>
                                <div className="text-xs text-gray-500 leading-tight">{companyDetails.name || 'Your Company'}</div>
                            </div>
                        </button>
                        <div className="ml-auto flex items-center gap-2 flex-wrap">
                            <button
                                onClick={handleExportAllAccountingExcel}
                                className="px-3 py-1.5 text-xs bg-emerald-600 hover:bg-emerald-700 text-white rounded-lg font-bold transition cursor-pointer flex items-center gap-1.5 shadow-xs"
                                title="Export all Accounting tabs into a single multi-sheet Excel (.xlsx) workbook"
                            >
                                <span>📊 Export All (Excel)</span>
                            </button>
                            {onOpenGarage && (
                                <button
                                    onClick={() => onOpenGarage()}
                                    className="px-3 py-1.5 text-xs bg-slate-900 text-white rounded-lg font-bold hover:bg-blue-600 transition cursor-pointer flex items-center gap-1.5"
                                >
                                    <span>🚛 Truck Garage</span>
                                </button>
                            )}
                            <button onClick={loadData} className="px-3 py-1.5 text-xs bg-gray-100 text-gray-700 rounded-lg font-semibold hover:bg-gray-200 transition cursor-pointer">
                                ↻ Refresh
                            </button>
                        </div>
                    </div>

                    {/* Tabs */}
                    <div className="flex gap-1 -mb-px overflow-x-auto scrollbar-hide">
                        {TABS.map(tab => (
                            <button key={tab.id} onClick={() => { setActiveTab(tab.id); onTabChange?.(tab.id); }}
                                className={`flex items-center gap-2 px-4 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap cursor-pointer ${activeTab === tab.id
                                    ? 'border-blue-600 text-blue-700 bg-blue-50/50'
                                    : 'border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300'}`}>
                                <span>{tab.icon}</span>
                                <span>{tab.label}</span>
                                {tab.badge && (
                                    <span className="text-[9px] bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded-full font-black uppercase tracking-wider">
                                        {tab.badge}
                                    </span>
                                )}
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Content */}
            <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6">
                {loading ? (
                    <div className="flex flex-col items-center justify-center py-24 text-gray-400">
                        <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin mb-4" />
                        <div className="font-semibold">Loading accounting data...</div>
                    </div>
                ) : (
                    <>
                        {activeTab === 'overview' && <OverviewTab lorryReceipts={lorryReceipts} vouchers={vouchers} payments={payments} ledgerEntries={ledgerEntries} companyDetails={companyDetails} />}
                        {activeTab === 'truck-pnl' && <TruckPnlTab lorryReceipts={lorryReceipts} vouchers={vouchers} savedTrucks={savedTrucks} companyDetails={companyDetails} onOpenGarage={onOpenGarage} />}
                        {activeTab === 'gst' && <GSTCenterTab lorryReceipts={lorryReceipts} companyDetails={companyDetails} />}
                        {activeTab === 'ledger' && (
                            <LedgerTab
                                lorryReceipts={lorryReceipts}
                                ledgerEntries={ledgerEntries}
                                payments={payments}
                                companyDetails={companyDetails}
                                savedParties={savedParties}
                                onRefresh={loadData}
                            />
                        )}
                        {activeTab === 'invoices' && <InvoicesTab lorryReceipts={lorryReceipts} payments={payments} companyDetails={companyDetails} />}
                        {activeTab === 'payments' && <PaymentsTab payments={payments} lorryReceipts={lorryReceipts} companyDetails={companyDetails} onRefresh={loadData} />}
                        {activeTab === 'expenses' && <ExpensesTab vouchers={vouchers} lorryReceipts={lorryReceipts} savedTrucks={savedTrucks} companyDetails={companyDetails} onRefresh={loadData} />}
                        {activeTab === 'reports' && <ReportsTab lorryReceipts={lorryReceipts} vouchers={vouchers} payments={payments} companyDetails={companyDetails} />}
                    </>
                )}
            </div>
        </div>
    );
};

export default AccountingView;
