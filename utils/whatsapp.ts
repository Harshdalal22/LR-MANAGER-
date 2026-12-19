import { LorryReceipt, CompanyDetails } from '../types';
import { generateLRDetailsPdfFile, getLRChargeSummary, GeneratedPdfResult } from './lrPdfGenerator';

/**
 * Clean and format phone numbers for WhatsApp
 */
export const sanitizeWhatsAppPhone = (phone?: string): string => {
    if (!phone) return '';
    let digits = phone.replace(/[^0-9]/g, '');
    if (digits.length === 11 && digits.startsWith('0')) {
        digits = '91' + digits.slice(1);
    } else if (digits.length === 10) {
        digits = '91' + digits;
    } else if (digits.length < 10) {
        return '';
    }
    return digits;
};

/**
 * Formats a comprehensive LR / Bilty dispatch summary for WhatsApp sharing
 */
export const formatLRWhatsAppText = (lr: LorryReceipt, companyDetails?: Partial<CompanyDetails>): string => {
    const pkgs = (lr.items || []).reduce((sum, it) => sum + (Number(it.pcs) || 0), 0);
    const weightVal = Number(lr.weight) || 0;
    const actualWtMt = Number(lr.actualWeightMT) || 0;
    const weightStr = actualWtMt > 0
        ? `${actualWtMt} MT (${weightVal.toLocaleString('en-IN')} Kg)`
        : (weightVal > 0 ? `${weightVal.toLocaleString('en-IN')} Kg` : (pkgs > 0 ? `${pkgs} Pkgs` : 'As per invoice'));
    
    const charges = getLRChargeSummary(lr);
    const basis = lr.freightBasis || (lr.gstPaidBy === 'Consignor' ? 'PAID' : 'TO PAY');
    const freightStr = `₹ ${charges.grandTotal.toLocaleString('en-IN')} (${basis})`;
    const driverPhone = lr.driverContact || (lr.charges as any)?.driverContact || '';
    const driverStr = lr.driverName ? `${lr.driverName}${driverPhone ? ` (${driverPhone})` : ''}` : (driverPhone || '');
    const podStr = lr.pod_path ? 'Uploaded ✅' : (lr.status === 'Delivered' ? 'Pending' : lr.status || 'Booked');
    
    const companyName = companyDetails?.name || 'BiltyBook Logistics';
    const helpline = companyDetails?.contact?.[0] ? `\n📞 Helpline: ${companyDetails.contact[0]}` : '';

    return `🚚 *LORRY RECEIPT / BILTY DISPATCH*
━━━━━━━━━━━━━━━━━━━━
📄 *LR No:* ${lr.lrNo || 'Draft'}
📅 *Date:* ${lr.date || new Date().toISOString().split('T')[0]}
🚛 *Vehicle:* ${lr.truckNo || 'N/A'}
📍 *Route:* ${lr.fromPlace || 'Origin'} ➔ ${lr.toPlace || 'Destination'}
🏢 *Consignor:* ${lr.consignor?.name || 'N/A'}
🏬 *Consignee:* ${lr.consignee?.name || 'N/A'}
📦 *Packages:* ${pkgs > 0 ? `${pkgs} Pkgs` : 'As per invoice'}
⚖️ *Weight:* ${weightStr}
💰 *Total Freight:* ${freightStr}${charges.advancePaid > 0 ? `\n💵 *Advance Paid:* ₹ ${charges.advancePaid.toLocaleString('en-IN')} | *Balance:* ₹ ${charges.balance.toLocaleString('en-IN')}` : ''}
📌 *Status / POD:* ${podStr}${driverStr ? `\n🧑‍✈️ *Driver:* ${driverStr}` : ''}
${lr.ewayBillNo ? `📑 *E-Way Bill:* ${lr.ewayBillNo}\n` : ''}${lr.invoiceNo ? `🧾 *Invoice No:* ${lr.invoiceNo}\n` : ''}━━━━━━━━━━━━━━━━━━━━
Carrier: *${companyName}*${helpline}`;
};

/**
 * Reliably opens WhatsApp on Desktop Web, Mobile Browser, or Native Android App
 */
export const openWhatsAppDirect = (text: string, rawPhone?: string): void => {
    const phone = sanitizeWhatsAppPhone(rawPhone);
    const encoded = encodeURIComponent(text);

    // Universal WhatsApp URL
    const url = phone 
        ? `https://api.whatsapp.com/send?phone=${phone}&text=${encoded}`
        : `https://api.whatsapp.com/send?text=${encoded}`;

    const isMobile = typeof navigator !== 'undefined' && /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
    const isCapacitor = typeof window !== 'undefined' && Boolean((window as any).Capacitor);

    if (isMobile || isCapacitor) {
        // Direct location change triggers native Android/iOS WhatsApp app without popup-blocker
        try {
            window.location.href = url;
        } catch {
            window.open(url, '_blank');
        }
    } else {
        // On desktop, click a synthetic anchor tag with target="_blank"
        try {
            const a = document.createElement('a');
            a.href = url;
            a.target = '_blank';
            a.rel = 'noopener noreferrer';
            document.body.appendChild(a);
            a.click();
            setTimeout(() => {
                if (document.body.contains(a)) {
                    document.body.removeChild(a);
                }
            }, 300);
        } catch {
            window.open(url, '_blank');
        }
    }
};

export interface ShareLRWhatsAppOptions {
    lr: LorryReceipt;
    companyDetails?: Partial<CompanyDetails>;
    targetPhone?: string;
    customText?: string;
    customPdfLoader?: () => Promise<GeneratedPdfResult>;
}

/**
 * Generates the LR PDF and shares BOTH the PDF file and dispatch details via WhatsApp.
 * - On Mobile / Web Share Level 2 devices: opens native share sheet with the PDF + text attached.
 * - On Desktop / unsupported browsers: downloads the PDF automatically and opens WhatsApp with full details.
 */
export const shareLRWithPdfOnWhatsApp = async ({
    lr,
    companyDetails,
    targetPhone,
    customText,
    customPdfLoader,
}: ShareLRWhatsAppOptions): Promise<{ method: 'native-share' | 'download-and-whatsapp' | 'cancelled'; filename: string }> => {
    const message = customText || formatLRWhatsAppText(lr, companyDetails);
    let pdfResult: GeneratedPdfResult;
    if (customPdfLoader) {
        pdfResult = await customPdfLoader();
    } else {
        try {
            const { renderExactLRPreviewPdfFile } = await import('./renderLRPreviewPdf');
            pdfResult = await renderExactLRPreviewPdfFile(lr, companyDetails);
        } catch (previewErr) {
            console.warn('Exact LR preview PDF render fallback to structured PDF:', previewErr);
            pdfResult = await generateLRDetailsPdfFile(lr, companyDetails);
        }
    }

    const { file, blob, filename } = pdfResult;

    // 1. Try native Web Share API with PDF file attachment (works on Android, iOS, & supported browsers)
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        try {
            const canShareFiles = typeof navigator.canShare === 'function' && navigator.canShare({ files: [file] });
            if (canShareFiles) {
                await navigator.share({
                    title: `LR #${lr.lrNo || 'Receipt'} - ${companyDetails?.name || 'BiltyBook'}`,
                    text: message,
                    files: [file],
                });
                return { method: 'native-share', filename };
            }
        } catch (err: any) {
            if (err?.name === 'AbortError') {
                return { method: 'cancelled', filename };
            }
            console.warn('Web Share with PDF fell back to download + WhatsApp URL:', err);
        }
    }

    // 2. Desktop / fallback: auto-download LR PDF file + open WhatsApp with full details
    try {
        const blobUrl = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = blobUrl;
        link.download = filename;
        document.body.appendChild(link);
        link.click();
        setTimeout(() => {
            if (document.body.contains(link)) {
                document.body.removeChild(link);
            }
            URL.revokeObjectURL(blobUrl);
        }, 1500);
    } catch (dlErr) {
        console.warn('Auto-download PDF before WhatsApp warning:', dlErr);
    }

    openWhatsAppDirect(message, targetPhone);
    return { method: 'download-and-whatsapp', filename };
};

