import Phaser from 'phaser';
import { rigbyPhaser } from './vendor/rigby2d/rigby2d-phaser-0.5.1.mjs';
import { BootScene } from './scenes/BootScene';
import { HomeScene } from './scenes/HomeScene';
import { MapScene } from './scenes/MapScene';
import { GameScene } from './scenes/GameScene';

const { RigbyPlugin } = rigbyPhaser(Phaser);

const config: Phaser.Types.Core.GameConfig = {
  type: Phaser.AUTO,
  parent: 'game-container',
  backgroundColor: '#171c26',
  plugins: {
    scene: [{ key: 'RigbyPlugin', plugin: RigbyPlugin, mapping: 'rigby' }]
  },
  scale: {
    mode: Phaser.Scale.FIT,
    autoCenter: Phaser.Scale.CENTER_BOTH,
    width: 720,
    height: 1280
  },
  physics: {
    default: 'arcade',
    arcade: {
      gravity: { x: 0, y: 0 }
    }
  },
  scene: [BootScene, HomeScene, MapScene, GameScene]
};

window.addEventListener('DOMContentLoaded', () => {
  new Phaser.Game(config);
});
