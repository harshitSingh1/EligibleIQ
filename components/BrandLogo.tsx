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
          width={48}
          height={48}
          className="h-full w-full object-contain filter drop-shadow-sm transition-transform duration-200 hover:scale-105"
          referrerPolicy="no-referrer"
        />
      </div>

      {showWordmark && (
        <span
          className={`font-display font-bold tracking-[-0.035em] whitespace-nowrap inline-flex items-baseline ${currentSize.text} ${wordmarkClassName}`}
        >
          <span className="text-[var(--eiq-ink)]">Eligible</span>
          <span className="text-[var(--eiq-primary)]">IQ</span>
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
