'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useReducedMotion } from 'motion/react';
import {
  X,
  Check,
  Crown as GuideSymbol,
  ShieldCheck,
  ArrowRight,
  Tag,
} from 'lucide-react';
import {
  STUDENT_PLANS,
  StudentPlanId,
  validatePromotionalCoupon,
} from '@/lib/monetization';
import { trapDialogFocusKeyDown } from '@/components/ui/design-system';

interface StudentPlanUpgradeModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentPlanId?: StudentPlanId;
  onUpgradeSimulated?: (planId: StudentPlanId) => void;
}

export function StudentPlanUpgradeModal({
  isOpen,
  onClose,
  currentPlanId = 'free',
  onUpgradeSimulated,
}: StudentPlanUpgradeModalProps) {
  void currentPlanId;
  const prefersReducedMotion = useReducedMotion();
  const [selectedCycle, setSelectedCycle] = useState<'monthly' | 'annual'>('annual');
  const [couponCode, setCouponCode] = useState('');
  const [couponStatus, setCouponStatus] = useState<{
    applied: boolean;
    discount?: number;
    message?: string;
    isError?: boolean;
  } | null>(null);
  const [joinedWaitlist, setJoinedWaitlist] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    const previousActive =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    closeButtonRef.current?.focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        return;
      }
      trapDialogFocusKeyDown(dialogRef.current, e);
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      if (previousActive?.isConnected) {
        previousActive.focus();
      }
    };
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const targetPlanId: StudentPlanId =
    selectedCycle === 'annual' ? 'pro_annual' : 'pro_monthly';
  const targetPlan = STUDENT_PLANS[targetPlanId];

  const handleApplyCoupon = (e: React.FormEvent) => {
    e.preventDefault();
    if (!couponCode.trim()) return;

    const result = validatePromotionalCoupon(couponCode, targetPlanId);
    if (result.valid) {
      setCouponStatus({
        applied: true,
        discount: result.discountPercentage,
        message: result.message,
        isError: false,
      });
    } else {
      setCouponStatus({
        applied: false,
        message: result.message,
        isError: true,
      });
    }
  };

  const handleAction = (planId: StudentPlanId) => {
    if (planId === 'free') {
      onClose();
      return;
    }
    setJoinedWaitlist(planId);
    if (onUpgradeSimulated) {
      onUpgradeSimulated(planId);
    }
  };

  const calculateEffectivePrice = (baseINR: number) => {
    if (couponStatus?.applied && couponStatus.discount) {
      const discounted = baseINR * (1 - couponStatus.discount / 100);
      return Math.round(discounted);
    }
    return baseINR;
  };

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto overscroll-contain">
        {/* Backdrop */}
        <motion.div
          initial={prefersReducedMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={prefersReducedMotion ? undefined : { opacity: 0 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.16 }}
          onClick={onClose}
          className="fixed inset-0 bg-[#100D20]/65 backdrop-blur-sm"
          aria-hidden="true"
        />

        {/* Modal Window */}
        <motion.div
          ref={dialogRef}
          initial={prefersReducedMotion ? false : { scale: 0.96, opacity: 0, y: 12 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={prefersReducedMotion ? undefined : { scale: 0.96, opacity: 0, y: 12 }}
          transition={prefersReducedMotion ? { duration: 0 } : { duration: 0.2 }}
          className="relative w-full max-w-4xl bg-[var(--eiq-surface)] text-[var(--eiq-ink)] rounded-3xl shadow-2xl border border-[var(--eiq-border)] overflow-hidden my-8 z-10 max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-headline"
        >
          {/* Header Banner */}
          <div className="relative bg-gradient-to-r from-[#3D1FD1] via-[#5030D5] to-[#643CFF] px-6 py-8 sm:px-10 text-white">
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              className="absolute top-4 right-4 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full text-white/90 hover:text-white hover:bg-white/15 transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white cursor-pointer"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5" aria-hidden="true" />
            </button>

            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/15 text-xs font-semibold backdrop-blur-md mb-3">
              <ShieldCheck className="w-4 h-4 text-[#E8DFFF]" aria-hidden="true" />
              <span>Core Opportunity Discovery is Forever Free</span>
            </div>

            <h2 id="modal-headline" className="text-2xl sm:text-3xl font-extrabold tracking-tight pr-10">
              Invest in your preparation, not just notifications.
            </h2>
            <p className="mt-2 text-white/90 text-sm sm:text-base max-w-2xl">
              EligibleIQ never gates basic eligibility or essential deadline alerts. Scholar Pro provides
              early 60-day roadmaps, multi-resume tailoring tags, and cohort benchmarking to boost your acceptance rate.
            </p>

            {/* Billing Cycle Switcher */}
            <div className="mt-6 inline-flex p-1 rounded-full bg-black/25 backdrop-blur-md border border-white/20 text-xs font-medium" role="group" aria-label="Billing cycle">
              <button
                type="button"
                aria-pressed={selectedCycle === 'monthly'}
                onClick={() => setSelectedCycle('monthly')}
                className={`min-h-[40px] px-4 py-1.5 rounded-full transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  selectedCycle === 'monthly'
                    ? 'bg-white text-[#18152C] font-bold shadow'
                    : 'text-white/95 hover:text-white'
                }`}
              >
                Monthly (₹149/mo)
              </button>
              <button
                type="button"
                aria-pressed={selectedCycle === 'annual'}
                onClick={() => setSelectedCycle('annual')}
                className={`flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-full transition cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${
                  selectedCycle === 'annual'
                    ? 'bg-white text-[#18152C] font-bold shadow'
                    : 'text-white/95 hover:text-white'
                }`}
              >
                <span>Annual (₹999/yr)</span>
                <span className="bg-[#5030D5] text-white text-[11px] px-2 py-0.5 rounded-full font-bold">
                  Save 44%
                </span>
              </button>
            </div>
          </div>

          {/* Pricing & Entitlement Cards */}
          <div className="p-5 sm:p-10 space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Free Plan Card */}
              <div className="rounded-2xl border-2 border-[var(--eiq-border)] p-6 flex flex-col justify-between bg-[var(--eiq-soft-alt)]">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wider text-[var(--eiq-muted)]">
                      Standard Tier
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--eiq-soft)] text-[var(--eiq-ink)]">
                      Current Plan
                    </span>
                  </div>
                  <h3 className="text-2xl font-bold text-[var(--eiq-ink)] mt-1">
                    EligibleIQ Free
                  </h3>
                  <div className="mt-3 flex items-baseline gap-1 text-[var(--eiq-ink)]">
                    <span className="text-3xl font-extrabold">₹0</span>
                    <span className="text-xs text-[var(--eiq-muted)]">/ forever free</span>
                  </div>
                  <p className="mt-2 text-xs text-[var(--eiq-muted)]">
                    Guaranteed access to all opportunities, eligibility checks, and 7-day deadline alerts.
                  </p>

                  <ul className="mt-6 space-y-3 text-xs text-[var(--eiq-ink)]">
                    {STUDENT_PLANS.free.highlights.map((feat, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-[var(--eiq-primary)] shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{feat}</span>
                      </li>
                    ))}
                    <li className="flex items-start gap-2 text-[var(--eiq-muted)]">
                      <X className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>Early 60-day prep window (limited to 7 days)</span>
                    </li>
                    <li className="flex items-start gap-2 text-[var(--eiq-muted)]">
                      <X className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>Custom prep milestones &amp; resume tagging</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => handleAction('free')}
                  className="mt-6 w-full min-h-[44px] py-2.5 px-4 rounded-xl border border-[var(--eiq-border-strong)] bg-[var(--eiq-surface)] text-[var(--eiq-ink)] text-xs font-bold hover:bg-[var(--eiq-soft)] transition cursor-pointer"
                >
                  Continue with Free
                </button>
              </div>

              {/* Scholar Pro Card */}
              <div className="relative rounded-2xl border-2 border-[var(--eiq-primary)] p-6 flex flex-col justify-between bg-[var(--eiq-soft)]/50 shadow-lg">
                <div className="absolute -top-3 right-6 bg-[var(--eiq-action)] text-white text-[11px] font-bold px-3 py-0.5 rounded-full uppercase tracking-wider shadow">
                  Proposed Early Access
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-[var(--eiq-primary)]">
                    <GuideSymbol className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Scholar Pro</span>
                  </div>
                  <h3 className="text-2xl font-bold text-[var(--eiq-ink)] mt-1">
                    {targetPlan.name}
                  </h3>

                  <div className="mt-3 flex items-baseline gap-2 text-[var(--eiq-ink)]">
                    <span className="text-3xl font-black text-[var(--eiq-primary)]">
                      ₹{calculateEffectivePrice(targetPlan.proposedPriceINR)}
                    </span>
                    <span className="text-xs text-[var(--eiq-muted)]">
                      /{selectedCycle === 'annual' ? 'year' : 'month'}
                    </span>
                    {couponStatus?.applied && (
                      <span className="line-through text-xs text-[var(--eiq-muted)]">
                        ₹{targetPlan.proposedPriceINR}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-[var(--eiq-muted)]">
                    {targetPlan.tagline}
                  </p>

                  <ul className="mt-6 space-y-3 text-xs text-[var(--eiq-ink)]">
                    {targetPlan.highlights.map((feat, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <div className="p-0.5 rounded-full bg-[var(--eiq-soft)] text-[var(--eiq-primary)] shrink-0 mt-0.5">
                          <Check className="w-3 h-3" aria-hidden="true" />
                        </div>
                        <span className="font-medium">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Promo Code Input */}
                <div className="mt-5 pt-4 border-t border-[var(--eiq-border)]">
                  <form onSubmit={handleApplyCoupon} className="flex gap-2">
                    <div className="relative flex-1">
                      <Tag className="w-3.5 h-3.5 absolute left-3 top-1/2 -translate-y-1/2 text-[var(--eiq-muted)]" aria-hidden="true" />
                      <input
                        type="text"
                        aria-label="Promotional discount code"
                        value={couponCode}
                        onChange={(e) => setCouponCode(e.target.value)}
                        placeholder="Promo code (e.g. EARLYBIRD50)"
                        className="w-full min-h-[44px] pl-9 pr-3 py-2 text-base sm:text-xs rounded-lg border border-[var(--eiq-border-strong)] bg-[var(--eiq-surface)] text-[var(--eiq-ink)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--eiq-primary)] uppercase"
                      />
                    </div>
                    <button
                      type="submit"
                      className="min-h-[44px] px-4 py-2 bg-[var(--eiq-ink)] text-[var(--eiq-canvas)] text-xs font-semibold rounded-lg hover:opacity-90 transition cursor-pointer"
                    >
                      Apply
                    </button>
                  </form>
                  {couponStatus && (
                    <p
                      role={couponStatus.isError ? 'alert' : 'status'}
                      aria-live="polite"
                      className={`text-xs mt-2 ${
                        couponStatus.isError
                          ? 'text-[var(--color-error)] font-medium'
                          : 'text-[var(--eiq-primary)] font-medium'
                      }`}
                    >
                      {couponStatus.message}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleAction(targetPlanId)}
                  className="mt-5 w-full min-h-[48px] py-3 px-4 rounded-xl bg-[var(--eiq-action)] hover:bg-[var(--eiq-action-hover)] text-white text-xs font-extrabold shadow-md hover:shadow-lg transition flex items-center justify-center gap-2 cursor-pointer"
                >
                  {joinedWaitlist === targetPlanId ? (
                    <>
                      <Check className="w-4 h-4" aria-hidden="true" />
                      <span>Early Access Waitlist Joined!</span>
                    </>
                  ) : (
                    <>
                      <span>Activate Early Access / Reserve Spot</span>
                      <ArrowRight className="w-4 h-4" aria-hidden="true" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Honest Commercial Disclosures */}
            <div className="rounded-xl p-4 bg-[var(--eiq-soft-alt)] border border-[var(--eiq-border)] text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-[var(--eiq-ink)]">
                <ShieldCheck className="w-4 h-4 text-[var(--eiq-primary)]" aria-hidden="true" />
                <span>EligibleIQ Honest Monetization Pledge</span>
              </div>
              <p className="text-[var(--eiq-muted)] leading-relaxed">
                1. <strong>Zero Gateway Required:</strong> We are currently validating student demand. No payment cards or banking data are collected.
                <br />
                2. <strong>Zero Student Data Selling:</strong> We never sell student resumes, contact info, or passport records to recruiters or third parties.
                <br />
                3. <strong>Forever Free Core:</strong> Mandatory eligibility checks, opportunity discovery, and urgent deadline alerts will never be moved behind a paywall.
              </p>
            </div>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
}
