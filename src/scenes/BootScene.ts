import Phaser from 'phaser';
import { THEMES } from '../core/meta';
import { isDebugUrl, setDebugEnabled } from '../core/debug';
import { preloadCapybara } from '../rigby/capybara_mascot';
import { COZY_PALETTE, UI_TEXTURE_MANIFEST } from '../config/ui_colors';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  preload() {
    this.cameras.main.setBackgroundColor(0xefe6d8);

    const cx = 360;
    const cy = this.scale.height / 2;
    const barW = 380;
    const barH = 22;

    // Warm Cream Pastel Boot Stage
    const bgG = this.add.graphics();
    bgG.fillStyle(0xfffaf2, 0.92);
    bgG.fillCircle(cx, cy - 36, 180);
    bgG.lineStyle(3, COZY_PALETTE.creamBorder, 0.9);
    bgG.strokeCircle(cx, cy - 36, 180);

    this.add.text(cx, cy - 42, 'NOZVI BALL SORT', {
      fontFamily: 'sans-serif',
      fontSize: '38px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkPrimary
    }).setOrigin(0.5);

    this.add.text(cx, cy - 8, 'COZY CAPYBARA EDITION', {
      fontFamily: 'sans-serif',
      fontSize: '14px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkBody
    }).setOrigin(0.5);

    const track = this.add.graphics();
    track.fillStyle(COZY_PALETTE.creamWellDark, 1);
    track.fillRoundedRect(cx - barW / 2, cy + 28, barW, barH, 11);
    track.lineStyle(2.5, COZY_PALETTE.outline, 0.95);
    track.strokeRoundedRect(cx - barW / 2, cy + 28, barW, barH, 11);

    const fill = this.add.graphics();
    const pctTxt = this.add.text(cx, cy + 72, 'Loading 0%', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: COZY_PALETTE.inkBody
    }).setOrigin(0.5);

    this.load.on('progress', (value: number) => {
      fill.clear();
      const w = Math.max(22, Math.round(barW * value));
      fill.fillStyle(COZY_PALETTE.emeraldFace, 1);
      fill.fillRoundedRect(cx - barW / 2 + 2, cy + 30, w - 4, barH - 4, 9);
      pctTxt.setText(`Loading ${Math.round(value * 100)}%`);
      const win = typeof window !== 'undefined' ? (window as unknown as { __setLoadProgress?: (v: number) => void }) : undefined;
      win?.__setLoadProgress?.(value);
    });

    this.load.on('complete', () => {
      const win = typeof window !== 'undefined' ? (window as unknown as { __setLoadProgress?: (v: number) => void }) : undefined;
      win?.__setLoadProgress?.(1);
    });

    // 1. Preload all Canva 2.5D UI Icons, Banners & Emblem
    for (const asset of UI_TEXTURE_MANIFEST) {
      if (!this.textures.exists(asset.key)) {
        this.load.image(asset.key, asset.path);
      }
    }

    // 2. Preload Capybara Spine 4.2 + Noel sheet + static fallback
    preloadCapybara(this);

    // 3. Preload image-based ball skins & Classic Chibi Animal Heads + Mystery ball
    THEMES.forEach(theme => {
      if (theme.useImageSkin) {
        for (let i = 0; i < 9; i++) {
          this.load.image(`ball_${theme.id}_${i}`, `assets/skins/${theme.id}/${i}.png`);
        }
        this.load.image(`ball_${theme.id}_mystery`, `assets/skins/${theme.id}/mystery.png`);
      } else if (theme.id === 'classic_glass') {
        for (let i = 0; i < 9; i++) {
          const path = `assets/skins/classic_animals/${i}.png`;
          this.load.image(`ball_${theme.id}_${i}`, path);
          this.load.image(`ball_sym_${theme.id}_${i}`, path);
        }
        this.load.image(`ball_${theme.id}_mystery`, 'assets/skins/classic_animals/mystery.png');
      }
    });

    // 4. Generate dynamic canvas textures for procedural sphere themes & particles
    this.createBallTextures();
    this.createParticleTexture();
    this.createTubeTextures();
  }

  create() {
    const win = typeof window !== 'undefined' ? (window as unknown as { __hideSplash?: () => void }) : undefined;
    win?.__hideSplash?.();
    if (isDebugUrl()) {
      setDebugEnabled(true);
    }
    this.scene.start('HomeScene');
  }

  private createBallTextures() {
    const size = 120;
    const r = size / 2;

    const symbols = [
      '●', // 0: Dot
      '◆', // 1: Diamond
      '▲', // 2: Triangle
      '★', // 3: Star
      '■', // 4: Square
      '⬢', // 5: Hexagon
      '✚', // 6: Cross
      '☾', // 7: Crescent
      '♥'  // 8: Heart
    ];

    THEMES.forEach(theme => {
      if (theme.useImageSkin || theme.id === 'classic_glass') return;
      theme.ballColors.forEach((colorHex, idx) => {
        const cleanKey = `ball_${theme.id}_${idx}`;
        if (!this.textures.exists(cleanKey)) {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d')!;
          this.drawGlossySphere(ctx, size, r, colorHex);
          this.textures.addCanvas(cleanKey, canvas);
        }

        const symKey = `ball_sym_${theme.id}_${idx}`;
        if (!this.textures.exists(symKey)) {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d')!;
          this.drawGlossySphere(ctx, size, r, colorHex);

          ctx.font = 'bold 36px sans-serif';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.92)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.shadowColor = 'rgba(79, 30, 14, 0.55)';
          ctx.shadowBlur = 4;
          ctx.fillText(symbols[idx % symbols.length], r, r + 2);

          this.textures.addCanvas(symKey, canvas);
        }
      });
    });

    // Procedural Mystery Ball fallback texture (?) with warm espresso outline
    const mystKey = 'ball_mystery';
    if (!this.textures.exists(mystKey)) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d')!;

      const grad = ctx.createRadialGradient(r * 0.7, r * 0.65, r * 0.15, r, r, r);
      grad.addColorStop(0, '#f3e8ff');
      grad.addColorStop(0.35, '#9d4edd');
      grad.addColorStop(0.88, '#6a2c9c');
      grad.addColorStop(1, '#4a1b6d');

      ctx.beginPath();
      ctx.arc(r, r, r - 5, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.lineWidth = 5;
      ctx.strokeStyle = '#4f1e0e';
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(r * 0.68, r * 0.45, r * 0.3, r * 0.15, -Math.PI / 6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
      ctx.fill();

      ctx.font = '900 50px sans-serif';
      ctx.fillStyle = '#fde047';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.strokeStyle = '#4f1e0e';
      ctx.lineWidth = 5;
      ctx.strokeText('?', r, r + 3);
      ctx.fillText('?', r, r + 3);

      this.textures.addCanvas(mystKey, canvas);
    }
  }

  private createTubeTextures() {
    const pCanvas = document.createElement('canvas');
    pCanvas.width = 16;
    pCanvas.height = 16;
    const pCtx = pCanvas.getContext('2d')!;
    pCtx.beginPath();
    pCtx.arc(8, 8, 7, 0, Math.PI * 2);
    pCtx.fillStyle = '#ffffff';
    pCtx.fill();
    this.textures.addCanvas('particle_star', pCanvas);
  }

  private createParticleTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 32;
    canvas.height = 32;
    const ctx = canvas.getContext('2d')!;
    ctx.beginPath();
    ctx.arc(16, 16, 14, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = '#ffffff';
    ctx.shadowBlur = 8;
    ctx.fill();
    this.textures.addCanvas('sparkle', canvas);

    const sCanvas = document.createElement('canvas');
    sCanvas.width = 24;
    sCanvas.height = 24;
    const sCtx = sCanvas.getContext('2d')!;
    const sGrad = sCtx.createRadialGradient(12, 12, 1, 12, 12, 11);
    sGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
    sGrad.addColorStop(0.5, 'rgba(235, 248, 255, 0.85)');
    sGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
    sCtx.fillStyle = sGrad;
    sCtx.fillRect(0, 0, 24, 24);
    this.textures.addCanvas('snow_flake', sCanvas);
  }

  private drawGlossySphere(ctx: CanvasRenderingContext2D, _size: number, r: number, colorHex: string) {
    const grad = ctx.createRadialGradient(r * 0.7, r * 0.65, r * 0.15, r, r, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.25, colorHex);
    grad.addColorStop(0.85, colorHex);
    grad.addColorStop(1, this.darkenColor(colorHex, 0.42));

    ctx.beginPath();
    ctx.arc(r, r, r - 5, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = this.darkenColor(colorHex, 0.55);
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(r * 0.68, r * 0.45, r * 0.3, r * 0.15, -Math.PI / 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.58)';
    ctx.fill();
  }

  private darkenColor(hex: string, amount: number): string {
    let col = hex.replace('#', '');
    if (col.length === 3) {
      col = col.split('').map(c => c + c).join('');
    }
    const num = parseInt(col, 16);
    const r = Math.max(0, Math.floor(((num >> 16) & 255) * (1 - amount)));
    const g = Math.max(0, Math.floor(((num >> 8) & 255) * (1 - amount)));
    const b = Math.max(0, Math.floor((num & 255) * (1 - amount)));
    return `rgb(${r},${g},${b})`;
  }
}
