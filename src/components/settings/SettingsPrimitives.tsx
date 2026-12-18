// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import React from 'react';
import { X } from 'lucide-react';

export const ModalShell: React.FC<{
  children: React.ReactNode;
  ariaLabelledBy?: string;
  modalRef?: React.RefObject<HTMLDivElement | null>;
  className?: string;
}> = ({ children, ariaLabelledBy, modalRef, className = '' }) => (
  <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
    <div
      ref={modalRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={ariaLabelledBy}
      className={`relative z-10 xenide-settings-modal bg-sidebar border border-border-strong rounded-[16px] shadow-modal w-[min(920px,94vw)] h-[min(760px,90vh)] flex flex-col overflow-hidden text-primary ${className}`}
    >
      {children}
    </div>
    <div
      aria-hidden="true"
      className="xenide-settings-backdrop fixed inset-0 z-0 bg-overlay backdrop-blur-[2px]"
    />
  </div>
);

export const Header: React.FC<{
  titleId: string;
  title: string;
  subtitle?: string;
  onClose: () => void;
}> = ({ titleId, title, subtitle, onClose }) => (
  <div className="flex items-start justify-between px-6 pt-6 pb-3 shrink-0">
    <div>
      <h2 id={titleId} className="text-[20px] font-semibold text-primary tracking-[-0.015em] leading-[1.3]">
        {title}
      </h2>
      {subtitle && <p className="text-[14px] text-secondary mt-1 leading-[1.4]">{subtitle}</p>}
    </div>
    <Button variant="icon" aria-label="Close settings" onClick={onClose}>
      <X className="w-5 h-5" />
    </Button>
  </div>
);

export interface TabItem<T extends string = string> {
  id: T;
  label: string;
}

export function TabList<T extends string>({
  tabs,
  activeTab,
  onSelect,
  idPrefix = 'settings',
}: {
  tabs: readonly TabItem<T>[];
  activeTab: T;
  onSelect: (tab: T) => void;
  idPrefix?: string;
}) {
  const handleKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % tabs.length;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = tabs.length - 1;
    if (nextIdx !== null) {
      e.preventDefault();
      const nextTab = tabs[nextIdx];
      onSelect(nextTab.id);
      const el = document.getElementById(`${idPrefix}-tab-${nextTab.id}`);
      el?.focus();
    }
  };

  return (
    <div
      role="tablist"
      aria-label="Settings sections"
      className="flex items-center gap-1 px-6 border-b border-divider overflow-x-auto scrollbar-none shrink-0"
    >
      {tabs.map((tab, idx) => {
        const active = activeTab === tab.id;
        return (
          <button
            key={tab.id}
            id={`${idPrefix}-tab-${tab.id}`}
            type="button"
            role="tab"
            aria-selected={active}
            aria-controls={`${idPrefix}-panel-${tab.id}`}
            tabIndex={active ? 0 : -1}
            onClick={() => onSelect(tab.id)}
            onKeyDown={(e) => handleKeyDown(e, idx)}
            className={`relative px-[14px] py-[12px] text-[14px] font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus ${
              active ? 'text-primary' : 'text-secondary hover:text-primary'
            }`}
          >
            {tab.label}
            {active && <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-[2px] bg-accent" />}
          </button>
        );
      })}
    </div>
  );
}

export const Section: React.FC<{
  title: string;
  right?: React.ReactNode;
  description?: string;
  children?: React.ReactNode;
  className?: string;
}> = ({ title, right, description, children, className = '' }) => (
  <section className={`space-y-[10px] ${className}`}>
    <div className="space-y-1">
      <div className="flex items-center justify-between gap-3">
        <h3 className="text-[14px] font-semibold text-primary tracking-[-0.01em]">{title}</h3>
        {right}
      </div>
      {description && <p className="text-[13px] text-muted leading-relaxed">{description}</p>}
    </div>
    {children}
  </section>
);

export const Card: React.FC<{
  children: React.ReactNode;
  className?: string;
  active?: boolean;
}> = ({ children, className = '', active = false }) => (
  <div
    className={`p-4 rounded-[8px] border transition-colors ${
      active ? 'bg-accent-soft border-accent' : 'bg-main border-border-strong'
    } ${className}`}
  >
    {children}
  </div>
);

export const Row: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <div className={`flex items-center justify-between gap-3 ${className}`}>{children}</div>
);

export const Field: React.FC<{
  label: string;
  htmlFor?: string;
  right?: React.ReactNode;
  helper?: React.ReactNode;
  error?: string | null;
  children: React.ReactNode;
  className?: string;
}> = ({ label, htmlFor, right, helper, error, children, className = '' }) => (
  <div className={`space-y-[10px] ${className}`}>
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={htmlFor} className="block text-[14px] font-semibold text-primary">
        {label}
      </label>
      {right}
    </div>
    {children}
    {helper && !error && <div className="text-[12px] text-muted leading-relaxed">{helper}</div>}
    {error && <div className="text-[12px] text-danger leading-relaxed">{error}</div>}
  </div>
);

export interface TextInputProps extends React.InputHTMLAttributes<HTMLInputElement> {
  leadingIcon?: React.ReactNode;
  trailingAction?: React.ReactNode;
  mono?: boolean;
}

export const TextInput: React.FC<TextInputProps> = ({
  leadingIcon,
  trailingAction,
  mono = false,
  className = '',
  ...props
}) => (
  <div className="relative flex items-center w-full">
    {leadingIcon && (
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-muted pointer-events-none flex items-center">
        {leadingIcon}
      </span>
    )}
    <input
      {...props}
      className={`w-full h-[34px] rounded-[8px] bg-app border border-border-strong text-[14px] text-primary placeholder:text-muted focus:outline-none focus:border-border-focus transition-colors ${
        leadingIcon ? 'pl-10' : 'px-3'
      } ${trailingAction ? 'pr-10' : 'pr-3'} ${mono ? 'font-mono text-[13px]' : ''} ${className}`}
    />
    {trailingAction && (
      <span className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center">
        {trailingAction}
      </span>
    )}
  </div>
);

export const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement> & { mono?: boolean }> = ({
  mono = false,
  className = '',
  children,
  ...props
}) => (
  <select
    {...props}
    className={`w-full h-[34px] px-3 rounded-[8px] bg-app border border-border-strong text-[14px] text-primary focus:outline-none focus:border-border-focus transition-colors cursor-pointer ${
      mono ? 'font-mono text-[13px]' : ''
    } ${className}`}
  >
    {children}
  </select>
);

export function Segmented<T extends string>({
  options,
  value,
  onChange,
  className = '',
  ariaLabel,
}: {
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  className?: string;
  ariaLabel?: string;
}) {
  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={`flex items-center w-full h-[34px] p-0.5 rounded-[8px] bg-app border border-border-strong ${className}`}
    >
      {options.map((opt) => {
        const active = value === opt.id;
        return (
          <button
            key={opt.id}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.id)}
            className={`flex-1 h-full px-2 rounded-[6px] text-[13px] font-medium transition-colors cursor-pointer truncate border ${
              active
                ? 'bg-accent-soft border-accent text-accent'
                : 'bg-transparent border-transparent text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export function ChipGroup<T extends string | number>({
  options,
  value,
  onChange,
  className = '',
}: {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (val: T) => void;
  className?: string;
}) {
  return (
    <div className={`flex items-center gap-1.5 flex-wrap ${className}`}>
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            aria-pressed={active}
            onClick={() => onChange(opt.value)}
            className={`h-7 px-2.5 rounded-[6px] text-[12px] font-mono font-medium transition-colors cursor-pointer border ${
              active
                ? 'bg-accent-soft border-accent text-accent'
                : 'bg-app border-border-strong text-secondary hover:text-primary hover:bg-hover'
            }`}
          >
            {opt.label}
          </button>
        );
      })}
    </div>
  );
}

export const Toggle: React.FC<{
  checked: boolean;
  onChange: (next: boolean) => void;
  title?: string;
  description?: React.ReactNode;
  disabled?: boolean;
  ariaLabel?: string;
}> = ({ checked, onChange, title, description, disabled = false, ariaLabel }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    aria-label={ariaLabel}
    disabled={disabled}
    onClick={() => onChange(!checked)}
    className={`flex items-start gap-3 text-left group cursor-pointer disabled:opacity-50 ${
      title ? 'w-full py-2' : ''
    }`}
  >
    <span
      aria-hidden="true"
      className={`mt-0.5 relative inline-flex h-[20px] w-[36px] shrink-0 items-center rounded-full border transition-colors duration-150 ${
        checked ? 'bg-accent border-accent' : 'bg-elevated border-border-strong group-hover:bg-hover'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 ${
          checked ? 'translate-x-[17px] bg-app' : 'translate-x-[2px] bg-secondary'
        }`}
      />
    </span>
    {(title || description) && (
      <span className="flex-1 min-w-0">
        {title && <span className="block text-[14px] font-medium text-primary leading-snug">{title}</span>}
        {description && <span className="block text-[12px] text-muted leading-relaxed mt-0.5">{description}</span>}
      </span>
    )}
  </button>
);

export const Slider: React.FC<{
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
  formatValue?: (val: number) => string;
  labels?: readonly string[];
  ariaLabel?: string;
}> = ({ label, value, min, max, step, onChange, formatValue, labels, ariaLabel }) => (
  <div className="space-y-[10px]">
    <div className="flex items-center justify-between">
      <label className="text-[14px] font-semibold text-primary">{label}</label>
      <span className="text-[13px] font-mono font-medium text-accent">
        {formatValue ? formatValue(value) : value}
      </span>
    </div>
    <input
      type="range"
      min={min}
      max={max}
      step={step}
      value={value}
      aria-label={ariaLabel || label}
      onChange={(e) => onChange(parseFloat(e.target.value))}
      className="w-full xs-slider cursor-pointer"
    />
    {labels && labels.length > 0 && (
      <div className="flex items-center justify-between text-[11px] text-muted">
        {labels.map((l) => (
          <span key={l}>{l}</span>
        ))}
      </div>
    )}
  </div>
);

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'danger-link' | 'icon';

export const Button: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }
> = ({ variant = 'secondary', className = '', children, ...props }) => {
  const styles: Record<ButtonVariant, string> = {
    primary:
      'h-[36px] px-4 rounded-[8px] bg-accent hover:bg-accent-hover text-app text-[14px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap',
    secondary:
      'h-[36px] px-3.5 rounded-[8px] bg-app border border-border-strong text-[14px] font-medium text-primary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap',
    ghost:
      'h-[36px] px-3 rounded-[8px] bg-transparent text-[14px] font-medium text-secondary hover:text-primary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap',
    danger:
      'h-[36px] px-4 rounded-[8px] bg-danger hover:bg-danger-hover text-app text-[14px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap',
    'danger-link':
      'text-[12px] font-medium text-danger hover:underline cursor-pointer disabled:opacity-50',
    icon:
      'w-8 h-8 rounded-[8px] text-secondary hover:text-primary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus transition-colors inline-flex items-center justify-center cursor-pointer disabled:opacity-50 shrink-0',
  };
  return (
    <button type="button" {...props} className={`${styles[variant]} ${className}`}>
      {children}
    </button>
  );
};

export const Badge: React.FC<{
  tone?: 'neutral' | 'accent' | 'success' | 'warning' | 'danger';
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', children, className = '' }) => {
  const tones = {
    neutral: 'bg-app border-border-strong text-secondary',
    accent: 'bg-accent-soft border-accent text-accent',
    success: 'bg-success-soft border-success text-success',
    warning: 'bg-warning-soft border-warning text-warning',
    danger: 'bg-danger-soft border-danger text-danger',
  };
  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full border text-[11px] font-medium ${tones[tone]} ${className}`}
    >
      {children}
    </span>
  );
};

export const Pill: React.FC<{
  children: React.ReactNode;
  className?: string;
}> = ({ children, className = '' }) => (
  <span
    className={`inline-flex items-center px-2.5 py-0.5 rounded-full bg-main border border-border-strong text-[11px] font-mono text-secondary ${className}`}
  >
    {children}
  </span>
);

export const InfoBox: React.FC<{
  tone?: 'neutral' | 'success' | 'warning' | 'danger';
  icon?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}> = ({ tone = 'neutral', icon, children, className = '' }) => {
  const tones = {
    neutral: 'bg-main border-border-strong text-secondary',
    success: 'bg-success-soft border-success text-success',
    warning: 'bg-warning-soft border-warning text-warning',
    danger: 'bg-danger-soft border-danger text-danger',
  };
  return (
    <div
      className={`p-3.5 rounded-[8px] border text-[13px] flex items-center gap-2.5 ${tones[tone]} ${className}`}
    >
      {icon && <span className="shrink-0 flex items-center">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
};

export const EmptyState: React.FC<{
  icon?: React.ReactNode;
  title: string;
  description: string;
  action?: React.ReactNode;
}> = ({ icon, title, description, action }) => (
  <div className="p-8 rounded-[8px] border border-border-strong bg-main text-center flex flex-col items-center space-y-2.5">
    {icon && <div className="text-accent">{icon}</div>}
    <p className="text-[14px] font-semibold text-primary">{title}</p>
    <p className="text-[13px] text-muted max-w-md leading-relaxed">{description}</p>
    {action && <div className="pt-1">{action}</div>}
  </div>
);

export const StatStrip: React.FC<{
  items: readonly { label: string; value: string }[];
}> = ({ items }) => (
  <div className="bg-main border border-border-strong rounded-[8px] p-3 grid grid-cols-2 sm:grid-cols-4 gap-3 sm:gap-0 sm:divide-x divide-divider">
    {items.map((item, idx) => (
      <div key={item.label} className={idx > 0 ? 'sm:pl-4' : ''}>
        <div className="text-[11px] text-muted font-medium">{item.label}</div>
        <div className="text-[12px] font-mono text-primary mt-0.5">{item.value}</div>
      </div>
    ))}
  </div>
);

export const StackedBar: React.FC<{
  segments: readonly { label: string; pct: number; toneClass: string }[];
}> = ({ segments }) => (
  <div className="h-2 bg-app rounded-full overflow-hidden flex border border-divider">
    {segments.map((seg) => (
      <div
        key={seg.label}
        title={seg.label}
        className={`h-full ${seg.toneClass}`}
        style={{ width: `${Math.max(0, Math.min(100, seg.pct))}%` }}
      />
    ))}
  </div>
);

// Compatibility aliases for any transitional callers
export const SettingsSectionHeader = Section;
export const ToggleSwitch = Toggle;
export const xsInputClass =
  'w-full h-[34px] px-3 rounded-[8px] bg-app border border-border-strong text-[14px] text-primary placeholder:text-muted focus:outline-none focus:border-border-focus transition-colors';
export const xsOutlineBtnClass =
  'h-[36px] px-3.5 rounded-[8px] bg-app border border-border-strong text-[14px] font-medium text-primary hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap';
export const xsPrimaryBtnClass =
  'h-[36px] px-4 rounded-[8px] bg-accent hover:bg-accent-hover text-app text-[14px] font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-border-focus transition-colors inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap';
