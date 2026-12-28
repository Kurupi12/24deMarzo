'use client';

import { useEffect } from 'react';

export function QuickNumberProvider() {
  useEffect(() => {
    const handleFocus = (e: FocusEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        target.tagName === 'INPUT' &&
        (target as HTMLInputElement).type === 'number'
      ) {
        // Auto-seleccionar todo el texto para permitir sobreescritura inmediata sin borrar
        (target as HTMLInputElement).select();
      }
    };

    const handleClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        target.tagName === 'INPUT' &&
        (target as HTMLInputElement).type === 'number'
      ) {
        (target as HTMLInputElement).select();
      }
    };

    const handleWheel = (e: WheelEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        target.tagName === 'INPUT' &&
        (target as HTMLInputElement).type === 'number' &&
        document.activeElement === target
      ) {
        // Quitar el foco antes de que el navegador modifique el valor,
        // permitiendo que la rueda desplace la página normalmente.
        (target as HTMLInputElement).blur();
      }
    };

    document.addEventListener('focusin', handleFocus);
    document.addEventListener('click', handleClick);
    document.addEventListener('wheel', handleWheel, { capture: true, passive: true });

    return () => {
      document.removeEventListener('focusin', handleFocus);
      document.removeEventListener('click', handleClick);
      document.removeEventListener('wheel', handleWheel, { capture: true });
    };
  }, []);

  return null;
}

