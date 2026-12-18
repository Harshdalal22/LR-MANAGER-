import { CompanyDetails, PaymentReceipt, Voucher } from '../types';

export interface AccountingColumn {
    header: string;
    align?: 'left' | 'right' | 'center';
}

export interface AccountingSummaryItem {
    label: string;
    value: string;
}

export interface AccountingReportConfig {
    title: string;
    subtitle?: string;
    filenameBase: string;
    sheetName?: string;
    companyDetails?: CompanyDetails;
    summaryCards?: AccountingSummaryItem[];
    columns: AccountingColumn[];
    rows: Array<Array<string | number>>;
    totalsRow?: Array<string | number>;
    orientation?: 'portrait' | 'landscape';
}

export interface MultiSheetExcelConfig {
    companyDetails?: CompanyDetails;
    filenameBase: string;
    sheets: Array<{
        sheetName: string;
        title: string;
        subtitle?: string;
        columns: string[];
        rows: Array<Array<string | number>>;
        totalsRow?: Array<string | number>;
    }>;
}

const sanitizePdfText = (val: string | number | undefined | null): string => {
    if (val === null || val === undefined) return '';
    return String(val)
        .replace(/₹/g, 'Rs. ')
        .replace(/➔|→/g, '->')
        .replace(/•/g, '-')
        .replace(/[^\x20-\x7E\n]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
};

const escapeHtml = (val: string | number | undefined | null): string => {
    if (val === null || val === undefined) return '';
    return String(val)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};

const autoSizeWorksheet = (XLSX: typeof import('xlsx'), ws: any) => {
    const range = XLSX.utils.decode_range(ws['!ref'] || 'A1');
    const colWidths: Array<{ wch: number }> = [];
    for (let C = range.s.c; C <= range.e.c; ++C) {
        let maxWidth = 10;
        for (let R = range.s.r; R <= range.e.r; ++R) {
            const addr = XLSX.utils.encode_cell({ r: R, c: C });
            const cell = ws[addr];
            if (cell && cell.v !== undefined && cell.v !== null) {
                const len = cell.v.toString().length;
                maxWidth = Math.max(maxWidth, len);
            }
        }
        colWidths.push({ wch: Math.min(maxWidth + 3, 45) });
    }
    ws['!cols'] = colWidths;
};

/**
 * Exports a single Accounting table/report to a cleanly formatted .xlsx Excel workbook.
 */
export const exportAccountingExcel = async (config: AccountingReportConfig): Promise<void> => {
    const XLSX = await import('xlsx');
    const aoa: Array<Array<string | number>> = [];

    const compName = (config.companyDetails?.name || 'BiltyBook Logistics').trim();
    aoa.push([compName]);
    const metaParts: string[] = [];
    if (config.companyDetails?.gstn) metaParts.push(`GSTIN: ${config.companyDetails.gstn}`);
    if (config.companyDetails?.address) metaParts.push(config.companyDetails.address);
    if (metaParts.length > 0) aoa.push([metaParts.join(' | ')]);

    aoa.push([config.title]);
    if (config.subtitle) aoa.push([config.subtitle]);
    aoa.push([]);

    if (config.summaryCards && config.summaryCards.length > 0) {
        aoa.push(['SUMMARY METRICS']);
        config.summaryCards.forEach(card => aoa.push([card.label, card.value]));
        aoa.push([]);
    }

    aoa.push(config.columns.map(c => c.header));
    config.rows.forEach(row => aoa.push(row));
    if (config.totalsRow) {
        aoa.push(config.totalsRow);
    }

    const ws = XLSX.utils.aoa_to_sheet(aoa);
    autoSizeWorksheet(XLSX, ws);

    const wb = XLSX.utils.book_new();
    const safeSheet = (config.sheetName || config.title).replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Report';
    XLSX.utils.book_append_sheet(wb, ws, safeSheet);
    XLSX.writeFile(wb, `${config.filenameBase}.xlsx`);
};

/**
 * Exports all Accounting sections into one multi-sheet .xlsx workbook.
 */
export const exportAccountingMultiSheetExcel = async (config: MultiSheetExcelConfig): Promise<void> => {
    const XLSX = await import('xlsx');
    const wb = XLSX.utils.book_new();
    const compName = (config.companyDetails?.name || 'BiltyBook Logistics').trim();

    config.sheets.forEach(sheet => {
        const aoa: Array<Array<string | number>> = [];
        aoa.push([compName]);
        if (config.companyDetails?.gstn) aoa.push([`GSTIN: ${config.companyDetails.gstn}`]);
        aoa.push([sheet.title]);
        if (sheet.subtitle) aoa.push([sheet.subtitle]);
        aoa.push([]);
        aoa.push(sheet.columns);
        sheet.rows.forEach(r => aoa.push(r));
        if (sheet.totalsRow) aoa.push(sheet.totalsRow);

        const ws = XLSX.utils.aoa_to_sheet(aoa);
        autoSizeWorksheet(XLSX, ws);
        const safeName = sheet.sheetName.replace(/[\\/?*[\]:]/g, '').slice(0, 31) || 'Sheet';
        XLSX.utils.book_append_sheet(wb, ws, safeName);
    });

    XLSX.writeFile(wb, `${config.filenameBase}.xlsx`);
};

/**
 * Generates and downloads a crisp A4 PDF report using jsPDF + autoTable.
 */
export const exportAccountingPDF = async (config: AccountingReportConfig): Promise<void> => {
    const [{ default: jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
    ]);

    const orientation = config.orientation || (config.columns.length >= 7 ? 'landscape' : 'portrait');
    const doc = new jsPDF({ orientation, unit: 'mm', format: 'a4', compress: true });
    const pageWidth = doc.internal.pageSize.getWidth();
    const pageHeight = doc.internal.pageSize.getHeight();
    const margin = 12;

    // Header Left: Company Info
    const compName = sanitizePdfText(config.companyDetails?.name || 'BiltyBook Logistics').toUpperCase();
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(13);
    doc.setTextColor(15, 23, 42);
    doc.text(compName || 'BILTYBOOK LOGISTICS', margin, 15);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(80, 90, 105);
    let leftY = 20;
    if (config.companyDetails?.address) {
        const addrLines = doc.splitTextToSize(sanitizePdfText(config.companyDetails.address), pageWidth * 0.45);
        doc.text(addrLines, margin, leftY);
        leftY += addrLines.length * 3.6;
    }
    if (config.companyDetails?.gstn) {
        doc.text(`GSTIN: ${sanitizePdfText(config.companyDetails.gstn)}`, margin, leftY);
        leftY += 4;
    }

    // Header Right: Report Title & Subtitle
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(14);
    doc.setTextColor(30, 58, 138);
    doc.text(sanitizePdfText(config.title), pageWidth - margin, 15, { align: 'right' });

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(71, 85, 105);
    let rightY = 20;
    if (config.subtitle) {
        const subLines = doc.splitTextToSize(sanitizePdfText(config.subtitle), pageWidth * 0.48);
        doc.text(subLines, pageWidth - margin, rightY, { align: 'right' });
        rightY += subLines.length * 3.6;
    }
    doc.text(`Generated: ${new Date().toLocaleDateString('en-IN')}`, pageWidth - margin, rightY, { align: 'right' });
    rightY += 4;

    let currentY = Math.max(leftY, rightY, 26) + 2;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.4);
    doc.line(margin, currentY, pageWidth - margin, currentY);
    currentY += 4;

    // Summary Cards Strip
    if (config.summaryCards && config.summaryCards.length > 0) {
        const cards = config.summaryCards.slice(0, 4);
        const gap = 3;
        const boxW = (pageWidth - margin * 2 - gap * (cards.length - 1)) / cards.length;
        const boxH = 14;
        cards.forEach((card, idx) => {
            const x = margin + idx * (boxW + gap);
            doc.setFillColor(248, 250, 252);
            doc.setDrawColor(226, 232, 240);
            doc.roundedRect(x, currentY, boxW, boxH, 2, 2, 'FD');

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(6.8);
            doc.setTextColor(100, 116, 139);
            doc.text(sanitizePdfText(card.label).toUpperCase(), x + 3, currentY + 5);

            doc.setFont('helvetica', 'bold');
            doc.setFontSize(9.5);
            doc.setTextColor(15, 23, 42);
            doc.text(sanitizePdfText(card.value), x + 3, currentY + 11);
        });
        currentY += boxH + 5;
    }

    const columnStyles: Record<number, { halign?: 'left' | 'right' | 'center' }> = {};
    config.columns.forEach((col, i) => {
        if (col.align) columnStyles[i] = { halign: col.align };
    });

    const sanitizedBody = config.rows.map(r => r.map(c => sanitizePdfText(c)));
    const sanitizedFoot = config.totalsRow ? [config.totalsRow.map(c => sanitizePdfText(c))] : undefined;

    autoTable(doc, {
        startY: currentY,
        margin: { left: margin, right: margin, bottom: 14 },
        head: [config.columns.map(c => sanitizePdfText(c.header))],
        body: sanitizedBody,
        foot: sanitizedFoot,
        theme: 'grid',
        styles: {
            fontSize: config.columns.length >= 8 ? 7.2 : 8,
            cellPadding: 2.3,
            textColor: [30, 41, 59],
            lineColor: [226, 232, 240],
            lineWidth: 0.15,
            overflow: 'linebreak',
        },
        headStyles: {
            fillColor: [30, 41, 59],
            textColor: [255, 255, 255],
            fontStyle: 'bold',
            fontSize: config.columns.length >= 8 ? 7.4 : 8.2,
            cellPadding: 2.6,
        },
        alternateRowStyles: {
            fillColor: [248, 250, 252],
        },
        footStyles: {
            fillColor: [241, 245, 249],
            textColor: [15, 23, 42],
            fontStyle: 'bold',
            fontSize: 8.2,
        },
        columnStyles,
        didDrawPage: () => {
            const totalPages = (doc as any).internal.getNumberOfPages();
            const currentPage = (doc as any).internal.getCurrentPageInfo?.()?.pageNumber || totalPages;
            doc.setFontSize(7);
            doc.setTextColor(148, 163, 184);
            doc.text(
                `Page ${currentPage} of ${totalPages}  |  Generated by BiltyBook.online`,
                pageWidth / 2,
                pageHeight - 6,
                { align: 'center' }
            );
        },
    });

    doc.save(`${config.filenameBase}.pdf`);
};

/**
 * Opens a dedicated A4 printable layout in a new window (bypassing #print-root CSS hiding),
 * falling back to a transient #print-root portal if popups are blocked.
 */
export const printAccountingReport = (config: AccountingReportConfig): void => {
    const orientation = config.orientation || (config.columns.length >= 7 ? 'landscape' : 'portrait');
    const compName = escapeHtml(config.companyDetails?.name || 'BiltyBook Logistics');
    const compAddr = escapeHtml(config.companyDetails?.address || '');
    const compGst = config.companyDetails?.gstn ? `GSTIN: ${escapeHtml(config.companyDetails.gstn)}` : '';

    const summaryHtml =
        config.summaryCards && config.summaryCards.length > 0
            ? `<div class="summary-grid">${config.summaryCards
                  .map(
                      c => `<div class="summary-box">
                        <div class="summary-label">${escapeHtml(c.label)}</div>
                        <div class="summary-val">${escapeHtml(c.value)}</div>
                      </div>`
                  )
                  .join('')}</div>`
            : '';

    const headHtml = `<tr>${config.columns
        .map(c => `<th style="text-align:${c.align || 'left'};">${escapeHtml(c.header)}</th>`)
        .join('')}</tr>`;

    const bodyHtml =
        config.rows.length > 0
            ? config.rows
                  .map(
                      row =>
                          `<tr>${row
                              .map((cell, idx) => {
                                  const align = config.columns[idx]?.align || 'left';
                                  const cls = align === 'right' ? 'num' : '';
                                  return `<td style="text-align:${align};" class="${cls}">${escapeHtml(cell)}</td>`;
                              })
                              .join('')}</tr>`
                  )
                  .join('')
            : `<tr><td colspan="${config.columns.length}" style="text-align:center; padding:24px; color:#64748b;">No records available for this report.</td></tr>`;

    const footHtml = config.totalsRow
        ? `<tfoot><tr>${config.totalsRow
              .map((cell, idx) => `<td style="text-align:${config.columns[idx]?.align || 'left'};">${escapeHtml(cell)}</td>`)
              .join('')}</tr></tfoot>`
        : '';

    const bodyMarkup = `
        <div class="print-wrapper">
            <div class="doc-header">
                <div>
                    <div class="comp-name">${compName}</div>
                    ${compAddr ? `<div class="comp-meta">${compAddr}</div>` : ''}
                    ${compGst ? `<div class="comp-meta">${compGst}</div>` : ''}
                </div>
                <div class="doc-title-col">
                    <div class="doc-title">${escapeHtml(config.title)}</div>
                    ${config.subtitle ? `<div class="doc-sub">${escapeHtml(config.subtitle)}</div>` : ''}
                    <div class="doc-sub">Printed: ${escapeHtml(new Date().toLocaleString('en-IN'))}</div>
                </div>
            </div>
            ${summaryHtml}
            <table>
                <thead>${headHtml}</thead>
                <tbody>${bodyHtml}</tbody>
                ${footHtml}
            </table>
        </div>
    `;

    const styles = `
        * { box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Arial, sans-serif; color: #0f172a; margin: 0; padding: 18px; font-size: 11px; }
        .doc-header { display: flex; justify-content: space-between; align-items: flex-start; border-bottom: 2px solid #0f172a; padding-bottom: 10px; margin-bottom: 14px; gap: 16px; }
        .comp-name { font-size: 17px; font-weight: 900; text-transform: uppercase; color: #0f172a; }
        .comp-meta { font-size: 10px; color: #475569; margin-top: 2px; }
        .doc-title-col { text-align: right; }
        .doc-title { font-size: 16px; font-weight: 900; color: #1e3a8a; }
        .doc-sub { font-size: 10px; color: #475569; margin-top: 2px; }
        .summary-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 10px; margin-bottom: 14px; }
        .summary-box { border: 1px solid #cbd5e1; border-radius: 6px; padding: 8px 10px; background: #f8fafc; }
        .summary-label { font-size: 9px; font-weight: 800; text-transform: uppercase; color: #64748b; }
        .summary-val { font-size: 13px; font-weight: 900; color: #0f172a; margin-top: 2px; }
        table { width: 100%; border-collapse: collapse; margin-top: 6px; }
        th, td { border: 1px solid #cbd5e1; padding: 6px 8px; vertical-align: top; }
        th { background: #1e293b; color: #ffffff; font-size: 9.5px; font-weight: 800; text-transform: uppercase; }
        tbody tr:nth-child(even) { background: #f8fafc; }
        tfoot td { background: #e2e8f0; font-weight: 900; border-top: 2px solid #0f172a; }
        .num { font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-weight: 600; white-space: nowrap; }
        @page { size: A4 ${orientation}; margin: 10mm; }
        @media print { body { padding: 0; } }
    `;

    const win = window.open('', '_blank');
    if (win) {
        win.document.write(`<!DOCTYPE html><html><head><title>${escapeHtml(config.title)}</title><style>${styles}</style></head><body>${bodyMarkup}</body></html>`);
        win.document.close();
        win.focus();
        setTimeout(() => win.print(), 200);
        return;
    }

    // Fallback when popups are blocked: inject transient #print-root container
    const existing = document.getElementById('print-root');
    const tempRoot = existing || document.createElement('div');
    if (!existing) {
        tempRoot.id = 'print-root';
        document.body.appendChild(tempRoot);
    }
    const prevHtml = tempRoot.innerHTML;
    tempRoot.innerHTML = `<style>${styles}</style>${bodyMarkup}`;

    const cleanup = () => {
        if (existing) {
            tempRoot.innerHTML = prevHtml;
        } else {
            tempRoot.remove();
        }
        window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    window.print();
};

/**
 * Generates config for an official Payment Receipt Voucher (for Print or PDF).
 */
export const buildPaymentReceiptConfig = (
    p: PaymentReceipt,
    companyDetails?: CompanyDetails
): AccountingReportConfig => {
    const netAmt = Number(p.amount) || 0;
    const tdsAmt = Number(p.tds_amount) || 0;
    const totAmt = Number(p.total_amount) || netAmt + tdsAmt;
    return {
        title: `Payment Receipt — ${p.receipt_no || 'RCP'}`,
        subtitle: `Date: ${p.date} | Party: ${p.party_name}`,
        filenameBase: `Payment_Receipt_${(p.receipt_no || 'RCP').replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        sheetName: 'Payment Receipt',
        companyDetails,
        orientation: 'portrait',
        summaryCards: [
            { label: 'Receipt No', value: p.receipt_no || '--' },
            { label: 'Party Name', value: p.party_name || '--' },
            { label: 'Payment Mode', value: p.payment_mode || 'Bank Transfer' },
            { label: 'Total Settled', value: `₹ ${totAmt.toLocaleString('en-IN')}` },
        ],
        columns: [
            { header: 'Field', align: 'left' },
            { header: 'Details', align: 'right' },
        ],
        rows: [
            ['Receipt Date', p.date || '--'],
            ['Receipt Number', p.receipt_no || '--'],
            ['Received From (Party)', p.party_name || '--'],
            ['Payment Mode', p.payment_mode || '--'],
            ['Linked Invoice(s)', (p.invoice_nos || []).join(', ') || '--'],
            ['Net Amount Received', `₹ ${netAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
            ['TDS Deducted', `₹ ${tdsAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
            ['Notes / Remarks', p.notes || '--'],
        ],
        totalsRow: ['Total Gross Amount Settled', `₹ ${totAmt.toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
    };
};

/**
 * Generates config for an Expense / Debit Voucher Slip (for Print or PDF).
 */
export const buildExpenseVoucherConfig = (
    v: Voucher,
    companyDetails?: CompanyDetails
): AccountingReportConfig => {
    return {
        title: `Expense Voucher — ${v.voucher_no || 'EXP'}`,
        subtitle: `Date: ${v.date} | Mode: ${v.payment_mode || 'Cash'}`,
        filenameBase: `Expense_Voucher_${(v.voucher_no || v.date || 'EXP').replace(/[^a-zA-Z0-9_-]/g, '_')}`,
        sheetName: 'Expense Voucher',
        companyDetails,
        orientation: 'portrait',
        summaryCards: [
            { label: 'Voucher No', value: v.voucher_no || '--' },
            { label: 'Date', value: v.date || '--' },
            { label: 'Payment Mode', value: v.payment_mode || 'Cash' },
            { label: 'Amount Paid', value: `₹ ${Number(v.amount || 0).toLocaleString('en-IN')}` },
        ],
        columns: [
            { header: 'Particulars', align: 'left' },
            { header: 'Details', align: 'right' },
        ],
        rows: [
            ['Voucher Number', v.voucher_no || '--'],
            ['Date', v.date || '--'],
            ['Paid To / Truck / Vendor', v.party_name || '--'],
            ['Description', v.description || '--'],
            ['Payment Mode', v.payment_mode || 'Cash'],
        ],
        totalsRow: ['Total Paid Amount', `₹ ${Number(v.amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}`],
    };
};
