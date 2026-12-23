// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { Component, ErrorInfo, ReactNode } from 'react';
import { AlertCircle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryProps {
  children: ReactNode;
  fallbackTitle?: string;
  isCard?: boolean;
  onReset?: () => void;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  constructor(props: ErrorBoundaryProps) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('ErrorBoundary caught an error:', error, errorInfo);
  }

  handleReset = () => {
    this.setState({ hasError: false, error: null });
    if (this.props.onReset) {
      this.props.onReset();
    }
  };

  render() {
    if (this.state.hasError) {
      if (this.props.isCard) {
        return (
          <div className="p-3 my-1 rounded-lg border border-danger/30 bg-danger-soft text-xs text-danger flex items-start justify-between gap-2">
            <div className="flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-danger shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold text-primary">
                  {this.props.fallbackTitle || 'Component Error'}
                </p>
                <p className="text-danger font-mono text-[11px] mt-0.5 opacity-90">
                  {this.state.error?.message || 'An unexpected error occurred'}
                </p>
              </div>
            </div>
            <button
              onClick={this.handleReset}
              className="p-1 rounded hover:bg-danger-soft text-danger hover:text-primary transition-colors cursor-pointer"
              title="Retry"
              aria-label="Retry failed card"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      }

      return (
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-main text-primary min-h-[300px]">
          <div className="w-12 h-12 rounded-[12px] bg-danger/10 border border-danger/20 flex items-center justify-center mb-4 text-danger">
            <AlertCircle className="w-6 h-6" />
          </div>
          <h2 className="text-[16px] font-semibold text-primary mb-2">
            {this.props.fallbackTitle || 'Something went wrong'}
          </h2>
          <p className="text-[13px] text-muted max-w-md mb-6 leading-relaxed">
            {this.state.error?.message || 'An unexpected rendering error occurred in this view.'}
          </p>
          <button
            onClick={this.handleReset}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-[8px] bg-elevated hover:bg-hover border border-divider text-[13px] text-primary font-medium transition-colors cursor-pointer"
            aria-label="Retry section"
          >
            <RotateCcw className="w-3.5 h-3.5 text-accent" />
            Try again
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
