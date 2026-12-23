// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { useEffect, useState } from 'react';

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Controls mounted state + two-phase CSS transition state so dropdowns, menus, and modals
 * animate smoothly both when opening and when closing before unmounting.
 */
export function useAnimatedPresence(isOpen: boolean, durationMs = 180) {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(isOpen);

  useEffect(() => {
    const effectiveDuration = prefersReducedMotion() ? 0 : durationMs;

    if (isOpen) {
      setShouldRender(true);
      if (effectiveDuration === 0) {
        setIsVisible(true);
        return;
      }
      let raf2 = 0;
      const raf1 = requestAnimationFrame(() => {
        raf2 = requestAnimationFrame(() => {
          setIsVisible(true);
        });
      });
      return () => {
        cancelAnimationFrame(raf1);
        cancelAnimationFrame(raf2);
      };
    }

    setIsVisible(false);
    if (effectiveDuration === 0) {
      setShouldRender(false);
      return;
    }
    const timer = setTimeout(() => {
      setShouldRender(false);
    }, effectiveDuration);
    return () => clearTimeout(timer);
  }, [isOpen, durationMs]);

  return { shouldRender, isVisible };
}
