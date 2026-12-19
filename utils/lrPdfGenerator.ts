import type { jsPDF } from 'jspdf';
import { LorryReceipt, CompanyDetails } from '../types';

export interface GeneratedPdfResult {
    blob: Blob;
    file: File;
    filename: string;
    pdf?: jsPDF;
}

const fmtNum = (n?: number | null): string => {
    const val = Number(n) || 0;
    return val.toLocaleString('en-IN');
};

const safeFilePart = (raw?: string | null): string =>
    (raw || 'RECEIPT').replace(/[/\\?%*:|"<>]/g, '_');

/**
 * Computes total LR freight + charges and balance payable consistently.
 */
export const getLRChargeSummary = (lr: LorryReceipt) => {
    const c = (lr.charges || {}) as Record<string, any>;
    const freight = Number(lr.freight) || 0;
    const hamail = Number(c.hamail) || 0;
    const surCharge = Number(c.surCharge) || 0;
    const stCharge = Number(c.stCharge) || 0;
    const collectionCharge = Number(c.collectionCharge) || 0;
    const ddCharge = Number(c.ddCharge) || 0;
    const riskCharge = Number(c.riskCharge) || 0;
    const tollTax = Number(c.tollTax) || 0;
    const otherCharge = Number(c.otherCharge) || 0;
    const extraPoint = Number(lr.extraPoint ?? c.extraPoint) || 0;
    const detention = Number(lr.detention ?? c.detention) || 0;

    const totalCharges =
        hamail +
        surCharge +
        stCharge +
        collectionCharge +
        ddCharge +
        riskCharge +
        tollTax +
        otherCharge +
        extraPoint +
        detention;

    const grandTotal = freight + totalCharges;
    const advancePaid = Number(lr.advancePaid ?? c.advancePaid) || 0;
    const balance = Math.max(0, grandTotal - advancePaid);

    return {
        freight,
        hamail,
        surCharge,
        stCharge,
        collectionCharge,
        ddCharge,
        riskCharge,
        tollTax,
        otherCharge,
        extraPoint,
        detention,
        totalCharges,
        grandTotal,
        advancePaid,
        balance,
    };
};

/**
 * Dynamically generates a crisp single-page A4 Lorry Receipt PDF with complete LR details.
 * Uses dynamic import so jsPDF stays out of the initial page bundle.
 */
export const generateLRDetailsPdfFile = async (
    lr: LorryReceipt,
    companyDetails?: Partial<CompanyDetails>
): Promise<GeneratedPdfResult> => {
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({
        orientation: 'portrait',
        unit: 'mm',
        format: 'a4',
        compress: true,
    });

    const pageW = doc.internal.pageSize.getWidth(); // 210mm
    const margin = 10;
    const contentW = pageW - margin * 2;
    let y = 10;

    // 1. Header Banner
    doc.setFillColor(15, 23, 42); // slate-900
    doc.roundedRect(margin, y, contentW, 28, 2.5, 2.5, 'F');

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(15);
    const compName = (companyDetails?.name || 'BiltyBook Logistics').toUpperCase();
    doc.text(compName, margin + 4, y + 7.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(203, 213, 225);
    const tagline = companyDetails?.tagline || 'Complete Transport & Freight Carriers';
    doc.text(tagline.slice(0, 80), margin + 4, y + 12.5);

    const addrLine = companyDetails?.address ? doc.splitTextToSize(companyDetails.address, contentW - 62)[0] : '';
    if (addrLine) {
        doc.text(addrLine, margin + 4, y + 17.5);
    }

    const contactLineParts: string[] = [];
    if (companyDetails?.contact?.length) contactLineParts.push(`Ph: ${companyDetails.contact.join(', ')}`);
    if (companyDetails?.email) contactLineParts.push(`Email: ${companyDetails.email}`);
    if (contactLineParts.length) {
        doc.text(contactLineParts.join('  |  ').slice(0, 85), margin + 4, y + 22.5);
    }

    // Right badge in header
    doc.setFillColor(37, 99, 235);
    doc.roundedRect(pageW - margin - 52, y + 4, 48, 12, 1.8, 1.8, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.text('LORRY RECEIPT', pageW - margin - 28, y + 10, { align: 'center' });
    doc.setFontSize(7.5);
    doc.text((lr.copyType || 'CONSIGNOR COPY').toUpperCase(), pageW - margin - 28, y + 14.2, { align: 'center' });

    if (companyDetails?.gstn || companyDetails?.pan) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.5);
        doc.setTextColor(226, 232, 240);
        const taxMeta = [
            companyDetails?.gstn ? `GSTIN: ${companyDetails.gstn}` : '',
            companyDetails?.pan ? `PAN: ${companyDetails.pan}` : '',
        ]
            .filter(Boolean)
            .join(' | ');
        doc.text(taxMeta, pageW - margin - 4, y + 22.5, { align: 'right' });
    }

    y += 32;

    // 2. LR Metadata Strip
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, y, contentW, 20, 2, 2, 'FD');

    const basis = lr.freightBasis || (lr.gstPaidBy === 'Consignor' ? 'PAID' : 'TO PAY');
    const podLabel = lr.pod_path ? 'POD Uploaded' : (lr.status === 'Delivered' ? 'POD Pending' : 'Not Uploaded');

    const metaPairs: [string, string][] = [
        ['LR / Bilty No:', lr.lrNo || 'Draft'],
        ['Date:', lr.date || '-'],
        ['Vehicle No:', lr.truckNo || 'N/A'],
        ['Route:', `${lr.fromPlace || 'Origin'} -> ${lr.toPlace || 'Destination'}`],
        ['Status:', `${lr.status || 'Booked'} (${podLabel})`],
        ['Basis / GST:', `${basis}  |  GST By: ${lr.gstPaidBy || 'Transporter'}`],
    ];

    const colW = contentW / 3;
    metaPairs.forEach(([label, val], idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const mx = margin + 3 + col * colW;
        const my = y + 6.2 + row * 8.5;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.5);
        doc.setTextColor(100, 116, 139);
        doc.text(label, mx, my);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8.5);
        doc.setTextColor(15, 23, 42);
        const clipped = doc.splitTextToSize(val, colW - 22)[0] || val;
        doc.text(clipped, mx + 20, my);
    });

    y += 24;

    // 3. Consignor & Consignee Boxes
    const halfW = (contentW - 4) / 2;
    const drawPartyBox = (title: string, party: LorryReceipt['consignor'] | undefined, x: number, topY: number) => {
        doc.setFillColor(255, 255, 255);
        doc.setDrawColor(203, 213, 225);
        doc.roundedRect(x, topY, halfW, 30, 2, 2, 'FD');

        doc.setFillColor(241, 245, 249);
        doc.rect(x, topY, halfW, 6.5, 'F');
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(30, 58, 138);
        doc.text(title, x + 3, topY + 4.5);

        doc.setTextColor(15, 23, 42);
        doc.setFontSize(9);
        doc.text((party?.name || 'N/A').slice(0, 42), x + 3, topY + 11.5);

        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7.8);
        doc.setTextColor(71, 85, 105);
        const addr = [party?.address, party?.city].filter(Boolean).join(', ') || '-';
        const addrLines = doc.splitTextToSize(addr, halfW - 6).slice(0, 2);
        doc.text(addrLines, x + 3, topY + 16);

        const footerMeta = [
            party?.contact ? `Ph: ${party.contact}` : '',
            party?.gst ? `GST: ${party.gst}` : '',
        ]
            .filter(Boolean)
            .join(' | ');
        if (footerMeta) {
            doc.text(footerMeta.slice(0, 48), x + 3, topY + 26.8);
        }
    };

    drawPartyBox('CONSIGNOR (SENDER)', lr.consignor, margin, y);
    drawPartyBox('CONSIGNEE (RECEIVER)', lr.consignee, margin + halfW + 4, y);
    y += 34;

    // 4. Transit / Invoice / E-Way Bill / Driver Strip
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, y, contentW, 20, 2, 2, 'FD');

    const driverContact = lr.driverContact || (lr.charges as any)?.driverContact || '';
    const extraPairs: [string, string][] = [
        ['Billing Party:', lr.billingTo?.name || lr.consignor?.name || '-'],
        ['Delivery At:', lr.addressOfDelivery || lr.toPlace || '-'],
        ['Invoice No:', `${lr.invoiceNo || '-'}${lr.invoiceAmount ? ` (Rs. ${fmtNum(lr.invoiceAmount)})` : ''}`],
        ['E-Way Bill:', `${lr.ewayBillNo || '-'}${lr.ewayBillDate ? ` (${lr.ewayBillDate})` : ''}`],
        ['PO / Gate Pass:', `${lr.poNo || '-'}${lr.gatePassNo || lr.charges?.gatePassNo ? ` / GP: ${lr.gatePassNo || lr.charges?.gatePassNo}` : ''}`],
        ['Driver:', `${lr.driverName || '-'}${driverContact ? ` (${driverContact})` : ''}`],
    ];

    extraPairs.forEach(([label, val], idx) => {
        const col = idx % 3;
        const row = Math.floor(idx / 3);
        const mx = margin + 3 + col * colW;
        const my = y + 6.2 + row * 8.5;
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(7.3);
        doc.setTextColor(100, 116, 139);
        doc.text(label, mx, my);
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8);
        doc.setTextColor(15, 23, 42);
        const clipped = doc.splitTextToSize(val, colW - 23)[0] || val;
        doc.text(clipped, mx + 21, my);
    });

    y += 24;

    // 5. Goods / Items Table
    const items = lr.items && lr.items.length > 0 ? lr.items : [];
    doc.setFillColor(30, 58, 138);
    doc.rect(margin, y, contentW, 7, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);

    const cols = {
        idx: margin + 2,
        desc: margin + 10,
        hsn: margin + 88,
        pcs: margin + 112,
        wt: margin + 132,
        chgWt: margin + 158,
    };

    doc.text('#', cols.idx, y + 4.8);
    doc.text('DESCRIPTION OF GOODS / PACKING', cols.desc, y + 4.8);
    doc.text('HSN', cols.hsn, y + 4.8);
    doc.text('PKGS', cols.pcs, y + 4.8);
    doc.text('ACTUAL WT', cols.wt, y + 4.8);
    doc.text('CHARGED WT', cols.chgWt, y + 4.8);
    y += 7;

    doc.setTextColor(15, 23, 42);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);

    const displayItems = items.slice(0, 8);
    if (displayItems.length === 0) {
        doc.setDrawColor(226, 232, 240);
        doc.rect(margin, y, contentW, 8, 'D');
        doc.text('1', cols.idx, y + 5.2);
        doc.text('Said to Contain General Goods', cols.desc, y + 5.2);
        doc.text(lr.hsnCode || '-', cols.hsn, y + 5.2);
        doc.text('-', cols.pcs, y + 5.2);
        doc.text(lr.weight ? `${fmtNum(lr.weight)} Kg` : '-', cols.wt, y + 5.2);
        doc.text(lr.chargedWeight ? `${fmtNum(lr.chargedWeight)} Kg` : '-', cols.chgWt, y + 5.2);
        y += 8;
    } else {
        displayItems.forEach((item, i) => {
            doc.setDrawColor(226, 232, 240);
            if (i % 2 === 1) {
                doc.setFillColor(248, 250, 252);
                doc.rect(margin, y, contentW, 7.5, 'FD');
            } else {
                doc.rect(margin, y, contentW, 7.5, 'D');
            }
            const descText = [item.description, item.packingDetails].filter(Boolean).join(' - ') || 'Goods';
            doc.text(String(i + 1), cols.idx, y + 5);
            doc.text(doc.splitTextToSize(descText, 74)[0], cols.desc, y + 5);
            doc.text((item.hsn || lr.hsnCode || '-').slice(0, 10), cols.hsn, y + 5);
            doc.text(String(item.pcs ?? '-'), cols.pcs, y + 5);
            doc.text(item.weight ? `${fmtNum(item.weight)} ${item.unit || 'Kg'}` : '-', cols.wt, y + 5);
            doc.text(
                item.chargedWeight ? `${fmtNum(item.chargedWeight)} ${item.unit || 'Kg'}` : (lr.chargedWeight ? `${fmtNum(lr.chargedWeight)} Kg` : '-'),
                cols.chgWt,
                y + 5
            );
            y += 7.5;
        });
    }

    const totalPkgs = items.reduce((sum, it) => sum + (Number(it.pcs) || 0), 0);
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.rect(margin, y, contentW, 7.5, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.text(
        `Total Packages: ${totalPkgs > 0 ? totalPkgs : '-'}    |    Total Weight: ${lr.weight ? `${fmtNum(lr.weight)} Kg` : '-'}${lr.actualWeightMT ? ` (${lr.actualWeightMT} MT)` : ''}    |    Charged Weight: ${lr.chargedWeight ? `${fmtNum(lr.chargedWeight)} Kg` : '-'}`,
        margin + 3,
        y + 5
    );
    y += 12;

    // 6. Freight & Charges Breakdown + Remarks
    const summary = getLRChargeSummary(lr);
    const allChargeRows: [string, number][] = [
        ['Basic Freight', summary.freight],
        ['Hamali / Loading', summary.hamail],
        ['Surcharge', summary.surCharge],
        ['Statistical Charge', summary.stCharge],
        ['Collection Charge', summary.collectionCharge],
        ['Door Delivery (DD)', summary.ddCharge],
        ['Risk / Insurance Charge', summary.riskCharge],
        ['Toll / Green Tax', summary.tollTax],
        ['Extra Point', summary.extraPoint],
        ['Detention', summary.detention],
        ['Other Charges', summary.otherCharge],
    ];
    const chargeRows = allChargeRows.filter(([, amount], idx) => idx === 0 || amount > 0);

    const leftBoxW = contentW * 0.52;
    const rightBoxW = contentW - leftBoxW - 4;
    const breakdownH = Math.max(46, chargeRows.length * 5.2 + 22);

    // Left: Remarks & Insurance & Declaration
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(margin, y, leftBoxW, breakdownH, 2, 2, 'FD');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(30, 58, 138);
    doc.text('REMARKS & TERMS', margin + 3, y + 5.5);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.8);
    doc.setTextColor(51, 65, 85);
    const remarkLines = doc.splitTextToSize(lr.remark || 'Goods carried at Owner Risk unless insured.', leftBoxW - 6).slice(0, 4);
    doc.text(remarkLines, margin + 3, y + 11);

    const insParts = [
        lr.insuranceCompany ? `Insurer: ${lr.insuranceCompany}` : '',
        lr.insurancePolicyNo ? `Policy: ${lr.insurancePolicyNo}` : '',
        lr.transitRisk ? `Risk: ${lr.transitRisk}` : '',
    ].filter(Boolean);
    if (insParts.length) {
        doc.text(doc.splitTextToSize(insParts.join(' | '), leftBoxW - 6).slice(0, 2), margin + 3, y + 28);
    }

    doc.setFontSize(7.2);
    doc.setTextColor(100, 116, 139);
    const juris = companyDetails?.jurisdictionCity ? `Subject to ${companyDetails.jurisdictionCity} Jurisdiction.` : 'Subject to local jurisdiction.';
    doc.text(juris, margin + 3, y + breakdownH - 8);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    doc.text(`For ${companyDetails?.name || 'BiltyBook Logistics'}`, margin + 3, y + breakdownH - 3);

    // Right: Freight & Charges Box
    const rx = margin + leftBoxW + 4;
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(rx, y, rightBoxW, breakdownH, 2, 2, 'FD');

    doc.setFillColor(15, 23, 42);
    doc.rect(rx, y, rightBoxW, 6.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(255, 255, 255);
    doc.text('FREIGHT & CHARGES SUMMARY', rx + 3, y + 4.5);

    let cy = y + 11.2;
    doc.setFontSize(8);
    chargeRows.forEach(([label, val]) => {
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(71, 85, 105);
        doc.text(label, rx + 3, cy);
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(`Rs. ${fmtNum(val)}`, rx + rightBoxW - 3, cy, { align: 'right' });
        cy += 5.2;
    });

    // Totals footer inside charges box
    const totY = y + breakdownH - 14.5;
    doc.setDrawColor(148, 163, 184);
    doc.line(rx + 2, totY, rx + rightBoxW - 2, totY);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9);
    doc.setTextColor(15, 23, 42);
    doc.text('Total LR Amount:', rx + 3, totY + 4.5);
    doc.text(`Rs. ${fmtNum(summary.grandTotal)}`, rx + rightBoxW - 3, totY + 4.5, { align: 'right' });

    doc.setFontSize(8);
    doc.setTextColor(22, 163, 74);
    doc.text('Advance Paid:', rx + 3, totY + 9);
    doc.text(`Rs. ${fmtNum(summary.advancePaid)}`, rx + rightBoxW - 3, totY + 9, { align: 'right' });

    doc.setFontSize(8.8);
    doc.setTextColor(180, 83, 9);
    doc.text('Balance Payable:', rx + 3, totY + 13.5);
    doc.text(`Rs. ${fmtNum(summary.balance)}`, rx + rightBoxW - 3, totY + 13.5, { align: 'right' });

    const bottomFooterY = 287;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text('Generated via BiltyBook • Digital Lorry Receipt & Transport Bahi-Khata', pageW / 2, bottomFooterY, {
        align: 'center',
    });

    const filename = `LR-${safeFilePart(lr.lrNo)}.pdf`;
    const blob = doc.output('blob');
    const file = new File([blob], filename, { type: 'application/pdf' });

    return { blob, file, filename, pdf: doc };
};

/**
 * Captures an exact rendered LRPreviewModal (`LRContent`) DOM element into the exact
 * single-page A4 Bilty PDF shown in the Preview modal.
 */
export const generatePreviewElementPdfFile = async (
    targetEl: HTMLElement,
    lr: LorryReceipt,
    options?: {
        activeTemplate?: string;
        copyType?: string;
        orientation?: 'portrait' | 'landscape';
    }
): Promise<GeneratedPdfResult & { pdf: jsPDF }> => {
    const [{ jsPDF }, html2canvasModule] = await Promise.all([
        import('jspdf'),
        import('html2canvas'),
    ]);
    const html2canvas = html2canvasModule.default;

    const activeTemplate = options?.activeTemplate || lr.templateStyle || 'modern-gst';
    const copyType = options?.copyType || lr.copyType || 'CONSIGNOR COPY';
    const orientation = options?.orientation || 'portrait';

    const filename = `LR-${safeFilePart(lr.lrNo)}_${activeTemplate}_${copyType.replace(/\s+/g, '_')}_${orientation}.pdf`;

    const pdf = new jsPDF({
        orientation,
        unit: 'mm',
        format: 'a4',
        compress: true,
    });

    const pdfW = pdf.internal.pageSize.getWidth();
    const pdfH = pdf.internal.pageSize.getHeight();
    const margin = 3.5;
    const maxW = pdfW - margin * 2;
    const maxH = pdfH - margin * 2;

    const canvas = await html2canvas(targetEl, {
        scale: 2.5,
        useCORS: true,
        allowTaint: false,
        logging: false,
        backgroundColor: '#ffffff',
        scrollX: 0,
        scrollY: 0,
    });

    const imgRatio = canvas.width / canvas.height;
    let renderW = maxW;
    let renderH = renderW / imgRatio;

    if (renderH > maxH) {
        renderH = maxH;
        renderW = renderH * imgRatio;
    }

    const posX = margin + (maxW - renderW) / 2;
    const posY = margin + (maxH - renderH) / 2;

    const imgData = canvas.toDataURL('image/jpeg', 0.98);
    pdf.addImage(imgData, 'JPEG', posX, posY, renderW, renderH, undefined, 'FAST');

    const blob = pdf.output('blob');
    const file = new File([blob], filename, { type: 'application/pdf' });
    return { pdf, blob, file, filename };
};
