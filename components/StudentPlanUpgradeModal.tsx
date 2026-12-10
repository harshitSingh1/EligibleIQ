'use client';

import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Check,
  Sparkles,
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
      <div className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 overflow-y-auto">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm"
          aria-hidden="true"
        />

        {/* Modal Window */}
        <motion.div
          ref={dialogRef}
          initial={{ scale: 0.95, opacity: 0, y: 15 }}
          animate={{ scale: 1, opacity: 1, y: 0 }}
          exit={{ scale: 0.95, opacity: 0, y: 15 }}
          transition={{ duration: 0.2 }}
          className="relative w-full max-w-4xl bg-white dark:bg-slate-900 rounded-3xl shadow-2xl border border-slate-200 dark:border-slate-800 overflow-hidden my-8 z-10"
          role="dialog"
          aria-modal="true"
          aria-labelledby="modal-headline"
        >
          {/* Header Banner */}
          <div className="relative bg-gradient-to-r from-emerald-600 via-teal-600 to-cyan-600 px-6 py-8 sm:px-10 text-white">
            <button
              ref={closeButtonRef}
              onClick={onClose}
              className="absolute top-5 right-5 p-2 rounded-full text-white/80 hover:text-white hover:bg-white/10 transition focus-visible:outline-2 focus-visible:outline-white"
              aria-label="Close dialog"
            >
              <X className="w-5 h-5" />
            </button>

            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-white/20 text-xs font-semibold backdrop-blur-md mb-3">
              <ShieldCheck className="w-4 h-4 text-emerald-200" aria-hidden="true" />
              <span>Core Opportunity Discovery is Forever Free</span>
            </div>

            <h2 id="modal-headline" className="text-2xl sm:text-3xl font-extrabold tracking-tight">
              Invest in your preparation, not just notifications.
            </h2>
            <p className="mt-2 text-emerald-100 text-sm sm:text-base max-w-2xl">
              MaukaLoop never gates basic eligibility or essential deadline alerts. Scholar Pro provides
              early 60-day roadmaps, multi-resume tailoring tags, and cohort benchmarking to boost your acceptance rate.
            </p>

            {/* Billing Cycle Switcher */}
            <div className="mt-6 inline-flex p-1 rounded-full bg-black/20 backdrop-blur-md border border-white/20 text-xs font-medium" role="group" aria-label="Billing cycle">
              <button
                type="button"
                aria-pressed={selectedCycle === 'monthly'}
                onClick={() => setSelectedCycle('monthly')}
                className={`px-4 py-1.5 rounded-full transition ${
                  selectedCycle === 'monthly'
                    ? 'bg-white text-emerald-950 font-bold shadow'
                    : 'text-white/90 hover:text-white'
                }`}
              >
                Monthly (₹149/mo)
              </button>
              <button
                type="button"
                aria-pressed={selectedCycle === 'annual'}
                onClick={() => setSelectedCycle('annual')}
                className={`flex items-center gap-1.5 px-4 py-1.5 rounded-full transition ${
                  selectedCycle === 'annual'
                    ? 'bg-white text-emerald-950 font-bold shadow'
                    : 'text-white/90 hover:text-white'
                }`}
              >
                <span>Annual (₹999/yr)</span>
                <span className="bg-emerald-500 text-white text-[10px] px-1.5 py-0.5 rounded-full font-bold">
                  Save 44%
                </span>
              </button>
            </div>
          </div>

          {/* Pricing & Entitlement Cards */}
          <div className="p-6 sm:p-10 space-y-8">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Free Plan Card */}
              <div className="rounded-2xl border-2 border-slate-200 dark:border-slate-800 p-6 flex flex-col justify-between bg-slate-50/50 dark:bg-slate-800/20">
                <div>
                  <div className="flex items-center justify-between">
                    <span className="text-sm font-bold uppercase tracking-wider text-slate-500">
                      Standard Tier
                    </span>
                    <span className="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300">
                      Current Plan
                    </span>
                  </div>
                  <h3 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                    MaukaLoop Free
                  </h3>
                  <div className="mt-3 flex items-baseline gap-1 text-slate-900 dark:text-white">
                    <span className="text-3xl font-extrabold">₹0</span>
                    <span className="text-xs text-slate-500">/ forever free</span>
                  </div>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                    Guaranteed access to all opportunities, eligibility checks, and 7-day deadline alerts.
                  </p>

                  <ul className="mt-6 space-y-3 text-xs text-slate-700 dark:text-slate-300">
                    {STUDENT_PLANS.free.highlights.map((feat, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <Check className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
                        <span>{feat}</span>
                      </li>
                    ))}
                    <li className="flex items-start gap-2 text-slate-400 dark:text-slate-500">
                      <X className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>Early 60-day prep window (limited to 7 days)</span>
                    </li>
                    <li className="flex items-start gap-2 text-slate-400 dark:text-slate-500">
                      <X className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                      <span>Custom prep milestones &amp; resume tagging</span>
                    </li>
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => handleAction('free')}
                  className="mt-6 w-full py-2.5 px-4 rounded-xl border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-bold hover:bg-slate-100 dark:hover:bg-slate-800 transition"
                >
                  Continue with Free
                </button>
              </div>

              {/* Scholar Pro Card */}
              <div className="relative rounded-2xl border-2 border-emerald-500 dark:border-emerald-500 p-6 flex flex-col justify-between bg-emerald-50/20 dark:bg-emerald-950/20 shadow-lg">
                <div className="absolute -top-3 right-6 bg-emerald-600 text-white text-[11px] font-bold px-3 py-0.5 rounded-full uppercase tracking-wider shadow">
                  Proposed Early Access
                </div>

                <div>
                  <div className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    <span>Scholar Pro</span>
                  </div>
                  <h3 className="text-2xl font-bold text-slate-900 dark:text-white mt-1">
                    {targetPlan.name}
                  </h3>

                  <div className="mt-3 flex items-baseline gap-2 text-slate-900 dark:text-white">
                    <span className="text-3xl font-black text-emerald-600 dark:text-emerald-400">
                      ₹{calculateEffectivePrice(targetPlan.proposedPriceINR)}
                    </span>
                    <span className="text-xs text-slate-500">
                      /{selectedCycle === 'annual' ? 'year' : 'month'}
                    </span>
                    {couponStatus?.applied && (
                      <span className="line-through text-xs text-slate-400">
                        ₹{targetPlan.proposedPriceINR}
                      </span>
                    )}
                  </div>
                  <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">
                    {targetPlan.tagline}
                  </p>

                  <ul className="mt-6 space-y-3 text-xs text-slate-700 dark:text-slate-300">
                    {targetPlan.highlights.map((feat, i) => (
                      <li key={i} className="flex items-start gap-2">
                        <div className="p-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 shrink-0 mt-0.5">
                          <Check className="w-3 h-3" aria-hidden="true" />
                        </div>
                        <span className="font-medium">{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                {/* Promo Code Input */}
                <div className="mt-5 pt-4 border-t border-emerald-200/60 dark:border-emerald-900/40">
                  <form onSubmit={handleApplyCoupon} className="flex gap-2">
                    <div className="relative flex-1">
                      <Tag className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" aria-hidden="true" />
                      <input
                        type="text"
                        aria-label="Promotional discount code"
                        value={couponCode}
                        onChange={(e) => setCouponCode(e.target.value)}
                        placeholder="Promo code (e.g. EARLYBIRD50)"
                        className="w-full pl-8 pr-3 py-1.5 text-xs rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-1 focus:ring-emerald-500 uppercase"
                      />
                    </div>
                    <button
                      type="submit"
                      className="px-3 py-1.5 bg-slate-800 text-white dark:bg-slate-700 text-xs font-semibold rounded-lg hover:bg-slate-700 transition"
                    >
                      Apply
                    </button>
                  </form>
                  {couponStatus && (
                    <p
                      role="status"
                      aria-live="polite"
                      className={`text-[11px] mt-1.5 ${
                        couponStatus.isError ? 'text-red-500' : 'text-emerald-600 font-medium'
                      }`}
                    >
                      {couponStatus.message}
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => handleAction(targetPlanId)}
                  className="mt-5 w-full py-3 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-700 active:bg-emerald-800 text-white text-xs font-extrabold shadow-md hover:shadow-lg transition flex items-center justify-center gap-2"
                >
                  {joinedWaitlist === targetPlanId ? (
                    <>
                      <Check className="w-4 h-4" />
                      <span>Early Access Waitlist Joined!</span>
                    </>
                  ) : (
                    <>
                      <span>Activate Early Access / Reserve Spot</span>
                      <ArrowRight className="w-4 h-4" />
                    </>
                  )}
                </button>
              </div>
            </div>

            {/* Honest Commercial Disclosures */}
            <div className="rounded-xl p-4 bg-slate-100 dark:bg-slate-800/50 border border-slate-200 dark:border-slate-800 text-xs space-y-2">
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                <ShieldCheck className="w-4 h-4 text-emerald-600" />
                <span>MaukaLoop Honest Monetization Pledge</span>
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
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
