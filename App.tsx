
import React, { useState, useEffect, lazy, Suspense } from 'react';
import { Toaster, toast } from 'react-hot-toast';
import { Session, Subscription } from '@supabase/supabase-js';
import Auth from './components/Auth';
import { RunningTruckLoader } from './components/BookTruckAnimation';

// Helper to auto-recover when a new deployment creates new chunk hashes
function lazyRetry<T extends React.ComponentType<any>>(
    factory: () => Promise<{ default: T }>
) {
    return lazy(async () => {
        try {
            return await factory();
        } catch (error: any) {
            const msg = error?.message || '';
            const isChunkError =
                msg.includes('Failed to fetch dynamically imported module') ||
                msg.includes('Importing a module script failed') ||
                msg.includes('error loading dynamically imported module');

            const lastReload = sessionStorage.getItem('chunk_retry_reload');
            const now = Date.now();
            if (isChunkError && (!lastReload || now - parseInt(lastReload, 10) > 10000)) {
                sessionStorage.setItem('chunk_retry_reload', now.toString());
                window.location.reload();
            }
            throw error;
        }
    });
}

// Heavy & post-login components — lazy loaded with auto-retry so Auth/Login loads instantly
const Header = lazyRetry(() => import('./components/Header'));
const Dashboard = lazyRetry(() => import('./components/Dashboard'));
const LRList = lazyRetry(() => import('./components/LRList'));
const LRForm = lazyRetry(() => import('./components/LRForm'));
const AdBanner = lazyRetry(() => import('./components/AdBanner'));
const GadiDostPromoModal = lazyRetry(() => import('./components/GadiDostPromoModal'));
const VehicleHiring = lazyRetry(() => import('./components/VehicleHiring'));
const BookingRegister = lazyRetry(() => import('./components/BookingRegister'));
const DataManagement = lazyRetry(() => import('./components/DataManagement'));
const PartyManagement = lazyRetry(() => import('./components/PartyManagement'));
const TruckManagement = lazyRetry(() => import('./components/TruckManagement'));
const InvoiceList = lazyRetry(() => import('./components/InvoiceList'));
const PODUploadModal = lazyRetry(() => import('./components/PODUploadModal'));
const PasswordResetModal = lazyRetry(() => import('./components/PasswordResetModal'));
const RoleSelection = lazyRetry(() => import('./components/RoleSelection'));
const AdminPanel3D = lazyRetry(() => import('./components/AdminPanel3D'));
const GPSPanel = lazyRetry(() => import('./components/GPSPanel'));
const ReportsView = lazyRetry(() => import('./components/ReportsView'));
const SettingsModal = lazyRetry(() => import('./components/SettingsModal'));
const AccountingView = lazyRetry(() => import('./components/AccountingView'));
import {
    LorryReceipt,
    CompanyDetails,
    SavedParty,
    SavedTruck,
    View,
    LRStatus
} from './types';

import { VALID_VIEWS, parseRoute, buildRouteHash } from './utils/navigation';
import {
    getLorryReceipts,
    saveLorryReceipt,
    deleteLorryReceipt,
    getCompanyDetails,
    saveCompanyDetails,
    subscribeToAuthState,
    signOut,
    signIn,
    getSession,
    updateLorryReceiptStatus,
    uploadPOD,
    uploadCompanyAsset,
    getPodSignedUrl,
    updateLorryReceiptInvoiceDetails,
    clearLRInvoiceDetails,
    getSavedParties,
    saveSavedParty,
    deleteSavedParty,
    getSavedTrucks,
    saveSavedTruck,
    deleteSavedTruck,
    updateUserPassword,
    getPendingAccessRequests,
    listenForAdminAccessRequests,
    approveAccessRequest,
    rejectAccessRequest,
    checkOperatorRole,
    subscribeToDashboardChanges
} from './services/supabaseService';
import { t, Language } from './utils/translations';

const defaultCompanyDetails: CompanyDetails = {
    name: '',
    logoUrl: '',
    signatureImageUrl: '',
    tagline: '',
    address: '',
    email: '',
    web: '',
    contact: [],
    pan: '',
    gstn: '',
    bankDetails: {
        name: '',
        branch: '',
        accountNo: '',
        ifscCode: ''
    },
    jurisdictionCity: '',
    branchLocations: []
};

const App: React.FC = () => {
    const [session, setSession] = useState<Session | null>(null);
    const [lorryReceipts, setLorryReceipts] = useState<LorryReceipt[]>(() => {
        try {
            const cached = localStorage.getItem('bilty_cached_lrs');
            return cached ? JSON.parse(cached) : [];
        } catch {
            return [];
        }
    });
    const [savedParties, setSavedParties] = useState<SavedParty[]>(() => {
        try {
            const cached = localStorage.getItem('bilty_cached_parties');
            return cached ? JSON.parse(cached) : [];
        } catch {
            return [];
        }
    });
    const [savedTrucks, setSavedTrucks] = useState<SavedTruck[]>(() => {
        try {
            const cached = localStorage.getItem('bilty_cached_trucks');
            return cached ? JSON.parse(cached) : [];
        } catch {
            return [];
        }
    });
    const [editingLR, setEditingLR] = useState<LorryReceipt | null>(null);
    const [companyDetails, setCompanyDetails] = useState<CompanyDetails>(() => {
        try {
            const cached = localStorage.getItem('bilty_cached_company');
            return cached ? JSON.parse(cached) : defaultCompanyDetails;
        } catch {
            return defaultCompanyDetails;
        }
    });
    const initialRoute = parseRoute();
    const [currentView, setCurrentView] = useState<View>(initialRoute.view);
    const [routeParams, setRouteParams] = useState<Record<string, string>>(initialRoute.params);
    const [dashboardSection, setDashboardSection] = useState<'lr' | 'data' | 'emergency' | null>(() => {
        if (initialRoute.view === 'dashboard' && initialRoute.params.section) {
            const sec = initialRoute.params.section as 'lr' | 'data' | 'emergency';
            return ['lr', 'data', 'emergency'].includes(sec) ? sec : null;
        }
        return null;
    });
    const [viewHistory, setViewHistory] = useState<View[]>([]);
    const [isLoading, setIsLoading] = useState<boolean>(() => {
        try {
            const hash = window.location.hash || '';
            if (hash.includes('access_token=') || hash.includes('type=recovery') || window.location.search.includes('code=')) {
                return true;
            }
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && k.startsWith('sb-') && k.endsWith('-auth-token')) {
                    return true;
                }
            }
        } catch {
            // ignore storage errors
        }
        return false;
    });
    const [isDataLoading, setIsDataLoading] = useState(false);
    const [uploadingPODFor, setUploadingPODFor] = useState<LorryReceipt | null>(null);
    const [language, setLanguage] = useState<Language>(() => {
        return (localStorage.getItem('bilty_language') as Language) || 'en';
    });
    const handleSetLanguage = (lang: Language) => {
        setLanguage(lang);
        localStorage.setItem('bilty_language', lang);
    };
    const [isPasswordResetting, setIsPasswordResetting] = useState(false);
    const [currentRole, setCurrentRole] = useState<'Admin' | 'Manager' | 'Operator'>(() => {
        return (sessionStorage.getItem('currentRole') as 'Admin' | 'Manager' | 'Operator') || 'Admin';
    });
    const [showRoleSelection, setShowRoleSelection] = useState(false);
    const [roleSelectionError, setRoleSelectionError] = useState('');
    const [isVerifyPasswordModalOpen, setIsVerifyPasswordModalOpen] = useState(false);
    const [passwordForVerification, setPasswordForVerification] = useState('');
    const [headerSettingsTrigger, setHeaderSettingsTrigger] = useState(0);
    const [isVerifyingPassword, setIsVerifyingPassword] = useState(false);
    const [managerRequests, setManagerRequests] = useState<any[]>([]);
    const [isAdminPanelOpen, setIsAdminPanelOpen] = useState(false);
    const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
    const [superAdminViewMode, setSuperAdminViewMode] = useState<'admin_panel' | 'user_app'>('admin_panel');
    const [showGadiDostPromo, setShowGadiDostPromo] = useState(false);

    const clearCachedAccountData = () => {
        try {
            localStorage.removeItem('bilty_cached_lrs');
            localStorage.removeItem('bilty_cached_parties');
            localStorage.removeItem('bilty_cached_trucks');
            localStorage.removeItem('bilty_cached_company');
            localStorage.removeItem('bilty_cached_user_id');
        } catch (e) {
            console.warn('Failed to clear cached account data:', e);
        }
    };

    const isSuperAdmin = session?.user?.email === 'admin@ssk.com';


    const handleError = (error: unknown, fallbackMessage: string) => {
        console.error(fallbackMessage, error);
        toast.error(`${fallbackMessage}: ${error instanceof Error ? error.message : String(error)}`);
    };


    const handleUpdateDetails = async (details: CompanyDetails): Promise<boolean> => {
        const toastId = toast.loading('Saving settings...');
        try {
            const saved = await saveCompanyDetails(details);
            setCompanyDetails(saved);
            toast.success('Settings updated successfully', { id: toastId });
            setHeaderSettingsTrigger(prev => prev + 1);
            return true;
        } catch (error) {
            toast.dismiss(toastId);
            handleError(error, "Failed to save settings");
            return false;
        }
    };

    const handleUploadAsset = async (file: File, type: 'logo' | 'signature'): Promise<string | null> => {
        const toastId = toast.loading(`Uploading ${type}...`);
        try {
            const url = await uploadCompanyAsset(file, type);
            const updated = { ...companyDetails, [type === 'logo' ? 'logoUrl' : 'signatureImageUrl']: url };
            setCompanyDetails(updated);
            await saveCompanyDetails(updated);
            toast.success(`${type === 'logo' ? 'Logo' : 'Signature'} uploaded successfully`, { id: toastId });
            setHeaderSettingsTrigger(prev => prev + 1);
            return url;
        } catch (error) {
            toast.dismiss(toastId);
            handleError(error, "Failed to upload asset");
            return null;
        }
    };

    const handleRoleChangeRequest = (role: 'Admin' | 'Manager') => {
        if (role === 'Admin' && companyDetails.rbacEnabled) {
            const passkey = prompt("Enter Admin Passkey:");
            if (passkey) {
                handleRoleChange(role, passkey);
            }
        } else if (role === 'Manager' && companyDetails.rbacEnabled && currentRole !== 'Admin') {
            const passkey = prompt("Enter Manager Passkey:");
            if (passkey) {
                handleRoleChange(role, passkey);
            }
        } else {
            handleRoleChange(role);
        }
    };

    const navigateTo = (view: View, params?: Record<string, string | null | undefined> | boolean, replace = false) => {
        if (!VALID_VIEWS.includes(view)) return;

        // Support backward compatibility if 2nd arg is boolean replace
        let paramObj: Record<string, string> = {};
        let shouldReplace = replace;
        if (typeof params === 'boolean') {
            shouldReplace = params;
        } else if (params) {
            Object.entries(params).forEach(([k, v]) => {
                if (v !== undefined && v !== null && v !== '') {
                    paramObj[k] = String(v);
                }
            });
        }

        // RBAC access guard
        const isManager = currentRole === 'Manager';
        const isOperator = currentRole === 'Operator';
        const restrictedViewsManager: View[] = ['vehicle-hiring', 'booking-register', 'data-management', 'invoices'];
        const restrictedViewsOperator: View[] = ['vehicle-hiring', 'invoices', 'vouchers'];
        if ((isManager && companyDetails.rbacEnabled && restrictedViewsManager.includes(view)) ||
            (isOperator && restrictedViewsOperator.includes(view))) {
            toast.error("Access Restricted: You don't have permission to access this screen.");
            return;
        }

        const targetHash = buildRouteHash(view, paramObj);
        if (window.location.hash !== targetHash) {
            if (shouldReplace) {
                window.history.replaceState({ view, params: paramObj }, '', targetHash);
            } else {
                window.history.pushState({ view, params: paramObj }, '', targetHash);
            }
        } else if (shouldReplace) {
            window.history.replaceState({ view, params: paramObj }, '', targetHash);
        }

        setViewHistory(prev => [...prev, currentView]);
        setCurrentView(view);
        setRouteParams(paramObj);

        if (view === 'dashboard') {
            const sec = paramObj.section as 'lr' | 'data' | 'emergency' | undefined;
            setDashboardSection(sec && ['lr', 'data', 'emergency'].includes(sec) ? sec : null);
        }
    };

    const handleSetDashboardSection = (sec: 'lr' | 'data' | 'emergency' | null) => {
        setDashboardSection(sec);
        navigateTo('dashboard', sec ? { section: sec } : {});
    };

    const navigateBack = () => {
        // If there's previous browser history in this session, trigger browser back
        if (window.history.length > 1) {
            window.history.back();
        } else if (viewHistory.length > 0) {
            const prev = viewHistory[viewHistory.length - 1];
            setViewHistory(h => h.slice(0, -1));
            navigateTo(prev || 'dashboard', {}, true);
        } else {
            navigateTo('dashboard', {}, true);
        }
    };

    // ── Listen to browser Back and Forward navigation (Chrome popstate) ──
    useEffect(() => {
        const handlePopState = (event: PopStateEvent) => {
            const parsed = parseRoute();
            const stateView = event.state?.view;
            const targetView: View = (VALID_VIEWS.includes(stateView) ? stateView : parsed.view) as View;
            const params: Record<string, string> = event.state?.params || parsed.params || {};

            const isManager = currentRole === 'Manager';
            const isOperator = currentRole === 'Operator';
            const restrictedViewsManager: View[] = ['vehicle-hiring', 'booking-register', 'data-management', 'invoices'];
            const restrictedViewsOperator: View[] = ['vehicle-hiring', 'invoices', 'vouchers'];
            if ((isManager && companyDetails.rbacEnabled && restrictedViewsManager.includes(targetView)) ||
                (isOperator && restrictedViewsOperator.includes(targetView))) {
                setCurrentView('dashboard');
                setDashboardSection(null);
                setRouteParams({});
                window.history.replaceState({ view: 'dashboard', params: {} }, '', '#dashboard');
                return;
            }

            if (targetView === 'dashboard') {
                const sec = params.section as 'lr' | 'data' | 'emergency' | undefined;
                setDashboardSection(sec && ['lr', 'data', 'emergency'].includes(sec) ? sec : null);
            }

            if (targetView === 'form' && params.edit) {
                const found = lorryReceipts.find(l => l.lrNo === params.edit);
                if (found) setEditingLR(found);
            } else if (targetView === 'form' && !params.edit) {
                setEditingLR(null);
            }

            if (params.modal === 'settings') {
                setIsSettingsModalOpen(true);
            } else {
                setIsSettingsModalOpen(false);
            }

            if (params.modal === 'admin') {
                setIsAdminPanelOpen(true);
            } else {
                setIsAdminPanelOpen(false);
            }

            setCurrentView(targetView);
            setRouteParams(params);
        };

        window.addEventListener('popstate', handlePopState);
        return () => window.removeEventListener('popstate', handlePopState);
    }, [currentRole, companyDetails.rbacEnabled, lorryReceipts]);

    // ── Keep active URL hash synced with active session ──
    useEffect(() => {
        if (session && !isLoading) {
            const activeView = VALID_VIEWS.includes(currentView) ? currentView : 'dashboard';
            const activeParams = { ...routeParams };
            if (activeView === 'dashboard') {
                if (dashboardSection) {
                    activeParams.section = dashboardSection;
                } else {
                    delete activeParams.section;
                }
            }
            const expectedHash = buildRouteHash(activeView, activeParams);
            if (window.location.hash !== expectedHash) {
                window.history.replaceState({ view: activeView, params: activeParams }, '', expectedHash);
            }
        }
    }, [session, isLoading, currentView, dashboardSection, routeParams]);

    useEffect(() => {
        // Dynamic favicon
        if (companyDetails.logoUrl) {
            const link = document.querySelector("link[rel*='icon']") || document.createElement('link');
            (link as HTMLLinkElement).type = 'image/x-icon';
            (link as HTMLLinkElement).rel = 'shortcut icon';
            (link as HTMLLinkElement).href = companyDetails.logoUrl;
            document.getElementsByTagName('head')[0].appendChild(link);
        }
    }, [companyDetails.logoUrl]);

    useEffect(() => {
        let authSubscription: Subscription | null = null;

        // Safety timeout: never stay stuck on loading screen for more than 1.5 seconds
        const loadingTimeout = setTimeout(() => {
            setIsLoading(false);
        }, 1500);

        const setupAuth = async () => {
            try {
                const currentSession = await getSession();
                setSession(currentSession);

                if (currentSession) {
                    // ✅ FIX 1: Clear loading immediately — don't wait for role check
                    clearTimeout(loadingTimeout);
                    setIsLoading(false);

                    // Role check runs in background after UI is already unblocked
                    if (currentSession.user?.email !== 'gps@ssk.com') {
                        checkOperatorRole().then(roleInfo => {
                            if (roleInfo && !roleInfo.isAdmin) {
                                sessionStorage.setItem('currentRole', 'Operator');
                                sessionStorage.setItem('adminId', roleInfo.adminId);
                                setCurrentRole('Operator');
                            }
                        }).catch(roleErr => {
                            console.warn('checkOperatorRole failed, defaulting to Admin:', roleErr);
                        });
                    }
                } else {
                    clearTimeout(loadingTimeout);
                    setIsLoading(false);
                }

                const { data } = subscribeToAuthState(async (event, session) => {
                    if (event === 'SIGNED_OUT' || !session) {
                        setSession(null);
                        setIsLoading(false);
                        sessionStorage.removeItem('currentRole');
                        sessionStorage.removeItem('adminId');
                        sessionStorage.removeItem('roleSelected');
                        sessionStorage.removeItem('gadidost_login_promo_shown');
                        clearCachedAccountData();
                        setShowGadiDostPromo(false);
                        setCurrentRole('Admin');
                        setLorryReceipts([]);
                        setSavedParties([]);
                        setSavedTrucks([]);
                        setCompanyDetails(defaultCompanyDetails);
                        setCurrentView('dashboard');
                        setDashboardSection(null);
                        setViewHistory([]);
                        setIsPasswordResetting(false);
                        return;
                    }

                    if (session) {
                        const cachedUserId = localStorage.getItem('bilty_cached_user_id');
                        if (cachedUserId && cachedUserId !== session.user.id) {
                            clearCachedAccountData();
                            setLorryReceipts([]);
                            setSavedParties([]);
                            setSavedTrucks([]);
                            setCompanyDetails(defaultCompanyDetails);
                        }
                        // ✅ FIX 1b: Unblock loading immediately, role check in background
                        setIsLoading(false);

                        if (session.user?.email === 'admin@ssk.com') {
                            sessionStorage.setItem('currentRole', 'Admin');
                            sessionStorage.setItem('roleSelected', 'true');
                            sessionStorage.setItem('isSuperAdmin', 'true');
                            setCurrentRole('Admin');
                        } else if (session.user?.email !== 'gps@ssk.com') {
                            checkOperatorRole().then(roleInfo => {
                                if (roleInfo && !roleInfo.isAdmin) {
                                    sessionStorage.setItem('currentRole', 'Operator');
                                    sessionStorage.setItem('adminId', roleInfo.adminId);
                                    setCurrentRole('Operator');
                                } else if (roleInfo && roleInfo.isAdmin) {
                                    const storedRole = sessionStorage.getItem('currentRole');
                                    if (!storedRole || storedRole === 'Operator') {
                                        sessionStorage.setItem('currentRole', 'Admin');
                                        setCurrentRole('Admin');
                                    }
                                }
                            }).catch(roleErr => {
                                console.warn('checkOperatorRole (auth event) failed:', roleErr);
                            });
                        }
                    }

                    setSession(session);

                    if (event === 'PASSWORD_RECOVERY') {
                        setIsPasswordResetting(true);
                    }
                });
                authSubscription = data.subscription;

            } catch (error: any) {
                if (error?.message?.includes('signal is aborted') || error?.name === 'AbortError') {
                    // Ignore abort errors from rapid re-renders or overlapping auth requests
                    return;
                }
                handleError(error, "Failed to initialize authentication");
                setIsLoading(false);
            }
        };

        setupAuth();

        // Fallback: Check URL hash explicitly for recovery links in case event is missed
        const hash = window.location.hash;
        if (hash && hash.includes('type=recovery')) {
            setIsPasswordResetting(true);
            // We delay clearing the hash so Supabase has time to process the token and set the session
            setTimeout(() => {
                window.history.replaceState(null, '', window.location.pathname);
            }, 2000);
        }

        return () => {
            authSubscription?.unsubscribe();
            clearTimeout(loadingTimeout);
        };
    }, []);

    const lastFetchedAtRef = React.useRef<number>(0);

    const fetchData = async (silent = false) => {
        if (!session) {
            setIsLoading(false);
            return;
        }
        if (session.user?.email === 'gps@ssk.com') {
            setIsLoading(false);
            return;
        }
        const cachedUserId = localStorage.getItem('bilty_cached_user_id');
        if (cachedUserId !== session.user.id) {
            clearCachedAccountData();
            setLorryReceipts([]);
            setSavedParties([]);
            setSavedTrucks([]);
            setCompanyDetails(defaultCompanyDetails);
        }
        if (!silent) setIsDataLoading(true);
        // Sub-users (Operators) are limited to the last 50 LRs
        const isSubUser = sessionStorage.getItem('currentRole') === 'Operator';
        const lrLimit = isSubUser ? 50 : undefined;
        try {
            const [lrs, company, parties, trucks] = await Promise.all([
                getLorryReceipts(lrLimit),
                getCompanyDetails(),
                getSavedParties(),
                getSavedTrucks()
            ]);
            setLorryReceipts(lrs);
            setCompanyDetails(company || defaultCompanyDetails);
            setSavedParties(parties);
            setSavedTrucks(trucks);
            lastFetchedAtRef.current = Date.now();
            try {
                localStorage.setItem('bilty_cached_user_id', session.user.id);
                localStorage.setItem('bilty_cached_lrs', JSON.stringify(lrs));
                if (company) {
                    localStorage.setItem('bilty_cached_company', JSON.stringify(company));
                } else {
                    localStorage.removeItem('bilty_cached_company');
                }
                localStorage.setItem('bilty_cached_parties', JSON.stringify(parties));
                localStorage.setItem('bilty_cached_trucks', JSON.stringify(trucks));
            } catch (cacheErr) {
                console.warn('Failed to update localStorage caches:', cacheErr);
            }
        } catch (error) {
            if (!silent) handleError(error, "Failed to load data");
        } finally {
            if (!silent) setIsDataLoading(false);
            setIsLoading(false);
        }
    };

    useEffect(() => {
        if (session) {
            fetchData();
        }
    }, [session?.user?.id]);

    // Real-time Supabase sync for LRs, Parties, Trucks & Company Details
    useEffect(() => {
        if (!session || session.user?.email === 'gps@ssk.com') return;

        let debounceTimer: ReturnType<typeof setTimeout> | null = null;
        const scheduleSilentRefresh = () => {
            if (debounceTimer) clearTimeout(debounceTimer);
            debounceTimer = setTimeout(() => {
                fetchData(true);
            }, 400);
        };

        const unsubscribe = subscribeToDashboardChanges(scheduleSilentRefresh);
        const handleFocusRefresh = () => {
            if (Date.now() - lastFetchedAtRef.current > 15000) {
                fetchData(true);
            }
        };
        window.addEventListener('focus', handleFocusRefresh);

        return () => {
            if (debounceTimer) clearTimeout(debounceTimer);
            unsubscribe();
            window.removeEventListener('focus', handleFocusRefresh);
        };
    }, [session?.user?.id]);

    // Refresh live data silently when returning to list/dashboard (with 15s cooldown to keep tab switches instant)
    const prevViewRef = React.useRef<View | null>(null);
    useEffect(() => {
        if (!session || session.user?.email === 'gps@ssk.com') return;
        const prev = prevViewRef.current;
        prevViewRef.current = currentView;
        if ((currentView === 'list' || currentView === 'dashboard') && prev !== null && prev !== currentView) {
            if (Date.now() - lastFetchedAtRef.current > 15000) {
                fetchData(true);
            }
        }
    }, [currentView, session]);

    // Show role selection after login if RBAC is enabled (Bypassed for Super Admin admin@ssk.com)
    useEffect(() => {
        if (session && companyDetails.rbacEnabled && !showRoleSelection && currentRole === 'Admin' && session.user?.email !== 'admin@ssk.com') {
            // Check if we need to show role selection (only on fresh login)
            const hasSelectedRole = sessionStorage.getItem('roleSelected');
            if (!hasSelectedRole) {
                setShowRoleSelection(true);
            }
        }
    }, [session, companyDetails.rbacEnabled]);

    // Show Gadi Dost partner promo modal once per login session after authentication
    useEffect(() => {
        if (
            session &&
            !isLoading &&
            !isPasswordResetting &&
            !showRoleSelection &&
            session.user?.email !== 'gps@ssk.com' &&
            !(isSuperAdmin && superAdminViewMode === 'admin_panel')
        ) {
            try {
                if (sessionStorage.getItem('gadidost_login_promo_shown') !== 'true') {
                    sessionStorage.setItem('gadidost_login_promo_shown', 'true');
                    setShowGadiDostPromo(true);
                }
            } catch (e) {
                console.warn('Unable to read/write gadidost_login_promo_shown:', e);
            }
        }
    }, [session, isLoading, isPasswordResetting, showRoleSelection, isSuperAdmin, superAdminViewMode]);

    // Listen for Manager Access Requests
    useEffect(() => {
        if (session?.user?.email && session.user.email !== 'gps@ssk.com' && currentRole === 'Admin') {
            getPendingAccessRequests(session.user.email)
                .then(reqs => setManagerRequests(reqs))
                .catch(e => console.error("Error fetching requests:", e));

            const subscription = listenForAdminAccessRequests(session.user.email, (newReq) => {
                setManagerRequests(prev => [...prev, newReq]);
                toast(`New Manager Access Request from ${newReq.manager_name}`, { icon: '👋', duration: 6000 });
            });

            return () => { subscription.unsubscribe(); };
        } else {
            setManagerRequests([]);
        }
    }, [session?.user?.email, currentRole]);

    const handleApproveManagerRequest = async (request: any) => {
        if (!session) return;
        const toastId = toast.loading('Approving request and generating session...');
        try {
            // Give the manager our session (access and refresh token)
            const currentSession = await getSession();
            if (!currentSession) throw new Error("No active session to share.");

            await approveAccessRequest(request.id, {
                access_token: currentSession.access_token,
                refresh_token: currentSession.refresh_token
            });

            setManagerRequests(prev => prev.filter(req => req.id !== request.id));
            toast.success(`${request.manager_name} has been granted Manager access!`, { id: toastId });
        } catch (error) {
            toast.dismiss(toastId);
            handleError(error, "Failed to approve request");
        }
    };

    const handleRejectManagerRequest = async (requestId: string) => {
        try {
            await rejectAccessRequest(requestId);
            setManagerRequests(prev => prev.filter(req => req.id !== requestId));
            toast.success('Request rejected.');
        } catch (error) {
            handleError(error, "Failed to reject request");
        }
    };

    const handleSaveLR = async (lr: LorryReceipt) => {
        const toastId = toast.loading('Saving LR...');
        try {
            const savedLR = await saveLorryReceipt(lr);

            // --- Auto-Save Parties & Truck ---
            const promises = [];

            // 1. Auto-save Consignor
            if (lr.consignor.name && !savedParties.some(p => p.name.toLowerCase() === lr.consignor.name.toLowerCase() && (p.type === 'Consignor' || p.type === 'Both'))) {
                const newConsignor: SavedParty = { ...lr.consignor, type: 'Consignor' };
                promises.push(saveSavedParty(newConsignor).then(p => setSavedParties(prev => [...prev, p])));
            }

            // 2. Auto-save Consignee
            if (lr.consignee.name && !savedParties.some(p => p.name.toLowerCase() === lr.consignee.name.toLowerCase() && (p.type === 'Consignee' || p.type === 'Both'))) {
                // Check if we just added this name as Consignor (edge case: same name for both)
                const existing = savedParties.find(p => p.name.toLowerCase() === lr.consignee.name.toLowerCase());

                if (!existing) {
                    const newConsignee: SavedParty = { ...lr.consignee, type: 'Consignee' };
                    promises.push(saveSavedParty(newConsignee).then(p => setSavedParties(prev => [...prev, p])));
                } else if (existing.type === 'Consignor') {
                    // Upgrade to 'Both' if it exists as Consignor
                    const updatedParty = { ...existing, type: 'Both' as const };
                    promises.push(saveSavedParty(updatedParty).then(p => setSavedParties(prev => prev.map(x => x.id === p.id ? p : x))));
                }
            }

            // 3. Auto-save Truck
            if (lr.truckNo && !savedTrucks.some(t => t.truckNo.replace(/\s/g, '').toLowerCase() === lr.truckNo.replace(/\s/g, '').toLowerCase())) {
                const newTruck: SavedTruck = { truckNo: lr.truckNo, ownerName: '', contactNumber: '' };
                promises.push(saveSavedTruck(newTruck).then(t => setSavedTrucks(prev => [...prev, t])));
            }

            // Run side effects in background (don't block UI)
            Promise.all(promises).catch(err => console.error("Auto-save error:", err));

            // ✅ FIX 2b: Optimistically update list in state immediately and update cache
            setLorryReceipts(prev => {
                const index = prev.findIndex(item => item.lrNo === savedLR.lrNo);
                const updated = index >= 0
                    ? prev.map((item, i) => i === index ? savedLR : item)
                    : [savedLR, ...prev];
                try {
                    localStorage.setItem('bilty_cached_lrs', JSON.stringify(updated));
                } catch (e) { }
                return updated;
            });
            // Clear draft cache for this LR
            try {
                localStorage.removeItem('bilty_lr_draft_new');
                localStorage.removeItem(`bilty_lr_draft_edit_${savedLR.lrNo}`);
            } catch (e) { }
            toast.success('LR Saved Successfully! ✅', { id: toastId, duration: 3000 });
            if (currentRole === 'Operator') {
                navigateTo('dashboard');
            } else {
                navigateTo('list');
            }
        } catch (error: any) {
            const msg = error?.message || 'Unknown error';
            console.error('LR Save Failed:', msg);
            // ✅ FIX 2b: Always dismiss loading toast before showing error
            toast.error(`Failed to save LR: ${msg}`, { id: toastId, duration: 8000 });
        }
    };

    const handleUpdateLRStatus = async (lrNo: string, status: LRStatus) => {
        try {
            await updateLorryReceiptStatus(lrNo, status);
            setLorryReceipts(prev => prev.map(lr => lr.lrNo === lrNo ? { ...lr, status, status_updated_at: new Date().toISOString() } : lr));
            toast.success(`Status updated to ${status}`);
        } catch (error) {
            handleError(error, "Failed to update status");
        }
    };

    const handleUpdateInvoiceDetails = async (
        lrNos: string[],
        invoiceNo: string,
        invoiceDate: string,
        rowDetails?: { lrNo: string; gatePassNo?: string; extraPoint?: number; detention?: number; freight?: number }[],
        invoiceNote?: string
    ) => {
        const toastId = toast.loading('Updating Invoice details...');
        try {
            await updateLorryReceiptInvoiceDetails(lrNos, invoiceNo, invoiceDate, rowDetails, invoiceNote);
            setLorryReceipts(prev => prev.map(lr => {
                if (lrNos.includes(lr.lrNo)) {
                    const row = rowDetails?.find(r => r.lrNo === lr.lrNo);
                    const updatedCharges = {
                        ...(lr.charges || {}),
                        extraPoint: row !== undefined ? Number(row.extraPoint || 0) : lr.charges?.extraPoint,
                        detention: row !== undefined ? Number(row.detention || 0) : lr.charges?.detention,
                        otherCharge: row !== undefined ? Number(row.extraPoint || 0) : lr.charges?.otherCharge,
                        gatePassNo: row !== undefined ? (row.gatePassNo || '') : lr.charges?.gatePassNo,
                        invoiceNote: invoiceNote !== undefined ? invoiceNote : lr.charges?.invoiceNote
                    };
                    return {
                        ...lr,
                        freightBillNo: invoiceNo,
                        freightBillDate: invoiceDate,
                        isInvoiceGenerated: true,
                        freight: row !== undefined ? Number(row.freight || 0) : lr.freight,
                        poNo: row?.gatePassNo || lr.poNo,
                        charges: updatedCharges,
                        gatePassNo: row?.gatePassNo || lr.gatePassNo,
                        extraPoint: row !== undefined ? Number(row.extraPoint || 0) : lr.extraPoint,
                        detention: row !== undefined ? Number(row.detention || 0) : lr.detention,
                        invoiceNote: invoiceNote ?? lr.invoiceNote
                    };
                }
                return lr;
            }));
            toast.success('Invoice details updated', { id: toastId });
        } catch (error) {
            toast.dismiss(toastId);
            handleError(error, "Failed to update invoice details");
        }
    };

    const handleClearLRInvoiceDetails = async (lrNos: string[]) => {
        const toastId = toast.loading('Removing LRs from invoice...');
        try {
            await clearLRInvoiceDetails(lrNos);
            setLorryReceipts(prev => prev.map(lr => lrNos.includes(lr.lrNo) ? {
                ...lr,
                freightBillNo: '',
                freightBillDate: null,
                isInvoiceGenerated: false
            } : lr));
            toast.success('LRs removed from invoice', { id: toastId });
        } catch (error) {
            toast.dismiss(toastId);
            handleError(error, "Failed to remove LRs from invoice");
        }
    };

    const handleDeleteLR = async (lrNo: string) => {
        if (!confirm("Are you sure you want to delete this LR?")) return;
        const toastId = toast.loading('Deleting LR...');
        try {
            await deleteLorryReceipt(lrNo);
            setLorryReceipts(prev => {
                const updated = prev.filter(lr => lr.lrNo !== lrNo);
                try {
                    localStorage.setItem('bilty_cached_lrs', JSON.stringify(updated));
                } catch (e) { }
                return updated;
            });
            toast.success('LR Deleted', { id: toastId });
        } catch (error) {
            toast.dismiss(toastId);
            handleError(error, "Failed to delete LR");
        }
    };

    const handleUpdatePassword = async (password: string) => {
        const toastId = toast.loading('Updating password...');
        try {
            await updateUserPassword(password);
            toast.success('Password updated successfully!', { id: toastId });
            setIsPasswordResetting(false);
            navigateTo('dashboard');
        } catch (error) {
            toast.dismiss(toastId);
            handleError(error, "Failed to update password");
        }
    };

    const handleSignOut = async () => {
        const toastId = toast.loading('Signing out...');

        try {
            // Await remote session invalidation and storage purging
            await signOut();
        } catch (err) {
            console.warn('Sign-out error:', err);
        }

        // ── Clear ALL local state and modals immediately ──
        setSession(null);
        setIsPasswordResetting(false);
        setIsLoading(false);
        setLorryReceipts([]);
        setSavedParties([]);
        setSavedTrucks([]);
        setCompanyDetails(defaultCompanyDetails);
        setCurrentView('dashboard');
        setViewHistory([]);
        setDashboardSection(null);
        setCurrentRole('Admin');
        setShowRoleSelection(false);
        setIsAdminPanelOpen(false);
        setIsSettingsModalOpen(false);

        // Clear session & localStorage flags
        try {
            sessionStorage.clear();
            for (let i = localStorage.length - 1; i >= 0; i--) {
                const key = localStorage.key(i);
                if (key && (key.startsWith('sb-') || key.includes('auth-token') || key.startsWith('bilty_cached_'))) {
                    localStorage.removeItem(key);
                }
            }
        } catch (e) {
            console.warn('Failed clearing storage during sign out:', e);
        }

        toast.success('Signed out successfully.', { id: toastId });
        try {
            window.history.replaceState(null, '', window.location.pathname);
        } catch { }
    };

    const handleEditLR = (lrNo: string) => {
        const lr = lorryReceipts.find(l => l.lrNo === lrNo);
        if (lr) {
            setEditingLR(lr);
            navigateTo('form', { edit: lrNo });
        }
    };

    const handleRoleChange = (role: 'Admin' | 'Manager', passkey?: string) => {
        if (role === 'Admin' && companyDetails.rbacEnabled) {
            if (companyDetails.adminPasskey && passkey !== companyDetails.adminPasskey) {
                toast.error("Invalid Admin Passkey");
                return false;
            }
        }
        if (role === 'Manager' && companyDetails.rbacEnabled) {
            // If already Admin, allow switching to Manager without passkey
            if (currentRole !== 'Admin') {
                if (companyDetails.managerPasskey && passkey !== companyDetails.managerPasskey) {
                    toast.error("Invalid Manager Passkey");
                    return false;
                }
            }
        }
        setCurrentRole(role);
        sessionStorage.setItem('currentRole', role);
        toast.success(`Switched to ${role} mode`);

        // If switching to Manager while in restricted view, go to dashboard
        // 'list' is now accessible to managers, so excluded from restricted
        const restrictedViews: View[] = ['vehicle-hiring', 'booking-register', 'data-management', 'invoices'];
        if (role === 'Manager' && companyDetails.rbacEnabled && restrictedViews.includes(currentView)) {
            navigateTo('dashboard', true);
        }
        return true;
    };

    const handleRoleSelection = (role: 'Admin' | 'Manager', passkey: string) => {
        // Verify passkey
        if (role === 'Admin') {
            if (!companyDetails.adminPasskey || passkey !== companyDetails.adminPasskey) {
                setRoleSelectionError('Invalid Admin passkey');
                toast.error('Invalid Admin passkey');
                return;
            }
        } else if (role === 'Manager') {
            if (!companyDetails.managerPasskey || passkey !== companyDetails.managerPasskey) {
                setRoleSelectionError('Invalid Manager passkey');
                toast.error('Invalid Manager passkey');
                return;
            }
        }

        // Set role and mark as selected
        setCurrentRole(role);
        sessionStorage.setItem('currentRole', role);
        setShowRoleSelection(false);
        setRoleSelectionError('');
        sessionStorage.setItem('roleSelected', 'true');
        toast.success(`Logged in as ${role}`);
    };

    const handleCancelRoleSelection = async () => {
        // Sign out if user cancels role selection
        await handleSignOut();
        setShowRoleSelection(false);
    };

    const handleForgotPasskeyTrigger = () => {
        setIsVerifyPasswordModalOpen(true);
    };

    const handleVerifyPassword = async () => {
        if (!session?.user?.email) return;
        setIsVerifyingPassword(true);
        const toastId = toast.loading('Verifying identity...');

        try {
            // We use signIn to verify the password. This refreshes the session but proves ownership.
            const { error } = await signIn(session.user.email, passwordForVerification);

            if (error) {
                toast.error("Incorrect password. Please try again.", { id: toastId });
                setIsVerifyingPassword(false);
                return;
            }

            // Success! Unlock Admin
            toast.success("Identity Verified! Admin access granted.", { id: toastId });
            setCurrentRole('Admin');
            sessionStorage.setItem('currentRole', 'Admin');

            // Close all blocking modals
            setIsVerifyPasswordModalOpen(false);
            setShowRoleSelection(false);
            setPasswordForVerification('');

            // Optional: Show a hint to update settings
            toast('You can view/reset your passkeys in Settings.', {
                icon: '🔑',
                duration: 6000
            });

        } catch (e) {
            handleError(e, "Verification failed");
        } finally {
            setIsVerifyingPassword(false);
        }
    };

    const handleOpenAdminPanel = () => {
        setIsAdminPanelOpen(true);
        navigateTo(currentView, { ...routeParams, modal: 'admin' });
    };

    const handleCloseAdminPanel = () => {
        setIsAdminPanelOpen(false);
        if (routeParams.modal === 'admin') {
            navigateBack();
        }
    };

    const handleOpenSettings = () => {
        setIsSettingsModalOpen(true);
        navigateTo(currentView, { ...routeParams, modal: 'settings' });
    };

    const handleCloseSettings = () => {
        setIsSettingsModalOpen(false);
        if (routeParams.modal === 'settings') {
            navigateBack();
        }
    };

    const renderContent = () => {
        // RBAC Restriction logic
        const isManager = companyDetails.rbacEnabled && currentRole === 'Manager';
        const isOperator = currentRole === 'Operator';

        // 'list' is now accessible to managers and operators
        const restrictedViewsManager: View[] = ['vehicle-hiring', 'booking-register', 'data-management', 'invoices'];
        // Operator can access LR list (non-invoiced only) but NOT invoices, vouchers, vehicle-hiring
        const restrictedViewsOperator: View[] = ['vehicle-hiring', 'invoices', 'vouchers'];
        // Filter LRs for Operators: only show LRs where invoice has NOT been generated
        const operatorLRs = isOperator
            ? lorryReceipts.filter(lr => !lr.isInvoiceGenerated)
            : lorryReceipts;

        if ((isManager && restrictedViewsManager.includes(currentView)) || (isOperator && restrictedViewsOperator.includes(currentView))) {
            return (
                <div className="bg-white p-10 rounded-3xl shadow-xl text-center max-w-lg mx-auto border border-gray-100 animate-fadeIn">
                    <div className="w-20 h-20 bg-red-100 text-red-600 rounded-full flex items-center justify-center mx-auto mb-6">
                        <svg xmlns="http://www.w3.org/2000/svg" className="h-10 w-10" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m0 0v2m0-2h2m-2 0H10m11 3a9 9 0 11-18 0 9 9 0 0118 0z" />
                        </svg>
                    </div>
                    <h2 className="text-2xl font-black text-gray-800 mb-2">Access Restricted</h2>
                    <p className="text-gray-500 mb-8 font-medium">You do not have permission to access this module. Please switch to Admin mode if you have the passkey.</p>
                    <button
                        onClick={() => navigateTo('dashboard', true)}
                        className="w-full py-4 bg-ssk-blue text-white rounded-2xl font-bold shadow-lg shadow-blue-200 active:scale-95 transition-transform"
                    >
                        Back to Dashboard
                    </button>
                </div>
            );
        }

        switch (currentView) {
            case 'dashboard':
                return (
                    <Dashboard
                        lorryReceipts={operatorLRs}
                        onAddNew={() => { setEditingLR(null); navigateTo('form', { action: 'new' }); }}
                        onViewList={() => navigateTo('list')}
                        onViewVouchers={() => navigateTo('vouchers')}
                        onEditLR={handleEditLR}
                        setCurrentView={(v) => navigateTo(v)}
                        language={language}
                        activeSection={dashboardSection}
                        setActiveSection={handleSetDashboardSection}
                        currentRole={currentRole}
                        rbacEnabled={companyDetails.rbacEnabled}
                        managerRequests={managerRequests}
                        onApproveManagerRequest={handleApproveManagerRequest}
                        onRejectManagerRequest={handleRejectManagerRequest}
                        savedParties={savedParties}
                        savedTrucks={savedTrucks}
                        companyDetails={companyDetails}
                        userEmail={session?.user?.email}
                        onSignOut={handleSignOut}
                        onOpenAdminPanel={handleOpenAdminPanel}
                        onOpenSettings={handleOpenSettings}
                    />
                );
            case 'list':
                return (
                    <LRList
                        lorryReceipts={operatorLRs}
                        onEdit={handleEditLR}
                        onDelete={handleDeleteLR}
                        onAddNew={() => { setEditingLR(null); navigateTo('form', { action: 'new' }); }}
                        companyDetails={companyDetails}
                        onBackToDashboard={navigateBack}
                        onUpdateStatus={handleUpdateLRStatus}
                        onOpenPODUploader={(lr) => setUploadingPODFor(lr)}
                        onViewPOD={async (path) => {
                            try {
                                const url = await getPodSignedUrl(path);
                                window.open(url, '_blank');
                            } catch (e) { toast.error("Could not load POD"); }
                        }}
                        onUpdateInvoiceDetails={handleUpdateInvoiceDetails}
                        language={language}
                        isReadOnly={isManager || isOperator}
                        initialViewMode={(routeParams.mode as any) || 'lrs'}
                        onViewModeChange={(mode) => navigateTo('list', { mode })}
                        savedParties={savedParties}
                    />
                );
            case 'vouchers':
                return (
                    <LRList
                        lorryReceipts={lorryReceipts}
                        onEdit={handleEditLR}
                        onDelete={handleDeleteLR}
                        onAddNew={() => { setEditingLR(null); navigateTo('form', { action: 'new' }); }}
                        companyDetails={companyDetails}
                        onBackToDashboard={navigateBack}
                        onUpdateStatus={handleUpdateLRStatus}
                        onOpenPODUploader={(lr) => setUploadingPODFor(lr)}
                        onViewPOD={async (path) => {
                            try {
                                const url = await getPodSignedUrl(path);
                                window.open(url, '_blank');
                            } catch (e) { toast.error("Could not load POD"); }
                        }}
                        onUpdateInvoiceDetails={handleUpdateInvoiceDetails}
                        language={language}
                        isReadOnly={isManager}
                        initialViewMode="vouchers"
                        onViewModeChange={(mode) => navigateTo(mode === 'lrs' ? 'list' : 'vouchers')}
                        savedParties={savedParties}
                    />
                );
            case 'form':
                return (
                    <LRForm
                        onSave={handleSaveLR}
                        existingLR={editingLR}
                        onCancel={() => { setEditingLR(null); navigateBack(); }}
                        companyDetails={companyDetails}
                        lorryReceipts={lorryReceipts}
                        savedParties={savedParties}
                        savedTrucks={savedTrucks}
                        language={language}
                    />
                );
            case 'vehicle-hiring':
                return <VehicleHiring onBack={navigateBack} lorryReceipts={lorryReceipts} />;
            case 'booking-register':
                return <DataManagement onBack={navigateBack} currentRole={currentRole} initialTab={(routeParams.tab as any) || 'register-entries'} onTabChange={(tab) => navigateTo('booking-register', { tab })} companyDetails={companyDetails} onUpdateDetails={handleUpdateDetails} onUploadAsset={handleUploadAsset} />;
            case 'data-management':
                return <DataManagement onBack={navigateBack} currentRole={currentRole} initialTab={routeParams.tab as any} onTabChange={(tab) => navigateTo('data-management', { tab })} companyDetails={companyDetails} onUpdateDetails={handleUpdateDetails} onUploadAsset={handleUploadAsset} />;
            case 'parties':
                return (
                    <PartyManagement
                        savedParties={savedParties}
                        onSave={async (p) => {
                            await saveSavedParty(p);
                            setSavedParties(await getSavedParties());
                            toast.success("Party saved");
                        }}
                        onDelete={async (id) => {
                            await deleteSavedParty(id);
                            setSavedParties(prev => prev.filter(x => x.id !== id));
                        }}
                        onBack={navigateBack}
                    />
                );
            case 'trucks':
            case 'garage':
                return (
                    <TruckManagement
                        savedTrucks={savedTrucks}
                        lorryReceipts={lorryReceipts}
                        onSave={async (t) => {
                            await saveSavedTruck(t);
                            setSavedTrucks(await getSavedTrucks());
                            toast.success("Truck saved to Garage");
                        }}
                        onDelete={async (id, truckNo) => {
                            await deleteSavedTruck(id, truckNo);
                            setSavedTrucks(prev => prev.filter(x => x.id !== id));
                        }}
                        onBack={navigateBack}
                        onNavigateToExpenses={(truckNo) => {
                            navigateTo('accounting', { tab: 'expenses', truck: truckNo });
                        }}
                    />
                );
            case 'invoices':
                return (
                    <InvoiceList
                        lorryReceipts={lorryReceipts}
                        companyDetails={companyDetails}
                        onBack={navigateBack}
                        initialAction={routeParams.action}
                        onActionChange={(action) => navigateTo('invoices', action ? { action } : {})}
                        onUpdateInvoiceDetails={handleUpdateInvoiceDetails}
                        onRemoveLRsFromInvoice={handleClearLRInvoiceDetails}
                    />
                );
            case 'reports':
                return (
                    <ReportsView
                        lorryReceipts={lorryReceipts}
                        companyDetails={companyDetails}
                        onBack={navigateBack}
                        initialTab={routeParams.tab as any || 'month'}
                        onTabChange={(tab) => navigateTo('reports', { tab })}
                        language={language}
                    />
                );
            case 'accounting':
                return (
                    <AccountingView
                        lorryReceipts={lorryReceipts}
                        companyDetails={companyDetails}
                        savedParties={savedParties}
                        savedTrucks={savedTrucks}
                        initialTab={routeParams.tab as any || 'overview'}
                        onTabChange={(tab) => navigateTo('accounting', { tab })}
                        onBack={navigateBack}
                        onGoHome={() => {
                            setEditingLR(null);
                            setDashboardSection(null);
                            navigateTo('dashboard');
                        }}
                        onOpenGarage={() => {
                            navigateTo('garage');
                        }}
                    />
                );
            default:
                return <div>View Not Found</div>;
        }
    };

    if (isLoading) {
        return (
            <div className="flex items-center justify-center min-h-screen bg-slate-950">
                <RunningTruckLoader
                    statusMessage="Launching Bilty Book..."
                    subMessage="Loading Fleet, LR Records & Master Data..."
                    fullScreen={true}
                />
            </div>
        );
    }

    if (!session) {
        return (
            <div className="bg-slate-50 min-h-screen">
                <Toaster position="top-center" />
                <Auth />
            </div>
        );
    }


    if (session?.user?.email === 'gps@ssk.com') {
        return (
            <div className="bg-slate-50 min-h-screen font-sans">
                <Toaster position="top-center" />
                <Suspense fallback={
                    <div className="flex items-center justify-center min-h-screen bg-slate-950">
                        <RunningTruckLoader
                            statusMessage="Connecting Satellite GPS..."
                            subMessage="Tracking fleet locations..."
                        />
                    </div>
                }>
                    <GPSPanel
                        companyDetails={companyDetails}
                        onSignOut={handleSignOut}
                        onUpdateDetails={handleUpdateDetails}
                        onUploadAsset={handleUploadAsset}
                    />
                </Suspense>
            </div>
        );
    }

    // 👑 SUPER ADMIN POWERHOUSE MODE (admin@ssk.com)
    if (isSuperAdmin && superAdminViewMode === 'admin_panel') {
        return (
            <div className="bg-slate-950 min-h-screen font-sans">
                <Toaster position="top-center" />
                <Suspense fallback={
                    <div className="flex items-center justify-center min-h-screen bg-slate-950">
                        <RunningTruckLoader
                            statusMessage="Launching Super Admin Powerhouse..."
                            subMessage="Root Access Activated for admin@ssk.com..."
                            fullScreen={true}
                        />
                    </div>
                }>
                    <AdminPanel3D
                        isOpen={true}
                        isSuperAdmin={true}
                        onClose={() => setSuperAdminViewMode('user_app')}
                        onSwitchToAppMode={() => setSuperAdminViewMode('user_app')}
                        companyDetails={companyDetails}
                        onUpdateDetails={handleUpdateDetails}
                        onUploadAsset={handleUploadAsset}
                        currentRole="Admin"
                        managerRequests={managerRequests}
                        onApproveManagerRequest={handleApproveManagerRequest}
                        onRejectManagerRequest={handleRejectManagerRequest}
                        onSignOut={handleSignOut}
                    />
                </Suspense>
            </div>
        );
    }

    const isHomeScreen = currentView === 'dashboard' && dashboardSection === null;

    if (isHomeScreen) {
        return (
            <div className="bg-[#0b1329] min-h-screen font-sans">
                <Toaster position="top-center" />
                {isSuperAdmin && (
                    <div className="bg-gradient-to-r from-amber-600 via-rose-600 to-indigo-700 text-white px-3 sm:px-6 py-2 flex items-center justify-between text-xs font-black shadow-lg sticky top-0 z-50">
                        <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping"></span>
                            <span>👑 SUPER ADMIN ACTIVE (admin@ssk.com) • Full Root Access Across All Users & Accounts</span>
                        </div>
                        <button
                            onClick={() => setSuperAdminViewMode('admin_panel')}
                            className="px-3 py-1 bg-white text-slate-950 rounded-lg hover:bg-amber-100 transition-all font-bold shadow-md cursor-pointer text-xs"
                        >
                            ⚡ Open Admin Powerhouse
                        </button>
                    </div>
                )}
                <Suspense fallback={
                    <div className="flex items-center justify-center min-h-screen bg-slate-950">
                        <RunningTruckLoader
                            statusMessage="Loading BiltyBook.online..."
                            subMessage="Synchronizing transport fleet..."
                            fullScreen={true}
                        />
                    </div>
                }>
                    {renderContent()}
                </Suspense>
                <Suspense fallback={null}>
                    {isAdminPanelOpen && (
                        <AdminPanel3D
                            isOpen={isAdminPanelOpen}
                            isSuperAdmin={isSuperAdmin}
                            onClose={handleCloseAdminPanel}
                            onSwitchToAppMode={() => setSuperAdminViewMode('user_app')}
                            companyDetails={companyDetails}
                            onUpdateDetails={handleUpdateDetails}
                            onUploadAsset={handleUploadAsset}
                            currentRole={currentRole}
                            managerRequests={managerRequests}
                            onApproveManagerRequest={handleApproveManagerRequest}
                            onRejectManagerRequest={handleRejectManagerRequest}
                            onSignOut={handleSignOut}
                        />
                    )}
                    {isSettingsModalOpen && (
                        <SettingsModal
                            isOpen={isSettingsModalOpen}
                            onClose={handleCloseSettings}
                            companyDetails={companyDetails}
                            onUpdateDetails={handleUpdateDetails}
                            onUploadAsset={handleUploadAsset}
                            language={language}
                            currentRole={currentRole}
                            onSignOut={handleSignOut}
                        />
                    )}
                    {showGadiDostPromo && (
                        <GadiDostPromoModal
                            isOpen={showGadiDostPromo}
                            onClose={() => setShowGadiDostPromo(false)}
                        />
                    )}
                </Suspense>
            </div>
        );
    }

    return (
        <div className="bg-slate-50 min-h-screen font-sans">
            <Toaster position="top-center" />
            {isSuperAdmin && (
                <div className="bg-gradient-to-r from-amber-600 via-rose-600 to-indigo-700 text-white px-3 sm:px-6 py-2 flex items-center justify-between text-xs font-black shadow-lg sticky top-0 z-50">
                    <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping"></span>
                        <span>👑 SUPER ADMIN ACTIVE (admin@ssk.com) • Full Root Access Across All Users & Accounts</span>
                    </div>
                    <button
                        onClick={() => setSuperAdminViewMode('admin_panel')}
                        className="px-3 py-1 bg-white text-slate-950 rounded-lg hover:bg-amber-100 transition-all font-bold shadow-md cursor-pointer text-xs"
                    >
                        ⚡ Open Admin Powerhouse
                    </button>
                </div>
            )}
            <Suspense fallback={<div className="h-14 bg-slate-100 border-b border-slate-200" />}>
                <Header
                    companyDetails={companyDetails}
                    onUpdateDetails={handleUpdateDetails}
                    onUploadAsset={handleUploadAsset}
                    userEmail={session?.user?.email}
                    onSignOut={handleSignOut}
                    language={language}
                    setLanguage={handleSetLanguage}
                    currentRole={currentRole}
                    onRoleChange={handleRoleChangeRequest}
                    onForgotPasskey={handleForgotPasskeyTrigger}
                    settingsTrigger={headerSettingsTrigger}
                    isOperator={currentRole === 'Operator'}
                    onOpenAdminPanel={handleOpenAdminPanel}
                    onLogoClick={() => {
                        setEditingLR(null);
                        setIsSettingsModalOpen(false);
                        setIsAdminPanelOpen(false);
                        setDashboardSection(null);
                        navigateTo('dashboard');
                    }}
                />
            </Suspense>
            <main className="max-w-[1680px] w-full mx-auto px-3 sm:px-6 lg:px-8 xl:px-10 py-4 md:py-6 pb-[calc(env(safe-area-inset-bottom,0px)+2rem)]">
                <Suspense fallback={
                    <div className="flex flex-col items-center justify-center min-h-[40vh] py-16">
                        <RunningTruckLoader
                            statusMessage="Loading Transport View..."
                            subMessage="Synchronizing logistics records..."
                        />
                    </div>
                }>
                    {renderContent()}
                </Suspense>
                <Suspense fallback={null}>
                    <AdBanner />
                </Suspense>
            </main>
            <Suspense fallback={null}>
                {uploadingPODFor && (
                    <PODUploadModal
                        isOpen={!!uploadingPODFor}
                        onClose={() => setUploadingPODFor(null)}
                        lr={uploadingPODFor}
                        onUpload={async (lr, file) => {
                            try {
                                const updated = await uploadPOD(file, lr.lrNo);
                                setLorryReceipts(prev => prev.map(r => r.lrNo === updated.lrNo ? updated : r));
                                setUploadingPODFor(null);
                                toast.success('POD uploaded successfully');
                            } catch (e) {
                                handleError(e, "Failed to upload POD");
                            }
                        }}
                    />
                )}
                {isPasswordResetting && (
                    <PasswordResetModal
                        isOpen={isPasswordResetting}
                        onSubmit={handleUpdatePassword}
                        onCancel={() => setIsPasswordResetting(false)}
                    />
                )}
                {showRoleSelection && (
                    <RoleSelection
                        onRoleSelect={handleRoleSelection}
                        onCancel={handleCancelRoleSelection}
                        onForgotPasskey={handleForgotPasskeyTrigger}
                    />
                )}
            </Suspense>
            {isVerifyPasswordModalOpen && (
                <div className="fixed inset-0 bg-black/70 z-50 flex items-center justify-center p-4 backdrop-blur-sm">
                    <div className="bg-white text-gray-800 rounded-xl shadow-2xl p-6 w-full max-w-sm font-sans animate-fadeIn">
                        <div className="text-center mb-6">
                            <div className="w-16 h-16 bg-blue-100 rounded-full flex items-center justify-center mx-auto mb-4">
                                <span className="text-2xl">🔒</span>
                            </div>
                            <h3 className="text-xl font-bold mb-2 text-gray-800">Verify Identity</h3>
                            <p className="text-sm text-gray-500">
                                To reset your Admin Passkey, please enter your main account password.
                            </p>
                        </div>

                        <input
                            type="password"
                            autoFocus
                            placeholder="Account Password"
                            value={passwordForVerification}
                            onChange={(e) => setPasswordForVerification(e.target.value)}
                            onKeyDown={(e) => e.key === 'Enter' && handleVerifyPassword()}
                            className="w-full p-3 border-2 border-gray-200 rounded-lg focus:border-blue-500 focus:ring-0 mb-6 text-center text-lg"
                        />

                        <div className="flex gap-3">
                            <button
                                onClick={() => {
                                    setIsVerifyPasswordModalOpen(false);
                                    setPasswordForVerification('');
                                }}
                                className="flex-1 px-4 py-2 border rounded-lg font-semibold hover:bg-gray-50 text-gray-600"
                                disabled={isVerifyingPassword}
                            >
                                Cancel
                            </button>
                            <button
                                onClick={handleVerifyPassword}
                                disabled={!passwordForVerification || isVerifyingPassword}
                                className={`flex-1 px-4 py-2 bg-blue-600 text-white rounded-lg font-bold shadow-lg transition-transform ${isVerifyingPassword ? 'opacity-75 cursor-not-allowed' : 'active:scale-95'}`}
                            >
                                {isVerifyingPassword ? 'Verifying...' : 'Verify'}
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {isAdminPanelOpen && (
                <Suspense fallback={null}>
                    <div className="fixed inset-0 z-50 overflow-auto bg-gray-900">
                        <AdminPanel3D
                            isOpen={isAdminPanelOpen}
                            onClose={handleCloseAdminPanel}
                            companyDetails={companyDetails}
                            onUpdateDetails={handleUpdateDetails}
                            onUploadAsset={handleUploadAsset}
                            currentRole={currentRole}
                            managerRequests={managerRequests}
                            onApproveManagerRequest={handleApproveManagerRequest}
                            onRejectManagerRequest={handleRejectManagerRequest}
                            onSignOut={handleSignOut}
                        />
                    </div>
                </Suspense>
            )}

            {isSettingsModalOpen && (
                <Suspense fallback={null}>
                    <SettingsModal
                        isOpen={isSettingsModalOpen}
                        onClose={handleCloseSettings}
                        companyDetails={companyDetails}
                        onUpdateDetails={handleUpdateDetails}
                        onUploadAsset={handleUploadAsset}
                        language={language}
                        currentRole={currentRole}
                    />
                </Suspense>
            )}
            {showGadiDostPromo && (
                <Suspense fallback={null}>
                    <GadiDostPromoModal
                        isOpen={showGadiDostPromo}
                        onClose={() => setShowGadiDostPromo(false)}
                    />
                </Suspense>
            )}
        </div>
    );
};

export default App;