'use client';
import { useEffect } from 'react';
import { captureAcquisition } from '../lib/acquisition';

// Remembers, in memory only, how this browser tab arrived (see
// lib/acquisition.ts). Renders nothing.
export function AcquisitionCapture() {
  useEffect(() => {
    captureAcquisition(window.location.href, document.referrer);
  }, []);
  return null;
}
