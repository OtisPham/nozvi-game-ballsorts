import Phaser from 'phaser';

export const FOOTER_WIDTH = 696;
export const FOOTER_HEIGHT = 128;
export const FOOTER_MARGIN_X = 12;
export const FOOTER_BOTTOM_MARGIN = 14;

export interface SafeAreaInsets {
  top: number;
  bottom: number;
}

export interface ScreenLayout {
  width: number;
  height: number;
  safeTop: number;
  safeBottom: number;
  footerHeight: number;
  footerY: number;
  footerCenterY: number;
}

function readCssInsetPx(varName: string): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;
  const raw = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  const val = parseFloat(raw);
  return Number.isFinite(val) && val > 0 ? val : 0;
}

/**
 * Converts CSS safe-area-inset-top / bottom into Phaser virtual coordinates,
 * subtracting any vertical letterboxing already introduced by Scale.FIT + CENTER_BOTH.
 */
export function getSafeAreaInsets(scene: Phaser.Scene): SafeAreaInsets {
  const scaleW = scene.scale.width || 720;
  const scaleH = scene.scale.height || 1280;
  if (typeof window === 'undefined') {
    return { top: 0, bottom: 0 };
  }

  const vw = window.innerWidth || scaleW;
  const vh = window.innerHeight || scaleH;
  const displayScale = Math.min(vw / scaleW, vh / scaleH);
  if (displayScale <= 0) {
    return { top: 0, bottom: 0 };
  }

  const letterboxY = Math.max(0, (vh - scaleH * displayScale) / 2);
  const satPx = Math.max(0, readCssInsetPx('--sat') - letterboxY);
  const sabPx = Math.max(0, readCssInsetPx('--sab') - letterboxY);

  return {
    top: Math.min(140, Math.round(satPx / displayScale)),
    bottom: Math.min(140, Math.round(sabPx / displayScale))
  };
}

export function getScreenLayout(scene: Phaser.Scene): ScreenLayout {
  const width = scene.scale.width || 720;
  const height = scene.scale.height || 1280;
  const safe = getSafeAreaInsets(scene);
  const footerY = height - FOOTER_BOTTOM_MARGIN - safe.bottom - FOOTER_HEIGHT;
  return {
    width,
    height,
    safeTop: safe.top,
    safeBottom: safe.bottom,
    footerHeight: FOOTER_HEIGHT,
    footerY,
    footerCenterY: footerY + FOOTER_HEIGHT / 2
  };
}
