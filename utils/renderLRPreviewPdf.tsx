import React from 'react';
import { CompanyDetails, LorryReceipt } from '../types';
import { GeneratedPdfResult, generatePreviewElementPdfFile } from './lrPdfGenerator';

const normalizeCompanyDetails = (partial?: Partial<CompanyDetails>): CompanyDetails => ({
    name: partial?.name || 'BiltyBook Logistics',
    logoUrl: partial?.logoUrl || '',
    signatureImageUrl: partial?.signatureImageUrl || '',
    tagline: partial?.tagline || '',
    address: partial?.address || '',
    email: partial?.email || '',
    web: partial?.web || '',
    contact: Array.isArray(partial?.contact) ? partial!.contact! : [],
    pan: partial?.pan || '',
    gstn: partial?.gstn || '',
    sacCode: partial?.sacCode || '',
    bankDetails: {
        name: partial?.bankDetails?.name || '',
        branch: partial?.bankDetails?.branch || '',
        accountNo: partial?.bankDetails?.accountNo || '',
        ifscCode: partial?.bankDetails?.ifscCode || '',
    },
    jurisdictionCity: partial?.jurisdictionCity || '',
    branchLocations: Array.isArray(partial?.branchLocations) ? partial!.branchLocations! : [],
    user_id: partial?.user_id,
    rbacEnabled: partial?.rbacEnabled,
    adminPasskey: partial?.adminPasskey,
    managerPasskey: partial?.managerPasskey,
    tomtomApiKey: partial?.tomtomApiKey,
});

const waitForAnimationFrames = () =>
    new Promise<void>((resolve) => {
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
    });

const waitForImages = async (container: HTMLElement) => {
    const imgs = Array.from(container.querySelectorAll('img'));
    await Promise.all(
        imgs.map((img) => {
            if (img.complete) return Promise.resolve();
            return new Promise<void>((resolve) => {
                const timer = setTimeout(resolve, 2500);
                const done = () => {
                    clearTimeout(timer);
                    resolve();
                };
                img.addEventListener('load', done, { once: true });
                img.addEventListener('error', done, { once: true });
            });
        })
    );
};

/**
 * Renders the exact LRPreviewModal (`LRContent`) off-screen and captures it into
 * the identical single-page A4 PDF shown in LR Preview.
 */
export const renderExactLRPreviewPdfFile = async (
    lr: LorryReceipt,
    companyDetails?: Partial<CompanyDetails>
): Promise<GeneratedPdfResult> => {
    const [{ createRoot }, { LRContent }] = await Promise.all([
        import('react-dom/client'),
        import('../components/LRPreviewModal'),
    ]);

    const host = document.createElement('div');
    host.style.position = 'fixed';
    host.style.left = '-99999px';
    host.style.top = '0';
    host.style.width = '820px';
    host.style.background = '#ffffff';
    host.style.pointerEvents = 'none';
    host.style.zIndex = '-1';
    document.body.appendChild(host);

    const root = createRoot(host);
    const fullCompany = normalizeCompanyDetails(companyDetails);
    const templateStyle = lr.templateStyle || 'modern-gst';
    const copyType = lr.copyType || 'CONSIGNOR COPY';

    try {
        root.render(
            <LRContent
                lr={lr}
                companyDetails={fullCompany}
                showCompanyDetails={true}
                showAmounts={true}
                templateStyle={templateStyle}
                copyType={copyType}
                orientation="portrait"
                paperSize="a4"
                singlePageFit={true}
            />
        );

        await waitForAnimationFrames();
        if (document.fonts?.ready) {
            await Promise.race([
                document.fonts.ready,
                new Promise((r) => setTimeout(r, 800)),
            ]);
        }
        await waitForImages(host);
        await waitForAnimationFrames();

        const targetEl = (host.querySelector('.printable-area') as HTMLElement | null) || host;
        return await generatePreviewElementPdfFile(targetEl, lr, {
            activeTemplate: templateStyle,
            copyType,
            orientation: 'portrait',
        });
    } finally {
        try {
            root.unmount();
        } catch {
            // ignore unmount errors
        }
        if (host.parentNode) {
            host.parentNode.removeChild(host);
        }
    }
};
