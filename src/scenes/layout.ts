import Phaser from 'phaser';
import { SoundManager } from '../audio/sound';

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

export type FooterTabId = 'shop' | 'events' | 'play' | 'map' | 'settings';

export interface FooterNavHandlers {
  shop: () => void;
  events: () => void;
  play: () => void;
  map: () => void;
  settings: () => void;
}

export function buildBottomNav(
  scene: Phaser.Scene,
  activeTab: FooterTabId,
  soundMgr: SoundManager,
  handlers: FooterNavHandlers
): ScreenLayout {
  const layout = getScreenLayout(scene);
  const barX = Math.round((layout.width - FOOTER_WIDTH) / 2);
  const barY = layout.footerY;

  const g = scene.add.graphics().setDepth(30);
  g.fillStyle(0x7c5a3c, 0.14);
  g.fillRoundedRect(barX, barY + 5, FOOTER_WIDTH, FOOTER_HEIGHT, 28);
  g.fillStyle(0xfffdf8, 0.97);
  g.fillRoundedRect(barX, barY, FOOTER_WIDTH, FOOTER_HEIGHT, 28);
  g.lineStyle(1.5, 0xe5d4be, 0.95);
  g.strokeRoundedRect(barX, barY, FOOTER_WIDTH, FOOTER_HEIGHT, 28);

  const slotW = FOOTER_WIDTH / 5;
  const tabs: { id: FooterTabId; x: number; icon: string; label: string; action: () => void }[] = [
    { id: 'shop', x: Math.round(barX + slotW * 0.5), icon: '🏪', label: 'Shop', action: handlers.shop },
    { id: 'events', x: Math.round(barX + slotW * 1.5), icon: '🎉', label: 'Events', action: handlers.events },
    { id: 'play', x: Math.round(barX + slotW * 2.5), icon: '🏠', label: 'Home', action: handlers.play },
    { id: 'map', x: Math.round(barX + slotW * 3.5), icon: '🧭', label: 'Map', action: handlers.map },
    { id: 'settings', x: Math.round(barX + slotW * 4.5), icon: '⚙️', label: 'Settings', action: handlers.settings }
  ];

  tabs.forEach(t => {
    const isAct = t.id === activeTab;
    const tc = scene.add.container(t.x, layout.footerCenterY).setDepth(31);
    if (isAct) {
      const actBg = scene.add.graphics();
      actBg.fillStyle(0xf8ebd9, 1);
      actBg.fillRoundedRect(-61, -54, 122, 108, 22);
      actBg.fillStyle(0x22c55e, 1);
      actBg.fillCircle(0, -17, 31);
      tc.add(actBg);
    }

    const ic = scene.add.text(0, isAct ? -17 : -13, t.icon, {
      fontSize: isAct ? '36px' : '33px'
    }).setOrigin(0.5);
    const lb = scene.add.text(0, 33, t.label, {
      fontFamily: 'sans-serif',
      fontSize: '18px',
      fontStyle: 'bold',
      color: isAct ? '#5c3a21' : '#9a7b62'
    }).setOrigin(0.5);

    tc.add([ic, lb]);
    tc.setSize(134, 118).setInteractive({ useHandCursor: true });
    tc.on('pointerdown', () => {
      soundMgr.playSelect();
      t.action();
    });
  });

  return layout;
}
