// SPDX-License-Identifier: Apache-2.0
// Copyright (c) 2026 Md Rashedul Islam

import { useEffect, useState } from 'react';

/**
 * Controls mounted state + two-phase CSS transition state so dropdowns and popovers
 * animate smoothly both when opening and when closing before unmounting.
 */
export function useAnimatedPresence(isOpen: boolean, durationMs = 150) {
  const [shouldRender, setShouldRender] = useState(isOpen);
  const [isVisible, setIsVisible] = useState(isOpen);

  useEffect(() => {
    if (isOpen) {
      setShouldRender(true);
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
    const timer = setTimeout(() => {
      setShouldRender(false);
    }, durationMs);
    return () => clearTimeout(timer);
  }, [isOpen, durationMs]);

  return { shouldRender, isVisible };
}
