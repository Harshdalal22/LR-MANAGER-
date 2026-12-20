import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { OtherBill, OtherBillItem } from '../types';

export interface ComputedItem extends OtherBillItem {
    taxableAmount: number;
    cgstRate: number;
    cgstAmt: number;
    sgstRate: number;
    sgstAmt: number;
    igstRate: number;
    igstAmt: number;
    totalTax: number;
    lineTotal: number;
}

export interface HsnSummaryRow {
    hsnSac: string;
    taxableValue: number;
    cgstRate: number;
    cgstAmt: number;
    sgstRate: number;
    sgstAmt: number;
    igstRate: number;
    igstAmt: number;
    totalTax: number;
}

export interface BillTotals {
    items: ComputedItem[];
    hsnSummary: HsnSummaryRow[];
    totalQty: number;
    subTotal: number;
    totalCgst: number;
    totalSgst: number;
    totalIgst: number;
    totalTax: number;
    preRoundTotal: number;
    roundOff: number;
    grandTotal: number;
    balanceDue: number;
}

export const round2 = (n: number): number => Math.round((Number(n) + Number.EPSILON) * 100) / 100;

export const computeOtherBillTotals = (bill: OtherBill): BillTotals => {
    const taxMode = bill.taxMode || 'CGST_SGST';
    let totalQty = 0;
    let subTotal = 0;
    let totalCgst = 0;
    let totalSgst = 0;
    let totalIgst = 0;

    const hsnMap = new Map<string, HsnSummaryRow>();

    const computedItems: ComputedItem[] = (bill.items || []).map((item) => {
        const qty = Number(item.qty) || 0;
        const rate = Number(item.rate) || 0;
        const gstRate = taxMode === 'NONE' ? 0 : (Number(item.gstRate) || 0);
        const taxableAmount = round2(qty * rate);

        let cgstRate = 0;
        let cgstAmt = 0;
        let sgstRate = 0;
        let sgstAmt = 0;
        let igstRate = 0;
        let igstAmt = 0;

        if (taxMode === 'CGST_SGST' && gstRate > 0) {
            cgstRate = round2(gstRate / 2);
            sgstRate = round2(gstRate / 2);
            // Per-line 2-decimal rounding matches Tally / MGEPL GST invoices exactly
            cgstAmt = round2(taxableAmount * (cgstRate / 100));
            sgstAmt = round2(taxableAmount * (sgstRate / 100));
        } else if (taxMode === 'IGST' && gstRate > 0) {
            igstRate = gstRate;
            igstAmt = round2(taxableAmount * (igstRate / 100));
        }

        const totalTax = round2(cgstAmt + sgstAmt + igstAmt);
        const lineTotal = round2(taxableAmount + totalTax);

        if ((item.unit || '').toLowerCase() !== 'lot') {
            totalQty += qty;
        }
        subTotal = round2(subTotal + taxableAmount);
        totalCgst = round2(totalCgst + cgstAmt);
        totalSgst = round2(totalSgst + sgstAmt);
        totalIgst = round2(totalIgst + igstAmt);

        const hsnKey = `${(item.hsnSac || '—').trim()}__${gstRate}`;
        const existing = hsnMap.get(hsnKey);
        if (existing) {
            existing.taxableValue = round2(existing.taxableValue + taxableAmount);
            existing.cgstAmt = round2(existing.cgstAmt + cgstAmt);
            existing.sgstAmt = round2(existing.sgstAmt + sgstAmt);
            existing.igstAmt = round2(existing.igstAmt + igstAmt);
            existing.totalTax = round2(existing.totalTax + totalTax);
        } else {
            hsnMap.set(hsnKey, {
                hsnSac: (item.hsnSac || '—').trim(),
                taxableValue: taxableAmount,
                cgstRate,
                cgstAmt,
                sgstRate,
                sgstAmt,
                igstRate,
                igstAmt,
                totalTax,
            });
        }

        return {
            ...item,
            qty,
            rate,
            gstRate,
            taxableAmount,
            cgstRate,
            cgstAmt,
            sgstRate,
            sgstAmt,
            igstRate,
            igstAmt,
            totalTax,
            lineTotal,
        };
    });

    const totalTax = round2(totalCgst + totalSgst + totalIgst);
    const preRoundTotal = round2(subTotal + totalTax);
    const roundOff = bill.autoRoundOff
        ? round2(Math.round(preRoundTotal) - preRoundTotal)
        : round2(Number(bill.manualRoundOff) || 0);
    const grandTotal = round2(preRoundTotal + roundOff);
    const paidAmount = bill.status === 'Paid' ? grandTotal : round2(Number(bill.paidAmount) || 0);
    const balanceDue = round2(Math.max(0, grandTotal - paidAmount));

    return {
        items: computedItems,
        hsnSummary: Array.from(hsnMap.values()),
        totalQty: round2(totalQty),
        subTotal,
        totalCgst,
        totalSgst,
        totalIgst,
        totalTax,
        preRoundTotal,
        roundOff,
        grandTotal,
        balanceDue,
    };
};

export const formatINR = (value: number): string => {
    const num = Number(value) || 0;
    return num.toLocaleString('en-IN', {
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
    });
};

export const formatQty = (value: number): string => {
    const num = Number(value) || 0;
    return num.toLocaleString('en-IN', {
        minimumFractionDigits: Number.isInteger(num) ? 2 : 2,
        maximumFractionDigits: 3,
    });
};

export const formatBillDate = (dateStr?: string): string => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return `${dd}/${mm}/${yy}`;
};

export const formatBillDateLong = (dateStr?: string): string => {
    if (!dateStr) return '';
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const dd = String(d.getDate()).padStart(2, '0');
    return `${dd}-${months[d.getMonth()]}-${String(d.getFullYear()).slice(-2)}`;
};

const ONES = [
    '', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine',
    'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen',
    'Seventeen', 'Eighteen', 'Nineteen',
];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];

const intToIndianWords = (n: number): string => {
    const num = Math.floor(Math.abs(n));
    if (num === 0) return '';
    if (num < 20) return ONES[num];
    if (num < 100) return `${TENS[Math.floor(num / 10)]}${num % 10 ? ' ' + ONES[num % 10] : ''}`;
    if (num < 1000) return `${ONES[Math.floor(num / 100)]} Hundred${num % 100 ? ' ' + intToIndianWords(num % 100) : ''}`;
    if (num < 100000) return `${intToIndianWords(Math.floor(num / 1000))} Thousand${num % 1000 ? ' ' + intToIndianWords(num % 1000) : ''}`;
    if (num < 10000000) return `${intToIndianWords(Math.floor(num / 100000))} Lakh${num % 100000 ? ' ' + intToIndianWords(num % 100000) : ''}`;
    return `${intToIndianWords(Math.floor(num / 10000000))} Crore${num % 10000000 ? ' ' + intToIndianWords(num % 10000000) : ''}`;
};

export const amountToINRWords = (amount: number, includePaise = false): string => {
    const rounded = round2(Math.abs(Number(amount) || 0));
    const rupees = Math.floor(rounded);
    const paise = Math.round((rounded - rupees) * 100);
    const rupeeText = rupees === 0 ? 'Zero' : intToIndianWords(rupees);
    if (includePaise && paise > 0) {
        return `Indian Rupee ${rupeeText} and ${intToIndianWords(paise)} Paise Only`;
    }
    return `Indian Rupee ${rupeeText} Only`;
};

export const getCompanyInitials = (name: string): string => {
    const cleaned = (name || 'BI')
        .replace(/[^a-zA-Z0-9\s]/g, ' ')
        .trim()
        .split(/\s+/)
        .filter(w => !['private', 'pvt', 'limited', 'ltd', 'llp', 'm/s', 'and'].includes(w.toLowerCase()));
    if (cleaned.length === 0) return 'BI';
    if (cleaned.length === 1) return cleaned[0].slice(0, 2).toUpperCase();
    return `${cleaned[0][0]}${cleaned[1][0]}`.toUpperCase();
};

const safeFilename = (s: string) =>
    (s || 'BILL').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '');

const detectImageFormat = (dataUrl: string): 'PNG' | 'JPEG' | 'WEBP' => {
    if (dataUrl.startsWith('data:image/png')) return 'PNG';
    if (dataUrl.startsWith('data:image/webp')) return 'WEBP';
    return 'JPEG';
};

/**
 * Generates a crisp, vector-quality A4 Tax Invoice PDF matching the clean
 * Aerotek Systems single-page layout with MGEPL-style HSN/SAC summary support.
 */
export const downloadOtherBillPdf = (bill: OtherBill, totalsInput?: BillTotals): string => {
    const totals = totalsInput || computeOtherBillTotals(bill);
    const doc = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });

    const pageW = doc.internal.pageSize.getWidth(); // 210
    const pageH = doc.internal.pageSize.getHeight(); // 297
    const margin = 10;
    const contentW = pageW - margin * 2; // 190
    const borderColor: [number, number, number] = [148, 163, 184]; // slate-400
    const headerFill: [number, number, number] = [241, 245, 249]; // slate-100
    const darkNavy: [number, number, number] = [15, 23, 42]; // slate-900
    const mutedText: [number, number, number] = [71, 85, 105]; // slate-600
    const accentCyan: [number, number, number] = [14, 165, 233]; // sky-500

    let y = margin;

    // Outer frame helper will be drawn around main invoice body later
    const frameStartY = y;

    // --- 1. TOP HEADER (Logo + Seller Details | TAX INVOICE) ---
    const logoSize = 26;
    const logoX = margin + 4;
    const logoY = y + 4;

    if (bill.logoDataUrl) {
        try {
            const fmt = detectImageFormat(bill.logoDataUrl);
            doc.addImage(bill.logoDataUrl, fmt, logoX, logoY, logoSize, logoSize, undefined, 'FAST');
        } catch {
            // Fallback to initials badge if image fails
            drawInitialsBadge(doc, logoX, logoY, logoSize, bill.logoInitials || getCompanyInitials(bill.seller.name), bill.seller.name, darkNavy, accentCyan);
        }
    } else {
        drawInitialsBadge(doc, logoX, logoY, logoSize, bill.logoInitials || getCompanyInitials(bill.seller.name), bill.seller.name, darkNavy, accentCyan);
    }

    const sellerX = logoX + logoSize + 5;
    const sellerMaxW = 102;
    let sy = logoY + 4;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13.5);
    doc.setTextColor(...darkNavy);
    const sellerNameLines = doc.splitTextToSize(bill.seller.name || 'COMPANY NAME', sellerMaxW);
    doc.text(sellerNameLines, sellerX, sy);
    sy += sellerNameLines.length * 5;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(...mutedText);

    const sellerMetaLines: string[] = [];
    if (bill.seller.address) sellerMetaLines.push(...doc.splitTextToSize(bill.seller.address, sellerMaxW));
    if (bill.seller.cityStatePin) sellerMetaLines.push(...doc.splitTextToSize(bill.seller.cityStatePin, sellerMaxW));
    if (bill.seller.stateName) {
        sellerMetaLines.push(`State: ${bill.seller.stateName}${bill.seller.stateCode ? ` (Code: ${bill.seller.stateCode})` : ''}`);
    }
    if (bill.seller.gstin) sellerMetaLines.push(`GSTIN : ${bill.seller.gstin}`);
    if (bill.seller.pan) sellerMetaLines.push(`PAN : ${bill.seller.pan}`);
    if (bill.seller.phone) sellerMetaLines.push(`Phone : ${bill.seller.phone}`);
    if (bill.seller.email) sellerMetaLines.push(bill.seller.email);

    doc.text(sellerMetaLines, sellerX, sy);
    sy += sellerMetaLines.length * 3.55;

    // Right side Title
    const heading = bill.taxMode === 'NONE' ? 'INVOICE' : 'TAX INVOICE';
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(18.5);
    doc.setTextColor(...darkNavy);
    doc.text(heading, margin + contentW - 4, y + 26, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...mutedText);
    doc.text('(ORIGINAL FOR RECIPIENT)', margin + contentW - 4, y + 30.5, { align: 'right' });

    y = Math.max(logoY + logoSize + 4, sy + 2.5);

    // --- 2. METADATA SPLIT BOX ---
    doc.setDrawColor(...borderColor);
    doc.setLineWidth(0.28);
    doc.line(margin, y, margin + contentW, y);

    const midX = margin + contentW / 2;
    const leftMeta: Array<[string, string]> = [
        ['Invoice#', bill.invoiceNo || '-'],
        ['Invoice Date', formatBillDate(bill.invoiceDate) || '-'],
    ];
    if (bill.terms) leftMeta.push(['Terms', bill.terms]);
    if (bill.dueDate) leftMeta.push(['Due Date', formatBillDate(bill.dueDate)]);
    if (bill.poNo) leftMeta.push(['P.O.#', bill.poNo]);
    if (bill.referenceNo) leftMeta.push(['Ref. No.', bill.referenceNo]);
    if (bill.ewayBillNo) leftMeta.push(['e-Way Bill No.', bill.ewayBillNo]);

    const rightMeta: Array<[string, string]> = [];
    if (bill.placeOfSupply) rightMeta.push(['Place Of Supply', bill.placeOfSupply]);
    if (bill.lrNo) rightMeta.push(['LR / BL No.', bill.lrNo]);
    if (bill.vehicleNo) rightMeta.push(['Vehicle No.', bill.vehicleNo]);
    if (bill.dispatchedThrough) rightMeta.push(['Dispatch Mode', bill.dispatchedThrough]);
    if (bill.destination) rightMeta.push(['Destination', bill.destination]);
    if (bill.transporterName) rightMeta.push(['Transporter', bill.transporterName]);
    if (bill.transporterId) rightMeta.push(['Transporter ID', bill.transporterId]);
    if (bill.ackNo) rightMeta.push(['Ack No.', `${bill.ackNo}${bill.ackDate ? ` (${formatBillDateLong(bill.ackDate)})` : ''}`]);

    const renderMetaCol = (pairs: Array<[string, string]>, startX: number, startY: number, colW: number) => {
        let cy = startY + 4.3;
        const labelW = 28;
        const valueX = startX + labelW;
        const valueW = colW - labelW - 5;
        doc.setFontSize(8);

        for (const [label, val] of pairs) {
            doc.setFont('helvetica', 'normal');
            doc.setTextColor(...mutedText);
            doc.text(label, startX + 2.5, cy);

            doc.setFont('helvetica', 'bold');
            doc.setTextColor(...darkNavy);
            doc.text(':', valueX - 2.2, cy);
            const lines = doc.splitTextToSize(String(val), valueW);
            doc.text(lines, valueX, cy);
            cy += Math.max(1, lines.length) * 3.8 + 0.5;
        }
        return cy + 1;
    };

    const metaEndL = renderMetaCol(leftMeta, margin, y, contentW / 2);
    const metaEndR = renderMetaCol(rightMeta, midX, y, contentW / 2);
    let metaEndY = Math.max(metaEndL, metaEndR, y + 14);

    if (bill.irn) {
        doc.setDrawColor(203, 213, 225);
        doc.line(margin, metaEndY, margin + contentW, metaEndY);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7);
        doc.setTextColor(...mutedText);
        doc.text('IRN:', margin + 2.5, metaEndY + 3.8);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(...darkNavy);
        doc.text(bill.irn, margin + 10, metaEndY + 3.8);
        metaEndY += 5.5;
    }

    doc.setDrawColor(...borderColor);
    doc.line(midX, y, midX, bill.irn ? metaEndY - 5.5 : metaEndY);
    doc.line(margin, metaEndY, margin + contentW, metaEndY);
    y = metaEndY;

    // --- 3. BILL TO / SHIP TO ---
    const barH = 5.8;
    doc.setFillColor(...headerFill);
    doc.rect(margin, y, contentW, barH, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(...darkNavy);
    doc.text('Bill To', margin + 2.5, y + 4);
    doc.text('Ship To', midX + 2.5, y + 4);
    doc.line(margin, y + barH, margin + contentW, y + barH);

    const shipParty = bill.shipSameAsBillTo ? bill.billTo : bill.shipTo;

    const renderPartyBox = (party: typeof bill.billTo, startX: number, startY: number, colW: number) => {
        let py = startY + 4.4;
        const maxW = colW - 5;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.8);
        doc.setTextColor(...darkNavy);
        const nameLines = doc.splitTextToSize(party.name || '-', maxW);
        doc.text(nameLines, startX + 2.5, py);
        py += nameLines.length * 4;

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.9);
        doc.setTextColor(30, 41, 59);
        const lines: string[] = [];
        if (party.address) lines.push(...doc.splitTextToSize(party.address, maxW));
        if (party.cityStatePin) lines.push(...doc.splitTextToSize(party.cityStatePin, maxW));
        if (party.stateName) {
            lines.push(`State: ${party.stateName}${party.stateCode ? `, Code: ${party.stateCode}` : ''}`);
        }
        if (party.gstin) lines.push(`GSTIN: ${party.gstin}`);
        if (party.phone) lines.push(`Phone: ${party.phone}`);
        if (party.email) lines.push(`Email: ${party.email}`);
        if (lines.length > 0) {
            doc.text(lines, startX + 2.5, py);
            py += lines.length * 3.5;
        }
        return py + 1.5;
    };

    const billToEndY = renderPartyBox(bill.billTo, margin, y + barH, contentW / 2);
    const shipToEndY = renderPartyBox(shipParty, midX, y + barH, contentW / 2);
    const partyEndY = Math.max(billToEndY, shipToEndY, y + barH + 18);

    doc.setDrawColor(...borderColor);
    doc.line(midX, y, midX, partyEndY);
    doc.line(margin, partyEndY, margin + contentW, partyEndY);
    y = partyEndY;

    // --- 4. LINE ITEMS TABLE ---
    const isIntra = bill.taxMode === 'CGST_SGST';
    const isInter = bill.taxMode === 'IGST';

    const headRows: any[] = isIntra
        ? [
            [
                { content: '#', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                { content: 'Item & Description', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
                { content: 'HSN/SAC', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                { content: 'Qty', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
                { content: 'Rate', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
                { content: 'CGST', colSpan: 2, styles: { halign: 'center' } },
                { content: 'SGST', colSpan: 2, styles: { halign: 'center' } },
                { content: 'Amount', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
            ],
            [
                { content: '%', styles: { halign: 'center' } },
                { content: 'Amt', styles: { halign: 'right' } },
                { content: '%', styles: { halign: 'center' } },
                { content: 'Amt', styles: { halign: 'right' } },
            ],
        ]
        : isInter
        ? [
            [
                { content: '#', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                { content: 'Item & Description', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
                { content: 'HSN/SAC', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
                { content: 'Qty', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
                { content: 'Rate', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
                { content: 'IGST', colSpan: 2, styles: { halign: 'center' } },
                { content: 'Amount', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
            ],
            [
                { content: '%', styles: { halign: 'center' } },
                { content: 'Amt', styles: { halign: 'right' } },
            ],
        ]
        : [[
            { content: '#', styles: { halign: 'center' } },
            { content: 'Item & Description', styles: { halign: 'left' } },
            { content: 'HSN/SAC', styles: { halign: 'center' } },
            { content: 'Qty', styles: { halign: 'right' } },
            { content: 'Rate', styles: { halign: 'right' } },
            { content: 'Amount', styles: { halign: 'right' } },
        ]];

    const bodyRows = totals.items.map((item, idx) => {
        const desc = item.description ? `${item.name}\n${item.description}` : item.name;
        const qtyStr = item.unit ? `${formatQty(item.qty)}\n${item.unit}` : formatQty(item.qty);
        if (isIntra) {
            return [
                String(idx + 1),
                desc,
                item.hsnSac || '-',
                qtyStr,
                formatINR(item.rate),
                `${item.cgstRate}%`,
                formatINR(item.cgstAmt),
                `${item.sgstRate}%`,
                formatINR(item.sgstAmt),
                formatINR(item.taxableAmount),
            ];
        }
        if (isInter) {
            return [
                String(idx + 1),
                desc,
                item.hsnSac || '-',
                qtyStr,
                formatINR(item.rate),
                `${item.igstRate}%`,
                formatINR(item.igstAmt),
                formatINR(item.taxableAmount),
            ];
        }
        return [
            String(idx + 1),
            desc,
            item.hsnSac || '-',
            qtyStr,
            formatINR(item.rate),
            formatINR(item.taxableAmount),
        ];
    });

    const columnStyles: Record<number, any> = isIntra
        ? {
            0: { cellWidth: 8, halign: 'center' },
            1: { cellWidth: 55, halign: 'left' },
            2: { cellWidth: 19, halign: 'center' },
            3: { cellWidth: 16, halign: 'right' },
            4: { cellWidth: 18, halign: 'right' },
            5: { cellWidth: 11, halign: 'center' },
            6: { cellWidth: 16, halign: 'right' },
            7: { cellWidth: 11, halign: 'center' },
            8: { cellWidth: 16, halign: 'right' },
            9: { cellWidth: 20, halign: 'right' },
        }
        : isInter
        ? {
            0: { cellWidth: 9, halign: 'center' },
            1: { cellWidth: 72, halign: 'left' },
            2: { cellWidth: 21, halign: 'center' },
            3: { cellWidth: 18, halign: 'right' },
            4: { cellWidth: 20, halign: 'right' },
            5: { cellWidth: 11, halign: 'center' },
            6: { cellWidth: 18, halign: 'right' },
            7: { cellWidth: 21, halign: 'right' },
        }
        : {
            0: { cellWidth: 10, halign: 'center' },
            1: { cellWidth: 86, halign: 'left' },
            2: { cellWidth: 24, halign: 'center' },
            3: { cellWidth: 22, halign: 'right' },
            4: { cellWidth: 24, halign: 'right' },
            5: { cellWidth: 24, halign: 'right' },
        };

    autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        tableWidth: contentW,
        head: headRows,
        body: bodyRows,
        theme: 'grid',
        styles: {
            font: 'helvetica',
            fontSize: 7.7,
            cellPadding: { top: 2.1, right: 1.6, bottom: 2.1, left: 1.6 },
            textColor: [15, 23, 42],
            lineColor: borderColor,
            lineWidth: 0.22,
            valign: 'top',
            overflow: 'linebreak',
        },
        headStyles: {
            fillColor: headerFill,
            textColor: darkNavy,
            fontStyle: 'bold',
            fontSize: 7.5,
            lineColor: borderColor,
            lineWidth: 0.25,
            cellPadding: { top: 1.8, right: 1.5, bottom: 1.8, left: 1.5 },
        },
        columnStyles,
    });

    y = (doc as any).lastAutoTable.finalY;

    // If very close to bottom of page before totals section, move totals to next page
    if (y > pageH - 96) {
        doc.addPage();
        y = margin;
    }

    // --- 5. SUMMARY & BOTTOM BLOCK (Aerotek 2-column split) ---
    const leftW = 108;
    const rightX = margin + leftW;
    const rightW = contentW - leftW;

    let ly = y + 4.8;
    const leftMaxW = leftW - 6;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...mutedText);
    doc.text('Total In Words', margin + 2.5, ly);
    ly += 4;
    doc.setFont('helvetica', 'bolditalic');
    doc.setFontSize(8.2);
    doc.setTextColor(...darkNavy);
    const wordsLines = doc.splitTextToSize(amountToINRWords(totals.grandTotal, false), leftMaxW);
    doc.text(wordsLines, margin + 2.5, ly);
    ly += wordsLines.length * 4 + 2.5;

    if (bill.notes) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(...mutedText);
        doc.text('Notes', margin + 2.5, ly);
        ly += 3.6;
        doc.setTextColor(30, 41, 59);
        const noteLines = doc.splitTextToSize(bill.notes, leftMaxW);
        doc.text(noteLines, margin + 2.5, ly);
        ly += noteLines.length * 3.4 + 2.5;
    }

    const bd = bill.bankDetails;
    if (bd && (bd.bankName || bd.accountNumber || bd.ifscCode || bd.branch)) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(...darkNavy);
        doc.text('Bank Details', margin + 2.5, ly);
        ly += 3.6;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.6);
        doc.setTextColor(30, 41, 59);
        if (bd.bankName) {
            doc.text(`Bank Name: ${bd.bankName}`, margin + 2.5, ly);
            ly += 3.4;
        }
        if (bd.accountNumber) {
            doc.text(`Account Number: ${bd.accountNumber}`, margin + 2.5, ly);
            ly += 3.4;
        }
        if (bd.ifscCode) {
            doc.text(`IFSC: ${bd.ifscCode}`, margin + 2.5, ly);
            ly += 3.4;
        }
        if (bd.branch) {
            const brLines = doc.splitTextToSize(`Branch: ${bd.branch}`, leftMaxW);
            doc.text(brLines, margin + 2.5, ly);
            ly += brLines.length * 3.4;
        }
        ly += 2.5;
    }

    if (bill.termsAndConditions) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(...darkNavy);
        doc.text('Terms & Conditions', margin + 2.5, ly);
        ly += 3.6;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(51, 65, 85);
        const tcLines = doc.splitTextToSize(bill.termsAndConditions, leftMaxW);
        doc.text(tcLines, margin + 2.5, ly);
        ly += tcLines.length * 3.25 + 2;
    }

    // Right column: Totals
    let ry = y + 5;
    const drawTotalRow = (label: string, val: string, bold = false, highlight = false) => {
        if (highlight) {
            doc.setFillColor(...headerFill);
            doc.rect(rightX + 0.3, ry - 3.6, rightW - 0.6, 5.2, 'F');
        }
        doc.setFont('helvetica', bold ? 'bold' : 'normal');
        doc.setFontSize(bold ? 8.8 : 8.1);
        doc.setTextColor(...darkNavy);
        doc.text(label, rightX + 3, ry);
        doc.text(val, margin + contentW - 3, ry, { align: 'right' });
        ry += bold ? 5.2 : 4.5;
    };

    drawTotalRow('Sub Total', formatINR(totals.subTotal));
    if (isIntra) {
        const uniqRates = Array.from(new Set(totals.items.map(i => i.cgstRate))).filter(r => r > 0);
        const rateLabel = uniqRates.length === 1 ? ` (${uniqRates[0]}%)` : '';
        drawTotalRow(`CGST${rateLabel}`, formatINR(totals.totalCgst));
        drawTotalRow(`SGST${rateLabel}`, formatINR(totals.totalSgst));
    } else if (isInter) {
        const uniqRates = Array.from(new Set(totals.items.map(i => i.igstRate))).filter(r => r > 0);
        const rateLabel = uniqRates.length === 1 ? ` (${uniqRates[0]}%)` : '';
        drawTotalRow(`IGST${rateLabel}`, formatINR(totals.totalIgst));
    }
    if (Math.abs(totals.roundOff) > 0.0001) {
        const roStr = totals.roundOff < 0 ? `(-)${formatINR(Math.abs(totals.roundOff))}` : formatINR(totals.roundOff);
        drawTotalRow('Round Off', roStr);
    }
    drawTotalRow('Total', `INR ${formatINR(totals.grandTotal)}`, true, true);
    drawTotalRow('Balance Due', `INR ${formatINR(totals.balanceDue)}`, true, false);

    // Signature block divider
    doc.setDrawColor(...borderColor);
    doc.line(rightX, ry + 0.5, margin + contentW, ry + 0.5);
    const sigTopY = ry + 1;
    const sigMinBottom = sigTopY + 30;
    const summaryEndY = Math.max(ly + 2, sigMinBottom);

    // Vertical split line
    doc.line(rightX, y, rightX, summaryEndY);
    // Horizontal bottom line of summary block
    doc.line(margin, summaryEndY, margin + contentW, summaryEndY);

    // Authorized Signatory content
    const sigCenterX = rightX + rightW / 2;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.6);
    doc.setTextColor(...mutedText);
    doc.text(bill.signatoryName || 'Authorised Signatory', sigCenterX, sigTopY + 4, { align: 'center' });

    if (bill.signatureDataUrl) {
        try {
            const fmt = detectImageFormat(bill.signatureDataUrl);
            const sigW = 36;
            const sigH = 18;
            doc.addImage(
                bill.signatureDataUrl,
                fmt,
                sigCenterX - sigW / 2,
                sigTopY + 5.5,
                sigW,
                sigH,
                undefined,
                'FAST'
            );
        } catch {
            // Skip image on error
        }
    }

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.8);
    doc.setTextColor(...darkNavy);
    doc.text(`For ${bill.seller.name || ''}`, sigCenterX, summaryEndY - 3, { align: 'center' });

    // Outer frame border around main invoice box on page 1 (if still on page 1)
    if (doc.getNumberOfPages() === 1) {
        doc.setDrawColor(...borderColor);
        doc.setLineWidth(0.32);
        doc.rect(margin, frameStartY, contentW, summaryEndY - frameStartY);
    }

    y = summaryEndY + 4;

    // --- 6. OPTIONAL HSN/SAC SUMMARY TABLE (MGEPL-style) ---
    if (bill.showHsnSummary && totals.hsnSummary.length > 0 && bill.taxMode !== 'NONE') {
        if (y > pageH - 42) {
            doc.addPage();
            y = margin;
        }
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.6);
        doc.setTextColor(...darkNavy);
        doc.text('HSN / SAC Tax Summary', margin, y + 2);

        const hsnHead = isIntra
            ? [
                [
                    { content: 'HSN/SAC', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
                    { content: 'Taxable Value', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
                    { content: 'CGST', colSpan: 2, styles: { halign: 'center' } },
                    { content: 'SGST/UTGST', colSpan: 2, styles: { halign: 'center' } },
                    { content: 'Total Tax Amount', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
                ],
                [
                    { content: 'Rate', styles: { halign: 'right' } },
                    { content: 'Amount', styles: { halign: 'right' } },
                    { content: 'Rate', styles: { halign: 'right' } },
                    { content: 'Amount', styles: { halign: 'right' } },
                ],
            ]
            : [
                [
                    { content: 'HSN/SAC', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
                    { content: 'Taxable Value', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
                    { content: 'IGST', colSpan: 2, styles: { halign: 'center' } },
                    { content: 'Total Tax Amount', rowSpan: 2, styles: { halign: 'right', valign: 'middle' } },
                ],
                [
                    { content: 'Rate', styles: { halign: 'right' } },
                    { content: 'Amount', styles: { halign: 'right' } },
                ],
            ];

        const hsnBody = totals.hsnSummary.map(row =>
            isIntra
                ? [
                    row.hsnSac,
                    formatINR(row.taxableValue),
                    `${row.cgstRate.toFixed(2)}%`,
                    formatINR(row.cgstAmt),
                    `${row.sgstRate.toFixed(2)}%`,
                    formatINR(row.sgstAmt),
                    formatINR(row.totalTax),
                ]
                : [
                    row.hsnSac,
                    formatINR(row.taxableValue),
                    `${row.igstRate.toFixed(2)}%`,
                    formatINR(row.igstAmt),
                    formatINR(row.totalTax),
                ]
        );

        const hsnFoot = isIntra
            ? [[
                'Total',
                formatINR(totals.subTotal),
                '',
                formatINR(totals.totalCgst),
                '',
                formatINR(totals.totalSgst),
                formatINR(totals.totalTax),
            ]]
            : [[
                'Total',
                formatINR(totals.subTotal),
                '',
                formatINR(totals.totalIgst),
                formatINR(totals.totalTax),
            ]];

        autoTable(doc, {
            startY: y + 3.5,
            margin: { left: margin, right: margin },
            tableWidth: contentW,
            head: hsnHead as any,
            body: hsnBody,
            foot: hsnFoot,
            theme: 'grid',
            styles: {
                font: 'helvetica',
                fontSize: 7.3,
                cellPadding: 1.6,
                textColor: darkNavy,
                lineColor: borderColor,
                lineWidth: 0.2,
                halign: 'right',
            },
            headStyles: {
                fillColor: headerFill,
                textColor: darkNavy,
                fontStyle: 'bold',
                lineColor: borderColor,
                lineWidth: 0.22,
            },
            footStyles: {
                fillColor: [248, 250, 252],
                textColor: darkNavy,
                fontStyle: 'bold',
                lineColor: borderColor,
                lineWidth: 0.22,
            },
            columnStyles: {
                0: { halign: 'left' },
            },
        });

        y = (doc as any).lastAutoTable.finalY + 3.5;
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.2);
        doc.setTextColor(...mutedText);
        const taxWords = doc.splitTextToSize(`Tax Amount (in words): ${amountToINRWords(totals.totalTax, true)}`, contentW);
        doc.text(taxWords, margin, y);
        y += taxWords.length * 3.3 + 2;
    }

    // --- 7. DECLARATION & FOOTER ON ALL PAGES ---
    const totalPages = doc.getNumberOfPages();
    for (let p = 1; p <= totalPages; p++) {
        doc.setPage(p);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.setTextColor(100, 116, 139);
        doc.text('This is a Computer Generated Invoice', pageW / 2, pageH - 6, { align: 'center' });
        doc.text(`Page ${p} of ${totalPages}`, margin + contentW, pageH - 6, { align: 'right' });
    }

    const filename = `TaxInvoice_${safeFilename(bill.invoiceNo)}_${safeFilename(bill.billTo.name)}.pdf`;
    doc.save(filename);
    return filename;
};

function drawInitialsBadge(
    doc: jsPDF,
    x: number,
    y: number,
    size: number,
    initials: string,
    fullName: string,
    bg: [number, number, number],
    accent: [number, number, number]
) {
    doc.setFillColor(...bg);
    doc.roundedRect(x, y, size, size, 1.5, 1.5, 'F');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(17);
    doc.setTextColor(...accent);
    doc.text((initials || 'VE').slice(0, 3).toUpperCase(), x + size / 2, y + size * 0.56, { align: 'center' });

    doc.setFontSize(4.4);
    doc.setTextColor(248, 250, 252);
    const shortName = (fullName || '').toUpperCase().slice(0, 22);
    doc.text(shortName, x + size / 2, y + size - 3.5, { align: 'center' });
}
