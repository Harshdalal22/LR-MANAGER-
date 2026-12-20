
export interface PartyDetails {
    name: string;
    address: string;
    city: string;
    contact: string;
    pan: string;
    gst: string;
}

export interface Item {
    description: string;
    pcs: number;
    weight: number;
    hsn?: string;
    packingDetails?: string;
    chargedWeight?: number;
    rate?: number;
    unit?: 'Kg' | 'Ton' | string;
}

export interface BankDetails {
    name: string;
    branch: string;
    accountNo: string;
    ifscCode: string;
}

export interface DetailedCharges {
    hamail: number;
    surCharge: number;
    stCharge: number;
    collectionCharge: number;
    ddCharge: number;
    otherCharge: number;
    riskCharge: number;
    tollTax?: number;
    advancePaid?: number;
    extraPoint?: number;
    detention?: number;
    gatePassNo?: string;
    invoiceNote?: string;
    [key: string]: any;
}

export type LRStatus = 'Booked' | 'In Transit' | 'Out for Delivery' | 'Delivered' | 'Cancelled';
export type UserRole = 'Admin' | 'Manager';


export interface LorryReceipt {
    lrType: 'Original' | 'Dummy';
    truckNo: string;
    lrNo: string;
    date: string;
    fromPlace: string;
    toPlace: string;

    invoiceNo: string;
    invoiceAmount: number;
    invoiceDate: string | null;
    poNo: string;
    poDate: string | null;

    ewayBillNo: string;
    ewayBillDate: string | null;
    ewayExDate: string | null;

    addressOfDelivery: string;
    chargedWeight: number;

    billingTo: PartyDetails;
    gstPaidBy: string;

    consignor: PartyDetails;
    consignee: PartyDetails;

    items: Item[];

    weight: number;
    actualWeightMT: number;

    freight: number;
    charges: DetailedCharges;
    rate: number;
    rateOn: string;

    remark: string;

    status: LRStatus;
    status_updated_at?: string;
    pod_path?: string;

    // Added for list view consistency
    createdBy?: string;
    user_id?: string;
    // Fix: Added missing property to satisfy TypeScript in service functions
    isInvoiceGenerated?: boolean;
    freightBillNo?: string;
    freightBillDate?: string | null;

    // Modern GST BiltyBook extended fields
    driverName?: string;
    driverContact?: string;
    vehicleType?: string;
    advancePaid?: number;
    freightBasis?: 'TO PAY' | 'PAID' | 'TO BE BILLED' | string;
    insuranceCompany?: string;
    insurancePolicyNo?: string;
    transitRisk?: string;
    hsnCode?: string;
    templateStyle?: 'modern-gst' | 'classic';
    copyType?: 'CONSIGNOR COPY' | 'CONSIGNEE COPY' | 'TRANSPORTER COPY' | 'DRIVER COPY' | string;

    // Driving Distance & Duration Fields (OSRM / OpenStreetMap Engine)
    distanceKm?: number;
    estimatedDuration?: string;
    distanceSource?: 'OSRM' | 'CorridorMatrix' | 'Haversine' | 'Manual';

    // Invoice custom fields
    gatePassNo?: string;
    extraPoint?: number;
    detention?: number;
    invoiceNote?: string;
}

export interface InvoiceRowItem {
    lrNo: string;
    date: string;
    truckNo: string;
    fromPlace: string;
    toPlace: string;
    gatePassNo: string;
    freight: number;
    extraPoint: number;
    detention: number;
    total: number;
}

export interface CompanyDetails {
    name: string;
    logoUrl: string;
    signatureImageUrl: string;
    tagline: string;
    address: string;

    email: string;
    web: string;
    contact: string[];
    pan: string;
    gstn: string;
    sacCode?: string; // Added SAC/HSN Code
    bankDetails: BankDetails;
    user_id?: string;
    jurisdictionCity: string;
    branchLocations: string[];
    rbacEnabled?: boolean;
    adminPasskey?: string;
    managerPasskey?: string;
    tomtomApiKey?: string; // TomTom Maps & Routing API key (saved to Supabase)
}

export interface SavedParty extends PartyDetails {
    id?: string;
    type: 'Consignor' | 'Consignee' | 'Both';
    user_id?: string;
}

export interface SavedTruck {
    id?: string;
    truckNo: string;
    ownerName?: string;
    contactNumber?: string;
    user_id?: string;

    // CRED Garage & Fleet Management Extended Fields
    make?: string;                  // e.g. 'Tata Motors', 'Ashok Leyland', 'BharatBenz', 'Eicher', 'Mahindra', 'Volvo'
    model?: string;                 // e.g. 'Signa 4825.TK', '4220 HG', 'Pro 6028', '2823R'
    truckType?: string;             // e.g. '16 Wheeler Container', '14 Wheeler Open Body', '12 Wheeler Tipper', 'Trailer', 'Closed Container'
    capacity?: string;              // e.g. '25 Ton', '40 Ton'
    color?: string;                 // e.g. 'White', 'Blue', 'Silver', 'Yellow', 'Red'
    driverName?: string;
    driverContact?: string;
    
    // Fuel & Mileage Specifications
    fuelType?: 'Diesel' | 'CNG' | 'Petrol'; // Fuel type: Diesel, CNG, or Petrol (default: Diesel)
    mileage?: number;                       // Average mileage in km/l (or km/kg for CNG)
    tankCapacity?: number;                  // Tank capacity in Liters or Kg
    
    // Compliance & Documentation
    insuranceExpiry?: string;       // YYYY-MM-DD
    insurancePolicyNo?: string;
    insuranceProvider?: string;
    pollutionExpiry?: string;       // PUCC expiry YYYY-MM-DD
    fitnessExpiry?: string;         // YYYY-MM-DD
    nationalPermitExpiry?: string;  // YYYY-MM-DD
    roadTaxExpiry?: string;         // YYYY-MM-DD
    
    // FASTag & Finances
    fastagBalance?: number;
    fastagBank?: string;
    challanCount?: number;
    challanAmount?: number;
    emiAmount?: number;             // Monthly EMI in ₹
    emiDueDay?: number;             // Day of month (1-31)
    financerName?: string;          // Bank / NBFC name
    status?: 'Active' | 'On Trip' | 'In Garage' | 'Idle' | 'Maintenance';
    notes?: string;
    documents?: { [key: string]: { url?: string; docNo?: string; expiry?: string; notes?: string } };
}

export interface PaymentRecord {
    amount: number;
    date: string;
    notes?: string;
}

export interface VehicleHiring {
    id?: string;
    bookingId?: string;
    date: string;
    grNo: string;
    billNo: string;
    lorryNo: string;
    driverNo: string;
    ownerName: 'Self' | 'Third Party';
    fromPlace: string;
    toPlace: string;
    freight: number;
    advance: number;
    advances?: PaymentRecord[];
    balance: number;
    otherExpenses: number;
    totalBalance: number;
    podStatus: 'Pending' | 'Completed';
    paymentStatus: 'Pending' | 'Completed';
    user_id?: string;
}

export interface BookingRecord {
    id?: string;
    bookingId?: string;
    partyName: string;
    date: string;
    grNo: string;
    billNo: string;
    lorryNo: string;
    lorryType: 'Open' | 'Closed';
    weight: number;
    fromPlace: string;
    toPlace: string;
    freight: number;
    advance: number;
    advances?: PaymentRecord[];
    balance: number;
    otherExpenses: number;
    totalBalance: number;
    paymentStatus: 'Pending' | 'Completed';
    user_id?: string;
}

export interface LedgerEntry {
    id?: string;
    date: string;
    description: string;
    invoice_no?: string;
    voucher_no?: string;
    credit: number;
    debit: number;
    payment_mode?: string;
    user_id?: string;
    created_at?: string;
    // Extended accounting fields
    party_name?: string;
    entry_type?: 'invoice' | 'payment' | 'expense' | 'manual' | 'lr_freight';
    category?: string;
}

export interface PaymentReceipt {
    id?: string;
    user_id?: string;
    date: string;
    receipt_no: string;
    party_name: string;
    amount: number;         // Net Received Amount (e.g. ₹5,000)
    tds_amount?: number;    // TDS Amount Deducted (e.g. ₹1,000)
    total_amount?: number;  // Total Gross Settlement = Amount + TDS (e.g. ₹6,000)
    payment_mode: 'Cash' | 'Bank Transfer' | 'Cheque' | 'UPI' | 'NEFT' | 'RTGS';
    invoice_nos?: string[];
    notes?: string;
    created_at?: string;
}

export interface AccountingChartData {
    month: string;
    revenue: number;
    expenses: number;
    outstanding: number;
}

export interface Voucher {
    id?: string;
    date: string;
    description: string;
    voucher_no: string;
    amount: number;
    payment_mode: string;
    party_name?: string;
    user_id?: string;
    created_at?: string;
}

export interface GPSInvoice {
    id?: string;
    invoiceNo: string;
    date: string;
    customerName: string;
    customerAddress?: string;
    customerGst?: string;
    vehicleNo: string;
    gpsImei: string;
    hsnCode?: string;
    quantity?: number;
    rate?: number;
    amount: number;
    taxRate?: number;
    taxType?: string;
    cgst?: number;
    sgst?: number;
    igst?: number;
    status: 'Paid' | 'Unpaid';
    user_id?: string;
    created_at?: string;
}

export interface RegisterEntry {
    id?: string;
    admin_id?: string;
    month: string;
    gr_no: string;
    lrc_no: string;
    bill_no: string;
    date: string;
    vehicle_no: string;
    contact_no: string;
    owner_name: string;
    ref_tpt: string;
    from_loc: string;
    to_loc: string;
    driver_fare: number;
    driver_advance: number;
    pod_status: string;
    driver_payment_status: string;
    note: string;
    driver_balance: number;
    actual_balance: number;
    party_tpt: string;
    party_fare: number;
    party_advance: number;
    party_balance: number;
    other_exp: number;
    party_total_balance: number;
    party_payment_status: string;
    commission: number;
    difference: number;
    total: number;
    status: string;
    created_at?: string;
}

export interface LedgerStatement {
    id: string;
    admin_id: string;
    party_name: string;
    from_date: string;
    to_date: string;
    file_path: string;
    file_url?: string;
    created_at: string;
}

export interface OtherBillParty {
    name: string;
    address: string;
    cityStatePin?: string;
    stateName?: string;
    stateCode?: string;
    gstin?: string;
    pan?: string;
    phone?: string;
    email?: string;
}

export interface OtherBillBankDetails {
    bankName: string;
    accountNumber: string;
    ifscCode: string;
    branch: string;
}

export interface OtherBillItem {
    id: string;
    name: string;
    description?: string;
    hsnSac: string;
    qty: number;
    unit: string;
    rate: number;
    gstRate: number;
}

export interface OtherBill {
    id: string;
    invoiceNo: string;
    invoiceDate: string; // YYYY-MM-DD
    terms?: string;
    dueDate?: string; // YYYY-MM-DD
    poNo?: string;
    placeOfSupply?: string;
    referenceNo?: string;
    ewayBillNo?: string;
    lrNo?: string;
    vehicleNo?: string;
    dispatchedThrough?: string;
    transporterName?: string;
    transporterId?: string;
    destination?: string;
    irn?: string;
    ackNo?: string;
    ackDate?: string;
    seller: OtherBillParty;
    billTo: OtherBillParty;
    shipTo: OtherBillParty;
    shipSameAsBillTo?: boolean;
    logoDataUrl?: string;
    signatureDataUrl?: string;
    signatoryName?: string;
    logoInitials?: string;
    taxMode: 'CGST_SGST' | 'IGST' | 'NONE';
    autoRoundOff: boolean;
    manualRoundOff?: number;
    showHsnSummary: boolean;
    items: OtherBillItem[];
    notes?: string;
    bankDetails: OtherBillBankDetails;
    termsAndConditions?: string;
    status: 'Draft' | 'Issued' | 'Paid' | 'Unpaid';
    totalAmount?: number;
    paidAmount?: number;
    user_id?: string;
    created_at?: string;
    updated_at?: string;
}

export type View = 'dashboard' | 'list' | 'form' | 'vehicle-hiring' | 'booking-register' | 'data-management' | 'parties' | 'trucks' | 'invoices' | 'vouchers' | 'gps-panel' | 'register-manager' | 'reports' | 'accounting' | 'garage';
