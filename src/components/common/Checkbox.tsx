// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { Check } from 'lucide-react';

export interface CheckboxProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  title?: string;
  'aria-label'?: string;
  className?: string;
  size?: 'sm' | 'md';
}

export const Checkbox: React.FC<CheckboxProps> = ({
  checked,
  onChange,
  disabled = false,
  id,
  title,
  'aria-label': ariaLabel,
  className = '',
  size = 'md',
}) => {
  const sizeClasses = size === 'sm' ? 'w-3.5 h-3.5 rounded' : 'w-4 h-4 rounded-[4px]';
  const iconSize = size === 'sm' ? 'w-2.5 h-2.5' : 'w-3 h-3';

  return (
    <button
      type="button"
      role="checkbox"
      id={id}
      title={title}
      aria-label={ariaLabel}
      aria-checked={checked}
      disabled={disabled}
      onClick={(e) => {
        e.stopPropagation();
        if (!disabled) onChange(!checked);
      }}
      onKeyDown={(e) => {
        if (e.key === ' ' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          if (!disabled) onChange(!checked);
        }
      }}
      className={`relative inline-flex items-center justify-center shrink-0 border transition-all duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-accent ${sizeClasses} ${
        disabled ? 'opacity-40 cursor-not-allowed' : ''
      } ${
        checked
          ? 'bg-accent border-accent text-white shadow-sm'
          : 'bg-input/90 border-divider hover:border-secondary/60 text-transparent'
      } ${className}`}
    >
      <Check
        className={`${iconSize} stroke-[3] transition-transform duration-150 ${
          checked ? 'scale-100 opacity-100' : 'scale-0 opacity-0'
        }`}
      />
    </button>
  );
};
