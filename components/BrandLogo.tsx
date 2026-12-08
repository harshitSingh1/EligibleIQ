'use client';

import React from 'react';
import Link from 'next/link';

export interface BrandLogoProps {
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showWordmark?: boolean;
  href?: string;
  className?: string;
  onClick?: () => void;
  wordmarkClassName?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 'md',
  showWordmark = true,
  href,
  className = '',
  onClick,
  wordmarkClassName = '',
}) => {
  const sizeMap = {
    xs: { logo: 'h-6 w-6', text: 'text-sm' },
    sm: { logo: 'h-7 w-7', text: 'text-base' },
    md: { logo: 'h-8 w-8', text: 'text-lg' },
    lg: { logo: 'h-10 w-10', text: 'text-xl' },
    xl: { logo: 'h-12 w-12', text: 'text-2xl' },
  };

  const currentSize = sizeMap[size] || sizeMap.md;

  const content = (
    <div className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      {/* Official Uploaded EligibleIQ Emblem Logo */}
      <div className={`relative flex-shrink-0 flex items-center justify-center ${currentSize.logo}`}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/eligibleiq-logo.png"
          alt="EligibleIQ Official Logo"
          className="h-full w-full object-contain filter drop-shadow-sm transition-transform duration-200 hover:scale-105"
          referrerPolicy="no-referrer"
        />
      </div>

      {showWordmark && (
        <span
          className={`font-sans font-extrabold tracking-tight flex items-center ${currentSize.text} ${wordmarkClassName}`}
        >
          <span className="text-[var(--color-text-primary,#0f172a)] dark:text-white font-extrabold">
            Eligible
          </span>
          <span className="bg-gradient-to-r from-cyan-500 via-blue-600 to-indigo-600 bg-clip-text text-transparent font-black ml-0.5 px-1 py-0.5 rounded bg-cyan-50 dark:bg-cyan-950/60 border border-cyan-200/60 dark:border-cyan-800/60 leading-none text-[0.9em]">
            IQ
          </span>
        </span>
      )}
    </div>
  );

  if (href) {
    return (
      <Link href={href} onClick={onClick} className="inline-block focus:outline-none rounded-lg">
        {content}
      </Link>
    );
  }

  return onClick ? (
    <button type="button" onClick={onClick} className="inline-block text-left focus:outline-none rounded-lg">
      {content}
    </button>
  ) : (
    content
  );
};

export default BrandLogo;
