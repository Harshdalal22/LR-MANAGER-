import { createClient, Session, Subscription } from '@supabase/supabase-js';
import { LorryReceipt, CompanyDetails, SavedParty, SavedTruck, VehicleHiring, BookingRecord, LRStatus, LedgerEntry, Voucher, GPSInvoice, LedgerStatement, PaymentReceipt, OtherBill } from '../types';

/* 
================================================================================
 🛠️ DATABASE FIX REQUIRED
================================================================================
 Please open the file 'DATABASE_FIX.sql' in the root directory.
 Copy and run the ENTIRE contents of that file in your Supabase SQL Editor.
 Do NOT copy code from this .ts file into the SQL Editor.
================================================================================
*/

// ⚠️ IMPORTANT: Replace these with YOUR Supabase project details!
// You can find these in your Supabase Dashboard -> Settings -> API
const supabaseUrl = 'https://avqevimedgoogcupnojo.supabase.co';
const supabaseKey = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImF2cWV2aW1lZGdvb2djdXBub2pvIiwicm9sZSI6ImFub24iLCJpYXQiOjE3NjM5MjU0MzksImV4cCI6MjA3OTUwMTQzOX0.SWBCoebfu_yHUk6fGFpiy5ZMzbkZeot5jYjaAjF0esM';

export const supabase = createClient(supabaseUrl, supabaseKey);

// Secondary client for creating users without logging out the admin
const supabaseSecondary = createClient(supabaseUrl, supabaseKey, {
    auth: { persistSession: false }
});

const getSupabase = () => supabase;

const withTimeout = async <T>(promise: Promise<T> | PromiseLike<T>, timeoutMs = 30000): Promise<T> => {
    return Promise.race([
        Promise.resolve(promise),
        new Promise<T>((_, reject) => setTimeout(() => reject(new Error('Network timeout: The server took too long to respond. Please check your connection and try again.')), timeoutMs))
    ]);
};

// Retry a database call up to `attempts` times with exponential backoff
const withRetry = async <T>(fn: () => Promise<T> | PromiseLike<T>, attempts = 3, delayMs = 1500): Promise<T> => {
    let lastError: any;
    for (let i = 0; i < attempts; i++) {
        try {
            // Ensure each attempt times out after 8 seconds to prevent indefinite hangs
            return await withTimeout(fn(), 8000);
        } catch (err: any) {
            lastError = err;
            // Don't retry on known permanent errors
            const msg = err?.message || '';
            if (msg.includes('23505') || msg.includes('already exists') || msg.includes('not authenticated') || msg.includes('permission')) {
                throw err;
            }
            if (i < attempts - 1) {
                console.warn(`Supabase call failed (attempt ${i + 1}/${attempts}), retrying in ${delayMs * (i + 1)}ms...`, err.message);
                await new Promise(res => setTimeout(res, delayMs * (i + 1)));
            }
        }
    }
    throw lastError;
};

export const getEffectiveUserId = async (): Promise<string> => {
    // Fast path: role is Operator — return adminId from sessionStorage immediately
    const role = sessionStorage.getItem('currentRole');
    if (role === 'Operator') {
        const adminId = sessionStorage.getItem('adminId');
        if (adminId) return adminId;
    }

    // Always fetch from local session (instant, memory-cached in SDK, zero network cost)
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user) throw new Error('User not authenticated');
    
    return session.user.id;
};

export const checkOperatorRole = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return null;

    // Check if this user is mapped as an operator
    const { data, error } = await supabase
        .from('app_users')
        .select('*')
        .eq('operator_id', user.id)
        .single();
    
    if (error && error.code !== 'PGRST116') {
        console.error("Error checking operator role:", error);
    }
    
    if (data && data.admin_id) {
        return {
            isAdmin: false,
            role: data.role || 'Operator',
            adminId: data.admin_id
        };
    }
    
    return { isAdmin: true, role: 'Admin', adminId: user.id };
};

export const createOperator = async (email: string, password: string, role: string = 'Operator') => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("Only an Admin can create an operator");

    // Ensure the current user is an admin
    const roleInfo = await checkOperatorRole();
    if (roleInfo && !roleInfo.isAdmin) {
        throw new Error("Access Denied: Operators cannot create new users.");
    }

    // Create the user using the secondary client to prevent logout
    const { data: newUserData, error: signUpError } = await supabaseSecondary.auth.signUp({
        email,
        password,
    });

    if (signUpError) throw signUpError;
    if (!newUserData.user) throw new Error("Failed to create operator account");

    // Add mapping to app_users table
    const { error: insertError } = await supabase
        .from('app_users')
        .insert([{
            operator_id: newUserData.user.id,
            admin_id: user.id,
            email: email,
            role: role || 'Operator'
        }]);

    if (insertError) throw insertError;

    return newUserData.user;
};

export const updateOperatorAuth = async (operatorId: string, newEmail: string, newPassword: string) => {
    // Ensure the current user is an admin
    const roleInfo = await checkOperatorRole();
    if (roleInfo && !roleInfo.isAdmin) {
        throw new Error("Access Denied: Operators cannot modify users.");
    }

    const { error } = await supabase.rpc('update_operator_auth', {
        p_operator_id: operatorId,
        p_new_email: newEmail,
        p_new_password: newPassword
    });
    if (error) throw error;
};

export const deleteOperator = async (operatorId: string) => {
    const roleInfo = await checkOperatorRole();
    if (roleInfo && !roleInfo.isAdmin) {
        throw new Error("Access Denied: Operators cannot delete users.");
    }

    const { error } = await supabase
        .from('app_users')
        .delete()
        .eq('operator_id', operatorId);
    if (error) throw error;
    return true;
};

export const updateOperatorRole = async (operatorId: string, newRole: string) => {
    const roleInfo = await checkOperatorRole();
    if (roleInfo && !roleInfo.isAdmin) {
        throw new Error("Access Denied: Operators cannot modify roles.");
    }

    const { error } = await supabase
        .from('app_users')
        .update({ role: newRole })
        .eq('operator_id', operatorId);
    if (error) throw error;
    return true;
};

export const adminSetUserPassword = async (targetUserId: string, newPassword: string) => {
    // 1. Try RPC function admin_set_user_password
    const { error: rpcError } = await supabase.rpc('admin_set_user_password', {
        target_user_id: targetUserId,
        new_password: newPassword,
    });
    if (!rpcError) return true;

    // 2. Fallback to update_operator_auth if target is in app_users
    try {
        const { data: opData } = await supabase.from('app_users').select('email').eq('operator_id', targetUserId).single();
        if (opData?.email) {
            const { error: opErr } = await supabase.rpc('update_operator_auth', {
                p_operator_id: targetUserId,
                p_new_email: opData.email,
                p_new_password: newPassword
            });
            if (!opErr) return true;
        }
    } catch (e) {
        // ignore fallback failure and throw original error
    }

    throw rpcError;
};

export const adminDeleteUser = async (targetUserId: string) => {
    // Try RPC first
    const { error: rpcError } = await supabase.rpc('admin_delete_user', {
        target_user_id: targetUserId
    });
    if (!rpcError) return true;

    // Fallback: delete from app_users
    await supabase.from('app_users').delete().eq('operator_id', targetUserId);
    return true;
};

export const getAllSystemUsers = async () => {
    // 1. Try RPC get_all_system_users
    try {
        const { data, error } = await supabase.rpc('get_all_system_users');
        if (!error && data && data.length > 0) {
            return data.map((u: any) => ({
                operator_id: u.user_id,
                email: u.email,
                role: u.role || 'Admin',
                created_at: u.created_at,
                total_lrs: Number(u.total_lrs) || 0,
                total_trucks: Number(u.total_trucks) || 0,
                total_parties: Number(u.total_parties) || 0,
                total_vouchers: Number(u.total_vouchers) || 0,
            }));
        }
    } catch (e) {
        console.warn('get_all_system_users RPC error:', e);
    }

    // 2. Fallback: fetch from app_users without restriction
    const { data: ops } = await supabase.from('app_users').select('*');
    return ops || [];
};


// --- Auth ---

export const signUp = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signUp({ email, password });
    if (error) throw error;
    return data;
};

export const signIn = async (email: string, password: string) => {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    return { data, error };
};

export const signInWithGoogle = async () => {
    // Explicitly set redirectTo to ensure correct callback after Google sign-in.
    // You should also add your Site URL (e.g., your Vercel URL, http://localhost:5173) 
    // to Supabase Dashboard -> Authentication -> URL Configuration -> Redirect URLs
    const { data, error } = await supabase.auth.signInWithOAuth({
        provider: 'google',
        options: {
            redirectTo: window.location.origin,
            queryParams: {
                access_type: 'offline',
                prompt: 'consent',
            },
        }
    });
    if (error) throw error;
    return data;
};

export const signOut = async (): Promise<void> => {
    // 1. Try global signOut with a short timeout to prevent network hang
    try {
        const globalSignOutPromise = supabase.auth.signOut({ scope: 'global' });
        const timeoutPromise = new Promise<void>((_, reject) =>
            setTimeout(() => reject(new Error('SignOut network timeout')), 2500)
        );
        await Promise.race([globalSignOutPromise, timeoutPromise]);
    } catch (err) {
        console.warn('Global signOut network warning (falling back to local):', err);
        try {
            // Local signOut ensures Supabase client discards session even if network failed
            await supabase.auth.signOut({ scope: 'local' });
        } catch (localErr) {
            console.warn('Local signOut warning:', localErr);
        }
    }

    // 3. Forcefully remove ALL Supabase auth keys and application cache from localStorage
    try {
        const removeKeys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
            const key = localStorage.key(i);
            if (key) {
                const lowerKey = key.toLowerCase();
                if (
                    key.startsWith('sb-') ||
                    lowerKey.includes('auth-token') ||
                    lowerKey.includes('supabase') ||
                    key.startsWith('bilty_cached_') ||
                    key === 'bilty_last_sync'
                ) {
                    removeKeys.push(key);
                }
            }
        }
        removeKeys.forEach(k => localStorage.removeItem(k));
    } catch (e) {
        console.warn('Error clearing localStorage in signOut:', e);
    }

    // 4. Forcefully clear sessionStorage
    try {
        sessionStorage.clear();
    } catch (e) {
        console.warn('Error clearing sessionStorage in signOut:', e);
    }
};

export const getSession = async (): Promise<Session | null> => {
    const { data: { session }, error } = await supabase.auth.getSession();
    if (error) throw error;
    return session;
};

export const subscribeToAuthState = (callback: (event: string, session: Session | null) => void) => {
    return supabase.auth.onAuthStateChange(callback);
};

export const sendPasswordReset = async (email: string) => {
    const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin });
    if (error) throw error;
};

export const updateUserPassword = async (password: string) => {
    const { error } = await withTimeout(supabase.auth.updateUser({ password }));
    if (error) throw error;
};

// --- Manager Access Requests ---

export const createManagerAccessRequest = async (companyEmail: string, managerName: string, managerEmail: string) => {
    const { data, error } = await supabase
        .from('manager_access_requests')
        .insert([{
            company_email: companyEmail.toLowerCase().trim(),
            manager_name: managerName,
            manager_email: managerEmail,
            status: 'pending'
        }])
        .select()
        .single();
    if (error) throw error;
    return data;
};

export const listenToAccessRequest = (requestId: string, onApproved: (sessionData: any) => void, onError?: (err: any) => void) => {
    let resolved = false;
    let interval: ReturnType<typeof setInterval>;

    console.log(`[Manager Auth] Starting listener for request: ${requestId}`);

    // 1. Try to use realtime (instant)
    const channel = supabase.channel(`request-${requestId}`)
        .on('postgres_changes', {
            event: 'UPDATE',
            schema: 'public',
            table: 'manager_access_requests',
            filter: `id=eq.${requestId}`
        }, (payload) => {
            console.log("[Manager Auth] Realtime UPDATE received:", payload);
            const row = payload.new;
            if (row.status === 'approved' && row.session_data && !resolved) {
                console.log("[Manager Auth] Request approved via Realtime!");
                resolved = true;
                clearInterval(interval);
                supabase.removeChannel(channel);
                onApproved(row.session_data);
            }
        })
        .subscribe((status, err) => {
            console.log("[Manager Auth] Realtime subscription status:", status, err);
        });

    // 2. Fallback: poll every 3 seconds just in case Realtime fails or isn't enabled
    interval = setInterval(async () => {
        if (resolved) {
            clearInterval(interval);
            return;
        }
        console.log(`[Manager Auth] Polling for request ${requestId}...`);
        const { data, error } = await supabase
            .from('manager_access_requests')
            .select('*')
            .eq('id', requestId)
            .single();

        if (error) {
            console.error("[Manager Auth] Polling error:", error);
            if (onError) onError(error);
        } else if (data) {
            console.log(`[Manager Auth] Polled status: ${data.status}`);
            if (data.status === 'approved' && data.session_data && !resolved) {
                console.log("[Manager Auth] Request approved via Polling!");
                resolved = true;
                clearInterval(interval);
                supabase.removeChannel(channel);
                onApproved(data.session_data);
            }
        }
    }, 3000);

    // Return a cleanup function
    return () => {
        console.log(`[Manager Auth] Cleaning up listener for ${requestId}`);
        resolved = true;
        clearInterval(interval);
        supabase.removeChannel(channel);
    };
};

export const listenForAdminAccessRequests = (companyEmail: string, onRequestAdded: (request: any) => void) => {
    return supabase.channel(`admin-requests-${companyEmail}`)
        .on('postgres_changes', {
            event: 'INSERT',
            schema: 'public',
            table: 'manager_access_requests',
            filter: `company_email=eq.${companyEmail.toLowerCase().trim()}`
        }, (payload) => {
            onRequestAdded(payload.new);
        })
        .subscribe();
};

export const getPendingAccessRequests = async (companyEmail: string) => {
    const { data, error } = await supabase
        .from('manager_access_requests')
        .select('*')
        .eq('company_email', companyEmail.toLowerCase().trim())
        .eq('status', 'pending');
    if (error && error.code !== 'PGRST116') throw error; // Ignore table missing for now
    return data || [];
};

export const approveAccessRequest = async (requestId: string, sessionData: any) => {
    const { error } = await supabase
        .from('manager_access_requests')
        .update({ status: 'approved', session_data: sessionData })
        .eq('id', requestId);
    if (error) throw error;
};

export const rejectAccessRequest = async (requestId: string) => {
    const { error } = await supabase
        .from('manager_access_requests')
        .update({ status: 'rejected' })
        .eq('id', requestId);
    if (error) throw error;
};

export const applySession = async (sessionData: any) => {
    let parsedData = sessionData;

    // Sometimes PostgreSQL JSONB returns as a stringified JSON string instead of an object
    if (typeof sessionData === 'string') {
        try {
            parsedData = JSON.parse(sessionData);
        } catch (e) {
            console.error("[Manager Auth] Failed to parse session data string:", sessionData);
            throw new Error("Invalid session format received from server.");
        }
    }

    if (!parsedData || !parsedData.access_token || !parsedData.refresh_token) {
        console.error("[Manager Auth] Missing tokens in session data:", parsedData);
        throw new Error("Missing access or refresh token in session payload.");
    }

    const { data, error } = await supabase.auth.setSession({
        access_token: parsedData.access_token,
        refresh_token: parsedData.refresh_token
    });

    if (error) {
        console.error("[Manager Auth] supabase.auth.setSession failed:", error);
        throw error;
    }

    return data;
};

// --- Lorry Receipts ---

export const getLorryReceipts = async (limit?: number): Promise<LorryReceipt[]> => {
    let query = supabase.from('lorry_receipts').select('*').order('date', { ascending: false });
    if (limit) query = query.limit(limit);
    const { data, error } = await withTimeout(query, 10000);
    if (error) throw error;

    // Map snake_case is_invoice_generated to camelCase isInvoiceGenerated and unwrap metadata from JSONB
    return (data || []).map((item: any) => {
        const charges = item.charges || {};
        return {
            ...item,
            isInvoiceGenerated: item.isInvoiceGenerated ?? item.is_invoice_generated ?? false,
            driverName: item.driverName ?? charges.driverName ?? '',
            driverContact: item.driverContact ?? charges.driverContact ?? '',
            vehicleType: item.vehicleType ?? charges.vehicleType ?? '',
            advancePaid: Number(item.advancePaid ?? charges.advancePaid ?? 0),
            freightBasis: item.freightBasis ?? charges.freightBasis ?? 'TO PAY',
            insuranceCompany: item.insuranceCompany ?? charges.insuranceCompany ?? '',
            insurancePolicyNo: item.insurancePolicyNo ?? charges.insurancePolicyNo ?? '',
            transitRisk: item.transitRisk ?? charges.transitRisk ?? "Owner's Risk",
            hsnCode: item.hsnCode ?? charges.hsnCode ?? '',
            templateStyle: item.templateStyle ?? charges.templateStyle ?? 'modern-gst',
            copyType: item.copyType ?? charges.copyType ?? 'CONSIGNOR COPY',
            distanceKm: Number(item.distanceKm ?? charges.distanceKm ?? 0),
            estimatedDuration: item.estimatedDuration ?? charges.estimatedDuration ?? '',
            distanceSource: item.distanceSource ?? charges.distanceSource ?? '',
            gatePassNo: item.gatePassNo ?? charges.gatePassNo ?? item.poNo ?? '',
            extraPoint: Number(item.extraPoint ?? charges.extraPoint ?? charges.otherCharge ?? 0),
            detention: Number(item.detention ?? charges.detention ?? 0),
            invoiceNote: item.invoiceNote ?? charges.invoiceNote ?? '',
            freightBillNo: charges.freightBillNo || (item.is_invoice_generated ? item.invoiceNo : '') || '',
            freightBillDate: charges.freightBillDate || (item.is_invoice_generated ? item.invoiceDate : null) || null,
        };
    });
};

export const getRecentLorryReceiptsForAI = async (limit: number): Promise<LorryReceipt[]> => {
    const { data, error } = await supabase
        .from('lorry_receipts')
        .select('*')
        .order('created_at', { ascending: false }) // Assuming created_at exists, or use date
        .limit(limit);
    if (error) throw error;
    return data || [];
}

export const saveLorryReceipt = async (lr: LorryReceipt): Promise<LorryReceipt> => {
    const effectiveUserId = await getEffectiveUserId();

    // Destructure to separate frontend-only & extended fields
    const {
        isInvoiceGenerated,
        createdBy,
        // @ts-ignore
        created_at,
        driverName,
        driverContact,
        vehicleType,
        advancePaid,
        freightBasis,
        insuranceCompany,
        insurancePolicyNo,
        transitRisk,
        hsnCode,
        templateStyle,
        copyType,
        distanceKm,
        estimatedDuration,
        distanceSource,
        gatePassNo,
        extraPoint,
        detention,
        invoiceNote,
        freightBillNo,
        freightBillDate,
        ...rest
    } = lr;

    const sanitizedRest = { ...rest } as any;
    const dateFields = ['invoiceDate', 'poDate', 'ewayBillDate', 'ewayExDate'];
    const numericFields = ['invoiceAmount', 'chargedWeight', 'freight', 'weight', 'actualWeightMT', 'rate'];

    dateFields.forEach(field => {
        if (sanitizedRest[field] === '') sanitizedRest[field] = null;
    });

    numericFields.forEach(field => {
        if (sanitizedRest[field] === '' || sanitizedRest[field] === undefined || sanitizedRest[field] === null) {
            sanitizedRest[field] = 0;
        } else {
            sanitizedRest[field] = Number(sanitizedRest[field]) || 0;
        }
    });

    // Embed extended metadata inside charges JSONB for zero-migration safety
    sanitizedRest.charges = {
        ...(sanitizedRest.charges || {}),
        driverName: driverName || '',
        driverContact: driverContact || '',
        vehicleType: vehicleType || '',
        advancePaid: Number(advancePaid) || 0,
        freightBasis: freightBasis || 'TO PAY',
        insuranceCompany: insuranceCompany || '',
        insurancePolicyNo: insurancePolicyNo || '',
        transitRisk: transitRisk || "Owner's Risk",
        hsnCode: hsnCode || '',
        templateStyle: templateStyle || 'modern-gst',
        copyType: copyType || 'CONSIGNOR COPY',
        distanceKm: Number(distanceKm) || 0,
        estimatedDuration: estimatedDuration || '',
        distanceSource: distanceSource || 'OSRM',
        gatePassNo: gatePassNo ?? sanitizedRest.charges?.gatePassNo ?? '',
        extraPoint: Number(extraPoint ?? sanitizedRest.charges?.extraPoint ?? 0),
        detention: Number(detention ?? sanitizedRest.charges?.detention ?? 0),
        invoiceNote: invoiceNote ?? sanitizedRest.charges?.invoiceNote ?? '',
        freightBillNo: freightBillNo || sanitizedRest.charges?.freightBillNo || '',
        freightBillDate: freightBillDate || sanitizedRest.charges?.freightBillDate || null,
    };

    // Whitelist only valid DB table columns to prevent PGRST204 (Column not found) errors
    const VALID_DB_COLUMNS = new Set([
        'id',
        'lrType',
        'truckNo',
        'lrNo',
        'date',
        'fromPlace',
        'toPlace',
        'invoiceNo',
        'invoiceAmount',
        'invoiceDate',
        'poNo',
        'poDate',
        'ewayBillNo',
        'ewayBillDate',
        'ewayExDate',
        'addressOfDelivery',
        'chargedWeight',
        'billingTo',
        'gstPaidBy',
        'consignor',
        'consignee',
        'items',
        'weight',
        'actualWeightMT',
        'freight',
        'charges',
        'rate',
        'rateOn',
        'remark',
        'status',
        'status_updated_at',
        'pod_path',
        'user_id',
        'is_invoice_generated'
    ]);

    const payload: Record<string, any> = {
        user_id: effectiveUserId,
        is_invoice_generated: !!isInvoiceGenerated
    };

    // Filter payload strictly to valid DB columns
    Object.keys(sanitizedRest).forEach(key => {
        if (VALID_DB_COLUMNS.has(key)) {
            payload[key] = sanitizedRest[key];
        }
    });

    // Retry up to 2 times with exponential backoff — handles cold-start & transient errors
    // Reduced from 3 attempts x 15s to 2 attempts x 8s to prevent 45s spinner hang
    const data = await withRetry(async () => {
        const { data, error } = await supabase
            .from('lorry_receipts')
            .upsert(payload, { onConflict: 'lrNo' })
            .select()
            .single();

        if (error) {
            console.error('Supabase LR Save Error:', JSON.stringify(error));
            if (error.code === '23505') {
                throw new Error(`LR No "${lr.lrNo}" already exists. Please use a different LR number.`);
            } else if (error.code === '42501' || error.message?.includes('permission')) {
                throw new Error('Permission denied. Please sign out and sign back in.');
            } else {
                throw new Error(`DB Error [${error.code}]: ${error.message || 'Unknown database error while saving LR.'}`);
            }
        }
        return data;
    }, 2, 1000);

    const charges = data.charges || {};

    // Return the actual saved record from the database, ensuring we map the invoice flag properly
    return {
        ...data,
        isInvoiceGenerated: data.is_invoice_generated ?? false,
        driverName: data.driverName ?? charges.driverName ?? driverName ?? '',
        driverContact: data.driverContact ?? charges.driverContact ?? driverContact ?? '',
        vehicleType: data.vehicleType ?? charges.vehicleType ?? vehicleType ?? '',
        advancePaid: Number(data.advancePaid ?? charges.advancePaid ?? advancePaid ?? 0),
        freightBasis: data.freightBasis ?? charges.freightBasis ?? freightBasis ?? 'TO PAY',
        insuranceCompany: data.insuranceCompany ?? charges.insuranceCompany ?? insuranceCompany ?? '',
        insurancePolicyNo: data.insurancePolicyNo ?? charges.insurancePolicyNo ?? insurancePolicyNo ?? '',
        transitRisk: data.transitRisk ?? charges.transitRisk ?? transitRisk ?? "Owner's Risk",
        hsnCode: data.hsnCode ?? charges.hsnCode ?? hsnCode ?? '',
        templateStyle: data.templateStyle ?? charges.templateStyle ?? templateStyle ?? 'modern-gst',
        copyType: data.copyType ?? charges.copyType ?? copyType ?? 'CONSIGNOR COPY',
        distanceKm: Number(data.distanceKm ?? charges.distanceKm ?? distanceKm ?? 0),
        estimatedDuration: data.estimatedDuration ?? charges.estimatedDuration ?? estimatedDuration ?? '',
        distanceSource: data.distanceSource ?? charges.distanceSource ?? distanceSource ?? '',
        gatePassNo: data.gatePassNo ?? charges.gatePassNo ?? gatePassNo ?? '',
        extraPoint: Number(data.extraPoint ?? charges.extraPoint ?? extraPoint ?? 0),
        detention: Number(data.detention ?? charges.detention ?? detention ?? 0),
        invoiceNote: data.invoiceNote ?? charges.invoiceNote ?? invoiceNote ?? '',
        freightBillNo: charges.freightBillNo || (data.is_invoice_generated ? data.invoiceNo : '') || freightBillNo || '',
        freightBillDate: charges.freightBillDate || (data.is_invoice_generated ? data.invoiceDate : null) || freightBillDate || null,
    };
};

export const deleteLorryReceipt = async (lrNo: string) => {
    const { error } = await withTimeout(supabase.from('lorry_receipts').delete().eq('lrNo', lrNo));
    if (error) throw error;
};

export const updateLorryReceiptStatus = async (lrNo: string, status: LRStatus) => {
    const { error } = await withTimeout(supabase
        .from('lorry_receipts')
        .update({ status, status_updated_at: new Date().toISOString() })
        .eq('lrNo', lrNo));
    if (error) throw error;
};

export const updateLorryReceiptInvoiceDetails = async (
    lrNos: string[], 
    invoiceNo: string, 
    invoiceDate: string,
    rowDetails?: { lrNo: string; gatePassNo?: string; extraPoint?: number; detention?: number; freight?: number }[],
    invoiceNote?: string
) => {
    // Mark as invoice generated in DB
    const { error } = await withTimeout(supabase
        .from('lorry_receipts')
        .update({
            is_invoice_generated: true
        })
        .in('lrNo', lrNos));
    if (error) throw error;

    for (const lrNo of lrNos) {
        try {
            const { data: currentLR } = await supabase
                .from('lorry_receipts')
                .select('charges, poNo, freight, invoiceNo')
                .eq('lrNo', lrNo)
                .single();

            const r = rowDetails?.find(item => item.lrNo === lrNo);

            const updatedCharges = {
                ...(currentLR?.charges || {}),
                freightBillNo: invoiceNo,
                freightBillDate: invoiceDate || null,
                extraPoint: r !== undefined ? Number(r.extraPoint || 0) : Number(currentLR?.charges?.extraPoint || 0),
                detention: r !== undefined ? Number(r.detention || 0) : Number(currentLR?.charges?.detention || 0),
                otherCharge: r !== undefined ? Number(r.extraPoint || 0) : Number(currentLR?.charges?.otherCharge || 0),
                gatePassNo: r?.gatePassNo ?? currentLR?.charges?.gatePassNo ?? '',
                invoiceNote: invoiceNote ?? currentLR?.charges?.invoiceNote ?? ''
            };

            await supabase
                .from('lorry_receipts')
                .update({
                    charges: updatedCharges,
                    freight: r !== undefined ? Number(r.freight || 0) : (currentLR?.freight || 0),
                    poNo: r?.gatePassNo || currentLR?.poNo || ''
                })
                .eq('lrNo', lrNo);
        } catch (err) {
            console.warn(`Could not update extra charges for LR ${lrNo}:`, err);
        }
    }
}

// Remove LRs from an invoice (un-invoice them)
export const clearLRInvoiceDetails = async (lrNos: string[]) => {
    if (!lrNos.length) return;
    const { error } = await withTimeout(supabase
        .from('lorry_receipts')
        .update({
            invoiceNo: '',
            invoiceDate: null,
            is_invoice_generated: false
        })
        .in('lrNo', lrNos));
    if (error) throw error;
};

// --- PODs ---

export const uploadPOD = async (file: File, lrNo: string): Promise<LorryReceipt> => {
    const effectiveUserId = await getEffectiveUserId();

    const fileExt = file.name.split('.').pop();
    const filePath = `${effectiveUserId}/${lrNo}_${Date.now()}.${fileExt}`;

    const { error: uploadError } = await supabase.storage
        .from('pods')
        .upload(filePath, file);

    if (uploadError) throw uploadError;

    // Update LR record
    const { data, error: updateError } = await supabase
        .from('lorry_receipts')
        .update({ pod_path: filePath })
        .eq('lrNo', lrNo)
        .select()
        .single();

    if (updateError) throw updateError;

    return {
        ...data,
        isInvoiceGenerated: data.isInvoiceGenerated ?? data.is_invoice_generated ?? false
    };
};

export const getPodSignedUrl = async (path: string): Promise<string> => {
    const { data, error } = await supabase.storage
        .from('pods')
        .createSignedUrl(path, 3600); // 1 hour
    if (error) throw error;
    return data.signedUrl;
};

export const deletePOD = async (path: string) => {
    const { error } = await supabase.storage.from('pods').remove([path]);
    if (error) throw error;
};

// --- Company Details & Assets ---

export const uploadCompanyAsset = async (file: File, type: 'logo' | 'signature'): Promise<string> => {
    const effectiveUserId = await getEffectiveUserId();
    const fileExt = file.name.split('.').pop();
    const fileName = `${type}_${Date.now()}.${fileExt}`;
    const filePath = `${effectiveUserId}/${fileName}`;

    const { error: uploadError } = await supabase.storage
        .from('company_assets')
        .upload(filePath, file, { upsert: true });

    if (uploadError) throw uploadError;

    const { data } = supabase.storage.from('company_assets').getPublicUrl(filePath);
    return data.publicUrl;
};

export const updateCompanyDetails = async (details: CompanyDetails): Promise<CompanyDetails> => {
    const effectiveUserId = await getEffectiveUserId();
    
    // Map frontend camelCase to DB snake_case for specific fields if needed
    // Assuming DB has columns name, logo_url, signature_image_url, etc.
    const payload = {
        ...details,
        user_id: effectiveUserId,
        // Map any mismatches here
        logo_url: details.logoUrl,
        signature_image_url: details.signatureImageUrl
    };

    const { data, error } = await withTimeout(supabase
        .from('company_details')
        .upsert(payload)
        .select()
        .single());

    if (error) throw error;
    return data;
};

export const getCompanyDetails = async (): Promise<CompanyDetails | null> => {
    const { data, error } = await supabase.from('company_details').select('*').single();
    // It's possible no details exist yet for new user
    if (error && error.code !== 'PGRST116') throw error;

    if (!data) return null;

    // Map snake_case to camelCase for RBAC fields and Asset URLs
    return {
        ...data,
        rbacEnabled: data.rbac_enabled,
        adminPasskey: data.admin_passkey,
        managerPasskey: data.manager_passkey,
        logoUrl: data.logo_url,
        signatureImageUrl: data.signature_image_url,
        tomtomApiKey: data.tomtom_api_key || ''
    };
};

export const saveCompanyDetails = async (details: CompanyDetails): Promise<CompanyDetails> => {
    const effectiveUserId = await getEffectiveUserId();

    // Map camelCase to snake_case for database
    const payload: any = {
        ...details,
        user_id: effectiveUserId,
        rbac_enabled: details.rbacEnabled,
        admin_passkey: details.adminPasskey,
        manager_passkey: details.managerPasskey,
        logo_url: details.logoUrl,
        signature_image_url: details.signatureImageUrl,
        tomtom_api_key: details.tomtomApiKey || null
    };

    // Remove camelCase fields to prevent "Column not found" errors
    delete payload.rbacEnabled;
    delete payload.adminPasskey;
    delete payload.managerPasskey;
    delete payload.logoUrl;
    delete payload.signatureImageUrl;
    delete payload.tomtomApiKey;

    console.log('💾 Saving company details with payload:', {
        ...payload,
        admin_passkey: payload.admin_passkey ? '***' : undefined,
        manager_passkey: payload.manager_passkey ? '***' : undefined
    });

    // Use upsert to handle both insert and update scenarios and avoid Primary Key violations
    // We specify onConflict: 'user_id' to ensure we update if the user already has a record
    let result = await withTimeout(supabase
        .from('company_details')
        .upsert(payload, { onConflict: 'user_id' })
        .select()
        .single());

    if (result.error) {
        console.error('❌ Supabase error details:', {
            message: result.error.message,
            details: result.error.details,
            hint: result.error.hint,
            code: result.error.code
        });

        // Fallback: Try saving without RBAC fields if schema error (missing columns)
        if (result.error.message?.includes('column') || result.error.code === '42703' || result.error.code === 'PGRST204') {
            console.warn("⚠️ Attempting fallback save without RBAC fields...");

            const fallbackPayload = { ...payload };
            delete (fallbackPayload as any).rbac_enabled;
            delete (fallbackPayload as any).admin_passkey;
            delete (fallbackPayload as any).manager_passkey;

            const fallbackResult = await withTimeout(supabase
                .from('company_details')
                .upsert(fallbackPayload, { onConflict: 'user_id' })
                .select()
                .single());

            if (!fallbackResult.error) {
                // Fallback succeeded!
                console.log('✅ Fallback save successful (Basic details only)');
                throw new Error("Basic settings SAVED ✅. However, RBAC settings failed (Run SQL Script in Supabase to fix).");
            }
        }

        // Provide helpful error message
        if (result.error.message?.includes('column') || result.error.code === '42703') {
            throw new Error(`Database schema error: ${result.error.message}. Please run the SQL migration script in Supabase SQL Editor.`);
        }

        throw result.error;
    }

    console.log('✅ Successfully saved company details');

    // Map snake_case back to camelCase for return
    return {
        ...result.data,
        rbacEnabled: result.data.rbac_enabled,
        adminPasskey: result.data.admin_passkey,
        managerPasskey: result.data.manager_passkey,
        logoUrl: result.data.logo_url,
        signatureImageUrl: result.data.signature_image_url,
        tomtomApiKey: result.data.tomtom_api_key || ''
    };
};

// --- Saved Parties & Trucks ---

export const getSavedParties = async (): Promise<SavedParty[]> => {
    const { data, error } = await supabase.from('saved_parties').select('*');
    if (error) throw error;
    return data || [];
};

export const saveSavedParty = async (party: SavedParty): Promise<SavedParty> => {
    const effectiveUserId = await getEffectiveUserId();
    const payload = { ...party, user_id: effectiveUserId };
    const { data, error } = await withTimeout(
        supabase.from('saved_parties').upsert(payload).select().single(),
        15000
    );
    if (error) throw error;
    return data;
};

export const deleteSavedParty = async (id: string) => {
    const { error } = await supabase.from('saved_parties').delete().eq('id', id);
    if (error) throw error;
};

export const getSavedTrucks = async (): Promise<SavedTruck[]> => {
    try {
        const { data, error } = await supabase.from('saved_trucks').select('*');
        if (error) {
            console.warn('Supabase getSavedTrucks error, falling back to local cache:', error);
            const cached = localStorage.getItem('bilty_cached_trucks');
            return cached ? JSON.parse(cached) : [];
        }
        
        // Merge with local extended garage properties if DB didn't have them
        const merged = (data || []).map((trk: any) => {
            try {
                const extRaw = localStorage.getItem(`bilty_truck_extended_${trk.truckNo}`);
                if (extRaw) {
                    const ext = JSON.parse(extRaw);
                    return { ...ext, ...trk };
                }
            } catch (e) {}
            return trk;
        });

        return merged;
    } catch (err) {
        console.warn('getSavedTrucks exception:', err);
        const cached = localStorage.getItem('bilty_cached_trucks');
        return cached ? JSON.parse(cached) : [];
    }
};

export const saveSavedTruck = async (truck: SavedTruck): Promise<SavedTruck> => {
    const effectiveUserId = await getEffectiveUserId();
    const payload = { ...truck, user_id: effectiveUserId };

    // Always persist to local extended storage immediately so data is never lost
    try {
        localStorage.setItem(`bilty_truck_extended_${truck.truckNo}`, JSON.stringify(truck));
    } catch (e) {
        console.warn('Failed saving truck to localStorage:', e);
    }

    try {
        // Try saving full payload to Supabase
        const { data, error } = await withTimeout(
            supabase.from('saved_trucks').upsert(payload).select().single(),
            12000
        );

        if (error) {
            // Check if error is due to missing columns in DB schema
            const errMsg = error.message?.toLowerCase() || '';
            if (errMsg.includes('column') || errMsg.includes('schema cache') || error.code === '42703' || error.code === 'PGRST204') {
                console.warn('⚠️ Supabase schema missing extended truck columns, falling back to basic truck fields in DB:', error.message);
                
                // Fallback: save only base fields in DB, extended fields remain in local storage
                const basePayload: any = {
                    truckNo: truck.truckNo,
                    ownerName: truck.ownerName || '',
                    contactNumber: truck.contactNumber || '',
                    user_id: effectiveUserId
                };
                if (truck.id) basePayload.id = truck.id;

                const { data: baseData, error: baseErr } = await withTimeout(
                    supabase.from('saved_trucks').upsert(basePayload).select().single(),
                    10000
                );
                if (baseErr) throw baseErr;
                return { ...truck, id: baseData?.id || truck.id };
            }
            throw error;
        }

        return { ...truck, ...data };
    } catch (err: any) {
        console.warn('saveSavedTruck DB error, fallback to offline local save:', err);
        // If network or permission error, still return truck with an ID so UI functions smoothly
        const offlineTruck = { ...truck, id: truck.id || `local_${Date.now()}` };
        try {
            const cached = JSON.parse(localStorage.getItem('bilty_cached_trucks') || '[]');
            const idx = cached.findIndex((t: SavedTruck) => t.truckNo === truck.truckNo);
            if (idx >= 0) cached[idx] = offlineTruck;
            else cached.push(offlineTruck);
            localStorage.setItem('bilty_cached_trucks', JSON.stringify(cached));
        } catch (e) {}
        return offlineTruck;
    }
};

export const deleteSavedTruck = async (id: string, truckNo?: string) => {
    try {
        if (truckNo) {
            localStorage.removeItem(`bilty_truck_extended_${truckNo}`);
        }
        if (!id.startsWith('local_')) {
            const { error } = await supabase.from('saved_trucks').delete().eq('id', id);
            if (error) console.warn('Supabase deleteSavedTruck error:', error);
        }
    } catch (e) {
        console.warn('deleteSavedTruck error:', e);
    }
};

// --- Vehicle Hiring ---

export const getVehicleHirings = async (): Promise<VehicleHiring[]> => {
    const { data, error } = await supabase.from('vehicle_hirings').select('*').order('date', { ascending: false });
    if (error) throw error;
    return data || [];
};

export const saveVehicleHiring = async (record: VehicleHiring): Promise<VehicleHiring> => {
    const effectiveUserId = await getEffectiveUserId();
    const payload = { ...record, user_id: effectiveUserId };
    const { data, error } = await supabase.from('vehicle_hirings').upsert(payload).select().single();
    if (error) throw error;
    return data;
};

export const deleteVehicleHiring = async (id: string) => {
    const { error } = await supabase.from('vehicle_hirings').delete().eq('id', id);
    if (error) throw error;
};

// --- Booking Register ---

export const getBookingRecords = async (): Promise<BookingRecord[]> => {
    const { data, error } = await supabase.from('booking_registers').select('*').order('date', { ascending: false });
    if (error) throw error;
    return data || [];
};

export const saveBookingRecord = async (record: BookingRecord): Promise<BookingRecord> => {
    const effectiveUserId = await getEffectiveUserId();
    const payload = { ...record, user_id: effectiveUserId };
    const { data, error } = await supabase.from('booking_registers').upsert(payload).select().single();
    if (error) throw error;
    return data;
};

export const deleteBookingRecord = async (id: string) => {
    const { error } = await supabase.from('booking_registers').delete().eq('id', id);
    if (error) throw error;
};

// --- Ledger Entries ---

export const getLedgerEntries = async (): Promise<LedgerEntry[]> => {
    const { data, error } = await withTimeout(
        supabase.from('ledger_entries').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }),
        15000
    );
    if (error && error.code !== 'PGRST116') throw error;
    return data || [];
};

export const addLedgerEntry = async (entry: Partial<LedgerEntry>) => {
    const finalUserId = await getEffectiveUserId();

    const { data, error } = await withTimeout(
        supabase.from('ledger_entries').insert([{ ...entry, user_id: finalUserId }]).select(),
        15000
    );
    if (error) throw error;
    return data[0];
};

export const subscribeToLedgerEntries = (callback: (payload: any) => void) => {
    return supabase.channel('ledger_entries_changes')
        .on('postgres_changes', {
            event: '*',
            schema: 'public',
            table: 'ledger_entries'
        }, callback)
        .subscribe();
};

// --- Vouchers ---

export const getVouchers = async (): Promise<Voucher[]> => {
    const { data, error } = await withTimeout(
        supabase.from('vouchers').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }),
        15000
    );
    if (error && error.code !== 'PGRST116') throw error;
    return data || [];
};

export const addVoucher = async (voucher: Partial<Voucher>) => {
    const finalUserId = await getEffectiveUserId();

    return withRetry(async () => {
        const { data, error } = await supabase
            .from('vouchers')
            .insert([{ ...voucher, user_id: finalUserId }])
            .select();
        if (error) {
            console.error('SUPABASE VOUCHER INSERT ERROR:', JSON.stringify(error));
            throw new Error(`Voucher DB Error [${error.code}]: ${error.message}`);
        }
        return data[0];
    }, 3, 2000);
};

export const saveVoucher = addVoucher;


export const updateVoucher = async (id: string, voucherUpdates: Partial<Voucher>) => {
    return withRetry(async () => {
        const { data, error } = await supabase
            .from('vouchers')
            .update(voucherUpdates)
            .eq('id', id)
            .select();
        if (error) {
            console.error('SUPABASE VOUCHER UPDATE ERROR:', JSON.stringify(error));
            throw new Error(`Voucher Update DB Error [${error.code}]: ${error.message}`);
        }
        return data[0];
    }, 3, 2000);
};

export const deleteVoucher = async (id: string) => {
    return withRetry(async () => {
        const { error } = await supabase
            .from('vouchers')
            .delete()
            .eq('id', id);
        if (error) {
            console.error('SUPABASE VOUCHER DELETE ERROR:', JSON.stringify(error));
            throw new Error(`Voucher Delete Error [${error.code}]: ${error.message}`);
        }
        return true;
    }, 3, 2000);
};

export const subscribeToVouchers = (callback: (payload: any) => void) => {
    return supabase.channel('vouchers_changes')
        .on('postgres_changes', {
            event: '*',
            schema: 'public',
            table: 'vouchers'
        }, callback)
        .subscribe();
};

// --- GPS Invoices ---

export const getGPSInvoices = async (): Promise<GPSInvoice[]> => {
    const { data, error } = await supabase.from('gps_invoices').select('*').order('date', { ascending: false }).order('created_at', { ascending: false });
    if (error && error.code !== 'PGRST116') throw error;
    
    return (data || []).map(inv => ({
        id: inv.id,
        invoiceNo: inv.invoice_no,
        date: inv.date,
        customerName: inv.customer_name,
        customerAddress: inv.customer_address,
        customerGst: inv.customer_gst,
        vehicleNo: inv.vehicle_no,
        gpsImei: inv.gps_imei,
        hsnCode: inv.hsn_code,
        quantity: inv.quantity,
        rate: inv.rate,
        taxRate: inv.tax_rate,
        taxType: inv.tax_type,
        cgst: inv.cgst,
        sgst: inv.sgst,
        igst: inv.igst,
        amount: inv.amount,
        status: inv.status,
        user_id: inv.user_id,
        created_at: inv.created_at
    }));
};

export const saveGPSInvoice = async (invoice: GPSInvoice): Promise<GPSInvoice> => {
    const finalUserId = await getEffectiveUserId();

    const payload = { ...invoice, user_id: finalUserId };
    
    // Map camelCase to snake_case
    const dbPayload = {
        id: payload.id,
        invoice_no: payload.invoiceNo,
        date: payload.date,
        customer_name: payload.customerName,
        customer_address: payload.customerAddress,
        customer_gst: payload.customerGst,
        vehicle_no: payload.vehicleNo,
        gps_imei: payload.gpsImei,
        hsn_code: payload.hsnCode,
        quantity: payload.quantity,
        rate: payload.rate,
        tax_rate: payload.taxRate,
        tax_type: payload.taxType,
        cgst: payload.cgst,
        sgst: payload.sgst,
        igst: payload.igst,
        amount: payload.amount,
        status: payload.status,
        user_id: payload.user_id
    };

    const { data, error } = await withTimeout(supabase.from('gps_invoices').upsert(dbPayload).select().single());
    if (error) throw error;
    
    // Map snake_case back to camelCase
    return {
        id: data.id,
        invoiceNo: data.invoice_no,
        date: data.date,
        customerName: data.customer_name,
        customerAddress: data.customer_address,
        customerGst: data.customer_gst,
        vehicleNo: data.vehicle_no,
        gpsImei: data.gps_imei,
        hsnCode: data.hsn_code,
        quantity: data.quantity,
        rate: data.rate,
        taxRate: data.tax_rate,
        taxType: data.tax_type,
        cgst: data.cgst,
        sgst: data.sgst,
        igst: data.igst,
        amount: data.amount,
        status: data.status,
        user_id: data.user_id,
        created_at: data.created_at
    };
};

export const deleteGPSInvoice = async (id: string) => {
    const { error } = await supabase.from('gps_invoices').delete().eq('id', id);
    if (error) throw error;
};

// --- Register Entries ---
export const getRegisterEntries = async () => {
    const { data, error } = await supabase.from('register_entries').select('*').order('created_at', { ascending: false });
    if (error && error.code !== 'PGRST116') throw error;
    return data || [];
};

export const saveRegisterEntry = async (entry: any) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) throw new Error("No authenticated user");

    const { data: appUser } = await supabase.from('app_users').select('admin_id').eq('operator_id', user.id).single();
    const finalUserId = appUser?.admin_id || user.id;

    const payload = { ...entry, admin_id: finalUserId };
    const { data, error } = await supabase.from('register_entries').upsert(payload).select().single();
    if (error) throw error;
    return data;
};

export const deleteRegisterEntry = async (id: string) => {
    const { error } = await supabase.from('register_entries').delete().eq('id', id);
    if (error) throw error;
};

// --- Ledger Statements (PDF Storage & Persistence) ---

export const saveLedgerStatement = async (statement: Omit<LedgerStatement, 'id' | 'created_at' | 'file_url'>, fileBlob?: Blob): Promise<LedgerStatement> => {
    const finalUserId = await getEffectiveUserId();
    let publicUrl = '';

    // 1. Upload to Supabase storage if fileBlob is provided
    if (fileBlob) {
        try {
            const { data: uploadData, error: uploadError } = await supabase.storage
                .from('statements')
                .upload(statement.file_path, fileBlob, { upsert: true });

            if (!uploadError) {
                const { data: pubData } = supabase.storage.from('statements').getPublicUrl(statement.file_path);
                publicUrl = pubData?.publicUrl || '';
            }
        } catch (storageErr) {
            console.warn("Storage upload failed, proceeding with DB save:", storageErr);
        }
    }

    // 2. Save metadata to database
    try {
        const { data, error } = await supabase.from('ledger_statements').insert([{
            ...statement,
            admin_id: statement.admin_id || finalUserId || 'admin',
            file_url: publicUrl || undefined
        }]).select().single();

        if (!error && data) {
            return data;
        }
    } catch (dbErr) {
        console.warn("DB save for ledger_statement failed, fallback to local:", dbErr);
    }

    // 3. Fallback: Always store locally in localStorage
    const localStatements: LedgerStatement[] = JSON.parse(localStorage.getItem('local_ledger_statements') || '[]');
    const newEntry: LedgerStatement = {
        id: `local-${Date.now()}`,
        admin_id: statement.admin_id || finalUserId || 'admin',
        party_name: statement.party_name,
        from_date: statement.from_date,
        to_date: statement.to_date,
        file_path: statement.file_path,
        file_url: publicUrl || undefined,
        created_at: new Date().toISOString()
    };
    localStatements.unshift(newEntry);
    localStorage.setItem('local_ledger_statements', JSON.stringify(localStatements.slice(0, 50)));
    return newEntry;
};

export const getLedgerStatements = async (): Promise<LedgerStatement[]> => {
    const localStatements: LedgerStatement[] = JSON.parse(localStorage.getItem('local_ledger_statements') || '[]');
    try {
        const { data, error } = await supabase.from('ledger_statements').select('*').order('created_at', { ascending: false });
        if (!error && data) {
            const seen = new Set(data.map((d: any) => d.id));
            const merged = [...data, ...localStatements.filter(l => !seen.has(l.id))];
            return merged;
        }
    } catch (e) {
        console.warn("Could not fetch remote ledger statements, using local:", e);
    }
    return localStatements;
};

export const deleteLedgerStatement = async (id: string, filePath?: string) => {
    // 1. Delete from storage if filePath exists
    if (filePath) {
        try {
            await supabase.storage.from('statements').remove([filePath]);
        } catch (storageError) {
            console.warn("Storage delete error:", storageError);
        }
    }

    // 2. Delete from database
    try {
        await supabase.from('ledger_statements').delete().eq('id', id);
    } catch (dbError) {
        console.warn("DB delete error:", dbError);
    }

    // 3. Delete from localStorage
    const localStatements: LedgerStatement[] = JSON.parse(localStorage.getItem('local_ledger_statements') || '[]');
    const updated = localStatements.filter(l => l.id !== id);
    localStorage.setItem('local_ledger_statements', JSON.stringify(updated));
};

// --- Payment Receipts (Accounting) ---

export const getPaymentReceipts = async (): Promise<PaymentReceipt[]> => {
    const { data, error } = await withTimeout(
        supabase.from('payment_receipts').select('*').order('date', { ascending: false }).order('created_at', { ascending: false }),
        15000
    );
    if (error && error.code !== 'PGRST116') throw error;
    return (data || []).map((r: any) => {
        let tds = Number(r.tds_amount) || 0;
        let tot = Number(r.total_amount) || 0;
        if (!tds && r.notes && r.notes.includes('[TDS:')) {
            const match = r.notes.match(/\[TDS:\s*₹?([0-9.]+)/i);
            if (match && match[1]) tds = Number(match[1]) || 0;
        }
        if (!tot) {
            tot = (Number(r.amount) || 0) + tds;
        }
        return {
            ...r,
            tds_amount: tds,
            total_amount: tot,
            invoice_nos: r.invoice_nos || []
        };
    });
};

export const savePaymentReceipt = async (receipt: PaymentReceipt): Promise<PaymentReceipt> => {
    const finalUserId = await getEffectiveUserId();
    const payload = { ...receipt, user_id: finalUserId };
    try {
        const { data, error } = await withTimeout(
            supabase.from('payment_receipts').upsert(payload).select().single(),
            15000
        );
        if (error) throw error;
        return data;
    } catch (err: any) {
        // Graceful fallback if columns tds_amount or total_amount do not exist in the database yet
        if (err?.message && (err.message.includes('tds_amount') || err.message.includes('total_amount'))) {
            const safeNotes = [
                receipt.notes || '',
                receipt.tds_amount ? `[TDS: ₹${receipt.tds_amount} | Total: ₹${receipt.total_amount || (receipt.amount + (receipt.tds_amount || 0))}]` : ''
            ].filter(Boolean).join(' ');

            const fallbackPayload = { ...payload, notes: safeNotes };
            delete (fallbackPayload as any).tds_amount;
            delete (fallbackPayload as any).total_amount;

            const { data, error } = await withTimeout(
                supabase.from('payment_receipts').upsert(fallbackPayload).select().single(),
                15000
            );
            if (error) throw error;
            return { ...data, tds_amount: receipt.tds_amount, total_amount: receipt.total_amount };
        }
        throw err;
    }
};

export const deletePaymentReceipt = async (id: string) => {
    const { error } = await supabase.from('payment_receipts').delete().eq('id', id);
    if (error) throw error;
};

// --- Extended Ledger Functions ---

export const updateLedgerEntry = async (id: string, updates: Partial<import('../types').LedgerEntry>) => {
    const { data, error } = await withTimeout(
        supabase.from('ledger_entries').update(updates).eq('id', id).select().single(),
        15000
    );
    if (error) throw error;
    return data;
};

export const deleteLedgerEntry = async (id: string) => {
    const { error } = await supabase.from('ledger_entries').delete().eq('id', id);
    if (error) throw error;
};

// --- Other Bills (Super Admin Custom Tax Invoices) ---

const OTHER_BILLS_STORAGE_KEY = 'bilty_superadmin_other_bills_v1';

const readLocalOtherBills = (): OtherBill[] => {
    try {
        const raw = localStorage.getItem(OTHER_BILLS_STORAGE_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
    } catch {
        return [];
    }
};

const writeLocalOtherBills = (bills: OtherBill[]) => {
    try {
        localStorage.setItem(OTHER_BILLS_STORAGE_KEY, JSON.stringify(bills));
    } catch (err) {
        console.warn('Failed to persist other bills locally:', err);
    }
};

const isMissingTableError = (err: any): boolean => {
    const code = String(err?.code || '');
    const msg = String(err?.message || '').toLowerCase();
    return (
        code === '42P01' ||
        code === 'PGRST205' ||
        msg.includes('other_bills') && (msg.includes('does not exist') || msg.includes('schema cache') || msg.includes('not find'))
    );
};

export const getOtherBills = async (): Promise<{ bills: OtherBill[]; source: 'supabase' | 'local' }> => {
    try {
        const { data, error } = await withTimeout(
            supabase
                .from('other_bills')
                .select('*')
                .order('bill_date', { ascending: false })
                .order('created_at', { ascending: false }),
            12000
        );
        if (error) throw error;
        const remoteBills: OtherBill[] = (data || []).map((row: any) => ({
            ...(row.payload || {}),
            id: row.id,
            invoiceNo: row.payload?.invoiceNo || row.bill_no,
            invoiceDate: row.payload?.invoiceDate || row.bill_date,
            status: row.payload?.status || row.status || 'Draft',
            totalAmount: Number(row.total_amount ?? row.payload?.totalAmount ?? 0),
            user_id: row.user_id,
            created_at: row.created_at,
            updated_at: row.updated_at,
        }));
        writeLocalOtherBills(remoteBills);
        return { bills: remoteBills, source: 'supabase' };
    } catch (err: any) {
        if (!isMissingTableError(err)) {
            console.warn('Supabase getOtherBills fallback to localStorage:', err?.message || err);
        }
        return { bills: readLocalOtherBills(), source: 'local' };
    }
};

export const saveOtherBill = async (bill: OtherBill): Promise<{ bill: OtherBill; source: 'supabase' | 'local' }> => {
    const now = new Date().toISOString();
    const normalized: OtherBill = {
        ...bill,
        updated_at: now,
        created_at: bill.created_at || now,
    };

    try {
        const finalUserId = await getEffectiveUserId();
        const dbPayload = {
            id: normalized.id,
            bill_no: normalized.invoiceNo,
            bill_date: normalized.invoiceDate,
            seller_name: normalized.seller?.name || '',
            buyer_name: normalized.billTo?.name || '',
            total_amount: Number(normalized.totalAmount || 0),
            status: normalized.status || 'Draft',
            payload: { ...normalized, user_id: finalUserId },
            user_id: finalUserId,
            updated_at: now,
        };
        const { data, error } = await withTimeout(
            supabase.from('other_bills').upsert(dbPayload).select().single(),
            15000
        );
        if (error) throw error;
        const saved: OtherBill = {
            ...(data.payload || normalized),
            id: data.id,
            user_id: data.user_id,
            created_at: data.created_at,
            updated_at: data.updated_at,
        };
        const current = readLocalOtherBills();
        writeLocalOtherBills([saved, ...current.filter(b => b.id !== saved.id)]);
        return { bill: saved, source: 'supabase' };
    } catch (err: any) {
        if (!isMissingTableError(err)) {
            console.warn('Supabase saveOtherBill fallback to localStorage:', err?.message || err);
        }
        const current = readLocalOtherBills();
        writeLocalOtherBills([normalized, ...current.filter(b => b.id !== normalized.id)]);
        return { bill: normalized, source: 'local' };
    }
};

export const deleteOtherBill = async (id: string): Promise<{ source: 'supabase' | 'local' }> => {
    const current = readLocalOtherBills();
    writeLocalOtherBills(current.filter(b => b.id !== id));
    try {
        const { error } = await withTimeout(supabase.from('other_bills').delete().eq('id', id), 12000);
        if (error) throw error;
        return { source: 'supabase' };
    } catch (err: any) {
        if (!isMissingTableError(err)) {
            console.warn('Supabase deleteOtherBill fallback to localStorage:', err?.message || err);
        }
        return { source: 'local' };
    }
};

/**
 * Subscribe to real-time changes across core BiltyBook tables so dashboard
 * metrics, recent activity, and lists stay synchronized live.
 */
export const subscribeToDashboardChanges = (onChange: () => void) => {
    const channel = supabase
        .channel('dashboard_live_sync')
        .on('postgres_changes', { event: '*', schema: 'public', table: 'lorry_receipts' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'saved_parties' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'saved_trucks' }, onChange)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'company_details' }, onChange)
        .subscribe();

    return () => {
        supabase.removeChannel(channel);
    };
};

