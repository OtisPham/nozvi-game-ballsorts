import Phaser from 'phaser';
import { THEMES } from '../core/meta';
import { isDebugUrl, setDebugEnabled } from '../core/debug';
import { preloadCapybara } from '../rigby/capybara_mascot';

export class BootScene extends Phaser.Scene {
  constructor() {
    super('BootScene');
  }

  preload() {
    this.cameras.main.setBackgroundColor(0x0c111d);

    const cx = 360;
    const cy = this.scale.height / 2;
    const barW = 360;
    const barH = 16;

    this.add.text(cx, cy - 36, 'BALL SORT', {
      fontFamily: 'sans-serif',
      fontSize: '40px',
      fontStyle: 'bold',
      color: '#3ef2dc'
    }).setOrigin(0.5);

    const track = this.add.graphics();
    track.fillStyle(0x161f30, 1);
    track.fillRoundedRect(cx - barW / 2, cy + 16, barW, barH, 8);
    track.lineStyle(1.5, 0x283652, 1);
    track.strokeRoundedRect(cx - barW / 2, cy + 16, barW, barH, 8);

    const fill = this.add.graphics();
    const pctTxt = this.add.text(cx, cy + 54, 'Loading 0%', {
      fontFamily: 'sans-serif',
      fontSize: '15px',
      fontStyle: 'bold',
      color: '#94a3b8'
    }).setOrigin(0.5);

    this.load.on('progress', (value: number) => {
      fill.clear();
      const w = Math.max(16, Math.round(barW * value));
      fill.fillStyle(0x1cf2c9, 1);
      fill.fillRoundedRect(cx - barW / 2, cy + 16, w, barH, 8);
      pctTxt.setText(`Loading ${Math.round(value * 100)}%`);
      const win = typeof window !== 'undefined' ? (window as unknown as { __setLoadProgress?: (v: number) => void }) : undefined;
      win?.__setLoadProgress?.(value);
    });

    this.load.on('complete', () => {
      const win = typeof window !== 'undefined' ? (window as unknown as { __setLoadProgress?: (v: number) => void }) : undefined;
      win?.__setLoadProgress?.(1);
    });

    preloadCapybara(this);
    // Load image-based skins & Classic Chibi Animal Heads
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
      }
    });

    // Generate dynamic canvas textures for sphere themes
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

    // Symbols for 9 accessible colors
    const symbols = [
      '●', // 0: Dot / Circle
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
        // 1. Clean casual glossy ball (no symbol inside)
        const cleanKey = `ball_${theme.id}_${idx}`;
        if (!this.textures.exists(cleanKey)) {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d')!;
          this.drawGlossySphere(ctx, size, r, colorHex);
          this.textures.addCanvas(cleanKey, canvas);
        }

        // 2. Accessibility ball with symbol inside (optional in Settings)
        const symKey = `ball_sym_${theme.id}_${idx}`;
        if (!this.textures.exists(symKey)) {
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d')!;
          this.drawGlossySphere(ctx, size, r, colorHex);

          ctx.font = 'bold 36px sans-serif';
          ctx.fillStyle = 'rgba(255, 255, 255, 0.9)';
          ctx.textAlign = 'center';
          ctx.textBaseline = 'middle';
          ctx.shadowColor = 'rgba(0, 0, 0, 0.6)';
          ctx.shadowBlur = 4;
          ctx.fillText(symbols[idx % symbols.length], r, r + 2);

          this.textures.addCanvas(symKey, canvas);
        }
      });
    });

    // Mystery Ball Texture (?)
    const mystKey = 'ball_mystery';
    if (!this.textures.exists(mystKey)) {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d')!;

      const grad = ctx.createRadialGradient(r * 0.7, r * 0.65, r * 0.15, r, r, r);
      grad.addColorStop(0, '#e0aaff');
      grad.addColorStop(0.3, '#7b2cbf');
      grad.addColorStop(0.85, '#3c096c');
      grad.addColorStop(1, '#10002b');

      ctx.beginPath();
      ctx.arc(r, r, r - 4, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.shadowColor = 'rgba(123, 44, 191, 0.6)';
      ctx.shadowBlur = 10;
      ctx.fill();

      // Specular shine
      ctx.shadowColor = 'transparent';
      ctx.beginPath();
      ctx.ellipse(r * 0.68, r * 0.45, r * 0.32, r * 0.16, -Math.PI / 6, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
      ctx.fill();

      // Question mark '?'
      ctx.font = '900 50px sans-serif';
      ctx.fillStyle = '#ffea00';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.shadowColor = 'rgba(0, 0, 0, 0.8)';
      ctx.shadowBlur = 6;
      ctx.fillText('?', r, r + 2);

      this.textures.addCanvas(mystKey, canvas);
    }
  }

  private createTubeTextures() {
    // Generate particle dot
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

    // Soft snowflake texture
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

  private drawChibiAnimalHead(
    ctx: CanvasRenderingContext2D,
    size: number,
    r: number,
    idx: number,
    colorHex: string
  ) {
    // Chunky Kawaii Vector (Duolingo-inspired): colored dark outline (no #000000), flat fill + minimal cel-shade + sticker gloss
    const outline = this.darkenColor(colorHex, 0.56);
    const shade = this.darkenColor(colorHex, 0.22);
    const tint = '#fff4e6';
    const cx = r;
    const cy = r + 5;
    const hr = r - 15; // head radius leaving room for ears

    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';

    const drawEar = (ex: number, ey: number, rx: number, ry: number, rot: number, innerCol = '#ffd6e0') => {
      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(rot);
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fillStyle = colorHex;
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = outline;
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(0, 1, rx * 0.52, ry * 0.55, 0, 0, Math.PI * 2);
      ctx.fillStyle = innerCol;
      ctx.fill();
      ctx.restore();
    };

    // 1. Ears / Top silhouettes per species (0..8)
    const species = idx % 9;
    if (species === 0) {
      // Cat: pointed rounded ears
      drawEar(cx - hr * 0.62, cy - hr * 0.72, 12, 16, -0.42);
      drawEar(cx + hr * 0.62, cy - hr * 0.72, 12, 16, 0.42);
    } else if (species === 1) {
      // Penguin / Whale: little side fins / tuft
      drawEar(cx - hr * 0.85, cy + 4, 8, 13, 0.35, colorHex);
      drawEar(cx + hr * 0.85, cy + 4, 8, 13, -0.35, colorHex);
    } else if (species === 2) {
      // Chick: cute top feather tuft
      drawEar(cx - 4, cy - hr * 0.96, 6, 10, -0.3, colorHex);
      drawEar(cx + 5, cy - hr * 0.94, 5, 9, 0.25, colorHex);
    } else if (species === 3) {
      // Frog: two eye bumps on top
      drawEar(cx - hr * 0.5, cy - hr * 0.78, 13, 13, 0, colorHex);
      drawEar(cx + hr * 0.5, cy - hr * 0.78, 13, 13, 0, colorHex);
    } else if (species === 4) {
      // Bunny: tall rounded ears
      drawEar(cx - hr * 0.46, cy - hr * 0.86, 10, 19, -0.22);
      drawEar(cx + hr * 0.46, cy - hr * 0.86, 10, 19, 0.22);
    } else if (species === 5) {
      // Owl: little horn tufts
      drawEar(cx - hr * 0.68, cy - hr * 0.72, 10, 14, -0.55, tint);
      drawEar(cx + hr * 0.68, cy - hr * 0.72, 10, 14, 0.55, tint);
    } else if (species === 6) {
      // Fox: wide pointy ears
      drawEar(cx - hr * 0.64, cy - hr * 0.7, 13, 17, -0.45, tint);
      drawEar(cx + hr * 0.64, cy - hr * 0.7, 13, 17, 0.45, tint);
    } else if (species === 7) {
      // Bear / Capy: round ears
      drawEar(cx - hr * 0.68, cy - hr * 0.66, 12, 12, 0, shade);
      drawEar(cx + hr * 0.68, cy - hr * 0.66, 12, 12, 0, shade);
    } else {
      // Dino: cute top crest spikes
      drawEar(cx - 12, cy - hr * 0.9, 7, 10, -0.2, tint);
      drawEar(cx + 6, cy - hr * 0.95, 7, 11, 0.15, tint);
    }

    // 2. Plump round head base
    ctx.beginPath();
    ctx.arc(cx, cy, hr, 0, Math.PI * 2);
    ctx.fillStyle = colorHex;
    ctx.fill();

    // Minimal bottom cel-shading clipped inside head
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, hr, 0, Math.PI * 2);
    ctx.clip();
    ctx.beginPath();
    ctx.arc(cx, cy - 8, hr * 1.03, 0, Math.PI * 2);
    ctx.lineWidth = 14;
    ctx.strokeStyle = shade;
    ctx.stroke();

    // Optional cream face patch for Penguin / Fox / Bear
    if (species === 1 || species === 5) {
      ctx.beginPath();
      ctx.ellipse(cx, cy + 8, hr * 0.72, hr * 0.56, 0, 0, Math.PI * 2);
      ctx.fillStyle = tint;
      ctx.fill();
    } else if (species === 7) {
      ctx.beginPath();
      ctx.ellipse(cx, cy + 10, hr * 0.44, hr * 0.34, 0, 0, Math.PI * 2);
      ctx.fillStyle = tint;
      ctx.fill();
    }
    ctx.restore();

    // Thick uniform colored outline
    ctx.beginPath();
    ctx.arc(cx, cy, hr, 0, Math.PI * 2);
    ctx.lineWidth = 6;
    ctx.strokeStyle = outline;
    ctx.stroke();

    // 3. Kawaii Minimalist Face: big dark brown eyes + 2 white catchlights
    const eyeY = species === 3 ? cy - 8 : cy - 2;
    const eyeSpread = hr * 0.38;
    const eyeR = species === 3 ? 7 : 6.5;
    [-1, 1].forEach(dir => {
      const ex = cx + dir * eyeSpread;
      ctx.beginPath();
      ctx.arc(ex, eyeY, eyeR, 0, Math.PI * 2);
      ctx.fillStyle = '#3d1c0a';
      ctx.fill();

      // Big + small catchlights
      ctx.beginPath();
      ctx.arc(ex - 2, eyeY - 2, 2.3, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.beginPath();
      ctx.arc(ex + 2, eyeY + 2, 1.1, 0, Math.PI * 2);
      ctx.fill();

      // Rosy oval cheek blush
      ctx.beginPath();
      ctx.ellipse(cx + dir * (hr * 0.54), eyeY + 10, 6, 3.6, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255, 107, 129, 0.72)';
      ctx.fill();
    });

    // Nose / Beak / Mouth
    if (species === 2 || species === 1 || species === 5) {
      // Cute orange beak
      ctx.beginPath();
      ctx.ellipse(cx, eyeY + 8, 7, 4.5, 0, 0, Math.PI * 2);
      ctx.fillStyle = '#ff9f1c';
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = outline;
      ctx.stroke();
    } else {
      // Tiny 'w' smile
      ctx.beginPath();
      ctx.arc(cx - 4, eyeY + 8, 4, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.arc(cx + 4, eyeY + 8, 4, 0.1 * Math.PI, 0.9 * Math.PI);
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3d1c0a';
      ctx.stroke();
    }

    // 4. Glossy white sticker highlight on top-left
    ctx.beginPath();
    ctx.ellipse(cx - hr * 0.42, cy - hr * 0.52, 10, 4.2, -0.65, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
    ctx.fill();
  }

  private drawGlossySphere(ctx: CanvasRenderingContext2D, size: number, r: number, colorHex: string) {
    const grad = ctx.createRadialGradient(r * 0.7, r * 0.65, r * 0.15, r, r, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.25, colorHex);
    grad.addColorStop(0.85, colorHex);
    grad.addColorStop(1, this.darkenColor(colorHex, 0.45));

    ctx.beginPath();
    ctx.arc(r, r, r - 4, 0, Math.PI * 2);
    ctx.fillStyle = grad;
    ctx.shadowColor = 'rgba(0, 0, 0, 0.35)';
    ctx.shadowBlur = 8;
    ctx.shadowOffsetY = 4;
    ctx.fill();

    // Subtle specular highlight arc
    ctx.shadowColor = 'transparent';
    ctx.beginPath();
    ctx.ellipse(r * 0.68, r * 0.45, r * 0.32, r * 0.16, -Math.PI / 6, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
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
