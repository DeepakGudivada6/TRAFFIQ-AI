import type { CongestionLevel, SignalPhase } from '../types/traffic';

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-IN').format(Math.round(n));
}

export function congestionColorClass(level: CongestionLevel): string {
  switch (level) {
    case 'Smooth':
      return 'text-emerald-700';
    case 'Moderate':
      return 'text-teal-700';
    case 'Heavy':
      return 'text-amber-700';
    case 'Congested':
      return 'text-red-700';
  }
}

export function congestionLightOverlayClass(level: CongestionLevel): string {
  switch (level) {
    case 'Smooth':
      return 'text-emerald-300';
    case 'Moderate':
      return 'text-teal-300';
    case 'Heavy':
      return 'text-amber-300';
    case 'Congested':
      return 'text-rose-300';
  }
}

export function signalColorClass(phase: SignalPhase): string {
  switch (phase) {
    case 'GREEN':
      return 'text-emerald-700';
    case 'AMBER':
      return 'text-amber-700';
    case 'RED':
      return 'text-red-700';
  }
}

export function signalLightOverlayClass(phase: SignalPhase): string {
  switch (phase) {
    case 'GREEN':
      return 'text-emerald-300';
    case 'AMBER':
      return 'text-amber-300';
    case 'RED':
      return 'text-rose-300';
  }
}

export function detectWebGLSupport(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return false;
    const lose = (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context');
    lose?.loseContext();
    return true;
  } catch {
    return false;
  }
}

export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export function formatClockTime(date: Date): string {
  return date.toLocaleTimeString('en-IN', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
}

export function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || !window.matchMedia) return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}
