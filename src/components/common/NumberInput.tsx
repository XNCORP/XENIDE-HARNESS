// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React, { useState, useRef } from 'react';
import { ChevronUp, ChevronDown } from 'lucide-react';

export interface NumberInputProps {
  value: number | '';
  onChange: (val: number | '') => void;
  min?: number;
  max?: number;
  step?: number;
  placeholder?: string;
  disabled?: boolean;
  className?: string;
  id?: string;
  'aria-label'?: string;
  allowEmpty?: boolean;
}

export const NumberInput: React.FC<NumberInputProps> = ({
  value,
  onChange,
  min = 0,
  max = Infinity,
  step = 1,
  placeholder,
  disabled = false,
  className = '',
  id,
  'aria-label': ariaLabel,
  allowEmpty = false,
}) => {
  const [isFocused, setIsFocused] = useState(false);
  const [draft, setDraft] = useState<string>(value === '' ? '' : String(value));
  const inputRef = useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    if (!isFocused) {
      setDraft(value === '' ? '' : String(value));
    }
  }, [value, isFocused]);

  const roundToStep = (num: number) => {
    const stepStr = String(step);
    const dec = stepStr.includes('.') ? stepStr.split('.')[1].length : 0;
    return dec > 0 ? Number(num.toFixed(dec)) : num;
  };

  const clampValue = (num: number) => {
    let clamped = roundToStep(num);
    if (min !== undefined) clamped = Math.max(min, clamped);
    if (max !== undefined) clamped = Math.min(max, clamped);
    return clamped;
  };

  const handleStep = (direction: 'up' | 'down') => {
    if (disabled) return;
    const current = value === '' ? (min > 0 ? min : 0) : value;
    const delta = direction === 'up' ? step : -step;
    const next = clampValue(current + delta);
    setDraft(String(next));
    onChange(next);
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const raw = e.target.value;
    setDraft(raw);
    const trimmed = raw.trim();
    if (trimmed === '') {
      if (allowEmpty) onChange('');
      return;
    }
    if (trimmed === '-' || trimmed === '.' || trimmed === '-.') {
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) return;
    if (parsed >= min && parsed <= max) {
      onChange(parsed);
    }
  };

  const handleBlur = () => {
    setIsFocused(false);
    const trimmed = draft.trim();
    if (trimmed === '' || trimmed === '-' || trimmed === '.' || trimmed === '-.') {
      if (allowEmpty) {
        setDraft('');
        onChange('');
      } else {
        setDraft(String(min));
        onChange(min);
      }
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed)) {
      setDraft(value === '' ? '' : String(value));
      return;
    }
    const clamped = clampValue(parsed);
    setDraft(String(clamped));
    onChange(clamped);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      handleStep('up');
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      handleStep('down');
    }
  };

  return (
    <div
      className={`relative flex items-center rounded-lg bg-input border transition-colors ${
        isFocused ? 'border-accent ring-1 ring-accent/30' : 'border-divider hover:border-secondary/40'
      } ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${className}`}
    >
      <input
        ref={inputRef}
        type="text"
        inputMode={Number.isInteger(step) && min >= 0 ? 'numeric' : 'decimal'}
        id={id}
        aria-label={ariaLabel}
        disabled={disabled}
        value={isFocused ? draft : (value === '' ? '' : String(value))}
        placeholder={placeholder}
        onChange={handleInputChange}
        onKeyDown={handleKeyDown}
        onFocus={() => {
          setIsFocused(true);
          setDraft(value === '' ? '' : String(value));
        }}
        onBlur={handleBlur}
        className="w-full bg-transparent px-3 py-1.5 font-mono text-xs text-primary placeholder:text-muted/60 focus:outline-none pr-6"
      />
      <div className="absolute right-1 top-0 bottom-0 flex flex-col justify-center py-0.5">
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || (max !== undefined && value !== '' && value >= max)}
          onClick={(e) => {
            e.preventDefault();
            handleStep('up');
            inputRef.current?.focus();
          }}
          className="flex items-center justify-center h-3 w-4 text-muted hover:text-primary hover:bg-hover active:bg-active rounded-t transition-colors disabled:opacity-20 disabled:hover:bg-transparent disabled:cursor-not-allowed"
          title="Increase"
          aria-label="Increase value"
        >
          <ChevronUp className="w-3 h-3" />
        </button>
        <button
          type="button"
          tabIndex={-1}
          disabled={disabled || (min !== undefined && value !== '' && value <= min)}
          onClick={(e) => {
            e.preventDefault();
            handleStep('down');
            inputRef.current?.focus();
          }}
          className="flex items-center justify-center h-3 w-4 text-muted hover:text-primary hover:bg-hover active:bg-active rounded-b transition-colors disabled:opacity-20 disabled:hover:bg-transparent disabled:cursor-not-allowed"
          title="Decrease"
          aria-label="Decrease value"
        >
          <ChevronDown className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};
