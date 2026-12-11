import { useLayoutEffect, useRef } from 'react';
import { useLocation } from 'react-router-dom';
import { sessionBoundary, viewRequest } from './session';

export function useViewLifetime() {
  const { key } = useLocation();
  const ref = useRef<AbortController | null>(null);
  useLayoutEffect(() => {
    const controller = new AbortController();
    ref.current = controller;
    return () => controller.abort();
  }, [key]);

  return () => {
    const signal = ref.current?.signal ?? AbortSignal.abort();
    return viewRequest(sessionBoundary, signal);
  };
}
