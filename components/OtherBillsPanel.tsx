import React, { useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { toast } from 'react-hot-toast';
import { OtherBill, OtherBillItem, OtherBillParty } from '../types';
import { getOtherBills, saveOtherBill, deleteOtherBill } from '../services/supabaseService';
import {
    computeOtherBillTotals,
    downloadOtherBillPdf,
    formatINR,
    formatQty,
    formatBillDate,
    amountToINRWords,
    getCompanyInitials,
} from '../utils/otherBillPdf';
import {
    PlusIcon,
    TrashIcon,
    PencilIcon,
    DownloadIcon,
    EyeIcon,
    SearchIcon,
    SaveIcon,
    CloseIcon,
    PrintIcon,
    UploadIcon,
    DocumentTextIcon,
    RefreshIcon,
    CheckCircleIcon,
    CurrencyRupeeIcon,
    InfoIcon,
} from './icons';

const SEEDED_FLAG_KEY = 'bilty_other_bills_seeded_v1';
const ACTIVE_DRAFT_KEY = 'bilty_other_bills_active_draft_v1';

const generateUUID = (): string => {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        const v = c === 'x' ? r : (r & 0x3) | 0x8;
        return v.toString(16);
    });
};

const VISTAAR_PARTY: OtherBillParty = {
    name: 'VISTAAR ENTERPRISES',
    address: 'OPPO. VIDHYA NIKETAN SCHOOL, H.NO-700-A/29, GALI NO-14, TILAK NAGAR, ROHTAK',
    cityStatePin: 'Rohtak, Haryana - 124001',
    stateName: 'Haryana',
    stateCode: '06',
    gstin: '06AAIFV5299A1Z0',
    pan: '',
    phone: '',
    email: 'reachvistaar@gmail.com',
};

const MGEPL_PARTY: OtherBillParty = {
    name: 'MG Emballage Private Limited',
    address: 'Mustil No.- 56, Khasra No.- 6,7, Village- Bhutiyan, Tehsil- Beri, Jhajjar, Haryana',
    cityStatePin: 'Jhajjar, Haryana - 124201',
    stateName: 'Haryana',
    stateCode: '06',
    gstin: '06AANCM8369C1Z5',
    pan: 'AANCM8369C',
    phone: '',
    email: 'mgemballage@gmail.com',
};

const MR_PACKAGING_BILL_TO: OtherBillParty = {
    name: 'M.R Packaging',
    address: 'Kn.No.583, Jasor Kheri & Castrol Road, Near Railway Line, Rohad, Jhajjar, Haryana',
    cityStatePin: 'Jhajjar, Haryana - 131402',
    stateName: 'Haryana',
    stateCode: '06',
    gstin: '06BHNPK5213Q1ZV',
    pan: '',
    phone: '',
    email: '',
};

const MR_PACKAGING_SHIP_TO: OtherBillParty = {
    name: 'M.R Packaging',
    address: 'Khasra no. 35/18/1, 18/1/2, village-Asrafpur Matindu, Teh-Kharkhoda, Sonipat (HR)',
    cityStatePin: 'Sonipat - 131402',
    stateName: 'Haryana',
    stateCode: '06',
    gstin: '06BHNPK5213Q1ZV',
    pan: '',
    phone: '',
    email: '',
};

const getMgeplSampleItems = (): OtherBillItem[] => [
    {
        id: generateUUID(),
        name: 'Corrugated Box 570x390x200',
        description: '',
        hsnSac: '48191010',
        qty: 267,
        unit: 'PCS',
        rate: 42.72,
        gstRate: 5,
    },
    {
        id: generateUUID(),
        name: 'Corrugated Box 570x390x160',
        description: '',
        hsnSac: '48191010',
        qty: 1820,
        unit: 'PCS',
        rate: 39.59,
        gstRate: 5,
    },
    {
        id: generateUUID(),
        name: 'Corrugated Box 570x390x270',
        description: '',
        hsnSac: '48191010',
        qty: 2250,
        unit: 'PCS',
        rate: 47.57,
        gstRate: 5,
    },
    {
        id: generateUUID(),
        name: 'Freight Charges (Sale)',
        description: '',
        hsnSac: '9965',
        qty: 1,
        unit: 'Lot',
        rate: 4500,
        gstRate: 5,
    },
];

const buildVistaarPresetBill = (): OtherBill => ({
    id: generateUUID(),
    invoiceNo: 'VE/25-26/001',
    invoiceDate: '2026-01-21',
    terms: '30 Days payment from the date of delivery',
    dueDate: '2026-02-20',
    poNo: '',
    placeOfSupply: 'Haryana (06)',
    referenceNo: '3723 dt. 21-Jan-26',
    ewayBillNo: '362171958457',
    lrNo: '154 dt. 21-Jan-26',
    vehicleNo: 'HR63D9921',
    dispatchedThrough: 'BY ROAD',
    transporterName: 'SSK CARGO SERVICES PVT LTD',
    transporterId: '06ABQCS8517E1Z0',
    destination: 'Asrafpur Matindu',
    irn: '',
    ackNo: '',
    ackDate: '',
    seller: { ...VISTAAR_PARTY },
    billTo: { ...MR_PACKAGING_BILL_TO },
    shipTo: { ...MR_PACKAGING_SHIP_TO },
    shipSameAsBillTo: false,
    logoInitials: 'VE',
    signatoryName: 'Authorised Signatory',
    taxMode: 'CGST_SGST',
    autoRoundOff: true,
    manualRoundOff: 0,
    showHsnSummary: true,
    items: getMgeplSampleItems(),
    notes: 'Thanks for your business.\nTOTAL = 4,337 PCS, TPT = SSK CARGO SERVICES PVT LTD',
    bankDetails: {
        bankName: '',
        accountNumber: '',
        ifscCode: '',
        branch: '',
    },
    termsAndConditions:
        '1. Payment Terms: As agreed.\n2. Freight is as mentioned up to site.\n3. E-way bill no. 362171958457.\n4. We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
    status: 'Issued',
});

const buildMgeplPresetBill = (): OtherBill => ({
    id: generateUUID(),
    invoiceNo: 'MGEPL/25-26/3723',
    invoiceDate: '2026-01-21',
    terms: '',
    dueDate: '',
    poNo: '',
    placeOfSupply: 'Haryana (06)',
    referenceNo: '3723 dt. 21-Jan-26',
    ewayBillNo: '362171958457',
    lrNo: '154 dt. 21-Jan-26',
    vehicleNo: 'HR63D9921',
    dispatchedThrough: 'BY ROAD',
    transporterName: 'SSK CARGO SERVICES PVT LTD',
    transporterId: '06ABQCS8517E1Z0',
    destination: 'Asrafpur Matindu',
    irn: '44a797101a3bff16b4d8b0518c783bf883a2256b82739b55a36d60ef26173e96',
    ackNo: '132625413312418',
    ackDate: '2026-01-21',
    seller: { ...MGEPL_PARTY },
    billTo: { ...MR_PACKAGING_BILL_TO },
    shipTo: { ...MR_PACKAGING_SHIP_TO },
    shipSameAsBillTo: false,
    logoInitials: 'MG',
    signatoryName: 'Authorised Signatory',
    taxMode: 'CGST_SGST',
    autoRoundOff: true,
    manualRoundOff: 0,
    showHsnSummary: true,
    items: getMgeplSampleItems(),
    notes: 'TOTAL = 4,337 PCS, TPT = SSK CARGO SERVICES PVT LTD',
    bankDetails: {
        bankName: '',
        accountNumber: '',
        ifscCode: '',
        branch: '',
    },
    termsAndConditions:
        'We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.\nE-way bill no. 362171958457 | Vehicle No. HR63D9921 | LR No. 154 dt. 21-Jan-26',
    status: 'Issued',
});

const buildBlankBill = (existingCount: number): OtherBill => {
    const nextNum = String(existingCount + 1).padStart(3, '0');
    return {
        id: generateUUID(),
        invoiceNo: `VE/25-26/${nextNum}`,
        invoiceDate: new Date().toISOString().split('T')[0],
        terms: '30 Days payment from the date of delivery',
        dueDate: '',
        poNo: '',
        placeOfSupply: 'Haryana (06)',
        referenceNo: '',
        ewayBillNo: '',
        lrNo: '',
        vehicleNo: '',
        dispatchedThrough: 'BY ROAD',
        transporterName: 'SSK CARGO SERVICES PVT LTD',
        transporterId: '06ABQCS8517E1Z0',
        destination: '',
        seller: { ...VISTAAR_PARTY },
        billTo: { name: '', address: '', cityStatePin: '', stateName: 'Haryana', stateCode: '06', gstin: '', phone: '', email: '' },
        shipTo: { name: '', address: '', cityStatePin: '', stateName: 'Haryana', stateCode: '06', gstin: '', phone: '', email: '' },
        shipSameAsBillTo: true,
        logoInitials: 'VE',
        signatoryName: 'Authorised Signatory',
        taxMode: 'CGST_SGST',
        autoRoundOff: true,
        manualRoundOff: 0,
        showHsnSummary: true,
        items: [
            {
                id: generateUUID(),
                name: '',
                description: '',
                hsnSac: '48191010',
                qty: 1,
                unit: 'PCS',
                rate: 0,
                gstRate: 5,
            },
        ],
        notes: 'Thanks for your business.',
        bankDetails: { bankName: '', accountNumber: '', ifscCode: '', branch: '' },
        termsAndConditions:
            '1. Payment Terms: As agreed.\n2. We declare that this invoice shows the actual price of the goods described and that all particulars are true and correct.',
        status: 'Draft',
    };
};

// Reusable white-sheet A4 Tax Invoice preview (uses explicit hex colors for print accuracy)
const TaxInvoiceSheet: React.FC<{ bill: OtherBill }> = ({ bill }) => {
    const totals = useMemo(() => computeOtherBillTotals(bill), [bill]);
    const isIntra = bill.taxMode === 'CGST_SGST';
    const isInter = bill.taxMode === 'IGST';
    const shipParty = bill.shipSameAsBillTo ? bill.billTo : bill.shipTo;
    const initials = bill.logoInitials || getCompanyInitials(bill.seller.name);

    const uniqueCgstRates = Array.from(new Set<number>(totals.items.map(i => i.cgstRate))).filter((r: number) => r > 0);
    const uniqueIgstRates = Array.from(new Set<number>(totals.items.map(i => i.igstRate))).filter((r: number) => r > 0);

    return (
        <div
            className="printable-area mx-auto bg-white"
            style={{
                width: '794px',
                maxWidth: '100%',
                color: '#0f172a',
                backgroundColor: '#ffffff',
                fontFamily: "'Segoe UI', Arial, sans-serif",
                fontSize: '11px',
                lineHeight: '1.38',
                padding: '20px',
                boxSizing: 'border-box',
            }}
        >
            <div style={{ border: '1px solid #94a3b8' }}>
                {/* Header */}
                <div
                    style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'flex-start',
                        padding: '14px 16px',
                        gap: '14px',
                    }}
                >
                    <div style={{ display: 'flex', gap: '14px', flex: 1, minWidth: 0 }}>
                        {bill.logoDataUrl ? (
                            <img
                                src={bill.logoDataUrl}
                                alt="Logo"
                                style={{ width: '78px', height: '78px', objectFit: 'contain', borderRadius: '4px', flexShrink: 0 }}
                            />
                        ) : (
                            <div
                                style={{
                                    width: '78px',
                                    height: '78px',
                                    backgroundColor: '#0f172a',
                                    borderRadius: '4px',
                                    display: 'flex',
                                    flexDirection: 'column',
                                    alignItems: 'center',
                                    justifyContent: 'center',
                                    flexShrink: 0,
                                    padding: '6px',
                                }}
                            >
                                <span style={{ color: '#38bdf8', fontSize: '28px', fontWeight: 900, lineHeight: 1 }}>
                                    {initials.slice(0, 3).toUpperCase()}
                                </span>
                                <span
                                    style={{
                                        color: '#f8fafc',
                                        fontSize: '6.5px',
                                        fontWeight: 700,
                                        textAlign: 'center',
                                        marginTop: '6px',
                                        letterSpacing: '0.4px',
                                    }}
                                >
                                    {(bill.seller.name || '').toUpperCase().slice(0, 22)}
                                </span>
                            </div>
                        )}
                        <div style={{ minWidth: 0 }}>
                            <div style={{ fontSize: '16px', fontWeight: 800, color: '#0f172a', marginBottom: '3px' }}>
                                {bill.seller.name || 'COMPANY NAME'}
                            </div>
                            {bill.seller.address && <div style={{ color: '#334155', fontSize: '10.5px' }}>{bill.seller.address}</div>}
                            {bill.seller.cityStatePin && <div style={{ color: '#334155', fontSize: '10.5px' }}>{bill.seller.cityStatePin}</div>}
                            {bill.seller.stateName && (
                                <div style={{ color: '#334155', fontSize: '10.5px' }}>
                                    State: {bill.seller.stateName}
                                    {bill.seller.stateCode ? ` (Code: ${bill.seller.stateCode})` : ''}
                                </div>
                            )}
                            {bill.seller.gstin && (
                                <div style={{ color: '#0f172a', fontSize: '10.5px', fontWeight: 600 }}>GSTIN : {bill.seller.gstin}</div>
                            )}
                            {bill.seller.pan && <div style={{ color: '#334155', fontSize: '10.5px' }}>PAN : {bill.seller.pan}</div>}
                            {bill.seller.phone && <div style={{ color: '#334155', fontSize: '10.5px' }}>Phone : {bill.seller.phone}</div>}
                            {bill.seller.email && <div style={{ color: '#334155', fontSize: '10.5px' }}>{bill.seller.email}</div>}
                        </div>
                    </div>
                    <div style={{ textAlign: 'right', alignSelf: 'flex-end', flexShrink: 0 }}>
                        <div style={{ fontSize: '23px', fontWeight: 800, color: '#0f172a', letterSpacing: '0.5px' }}>
                            {bill.taxMode === 'NONE' ? 'INVOICE' : 'TAX INVOICE'}
                        </div>
                        <div style={{ fontSize: '9px', color: '#64748b' }}>(ORIGINAL FOR RECIPIENT)</div>
                    </div>
                </div>

                {/* Metadata Grid */}
                <div style={{ display: 'flex', borderTop: '1px solid #94a3b8' }}>
                    <div style={{ flex: 1, padding: '8px 12px', borderRight: '1px solid #94a3b8', fontSize: '10.5px' }}>
                        <MetaRow label="Invoice#" value={bill.invoiceNo || '-'} />
                        <MetaRow label="Invoice Date" value={formatBillDate(bill.invoiceDate) || '-'} />
                        {bill.terms && <MetaRow label="Terms" value={bill.terms} />}
                        {bill.dueDate && <MetaRow label="Due Date" value={formatBillDate(bill.dueDate)} />}
                        {bill.poNo && <MetaRow label="P.O.#" value={bill.poNo} />}
                        {bill.referenceNo && <MetaRow label="Ref. No." value={bill.referenceNo} />}
                        {bill.ewayBillNo && <MetaRow label="e-Way Bill No." value={bill.ewayBillNo} />}
                    </div>
                    <div style={{ flex: 1, padding: '8px 12px', fontSize: '10.5px' }}>
                        {bill.placeOfSupply && <MetaRow label="Place Of Supply" value={bill.placeOfSupply} />}
                        {bill.lrNo && <MetaRow label="LR / BL No." value={bill.lrNo} />}
                        {bill.vehicleNo && <MetaRow label="Vehicle No." value={bill.vehicleNo} />}
                        {bill.dispatchedThrough && <MetaRow label="Dispatch Mode" value={bill.dispatchedThrough} />}
                        {bill.destination && <MetaRow label="Destination" value={bill.destination} />}
                        {bill.transporterName && <MetaRow label="Transporter" value={bill.transporterName} />}
                        {bill.transporterId && <MetaRow label="Transporter ID" value={bill.transporterId} />}
                        {bill.ackNo && <MetaRow label="Ack No." value={`${bill.ackNo}${bill.ackDate ? ` (${formatBillDate(bill.ackDate)})` : ''}`} />}
                    </div>
                </div>

                {bill.irn && (
                    <div style={{ borderTop: '1px solid #cbd5e1', padding: '4px 12px', fontSize: '9.5px', color: '#334155', wordBreak: 'break-all' }}>
                        <strong style={{ color: '#475569' }}>IRN:</strong> {bill.irn}
                    </div>
                )}

                {/* Bill To / Ship To */}
                <div style={{ display: 'flex', borderTop: '1px solid #94a3b8', backgroundColor: '#f1f5f9', fontWeight: 700, fontSize: '10.5px' }}>
                    <div style={{ flex: 1, padding: '4px 12px', borderRight: '1px solid #94a3b8' }}>Bill To</div>
                    <div style={{ flex: 1, padding: '4px 12px' }}>Ship To</div>
                </div>
                <div style={{ display: 'flex', borderTop: '1px solid #94a3b8', fontSize: '10.5px' }}>
                    <div style={{ flex: 1, padding: '8px 12px', borderRight: '1px solid #94a3b8' }}>
                        <PartyBlock party={bill.billTo} />
                    </div>
                    <div style={{ flex: 1, padding: '8px 12px' }}>
                        <PartyBlock party={shipParty} />
                    </div>
                </div>

                {/* Items Table */}
                <table style={{ width: '100%', borderCollapse: 'collapse', borderTop: '1px solid #94a3b8', fontSize: '10px' }}>
                    <thead>
                        <tr style={{ backgroundColor: '#f1f5f9', color: '#0f172a' }}>
                            <th rowSpan={isIntra || isInter ? 2 : 1} style={thStyle('center', '28px')}>#</th>
                            <th rowSpan={isIntra || isInter ? 2 : 1} style={thStyle('left')}>Item &amp; Description</th>
                            <th rowSpan={isIntra || isInter ? 2 : 1} style={thStyle('center', '66px')}>HSN/SAC</th>
                            <th rowSpan={isIntra || isInter ? 2 : 1} style={thStyle('right', '58px')}>Qty</th>
                            <th rowSpan={isIntra || isInter ? 2 : 1} style={thStyle('right', '64px')}>Rate</th>
                            {isIntra && <th colSpan={2} style={thStyle('center')}>CGST</th>}
                            {isIntra && <th colSpan={2} style={thStyle('center')}>SGST</th>}
                            {isInter && <th colSpan={2} style={thStyle('center')}>IGST</th>}
                            <th rowSpan={isIntra || isInter ? 2 : 1} style={thStyle('right', '78px')}>Amount</th>
                        </tr>
                        {(isIntra || isInter) && (
                            <tr style={{ backgroundColor: '#f1f5f9', color: '#0f172a' }}>
                                <th style={thStyle('center', '38px')}>%</th>
                                <th style={thStyle('right', '58px')}>Amt</th>
                                {isIntra && <th style={thStyle('center', '38px')}>%</th>}
                                {isIntra && <th style={thStyle('right', '58px')}>Amt</th>}
                            </tr>
                        )}
                    </thead>
                    <tbody>
                        {totals.items.map((item, idx) => (
                            <tr key={item.id || idx}>
                                <td style={tdStyle('center')}>{idx + 1}</td>
                                <td style={tdStyle('left')}>
                                    <div style={{ fontWeight: 600, color: '#0f172a' }}>{item.name || '-'}</div>
                                    {item.description && (
                                        <div style={{ color: '#475569', whiteSpace: 'pre-line', fontSize: '9.5px', marginTop: '2px' }}>
                                            {item.description}
                                        </div>
                                    )}
                                </td>
                                <td style={tdStyle('center')}>{item.hsnSac || '-'}</td>
                                <td style={tdStyle('right')}>
                                    <div>{formatQty(item.qty)}</div>
                                    <div style={{ color: '#64748b', fontSize: '9px' }}>{item.unit}</div>
                                </td>
                                <td style={tdStyle('right')}>{formatINR(item.rate)}</td>
                                {isIntra && <td style={tdStyle('center')}>{item.cgstRate}%</td>}
                                {isIntra && <td style={tdStyle('right')}>{formatINR(item.cgstAmt)}</td>}
                                {isIntra && <td style={tdStyle('center')}>{item.sgstRate}%</td>}
                                {isIntra && <td style={tdStyle('right')}>{formatINR(item.sgstAmt)}</td>}
                                {isInter && <td style={tdStyle('center')}>{item.igstRate}%</td>}
                                {isInter && <td style={tdStyle('right')}>{formatINR(item.igstAmt)}</td>}
                                <td style={{ ...tdStyle('right'), fontWeight: 600 }}>{formatINR(item.taxableAmount)}</td>
                            </tr>
                        ))}
                    </tbody>
                </table>

                {/* Summary Bottom Block */}
                <div style={{ display: 'flex', borderTop: '1px solid #94a3b8' }}>
                    <div style={{ width: '56%', padding: '10px 12px', borderRight: '1px solid #94a3b8', fontSize: '10px' }}>
                        <div style={{ color: '#475569', fontSize: '9.5px' }}>Total In Words</div>
                        <div style={{ fontWeight: 700, fontStyle: 'italic', color: '#0f172a', marginBottom: '10px', fontSize: '10.5px' }}>
                            {amountToINRWords(totals.grandTotal, false)}
                        </div>

                        {bill.notes && (
                            <div style={{ marginBottom: '10px' }}>
                                <div style={{ color: '#475569', fontSize: '9.5px', fontWeight: 600 }}>Notes</div>
                                <div style={{ color: '#1e293b', whiteSpace: 'pre-line' }}>{bill.notes}</div>
                            </div>
                        )}

                        {(bill.bankDetails.bankName || bill.bankDetails.accountNumber || bill.bankDetails.ifscCode || bill.bankDetails.branch) && (
                            <div style={{ marginBottom: '10px', color: '#1e293b' }}>
                                <div style={{ fontWeight: 700, color: '#0f172a' }}>Bank Details</div>
                                {bill.bankDetails.bankName && <div>Bank Name: {bill.bankDetails.bankName}</div>}
                                {bill.bankDetails.accountNumber && <div>Account Number: {bill.bankDetails.accountNumber}</div>}
                                {bill.bankDetails.ifscCode && <div>IFSC: {bill.bankDetails.ifscCode}</div>}
                                {bill.bankDetails.branch && <div>Branch: {bill.bankDetails.branch}</div>}
                            </div>
                        )}

                        {bill.termsAndConditions && (
                            <div>
                                <div style={{ fontWeight: 700, color: '#0f172a', marginBottom: '2px' }}>Terms &amp; Conditions</div>
                                <div style={{ color: '#334155', whiteSpace: 'pre-line', fontSize: '9.5px' }}>{bill.termsAndConditions}</div>
                            </div>
                        )}
                    </div>

                    <div style={{ width: '44%', display: 'flex', flexDirection: 'column' }}>
                        <div style={{ padding: '8px 12px', fontSize: '10.5px' }}>
                            <SummaryRow label="Sub Total" value={formatINR(totals.subTotal)} />
                            {isIntra && (
                                <>
                                    <SummaryRow
                                        label={`CGST${uniqueCgstRates.length === 1 ? ` (${uniqueCgstRates[0]}%)` : ''}`}
                                        value={formatINR(totals.totalCgst)}
                                    />
                                    <SummaryRow
                                        label={`SGST${uniqueCgstRates.length === 1 ? ` (${uniqueCgstRates[0]}%)` : ''}`}
                                        value={formatINR(totals.totalSgst)}
                                    />
                                </>
                            )}
                            {isInter && (
                                <SummaryRow
                                    label={`IGST${uniqueIgstRates.length === 1 ? ` (${uniqueIgstRates[0]}%)` : ''}`}
                                    value={formatINR(totals.totalIgst)}
                                />
                            )}
                            {Math.abs(totals.roundOff) > 0.0001 && (
                                <SummaryRow
                                    label="Round Off"
                                    value={totals.roundOff < 0 ? `(-)${formatINR(Math.abs(totals.roundOff))}` : formatINR(totals.roundOff)}
                                />
                            )}
                            <div
                                style={{
                                    display: 'flex',
                                    justifyContent: 'space-between',
                                    fontWeight: 800,
                                    fontSize: '11.5px',
                                    backgroundColor: '#f1f5f9',
                                    padding: '4px 6px',
                                    margin: '4px -6px',
                                    borderRadius: '2px',
                                }}
                            >
                                <span>Total</span>
                                <span>INR {formatINR(totals.grandTotal)}</span>
                            </div>
                            <SummaryRow label="Balance Due" value={`INR ${formatINR(totals.balanceDue)}`} bold />
                        </div>

                        <div
                            style={{
                                borderTop: '1px solid #94a3b8',
                                flex: 1,
                                minHeight: '105px',
                                padding: '8px 12px',
                                display: 'flex',
                                flexDirection: 'column',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                            }}
                        >
                            <div style={{ fontSize: '10px', color: '#475569' }}>{bill.signatoryName || 'Authorised Signatory'}</div>
                            {bill.signatureDataUrl ? (
                                <img
                                    src={bill.signatureDataUrl}
                                    alt="Signature"
                                    style={{ maxHeight: '64px', maxWidth: '170px', objectFit: 'contain' }}
                                />
                            ) : (
                                <div style={{ height: '42px' }} />
                            )}
                            <div style={{ fontSize: '10.5px', fontWeight: 700, color: '#0f172a', textAlign: 'center' }}>
                                For {bill.seller.name || ''}
                            </div>
                        </div>
                    </div>
                </div>
            </div>

            {/* HSN/SAC Summary Table */}
            {bill.showHsnSummary && totals.hsnSummary.length > 0 && bill.taxMode !== 'NONE' && (
                <div style={{ marginTop: '12px' }}>
                    <div style={{ fontWeight: 700, fontSize: '10px', marginBottom: '4px', color: '#0f172a' }}>
                        HSN / SAC Tax Summary
                    </div>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '9.5px' }}>
                        <thead>
                            <tr style={{ backgroundColor: '#f1f5f9' }}>
                                <th rowSpan={2} style={thStyle('left')}>HSN/SAC</th>
                                <th rowSpan={2} style={thStyle('right')}>Taxable Value</th>
                                {isIntra && <th colSpan={2} style={thStyle('center')}>CGST</th>}
                                {isIntra && <th colSpan={2} style={thStyle('center')}>SGST/UTGST</th>}
                                {isInter && <th colSpan={2} style={thStyle('center')}>IGST</th>}
                                <th rowSpan={2} style={thStyle('right')}>Total Tax Amount</th>
                            </tr>
                            <tr style={{ backgroundColor: '#f1f5f9' }}>
                                <th style={thStyle('right')}>Rate</th>
                                <th style={thStyle('right')}>Amount</th>
                                {isIntra && <th style={thStyle('right')}>Rate</th>}
                                {isIntra && <th style={thStyle('right')}>Amount</th>}
                            </tr>
                        </thead>
                        <tbody>
                            {totals.hsnSummary.map((h, i) => (
                                <tr key={`${h.hsnSac}-${i}`}>
                                    <td style={tdStyle('left')}>{h.hsnSac}</td>
                                    <td style={tdStyle('right')}>{formatINR(h.taxableValue)}</td>
                                    {isIntra && <td style={tdStyle('right')}>{h.cgstRate.toFixed(2)}%</td>}
                                    {isIntra && <td style={tdStyle('right')}>{formatINR(h.cgstAmt)}</td>}
                                    {isIntra && <td style={tdStyle('right')}>{h.sgstRate.toFixed(2)}%</td>}
                                    {isIntra && <td style={tdStyle('right')}>{formatINR(h.sgstAmt)}</td>}
                                    {isInter && <td style={tdStyle('right')}>{h.igstRate.toFixed(2)}%</td>}
                                    {isInter && <td style={tdStyle('right')}>{formatINR(h.igstAmt)}</td>}
                                    <td style={tdStyle('right')}>{formatINR(h.totalTax)}</td>
                                </tr>
                            ))}
                            <tr style={{ backgroundColor: '#f8fafc', fontWeight: 700 }}>
                                <td style={tdStyle('left')}>Total</td>
                                <td style={tdStyle('right')}>{formatINR(totals.subTotal)}</td>
                                {isIntra && <td style={tdStyle('right')}></td>}
                                {isIntra && <td style={tdStyle('right')}>{formatINR(totals.totalCgst)}</td>}
                                {isIntra && <td style={tdStyle('right')}></td>}
                                {isIntra && <td style={tdStyle('right')}>{formatINR(totals.totalSgst)}</td>}
                                {isInter && <td style={tdStyle('right')}></td>}
                                {isInter && <td style={tdStyle('right')}>{formatINR(totals.totalIgst)}</td>}
                                <td style={tdStyle('right')}>{formatINR(totals.totalTax)}</td>
                            </tr>
                        </tbody>
                    </table>
                    <div style={{ fontSize: '9.5px', color: '#334155', marginTop: '4px' }}>
                        <strong>Tax Amount (in words):</strong> {amountToINRWords(totals.totalTax, true)}
                    </div>
                </div>
            )}

            <div style={{ textAlign: 'center', fontSize: '9px', color: '#64748b', marginTop: '12px' }}>
                This is a Computer Generated Invoice
            </div>
        </div>
    );
};

const MetaRow: React.FC<{ label: string; value: string }> = ({ label, value }) => (
    <div style={{ display: 'flex', marginBottom: '2px', gap: '4px' }}>
        <span style={{ width: '92px', color: '#475569', flexShrink: 0 }}>{label}</span>
        <span style={{ fontWeight: 700, color: '#0f172a', wordBreak: 'break-word' }}>: {value}</span>
    </div>
);

const PartyBlock: React.FC<{ party: OtherBillParty }> = ({ party }) => (
    <div>
        <div style={{ fontWeight: 700, color: '#0f172a', fontSize: '11.5px', marginBottom: '2px' }}>{party.name || '-'}</div>
        {party.address && <div style={{ color: '#1e293b' }}>{party.address}</div>}
        {party.cityStatePin && <div style={{ color: '#1e293b' }}>{party.cityStatePin}</div>}
        {party.stateName && (
            <div style={{ color: '#1e293b' }}>
                State: {party.stateName}
                {party.stateCode ? `, Code: ${party.stateCode}` : ''}
            </div>
        )}
        {party.gstin && <div style={{ color: '#0f172a', fontWeight: 600, marginTop: '2px' }}>GSTIN: {party.gstin}</div>}
        {party.phone && <div style={{ color: '#334155' }}>Phone: {party.phone}</div>}
        {party.email && <div style={{ color: '#334155' }}>Email: {party.email}</div>}
    </div>
);

const SummaryRow: React.FC<{ label: string; value: string; bold?: boolean }> = ({ label, value, bold }) => (
    <div
        style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginBottom: '3px',
            fontWeight: bold ? 700 : 500,
            color: '#0f172a',
        }}
    >
        <span>{label}</span>
        <span>{value}</span>
    </div>
);

const thStyle = (align: 'left' | 'center' | 'right', width?: string): React.CSSProperties => ({
    border: '1px solid #94a3b8',
    padding: '5px 6px',
    textAlign: align,
    fontWeight: 700,
    width,
});

const tdStyle = (align: 'left' | 'center' | 'right'): React.CSSProperties => ({
    border: '1px solid #94a3b8',
    padding: '5px 6px',
    textAlign: align,
    verticalAlign: 'top',
});

// Status Badge helper
const statusBadge = (status: OtherBill['status']) => {
    switch (status) {
        case 'Paid':
            return 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30';
        case 'Issued':
            return 'bg-sky-500/20 text-sky-300 border-sky-500/30';
        case 'Unpaid':
            return 'bg-amber-500/20 text-amber-300 border-amber-500/30';
        default:
            return 'bg-slate-500/20 text-slate-300 border-slate-500/30';
    }
};

const readFileAsDataUrl = (file: File): Promise<string> =>
    new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read image file'));
        reader.readAsDataURL(file);
    });

const OtherBillsPanel: React.FC = () => {
    const [bills, setBills] = useState<OtherBill[]>([]);
    const [storageSource, setStorageSource] = useState<'supabase' | 'local'>('local');
    const [isLoading, setIsLoading] = useState(true);
    const [isSaving, setIsSaving] = useState(false);

    const [searchQuery, setSearchQuery] = useState('');
    const [statusFilter, setStatusFilter] = useState<'ALL' | OtherBill['status']>('ALL');

    const [editingBill, setEditingBill] = useState<OtherBill | null>(null);
    const [previewBill, setPreviewBill] = useState<OtherBill | null>(null);
    const [pendingDraft, setPendingDraft] = useState<OtherBill | null>(null);
    const [autoSaveState, setAutoSaveState] = useState<'idle' | 'saving' | 'saved' | 'draft' | 'error'>('idle');
    const [lastAutoSavedAt, setLastAutoSavedAt] = useState<string | null>(null);

    const editingBillRef = useRef<OtherBill | null>(null);
    const hasDirtyChangesRef = useRef(false);
    const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const saveSeqRef = useRef(0);

    useEffect(() => {
        editingBillRef.current = editingBill;
    }, [editingBill]);

    const writeActiveDraft = (bill: OtherBill | null) => {
        try {
            if (bill) {
                localStorage.setItem(ACTIVE_DRAFT_KEY, JSON.stringify(bill));
            } else {
                localStorage.removeItem(ACTIVE_DRAFT_KEY);
            }
        } catch (err) {
            console.warn('Draft backup write failed:', err);
        }
    };

    const persistBillSilently = useCallback(async (snapshot: OtherBill) => {
        const hasMinFields = Boolean(snapshot.invoiceNo?.trim() && snapshot.seller?.name?.trim());
        if (!hasMinFields) {
            writeActiveDraft(snapshot);
            setAutoSaveState('draft');
            return;
        }

        const seq = ++saveSeqRef.current;
        setAutoSaveState('saving');
        try {
            const totals = computeOtherBillTotals(snapshot);
            const payload: OtherBill = {
                ...snapshot,
                totalAmount: totals.grandTotal,
                shipTo: snapshot.shipSameAsBillTo ? { ...snapshot.billTo } : snapshot.shipTo,
            };
            // Always keep instant local backup before async DB call
            writeActiveDraft(payload);
            const { bill: saved, source } = await saveOtherBill(payload);

            // Ignore stale response if a newer edit already started saving
            if (seq !== saveSeqRef.current) return;

            setStorageSource(source);
            setBills((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
            hasDirtyChangesRef.current = false;
            writeActiveDraft(null);
            setAutoSaveState('saved');
            setLastAutoSavedAt(
                new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
            );
        } catch (err) {
            if (seq !== saveSeqRef.current) return;
            console.warn('Auto-save failed, draft kept locally:', err);
            writeActiveDraft(snapshot);
            setAutoSaveState('error');
        }
    }, []);

    const openBillInEditor = useCallback((bill: OtherBill, markDirty = false) => {
        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
        }
        hasDirtyChangesRef.current = markDirty;
        setAutoSaveState(markDirty ? 'saving' : 'idle');
        setLastAutoSavedAt(null);
        setPendingDraft(null);
        setEditingBill(bill);
    }, []);

    // Debounced auto-save whenever any detail inside editingBill changes
    useEffect(() => {
        if (!editingBill || !hasDirtyChangesRef.current) return;

        // Instant local draft backup on every single keystroke/change
        writeActiveDraft(editingBill);

        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
        }
        saveTimerRef.current = setTimeout(() => {
            saveTimerRef.current = null;
            persistBillSilently(editingBill);
        }, 700);

        return () => {
            if (saveTimerRef.current) {
                clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
            }
        };
    }, [editingBill, persistBillSilently]);

    // Flush unsaved edits on tab hide, page refresh/close, or component unmount (e.g. switching Admin tabs)
    useEffect(() => {
        const flushPending = () => {
            const current = editingBillRef.current;
            if (!current || !hasDirtyChangesRef.current) return;
            writeActiveDraft(current);
            if (saveTimerRef.current) {
                clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
            }
            if (current.invoiceNo?.trim() && current.seller?.name?.trim()) {
                const totals = computeOtherBillTotals(current);
                void saveOtherBill({
                    ...current,
                    totalAmount: totals.grandTotal,
                    shipTo: current.shipSameAsBillTo ? { ...current.billTo } : current.shipTo,
                });
            }
        };

        const handleVisibilityChange = () => {
            if (document.visibilityState === 'hidden') {
                flushPending();
            }
        };

        window.addEventListener('beforeunload', flushPending);
        document.addEventListener('visibilitychange', handleVisibilityChange);
        return () => {
            window.removeEventListener('beforeunload', flushPending);
            document.removeEventListener('visibilitychange', handleVisibilityChange);
            flushPending();
        };
    }, []);

    const loadBills = async () => {
        setIsLoading(true);
        try {
            const { bills: fetched, source } = await getOtherBills();
            setStorageSource(source);

            // Check if there's an unsaved draft left over from an interrupted session
            try {
                const rawDraft = localStorage.getItem(ACTIVE_DRAFT_KEY);
                if (rawDraft) {
                    const parsedDraft = JSON.parse(rawDraft) as OtherBill;
                    if (parsedDraft && parsedDraft.id) {
                        setPendingDraft(parsedDraft);
                    }
                }
            } catch {
                // Ignore corrupted draft
            }

            // Auto-seed Vistaar Enterprises bill with MGEPL items (same HSN 48191010 & 9965) on very first visit
            const alreadySeeded = localStorage.getItem(SEEDED_FLAG_KEY) === 'true';
            if (fetched.length === 0 && !alreadySeeded) {
                const seedBill = buildVistaarPresetBill();
                const totals = computeOtherBillTotals(seedBill);
                seedBill.totalAmount = totals.grandTotal;
                const { bill: saved, source: saveSource } = await saveOtherBill(seedBill);
                setStorageSource(saveSource);
                setBills([saved]);
                localStorage.setItem(SEEDED_FLAG_KEY, 'true');
            } else {
                setBills(fetched);
            }
        } catch (err: any) {
            toast.error(err?.message || 'Failed to load Other Bills');
        } finally {
            setIsLoading(false);
        }
    };

    useEffect(() => {
        loadBills();
    }, []);

    const filteredBills = useMemo(() => {
        const q = searchQuery.trim().toLowerCase();
        return bills.filter((b) => {
            if (statusFilter !== 'ALL' && b.status !== statusFilter) return false;
            if (!q) return true;
            return (
                (b.invoiceNo || '').toLowerCase().includes(q) ||
                (b.seller?.name || '').toLowerCase().includes(q) ||
                (b.seller?.gstin || '').toLowerCase().includes(q) ||
                (b.billTo?.name || '').toLowerCase().includes(q) ||
                (b.billTo?.gstin || '').toLowerCase().includes(q) ||
                (b.ewayBillNo || '').toLowerCase().includes(q) ||
                (b.vehicleNo || '').toLowerCase().includes(q)
            );
        });
    }, [bills, searchQuery, statusFilter]);

    const stats = useMemo(() => {
        let totalValue = 0;
        let paidCount = 0;
        let pendingCount = 0;
        for (const b of bills) {
            const t = computeOtherBillTotals(b);
            totalValue += t.grandTotal;
            if (b.status === 'Paid') paidCount += 1;
            else pendingCount += 1;
        }
        return { count: bills.length, totalValue, paidCount, pendingCount };
    }, [bills]);

    const handleSave = async (billToSave: OtherBill, alsoDownloadPdf = false) => {
        if (!billToSave.invoiceNo.trim()) {
            toast.error('Please enter Invoice Number');
            return;
        }
        if (!billToSave.seller.name.trim()) {
            toast.error('Please enter Seller (Bill From) Name');
            return;
        }
        if (!billToSave.billTo.name.trim()) {
            toast.error('Please enter Buyer (Bill To) Name');
            return;
        }
        if (!billToSave.items || billToSave.items.length === 0) {
            toast.error('Please add at least one line item');
            return;
        }

        setIsSaving(true);
        const toastId = toast.loading(alsoDownloadPdf ? 'Saving bill & generating PDF...' : 'Saving bill...');
        try {
            const totals = computeOtherBillTotals(billToSave);
            const payload: OtherBill = {
                ...billToSave,
                totalAmount: totals.grandTotal,
                shipTo: billToSave.shipSameAsBillTo ? { ...billToSave.billTo } : billToSave.shipTo,
            };
            if (saveTimerRef.current) {
                clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
            }
            const { bill: saved, source } = await saveOtherBill(payload);
            setStorageSource(source);
            setBills((prev) => [saved, ...prev.filter((x) => x.id !== saved.id)]);
            hasDirtyChangesRef.current = false;
            writeActiveDraft(null);
            setPendingDraft(null);
            setAutoSaveState('saved');
            setLastAutoSavedAt(
                new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
            );
            setEditingBill(null);

            if (alsoDownloadPdf) {
                const fileName = downloadOtherBillPdf(saved, totals);
                toast.success(
                    source === 'supabase'
                        ? `Saved to DB & downloaded ${fileName}`
                        : `Saved locally & downloaded ${fileName}`,
                    { id: toastId }
                );
            } else {
                toast.success(
                    source === 'supabase' ? 'Bill saved to Supabase!' : 'Bill saved locally (run other_bills.sql for cloud sync)',
                    { id: toastId }
                );
            }
        } catch (err: any) {
            toast.error(err?.message || 'Failed to save bill', { id: toastId });
        } finally {
            setIsSaving(false);
        }
    };

    const handleDelete = async (bill: OtherBill) => {
        if (!window.confirm(`Delete bill "${bill.invoiceNo}"?`)) return;
        const toastId = toast.loading('Deleting bill...');
        try {
            const { source } = await deleteOtherBill(bill.id);
            setStorageSource(source);
            setBills((prev) => prev.filter((b) => b.id !== bill.id));
            if (pendingDraft?.id === bill.id) {
                writeActiveDraft(null);
                setPendingDraft(null);
            }
            toast.success('Bill deleted', { id: toastId });
        } catch (err: any) {
            toast.error(err?.message || 'Failed to delete bill', { id: toastId });
        }
    };

    const handleCloseEditor = async () => {
        if (saveTimerRef.current) {
            clearTimeout(saveTimerRef.current);
            saveTimerRef.current = null;
        }
        const current = editingBillRef.current;
        if (current && hasDirtyChangesRef.current) {
            await persistBillSilently(current);
        }
        setEditingBill(null);
    };

    const handlePreviewFromEditor = () => {
        if (!editingBill) return;
        if (hasDirtyChangesRef.current) {
            if (saveTimerRef.current) {
                clearTimeout(saveTimerRef.current);
                saveTimerRef.current = null;
            }
            void persistBillSilently(editingBill);
        }
        setPreviewBill(editingBill);
    };

    const handleDuplicate = (bill: OtherBill) => {
        const copy: OtherBill = {
            ...JSON.parse(JSON.stringify(bill)),
            id: generateUUID(),
            invoiceNo: `${bill.invoiceNo}-COPY`,
            invoiceDate: new Date().toISOString().split('T')[0],
            status: 'Draft',
            created_at: undefined,
            updated_at: undefined,
        };
        openBillInEditor(copy, true);
        toast.success('Duplicated & auto-saving into Other Bills');
    };

    const handleDownloadPdf = (bill: OtherBill) => {
        try {
            const totals = computeOtherBillTotals(bill);
            const filename = downloadOtherBillPdf(bill, totals);
            toast.success(`Downloaded ${filename}`);
        } catch (err: any) {
            console.error('PDF generation failed:', err);
            toast.error(err?.message || 'PDF generation failed');
        }
    };

    const handlePrint = () => {
        let styleEl = document.getElementById('other-bill-print-style') as HTMLStyleElement;
        if (!styleEl) {
            styleEl = document.createElement('style');
            styleEl.id = 'other-bill-print-style';
            document.head.appendChild(styleEl);
        }
        styleEl.innerHTML = `
            @media print {
                @page { size: A4 portrait; margin: 5mm; }
                #print-root { width: 100%; display: block !important; }
                .printable-area { width: 100% !important; max-width: 100% !important; padding: 0 !important; }
            }
        `;
        window.print();
    };

    const updateEditingField = <K extends keyof OtherBill>(key: K, value: OtherBill[K]) => {
        hasDirtyChangesRef.current = true;
        setEditingBill((prev) => (prev ? { ...prev, [key]: value } : prev));
    };

    const updatePartyField = (section: 'seller' | 'billTo' | 'shipTo', field: keyof OtherBillParty, value: string) => {
        hasDirtyChangesRef.current = true;
        setEditingBill((prev) => {
            if (!prev) return prev;
            const nextParty = { ...prev[section], [field]: value };
            const updated: OtherBill = { ...prev, [section]: nextParty };
            if (section === 'billTo' && prev.shipSameAsBillTo) {
                updated.shipTo = { ...nextParty };
            }
            return updated;
        });
    };

    const updateItem = (itemId: string, field: keyof OtherBillItem, value: any) => {
        hasDirtyChangesRef.current = true;
        setEditingBill((prev) => {
            if (!prev) return prev;
            return {
                ...prev,
                items: prev.items.map((item) => (item.id === itemId ? { ...item, [field]: value } : item)),
            };
        });
    };

    const addItemRow = (preset?: Partial<OtherBillItem>) => {
        hasDirtyChangesRef.current = true;
        setEditingBill((prev) => {
            if (!prev) return prev;
            const newItem: OtherBillItem = {
                id: generateUUID(),
                name: preset?.name || '',
                description: preset?.description || '',
                hsnSac: preset?.hsnSac || '48191010',
                qty: preset?.qty ?? 1,
                unit: preset?.unit || 'PCS',
                rate: preset?.rate ?? 0,
                gstRate: preset?.gstRate ?? 5,
            };
            return { ...prev, items: [...prev.items, newItem] };
        });
    };

    const removeItemRow = (itemId: string) => {
        hasDirtyChangesRef.current = true;
        setEditingBill((prev) => {
            if (!prev) return prev;
            if (prev.items.length <= 1) {
                toast.error('At least 1 item is required');
                return prev;
            }
            return { ...prev, items: prev.items.filter((i) => i.id !== itemId) };
        });
    };

    const swapSellerBuyer = () => {
        hasDirtyChangesRef.current = true;
        setEditingBill((prev) => {
            if (!prev) return prev;
            const nextSeller = { ...prev.billTo };
            const nextBuyer = { ...prev.seller };
            return {
                ...prev,
                seller: nextSeller,
                billTo: nextBuyer,
                shipTo: prev.shipSameAsBillTo ? { ...nextBuyer } : prev.shipTo,
                logoInitials: getCompanyInitials(nextSeller.name),
            };
        });
        toast.success('Swapped Seller ↔ Buyer');
    };

    const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>, target: 'logoDataUrl' | 'signatureDataUrl') => {
        const file = e.target.files?.[0];
        if (!file) return;
        if (file.size > 1.5 * 1024 * 1024) {
            toast.error('Please upload an image under 1.5 MB');
            return;
        }
        try {
            const dataUrl = await readFileAsDataUrl(file);
            updateEditingField(target, dataUrl);
            toast.success(target === 'logoDataUrl' ? 'Logo attached!' : 'Signature/Stamp attached!');
        } catch (err: any) {
            toast.error(err?.message || 'Image upload failed');
        }
    };

    const editingTotals = useMemo(() => (editingBill ? computeOtherBillTotals(editingBill) : null), [editingBill]);

    // Print portal (only mounted when previewing)
    const printRoot = typeof document !== 'undefined' ? document.getElementById('print-root') : null;

    return (
        <div className="space-y-4 sm:space-y-6 animate-fadeIn max-w-full overflow-x-hidden">
            {/* Print Portal */}
            {previewBill && printRoot && createPortal(<TaxInvoiceSheet bill={previewBill} />, printRoot)}

            {/* Header Banner */}
            <div className="p-4 sm:p-6 rounded-2xl bg-gradient-to-r from-indigo-900/70 via-slate-900/95 to-sky-900/60 border border-sky-400/25 shadow-2xl flex flex-col lg:flex-row lg:items-center justify-between gap-3 sm:gap-4">
                <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                        <div className="p-2 rounded-xl bg-sky-500/20 border border-sky-400/30 text-sky-300 flex-shrink-0">
                            <DocumentTextIcon className="w-4 h-4 sm:w-5 sm:h-5" />
                        </div>
                        <h2 className="text-base sm:text-xl font-black text-white tracking-tight">
                            Other Bills — Tax Invoices
                        </h2>
                        <span
                            className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${
                                storageSource === 'supabase'
                                    ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                                    : 'bg-amber-500/20 text-amber-300 border-amber-500/30'
                            }`}
                        >
                            {storageSource === 'supabase' ? 'Cloud Synced' : 'Local Backup'}
                        </span>
                    </div>
                    <p className="text-[11px] sm:text-xs text-slate-300 mt-1.5 leading-relaxed">
                        Create, save &amp; download vector A4 PDFs (Aerotek layout + MGEPL HSN summary). Pre-loaded with{' '}
                        <span className="font-bold text-sky-300">VISTAAR ENTERPRISES</span> (
                        <span className="font-mono text-white">06AAIFV5299A1Z0</span> ·{' '}
                        <span className="font-mono text-white break-all">reachvistaar@gmail.com</span>) · HSN{' '}
                        <span className="font-mono text-amber-300">48191010 / 9965</span>.
                    </p>
                </div>

                <div className="grid grid-cols-2 sm:flex sm:flex-wrap items-center gap-2">
                    <button
                        onClick={() => openBillInEditor(buildBlankBill(bills.length), true)}
                        className="flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-400 hover:to-indigo-500 text-white text-xs font-black shadow-lg cursor-pointer transition-all"
                    >
                        <PlusIcon className="w-4 h-4 flex-shrink-0" /> <span>New Bill</span>
                    </button>
                    <button
                        onClick={loadBills}
                        className="flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 text-xs font-bold cursor-pointer sm:order-last"
                        title="Refresh"
                    >
                        <RefreshIcon className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`} />
                        <span className="sm:hidden">Refresh</span>
                    </button>
                    <button
                        onClick={() => openBillInEditor(buildVistaarPresetBill(), true)}
                        className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-emerald-600/20 hover:bg-emerald-600/30 border border-emerald-400/30 text-emerald-200 text-[11px] sm:text-xs font-bold cursor-pointer transition-all"
                    >
                        <DocumentTextIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" /> <span className="truncate">Vistaar Preset</span>
                    </button>
                    <button
                        onClick={() => openBillInEditor(buildMgeplPresetBill(), true)}
                        className="flex items-center justify-center gap-1.5 px-2.5 sm:px-3 py-2 rounded-xl bg-violet-600/20 hover:bg-violet-600/30 border border-violet-400/30 text-violet-200 text-[11px] sm:text-xs font-bold cursor-pointer transition-all"
                    >
                        <DocumentTextIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 flex-shrink-0" /> <span className="truncate">MGEPL Preset</span>
                    </button>
                </div>
            </div>

            {storageSource === 'local' && (
                <div className="px-4 py-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2">
                    <InfoIcon className="w-4 h-4 mt-0.5 flex-shrink-0" />
                    <span>
                        Bills are currently saved safely in your browser storage. To sync across devices in Supabase, run{' '}
                        <code className="font-mono bg-slate-950/60 px-1.5 py-0.5 rounded text-amber-100">other_bills.sql</code> once in
                        your Supabase SQL Editor.
                    </span>
                </div>
            )}

            {/* Restore interrupted draft banner */}
            {!editingBill && pendingDraft && (
                <div className="px-4 py-3 rounded-xl bg-sky-500/15 border border-sky-400/35 text-sky-100 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
                    <div className="flex items-start gap-2">
                        <CheckCircleIcon className="w-4 h-4 mt-0.5 text-sky-300 flex-shrink-0" />
                        <span>
                            Unsaved draft found for{' '}
                            <span className="font-mono font-bold text-white">{pendingDraft.invoiceNo || 'New Bill'}</span>
                            {pendingDraft.seller?.name ? ` (${pendingDraft.seller.name})` : ''}. Continue editing?
                        </span>
                    </div>
                    <div className="flex items-center gap-2 flex-shrink-0">
                        <button
                            type="button"
                            onClick={() => openBillInEditor(pendingDraft, true)}
                            className="px-3 py-1.5 rounded-lg bg-sky-500 hover:bg-sky-400 text-white font-bold cursor-pointer"
                        >
                            Resume Draft
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                writeActiveDraft(null);
                                setPendingDraft(null);
                            }}
                            className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 font-semibold cursor-pointer"
                        >
                            Discard
                        </button>
                    </div>
                </div>
            )}

            {/* Quick KPI Stats */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
                <StatCard label="Total Saved Bills" value={String(stats.count)} accent="from-sky-500/20 to-blue-600/10 text-sky-300" />
                <StatCard
                    label="Total Bill Value"
                    value={`₹${formatINR(stats.totalValue)}`}
                    accent="from-emerald-500/20 to-teal-600/10 text-emerald-300"
                />
                <StatCard label="Paid Bills" value={String(stats.paidCount)} accent="from-indigo-500/20 to-violet-600/10 text-indigo-300" />
                <StatCard
                    label="Draft / Issued / Unpaid"
                    value={String(stats.pendingCount)}
                    accent="from-amber-500/20 to-orange-600/10 text-amber-300"
                />
            </div>

            {/* EDITOR MODE */}
            {editingBill && editingTotals ? (
                <div className="p-5 sm:p-6 rounded-2xl bg-slate-900/90 border border-white/10 shadow-2xl space-y-6">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-white/10 pb-4">
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-base sm:text-lg font-black text-white flex items-center gap-2">
                                    <PencilIcon className="w-4 h-4 text-sky-400" />
                                    {bills.some((b) => b.id === editingBill.id) ? 'Edit Tax Invoice' : 'Create Tax Invoice'} —{' '}
                                    <span className="font-mono text-sky-300">{editingBill.invoiceNo || 'New'}</span>
                                </h3>
                                {/* Live Auto-Save Status Pill */}
                                {autoSaveState === 'saving' && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 text-amber-200 border border-amber-400/30">
                                        <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-ping" />
                                        Auto-saving...
                                    </span>
                                )}
                                {autoSaveState === 'saved' && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-200 border border-emerald-400/30">
                                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                        Auto-saved {storageSource === 'supabase' ? '(Cloud)' : '(Local)'}
                                        {lastAutoSavedAt ? ` · ${lastAutoSavedAt}` : ''}
                                    </span>
                                )}
                                {autoSaveState === 'draft' && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-sky-500/20 text-sky-200 border border-sky-400/30">
                                        Draft saved locally (add Invoice# &amp; Seller to save bill)
                                    </span>
                                )}
                                {autoSaveState === 'error' && (
                                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/20 text-rose-200 border border-rose-400/30">
                                        Saved locally (offline backup)
                                    </span>
                                )}
                            </div>
                            <p className="text-xs text-slate-400 mt-0.5">
                                Every change is automatically saved in Other Bills and reflected live in Preview &amp; PDF export.
                            </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <button
                                onClick={swapSellerBuyer}
                                className="px-3 py-1.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/30 text-amber-200 text-xs font-bold cursor-pointer"
                            >
                                ⇄ Swap Seller ↔ Buyer
                            </button>
                            <button
                                onClick={handlePreviewFromEditor}
                                className="flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold cursor-pointer"
                            >
                                <EyeIcon className="w-4 h-4" /> Preview
                            </button>
                            <button
                                onClick={handleCloseEditor}
                                className="flex items-center gap-1 px-3 py-1.5 rounded-xl bg-slate-700/80 hover:bg-slate-600 text-white text-xs font-bold cursor-pointer"
                            >
                                <CloseIcon className="w-4 h-4" /> Done / Close
                            </button>
                        </div>
                    </div>

                    {/* Section 1: Invoice Meta & Tax Controls */}
                    <div className="p-4 rounded-xl bg-slate-950/60 border border-white/10 space-y-4">
                        <h4 className="text-xs font-black uppercase tracking-wider text-sky-300">1. Invoice Details &amp; Transport Info</h4>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 text-xs">
                            <InputField label="Invoice# *" value={editingBill.invoiceNo} onChange={(v) => updateEditingField('invoiceNo', v)} />
                            <InputField
                                label="Invoice Date *"
                                type="date"
                                value={editingBill.invoiceDate}
                                onChange={(v) => updateEditingField('invoiceDate', v)}
                            />
                            <InputField
                                label="Place Of Supply"
                                placeholder="e.g. Haryana (06)"
                                value={editingBill.placeOfSupply || ''}
                                onChange={(v) => updateEditingField('placeOfSupply', v)}
                            />
                            <div>
                                <label className="block text-slate-300 font-bold mb-1">Status</label>
                                <select
                                    value={editingBill.status}
                                    onChange={(e) => updateEditingField('status', e.target.value as OtherBill['status'])}
                                    className="w-full px-3 py-2 bg-slate-900 border border-white/10 rounded-xl text-white focus:outline-none focus:border-sky-500"
                                >
                                    <option value="Draft">Draft</option>
                                    <option value="Issued">Issued</option>
                                    <option value="Paid">Paid</option>
                                    <option value="Unpaid">Unpaid</option>
                                </select>
                            </div>
                            <InputField label="Terms" value={editingBill.terms || ''} onChange={(v) => updateEditingField('terms', v)} />
                            <InputField
                                label="Due Date"
                                type="date"
                                value={editingBill.dueDate || ''}
                                onChange={(v) => updateEditingField('dueDate', v)}
                            />
                            <InputField label="P.O.#" value={editingBill.poNo || ''} onChange={(v) => updateEditingField('poNo', v)} />
                            <InputField
                                label="Reference No. & Date"
                                value={editingBill.referenceNo || ''}
                                onChange={(v) => updateEditingField('referenceNo', v)}
                            />
                            <InputField
                                label="e-Way Bill No."
                                value={editingBill.ewayBillNo || ''}
                                onChange={(v) => updateEditingField('ewayBillNo', v)}
                            />
                            <InputField
                                label="LR / BL No. & Date"
                                value={editingBill.lrNo || ''}
                                onChange={(v) => updateEditingField('lrNo', v)}
                            />
                            <InputField
                                label="Motor Vehicle No."
                                value={editingBill.vehicleNo || ''}
                                onChange={(v) => updateEditingField('vehicleNo', v)}
                            />
                            <InputField
                                label="Destination"
                                value={editingBill.destination || ''}
                                onChange={(v) => updateEditingField('destination', v)}
                            />
                            <InputField
                                label="Dispatched Through"
                                value={editingBill.dispatchedThrough || ''}
                                onChange={(v) => updateEditingField('dispatchedThrough', v)}
                            />
                            <InputField
                                label="Transporter Name"
                                value={editingBill.transporterName || ''}
                                onChange={(v) => updateEditingField('transporterName', v)}
                            />
                            <InputField
                                label="Transporter ID"
                                value={editingBill.transporterId || ''}
                                onChange={(v) => updateEditingField('transporterId', v)}
                            />
                            <InputField
                                label="Ack No. (optional)"
                                value={editingBill.ackNo || ''}
                                onChange={(v) => updateEditingField('ackNo', v)}
                            />
                            <div className="sm:col-span-2 lg:col-span-4">
                                <InputField
                                    label="IRN (optional e-Invoice hash)"
                                    value={editingBill.irn || ''}
                                    onChange={(v) => updateEditingField('irn', v)}
                                />
                            </div>
                        </div>
                    </div>

                    {/* Section 2: Bill From (Seller), Bill To, Ship To */}
                    <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                        {/* Seller */}
                        <div className="p-4 rounded-xl bg-slate-950/60 border border-white/10 space-y-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                                <h4 className="font-black uppercase tracking-wider text-emerald-300">2. Bill From (Seller)</h4>
                                <div className="flex gap-1">
                                    <button
                                        type="button"
                                        onClick={() => updateEditingField('seller', { ...VISTAAR_PARTY })}
                                        className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[10px] font-bold hover:bg-emerald-500/30 cursor-pointer"
                                    >
                                        Vistaar
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => updateEditingField('seller', { ...MGEPL_PARTY })}
                                        className="px-2 py-0.5 rounded bg-violet-500/20 text-violet-200 text-[10px] font-bold hover:bg-violet-500/30 cursor-pointer"
                                    >
                                        MGEPL
                                    </button>
                                </div>
                            </div>
                            <PartyEditorFields party={editingBill.seller} onChange={(f, v) => updatePartyField('seller', f, v)} />
                            <div className="grid grid-cols-2 gap-2 pt-1">
                                <InputField
                                    label="Logo Badge Initials"
                                    placeholder="VE"
                                    value={editingBill.logoInitials || ''}
                                    onChange={(v) => updateEditingField('logoInitials', v)}
                                />
                                <InputField
                                    label="Signatory Title"
                                    placeholder="Authorised Signatory"
                                    value={editingBill.signatoryName || ''}
                                    onChange={(v) => updateEditingField('signatoryName', v)}
                                />
                            </div>
                            <div className="flex flex-wrap gap-2 pt-1">
                                <label className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 cursor-pointer text-[11px] font-semibold">
                                    <UploadIcon className="w-3.5 h-3.5" /> {editingBill.logoDataUrl ? 'Change Logo' : 'Upload Logo'}
                                    <input type="file" accept="image/*" className="hidden" onChange={(e) => handleImageUpload(e, 'logoDataUrl')} />
                                </label>
                                {editingBill.logoDataUrl && (
                                    <button
                                        type="button"
                                        onClick={() => updateEditingField('logoDataUrl', undefined)}
                                        className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-200 text-[10px] font-bold cursor-pointer"
                                    >
                                        Remove Logo
                                    </button>
                                )}
                                <label className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-slate-200 cursor-pointer text-[11px] font-semibold">
                                    <UploadIcon className="w-3.5 h-3.5" />{' '}
                                    {editingBill.signatureDataUrl ? 'Change Stamp/Sign' : 'Upload Stamp/Sign'}
                                    <input
                                        type="file"
                                        accept="image/*"
                                        className="hidden"
                                        onChange={(e) => handleImageUpload(e, 'signatureDataUrl')}
                                    />
                                </label>
                                {editingBill.signatureDataUrl && (
                                    <button
                                        type="button"
                                        onClick={() => updateEditingField('signatureDataUrl', undefined)}
                                        className="px-2 py-1 rounded-lg bg-rose-500/20 text-rose-200 text-[10px] font-bold cursor-pointer"
                                    >
                                        Remove Sign
                                    </button>
                                )}
                            </div>
                        </div>

                        {/* Bill To */}
                        <div className="p-4 rounded-xl bg-slate-950/60 border border-white/10 space-y-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                                <h4 className="font-black uppercase tracking-wider text-sky-300">3. Bill To (Buyer)</h4>
                                <div className="flex gap-1">
                                    <button
                                        type="button"
                                        onClick={() => {
                                            updateEditingField('billTo', { ...MR_PACKAGING_BILL_TO });
                                            updateEditingField('shipTo', { ...MR_PACKAGING_SHIP_TO });
                                            updateEditingField('shipSameAsBillTo', false);
                                        }}
                                        className="px-2 py-0.5 rounded bg-sky-500/20 text-sky-200 text-[10px] font-bold hover:bg-sky-500/30 cursor-pointer"
                                    >
                                        M.R Pkg
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => updateEditingField('billTo', { ...VISTAAR_PARTY })}
                                        className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-200 text-[10px] font-bold hover:bg-emerald-500/30 cursor-pointer"
                                    >
                                        Vistaar
                                    </button>
                                </div>
                            </div>
                            <PartyEditorFields party={editingBill.billTo} onChange={(f, v) => updatePartyField('billTo', f, v)} />
                        </div>

                        {/* Ship To */}
                        <div className="p-4 rounded-xl bg-slate-950/60 border border-white/10 space-y-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                                <h4 className="font-black uppercase tracking-wider text-violet-300">4. Ship To (Consignee)</h4>
                                <label className="flex items-center gap-1.5 text-[11px] text-slate-300 cursor-pointer font-semibold">
                                    <input
                                        type="checkbox"
                                        checked={!!editingBill.shipSameAsBillTo}
                                        onChange={(e) => {
                                            const checked = e.target.checked;
                                            updateEditingField('shipSameAsBillTo', checked);
                                            if (checked) updateEditingField('shipTo', { ...editingBill.billTo });
                                        }}
                                    />
                                    Same as Bill To
                                </label>
                            </div>
                            {editingBill.shipSameAsBillTo ? (
                                <div className="p-4 rounded-lg bg-slate-900/70 border border-dashed border-white/15 text-slate-400 text-xs">
                                    Using the exact same address &amp; GSTIN as Bill To. Uncheck above to enter a different delivery address.
                                </div>
                            ) : (
                                <PartyEditorFields party={editingBill.shipTo} onChange={(f, v) => updatePartyField('shipTo', f, v)} />
                            )}
                        </div>
                    </div>

                    {/* Section 5: Line Items + Tax Options */}
                    <div className="p-4 rounded-xl bg-slate-950/60 border border-white/10 space-y-4">
                        <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                            <h4 className="text-xs font-black uppercase tracking-wider text-amber-300">5. Line Items &amp; HSN/SAC</h4>
                            <div className="flex flex-wrap items-center gap-3 text-xs">
                                <select
                                    value={editingBill.taxMode}
                                    onChange={(e) => updateEditingField('taxMode', e.target.value as OtherBill['taxMode'])}
                                    className="px-3 py-1.5 bg-slate-900 border border-white/15 rounded-lg text-white font-semibold"
                                >
                                    <option value="CGST_SGST">CGST + SGST (Intra-State)</option>
                                    <option value="IGST">IGST (Inter-State)</option>
                                    <option value="NONE">No GST (Bill of Supply)</option>
                                </select>
                                <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer font-semibold">
                                    <input
                                        type="checkbox"
                                        checked={editingBill.autoRoundOff}
                                        onChange={(e) => updateEditingField('autoRoundOff', e.target.checked)}
                                    />
                                    Auto Round Off
                                </label>
                                <label className="flex items-center gap-1.5 text-slate-300 cursor-pointer font-semibold">
                                    <input
                                        type="checkbox"
                                        checked={editingBill.showHsnSummary}
                                        onChange={(e) => updateEditingField('showHsnSummary', e.target.checked)}
                                    />
                                    Show HSN Summary Table
                                </label>
                            </div>
                        </div>

                        <div className="overflow-x-auto">
                            <table className="w-full text-xs text-left min-w-[820px]">
                                <thead>
                                    <tr className="text-slate-400 border-b border-white/10">
                                        <th className="py-2 pr-2 w-8">#</th>
                                        <th className="py-2 px-2">Item Name &amp; Description</th>
                                        <th className="py-2 px-2 w-28">HSN/SAC</th>
                                        <th className="py-2 px-2 w-24 text-right">Qty</th>
                                        <th className="py-2 px-2 w-20">Unit</th>
                                        <th className="py-2 px-2 w-28 text-right">Rate (₹)</th>
                                        {editingBill.taxMode !== 'NONE' && <th className="py-2 px-2 w-20 text-right">GST %</th>}
                                        <th className="py-2 px-2 w-28 text-right">Taxable</th>
                                        <th className="py-2 pl-2 w-10"></th>
                                    </tr>
                                </thead>
                                <tbody className="divide-y divide-white/5">
                                    {editingBill.items.map((item, idx) => {
                                        const computed = editingTotals.items[idx];
                                        return (
                                            <tr key={item.id} className="align-top">
                                                <td className="py-2.5 pr-2 text-slate-500 font-bold">{idx + 1}</td>
                                                <td className="py-2 px-2 space-y-1">
                                                    <input
                                                        type="text"
                                                        value={item.name}
                                                        onChange={(e) => updateItem(item.id, 'name', e.target.value)}
                                                        placeholder="Item name (e.g. Corrugated Box 570x390x200)"
                                                        className="w-full px-2.5 py-1.5 bg-slate-900 border border-white/10 rounded-lg text-white font-semibold"
                                                    />
                                                    <input
                                                        type="text"
                                                        value={item.description || ''}
                                                        onChange={(e) => updateItem(item.id, 'description', e.target.value)}
                                                        placeholder="Optional description / specs"
                                                        className="w-full px-2.5 py-1 bg-slate-900/60 border border-white/5 rounded-lg text-slate-300 text-[11px]"
                                                    />
                                                </td>
                                                <td className="py-2 px-2">
                                                    <input
                                                        type="text"
                                                        value={item.hsnSac}
                                                        onChange={(e) => updateItem(item.id, 'hsnSac', e.target.value)}
                                                        className="w-full px-2 py-1.5 bg-slate-900 border border-white/10 rounded-lg text-amber-300 font-mono"
                                                    />
                                                </td>
                                                <td className="py-2 px-2">
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={item.qty}
                                                        onChange={(e) => updateItem(item.id, 'qty', parseFloat(e.target.value) || 0)}
                                                        className="w-full px-2 py-1.5 bg-slate-900 border border-white/10 rounded-lg text-white text-right font-mono"
                                                    />
                                                </td>
                                                <td className="py-2 px-2">
                                                    <input
                                                        type="text"
                                                        value={item.unit}
                                                        onChange={(e) => updateItem(item.id, 'unit', e.target.value)}
                                                        placeholder="PCS"
                                                        className="w-full px-2 py-1.5 bg-slate-900 border border-white/10 rounded-lg text-slate-200"
                                                    />
                                                </td>
                                                <td className="py-2 px-2">
                                                    <input
                                                        type="number"
                                                        step="any"
                                                        value={item.rate}
                                                        onChange={(e) => updateItem(item.id, 'rate', parseFloat(e.target.value) || 0)}
                                                        className="w-full px-2 py-1.5 bg-slate-900 border border-white/10 rounded-lg text-white text-right font-mono"
                                                    />
                                                </td>
                                                {editingBill.taxMode !== 'NONE' && (
                                                    <td className="py-2 px-2">
                                                        <input
                                                            type="number"
                                                            step="any"
                                                            value={item.gstRate}
                                                            onChange={(e) => updateItem(item.id, 'gstRate', parseFloat(e.target.value) || 0)}
                                                            className="w-full px-2 py-1.5 bg-slate-900 border border-white/10 rounded-lg text-sky-300 text-right font-mono"
                                                        />
                                                    </td>
                                                )}
                                                <td className="py-2.5 px-2 text-right font-mono font-bold text-emerald-300">
                                                    {formatINR(computed?.taxableAmount || 0)}
                                                </td>
                                                <td className="py-2 pl-2 text-right">
                                                    <button
                                                        type="button"
                                                        onClick={() => removeItemRow(item.id)}
                                                        className="p-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 text-rose-300 cursor-pointer"
                                                    >
                                                        <TrashIcon className="w-3.5 h-3.5" />
                                                    </button>
                                                </td>
                                            </tr>
                                        );
                                    })}
                                </tbody>
                            </table>
                        </div>

                        <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                                type="button"
                                onClick={() => addItemRow({ hsnSac: '48191010', unit: 'PCS', gstRate: 5 })}
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-sky-500/20 hover:bg-sky-500/30 border border-sky-400/30 text-sky-200 text-xs font-bold cursor-pointer"
                            >
                                <PlusIcon className="w-3.5 h-3.5" /> Add Box / Item (HSN 48191010)
                            </button>
                            <button
                                type="button"
                                onClick={() =>
                                    addItemRow({ name: 'Freight Charges (Sale)', hsnSac: '9965', qty: 1, unit: 'Lot', rate: 0, gstRate: 5 })
                                }
                                className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/30 text-amber-200 text-xs font-bold cursor-pointer"
                            >
                                <PlusIcon className="w-3.5 h-3.5" /> Add Freight (SAC 9965)
                            </button>
                        </div>
                    </div>

                    {/* Section 6: Notes, Bank Details, Terms & Live Totals */}
                    <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
                        <div className="lg:col-span-7 p-4 rounded-xl bg-slate-950/60 border border-white/10 space-y-3 text-xs">
                            <h4 className="font-black uppercase tracking-wider text-indigo-300">6. Bank Details, Notes &amp; Terms</h4>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                                <InputField
                                    label="Bank Name"
                                    value={editingBill.bankDetails.bankName}
                                    onChange={(v) => updateEditingField('bankDetails', { ...editingBill.bankDetails, bankName: v })}
                                />
                                <InputField
                                    label="Account Number"
                                    value={editingBill.bankDetails.accountNumber}
                                    onChange={(v) => updateEditingField('bankDetails', { ...editingBill.bankDetails, accountNumber: v })}
                                />
                                <InputField
                                    label="IFSC Code"
                                    value={editingBill.bankDetails.ifscCode}
                                    onChange={(v) => updateEditingField('bankDetails', { ...editingBill.bankDetails, ifscCode: v })}
                                />
                                <InputField
                                    label="Branch"
                                    value={editingBill.bankDetails.branch}
                                    onChange={(v) => updateEditingField('bankDetails', { ...editingBill.bankDetails, branch: v })}
                                />
                            </div>
                            <div>
                                <label className="block text-slate-300 font-bold mb-1">Notes</label>
                                <textarea
                                    rows={2}
                                    value={editingBill.notes || ''}
                                    onChange={(e) => updateEditingField('notes', e.target.value)}
                                    className="w-full px-3 py-2 bg-slate-900 border border-white/10 rounded-xl text-white focus:outline-none focus:border-sky-500"
                                />
                            </div>
                            <div>
                                <label className="block text-slate-300 font-bold mb-1">Terms &amp; Conditions</label>
                                <textarea
                                    rows={3}
                                    value={editingBill.termsAndConditions || ''}
                                    onChange={(e) => updateEditingField('termsAndConditions', e.target.value)}
                                    className="w-full px-3 py-2 bg-slate-900 border border-white/10 rounded-xl text-white focus:outline-none focus:border-sky-500"
                                />
                            </div>
                        </div>

                        <div className="lg:col-span-5 p-4 rounded-xl bg-gradient-to-br from-slate-950 to-indigo-950/50 border border-indigo-400/20 flex flex-col justify-between space-y-4">
                            <div className="space-y-2 text-xs">
                                <h4 className="font-black uppercase tracking-wider text-emerald-300 mb-2">Live Bill Summary</h4>
                                <div className="flex justify-between text-slate-300">
                                    <span>Sub Total (Taxable)</span>
                                    <span className="font-mono font-bold text-white">₹{formatINR(editingTotals.subTotal)}</span>
                                </div>
                                {editingBill.taxMode === 'CGST_SGST' && (
                                    <>
                                        <div className="flex justify-between text-slate-300">
                                            <span>Total CGST</span>
                                            <span className="font-mono text-sky-300">₹{formatINR(editingTotals.totalCgst)}</span>
                                        </div>
                                        <div className="flex justify-between text-slate-300">
                                            <span>Total SGST</span>
                                            <span className="font-mono text-sky-300">₹{formatINR(editingTotals.totalSgst)}</span>
                                        </div>
                                    </>
                                )}
                                {editingBill.taxMode === 'IGST' && (
                                    <div className="flex justify-between text-slate-300">
                                        <span>Total IGST</span>
                                        <span className="font-mono text-sky-300">₹{formatINR(editingTotals.totalIgst)}</span>
                                    </div>
                                )}
                                <div className="flex justify-between items-center text-slate-300">
                                    <span>Round Off</span>
                                    {editingBill.autoRoundOff ? (
                                        <span className="font-mono text-amber-300">
                                            {editingTotals.roundOff < 0
                                                ? `(-)₹${formatINR(Math.abs(editingTotals.roundOff))}`
                                                : `₹${formatINR(editingTotals.roundOff)}`}
                                        </span>
                                    ) : (
                                        <input
                                            type="number"
                                            step="0.01"
                                            value={editingBill.manualRoundOff || 0}
                                            onChange={(e) => updateEditingField('manualRoundOff', parseFloat(e.target.value) || 0)}
                                            className="w-24 px-2 py-1 bg-slate-900 border border-white/15 rounded text-right font-mono text-amber-300"
                                        />
                                    )}
                                </div>
                                <div className="pt-2 border-t border-white/15 flex justify-between text-base font-black text-white">
                                    <span>Grand Total</span>
                                    <span className="font-mono text-emerald-300">₹{formatINR(editingTotals.grandTotal)}</span>
                                </div>
                                <div className="text-[11px] italic text-slate-400">{amountToINRWords(editingTotals.grandTotal, false)}</div>

                                {editingBill.status !== 'Paid' && (
                                    <div className="pt-2">
                                        <InputField
                                            label="Advance / Paid Amount (₹)"
                                            type="number"
                                            value={String(editingBill.paidAmount ?? 0)}
                                            onChange={(v) => updateEditingField('paidAmount', parseFloat(v) || 0)}
                                        />
                                    </div>
                                )}

                                {editingBill.showHsnSummary && editingTotals.hsnSummary.length > 0 && editingBill.taxMode !== 'NONE' && (
                                    <div className="pt-2 border-t border-white/10">
                                        <div className="text-[10px] font-bold uppercase text-slate-400 mb-1">HSN/SAC Breakdown</div>
                                        <div className="space-y-1 text-[11px] font-mono">
                                            {editingTotals.hsnSummary.map((h, i) => (
                                                <div key={`${h.hsnSac}-${i}`} className="flex justify-between text-slate-300">
                                                    <span>HSN {h.hsnSac}</span>
                                                    <span>
                                                        ₹{formatINR(h.taxableValue)} + tax ₹{formatINR(h.totalTax)}
                                                    </span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-col gap-2 pt-2">
                                <button
                                    type="button"
                                    disabled={isSaving}
                                    onClick={() => handleSave(editingBill, true)}
                                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-sm font-black shadow-lg flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                                >
                                    <DownloadIcon className="w-4 h-4" /> Save Bill &amp; Download PDF
                                </button>
                                <div className="grid grid-cols-2 gap-2">
                                    <button
                                        type="button"
                                        disabled={isSaving}
                                        onClick={() => handleSave(editingBill, false)}
                                        className="py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                                    >
                                        <SaveIcon className="w-4 h-4" /> Save Only
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handlePreviewFromEditor}
                                        className="py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer"
                                    >
                                        <EyeIcon className="w-4 h-4" /> Preview Sheet
                                    </button>
                                </div>
                            </div>
                        </div>
                    </div>
                </div>
            ) : (
                /* SAVED BILLS LIST */
                <div className="p-4 sm:p-6 rounded-2xl bg-slate-900/80 border border-white/10 shadow-2xl space-y-4">
                    <div className="flex flex-col sm:flex-row gap-3 justify-between">
                        <div className="relative flex-1 max-w-md">
                            <SearchIcon className="w-4 h-4 absolute left-3 top-3 text-slate-400" />
                            <input
                                type="text"
                                value={searchQuery}
                                onChange={(e) => setSearchQuery(e.target.value)}
                                placeholder="Search Invoice#, Seller, Buyer, GSTIN, e-Way Bill, Vehicle..."
                                className="w-full pl-9 pr-3 py-2 bg-slate-950 border border-white/10 rounded-xl text-white text-xs focus:outline-none focus:border-sky-500"
                            />
                        </div>
                        <div className="flex items-center gap-1.5 overflow-x-auto">
                            {(['ALL', 'Draft', 'Issued', 'Paid', 'Unpaid'] as const).map((st) => (
                                <button
                                    key={st}
                                    onClick={() => setStatusFilter(st)}
                                    className={`px-3 py-1.5 rounded-lg text-xs font-bold cursor-pointer transition-all ${
                                        statusFilter === st
                                            ? 'bg-sky-600 text-white'
                                            : 'bg-white/5 text-slate-400 hover:text-white hover:bg-white/10'
                                    }`}
                                >
                                    {st}
                                </button>
                            ))}
                        </div>
                    </div>

                    {isLoading ? (
                        <div className="py-16 text-center text-slate-400 text-sm">Loading Other Bills...</div>
                    ) : filteredBills.length === 0 ? (
                        <div className="py-16 text-center space-y-3">
                            <DocumentTextIcon className="w-10 h-10 text-slate-600 mx-auto" />
                            <p className="text-slate-300 font-bold text-sm">No matching bills found</p>
                            <p className="text-xs text-slate-500">Click "New Bill" or load one of the ready presets above.</p>
                        </div>
                    ) : (
                        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                            {filteredBills.map((bill) => {
                                const totals = computeOtherBillTotals(bill);
                                const hsnList = Array.from(new Set(bill.items.map((i) => i.hsnSac).filter(Boolean))).join(', ');
                                return (
                                    <div
                                        key={bill.id}
                                        className="p-4 rounded-2xl bg-slate-950/70 border border-white/10 hover:border-sky-400/40 transition-all space-y-3"
                                    >
                                        <div className="flex items-start justify-between gap-3">
                                            <div className="min-w-0">
                                                <div className="flex items-center gap-2 flex-wrap">
                                                    <span className="font-mono font-black text-sky-300 text-sm">{bill.invoiceNo}</span>
                                                    <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold border ${statusBadge(bill.status)}`}>
                                                        {bill.status}
                                                    </span>
                                                </div>
                                                <div className="text-xs text-slate-400 mt-0.5">
                                                    Date: <span className="text-slate-200">{formatBillDate(bill.invoiceDate)}</span>
                                                    {bill.ewayBillNo && (
                                                        <>
                                                            {' '}
                                                            · EWB: <span className="font-mono text-slate-200">{bill.ewayBillNo}</span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                            <div className="text-right flex-shrink-0">
                                                <div className="text-lg font-black font-mono text-emerald-300">
                                                    ₹{formatINR(totals.grandTotal)}
                                                </div>
                                                <div className="text-[10px] text-slate-400">
                                                    {bill.taxMode === 'CGST_SGST' ? 'CGST+SGST' : bill.taxMode === 'IGST' ? 'IGST' : 'No GST'} ·{' '}
                                                    {bill.items.length} items
                                                </div>
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-slate-900/70 border border-white/5 text-[11px]">
                                            <div className="min-w-0">
                                                <div className="text-[9px] uppercase font-bold text-slate-500">From (Seller)</div>
                                                <div className="text-white font-bold truncate">{bill.seller.name}</div>
                                                <div className="text-slate-400 font-mono truncate">{bill.seller.gstin || '-'}</div>
                                                {bill.seller.email && <div className="text-sky-400 truncate">{bill.seller.email}</div>}
                                            </div>
                                            <div className="min-w-0">
                                                <div className="text-[9px] uppercase font-bold text-slate-500">Bill To (Buyer)</div>
                                                <div className="text-white font-bold truncate">{bill.billTo.name}</div>
                                                <div className="text-slate-400 font-mono truncate">{bill.billTo.gstin || '-'}</div>
                                                {hsnList && <div className="text-amber-300 truncate font-mono">HSN: {hsnList}</div>}
                                            </div>
                                        </div>

                                        <div className="grid grid-cols-5 sm:flex sm:flex-wrap items-center gap-1.5 pt-1">
                                            <button
                                                onClick={() => setPreviewBill(bill)}
                                                className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-white text-xs font-bold cursor-pointer"
                                            >
                                                <EyeIcon className="w-3.5 h-3.5" /> Preview
                                            </button>
                                            <button
                                                onClick={() => handleDownloadPdf(bill)}
                                                className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-lg bg-emerald-600/90 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                                            >
                                                <DownloadIcon className="w-3.5 h-3.5" /> PDF
                                            </button>
                                            <button
                                                onClick={() => handleDelete(bill)}
                                                className="col-span-1 sm:ml-auto sm:order-last flex items-center justify-center p-2 sm:p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-300 cursor-pointer"
                                                title="Delete Bill"
                                            >
                                                <TrashIcon className="w-3.5 h-3.5" />
                                            </button>
                                            <button
                                                onClick={() => openBillInEditor(JSON.parse(JSON.stringify(bill)), false)}
                                                className="col-span-3 sm:col-span-1 flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-lg bg-sky-600/25 hover:bg-sky-600/40 text-sky-200 text-xs font-bold cursor-pointer"
                                            >
                                                <PencilIcon className="w-3.5 h-3.5" /> Edit Bill
                                            </button>
                                            <button
                                                onClick={() => handleDuplicate(bill)}
                                                className="col-span-2 sm:col-span-1 flex items-center justify-center gap-1 px-2.5 py-2 sm:py-1.5 rounded-lg bg-indigo-600/25 hover:bg-indigo-600/40 text-indigo-200 text-xs font-bold cursor-pointer"
                                            >
                                                Copy
                                            </button>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>
            )}

            {/* Preview Modal (Mobile-friendly scrollable A4 preview) */}
            {previewBill && (
                <div className="fixed inset-0 z-[100] bg-black/85 backdrop-blur-sm flex items-center justify-center p-1.5 sm:p-6">
                    <div className="bg-slate-900 border border-white/15 rounded-2xl shadow-2xl w-full max-w-[900px] max-h-[96vh] sm:max-h-[94vh] flex flex-col overflow-hidden">
                        <div className="px-3 sm:px-4 py-2.5 sm:py-3 bg-slate-950 border-b border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                            <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-1.5 text-white font-bold text-xs sm:text-sm min-w-0">
                                    <CheckCircleIcon className="w-4 h-4 text-emerald-400 flex-shrink-0" />
                                    <span className="truncate">Preview:</span>
                                    <span className="font-mono text-sky-300 truncate">{previewBill.invoiceNo}</span>
                                </div>
                                <button
                                    onClick={() => setPreviewBill(null)}
                                    className="sm:hidden p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer flex-shrink-0"
                                    aria-label="Close preview"
                                >
                                    <CloseIcon className="w-4 h-4" />
                                </button>
                            </div>
                            <div className="grid grid-cols-2 sm:flex items-center gap-2">
                                <button
                                    onClick={handlePrint}
                                    className="flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white text-xs font-bold cursor-pointer"
                                >
                                    <PrintIcon className="w-4 h-4" /> Print
                                </button>
                                <button
                                    onClick={() => handleDownloadPdf(previewBill)}
                                    className="flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
                                >
                                    <DownloadIcon className="w-4 h-4" /> Download PDF
                                </button>
                                <button
                                    onClick={() => setPreviewBill(null)}
                                    className="hidden sm:inline-flex p-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 cursor-pointer"
                                    aria-label="Close preview"
                                >
                                    <CloseIcon className="w-4 h-4" />
                                </button>
                            </div>
                        </div>
                        <div className="sm:hidden px-3 py-1.5 bg-sky-950/80 border-b border-sky-500/20 text-[10px] text-sky-200 text-center font-medium">
                            ← Swipe horizontally to inspect full A4 Tax Invoice, or tap Download PDF →
                        </div>
                        <div className="flex-1 overflow-auto bg-slate-800/70 p-2 sm:p-6">
                            <div className="shadow-2xl mx-auto w-fit rounded overflow-hidden">
                                <TaxInvoiceSheet bill={previewBill} />
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
};

// Small Reusable Subcomponents
const StatCard: React.FC<{ label: string; value: string; accent: string }> = ({ label, value, accent }) => (
    <div className={`p-3 sm:p-4 rounded-2xl bg-gradient-to-br ${accent} border border-white/10 shadow-lg min-w-0`}>
        <div className="flex items-center justify-between gap-1">
            <span className="text-[10px] sm:text-[11px] font-bold text-slate-300 uppercase tracking-wide truncate">{label}</span>
            <CurrencyRupeeIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 opacity-60 flex-shrink-0" />
        </div>
        <div className="text-base sm:text-2xl font-black font-mono text-white mt-1 truncate">{value}</div>
    </div>
);

const InputField: React.FC<{
    label: string;
    value: string;
    onChange: (val: string) => void;
    type?: string;
    placeholder?: string;
}> = ({ label, value, onChange, type = 'text', placeholder }) => (
    <div>
        <label className="block text-slate-300 font-bold mb-1">{label}</label>
        <input
            type={type}
            value={value}
            placeholder={placeholder}
            onChange={(e) => onChange(e.target.value)}
            className="w-full px-3 py-2.5 sm:py-2 bg-slate-900 border border-white/10 rounded-xl text-white text-sm sm:text-xs placeholder-slate-500 focus:outline-none focus:border-sky-500"
        />
    </div>
);

const PartyEditorFields: React.FC<{
    party: OtherBillParty;
    onChange: (field: keyof OtherBillParty, val: string) => void;
}> = ({ party, onChange }) => (
    <div className="space-y-2">
        <InputField label="Name *" value={party.name} onChange={(v) => onChange('name', v)} />
        <div>
            <label className="block text-slate-300 font-bold mb-1">Address</label>
            <textarea
                rows={2}
                value={party.address}
                onChange={(e) => onChange('address', e.target.value)}
                className="w-full px-3 py-1.5 bg-slate-900 border border-white/10 rounded-xl text-white focus:outline-none focus:border-sky-500"
            />
        </div>
        <InputField
            label="City, State - PIN"
            value={party.cityStatePin || ''}
            onChange={(v) => onChange('cityStatePin', v)}
        />
        <div className="grid grid-cols-2 gap-2">
            <InputField label="State" value={party.stateName || ''} onChange={(v) => onChange('stateName', v)} />
            <InputField label="Code" placeholder="06" value={party.stateCode || ''} onChange={(v) => onChange('stateCode', v)} />
        </div>
        <div className="grid grid-cols-2 gap-2">
            <InputField label="GSTIN" value={party.gstin || ''} onChange={(v) => onChange('gstin', v.toUpperCase())} />
            <InputField label="PAN" value={party.pan || ''} onChange={(v) => onChange('pan', v.toUpperCase())} />
        </div>
        <div className="grid grid-cols-2 gap-2">
            <InputField label="Phone" value={party.phone || ''} onChange={(v) => onChange('phone', v)} />
            <InputField label="Email" value={party.email || ''} onChange={(v) => onChange('email', v)} />
        </div>
    </div>
);

export default OtherBillsPanel;
