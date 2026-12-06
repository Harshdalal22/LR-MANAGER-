import React, { useEffect } from 'react';

export interface GadiDostPromoModalProps {
    isOpen: boolean;
    onClose: () => void;
    bannerSrc?: string;
    primaryUrl?: string;
    playStoreUrl?: string;
}

const DEFAULT_PRIMARY_URL = 'https://www.gadidost.com?utm_source=biltybook&utm_medium=signin_popup';
const DEFAULT_PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.gadidost.play';
const DEFAULT_BANNER_SRC = '/gadidost-promo.svg';

/**
 * Reusable promotional modal for BiltyBook's partner app Gadi Dost.
 * Supports backdrop click, Escape key dismissal, top-right close button,
 * and a subtle Cancel / Maybe Later action.
 */
export const GadiDostPromoModal: React.FC<GadiDostPromoModalProps> = ({
    isOpen,
    onClose,
    bannerSrc = DEFAULT_BANNER_SRC,
    primaryUrl = DEFAULT_PRIMARY_URL,
    playStoreUrl = DEFAULT_PLAY_STORE_URL,
}) => {
    useEffect(() => {
        if (!isOpen) return;

        const handleKeyDown = (e: KeyboardEvent) => {
            if (e.key === 'Escape') {
                onClose();
            }
        };

        window.addEventListener('keydown', handleKeyDown);
        return () => window.removeEventListener('keydown', handleKeyDown);
    }, [isOpen, onClose]);

    if (!isOpen) return null;

    return (
        <div
            role="dialog"
            aria-modal="true"
            aria-label="Gadi Dost Partner Promotion"
            onClick={onClose}
            className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-4 bg-black/60 backdrop-blur-[2px]"
        >
            <div
                onClick={(e) => e.stopPropagation()}
                className="relative w-full max-w-[650px] max-h-[92vh] overflow-y-auto bg-[#0F172A] rounded-[20px] shadow-[0_20px_50px_rgba(0,0,0,0.55)] border border-slate-700/70 animate-fadeInUp"
            >
                {/* Top-Right Close Button */}
                <button
                    type="button"
                    onClick={onClose}
                    aria-label="Close popup"
                    className="absolute top-3 right-3 z-10 w-8 h-8 sm:w-9 sm:h-9 rounded-full bg-slate-900/80 hover:bg-slate-800 text-white border border-white/25 flex items-center justify-center text-base sm:text-lg leading-none font-bold shadow-lg transition cursor-pointer"
                >
                    ✕
                </button>

                {/* Clickable Promotional Banner SVG */}
                <a
                    href={primaryUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block w-full focus:outline-none focus:ring-2 focus:ring-orange-500/70 rounded-t-[20px] overflow-hidden"
                >
                    <img
                        src={bannerSrc}
                        alt="Book Trucks on Gadi Dost"
                        className="w-full h-auto block select-none"
                    />
                </a>

                {/* CTA Buttons & Subtle Dismiss Action */}
                <div className="px-4 pt-3.5 pb-4 sm:px-6 sm:pt-4 sm:pb-5 bg-[#0F172A] border-t border-slate-800/80 flex flex-col gap-2.5">
                    <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
                        <a
                            href={primaryUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-orange-500 to-orange-600 hover:from-orange-400 hover:to-orange-500 text-white font-bold text-xs sm:text-sm shadow-lg shadow-orange-950/40 transition active:scale-[0.98]"
                        >
                            <span>Explore GadiDost.com</span>
                            <svg className="w-4 h-4 shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth="2.2" d="M14 5l7 7m0 0l-7 7m7-7H3" />
                            </svg>
                        </a>

                        <a
                            href={playStoreUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 border border-slate-700 font-semibold text-xs sm:text-sm transition active:scale-[0.98]"
                        >
                            <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                <path d="M3.609 1.814L13.792 12 3.61 22.186a1.99 1.99 0 01-.61-1.434V3.248c0-.558.23-1.063.609-1.434zm10.89 10.893l2.302 2.302-10.937 6.333 8.635-8.635zm3.199-3.198l2.807 1.626a1 1 0 010 1.73l-2.808 1.626L15.206 12l2.492-2.491zM5.864 2.658L16.8 8.99l-2.302 2.302-8.634-8.634z" />
                            </svg>
                            <span>Get it on Google Play</span>
                        </a>
                    </div>

                    <div className="flex justify-center pt-0.5">
                        <button
                            type="button"
                            onClick={onClose}
                            className="px-4 py-1.5 rounded-lg text-xs font-medium text-slate-400 hover:text-slate-200 hover:bg-white/5 transition cursor-pointer"
                        >
                            Cancel / Maybe Later
                        </button>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default GadiDostPromoModal;
