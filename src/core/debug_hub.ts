import Phaser from 'phaser';
import { isDebugEnabled, setDebugEnabled, getMascotOverride, setMascotOverride, MascotOverrideMode } from './debug';
import { StorageService } from './storage';
import { AnalyticsService } from './analytics';
import { getAvailableThemes } from './meta';
import { MAX_LIVES } from './energy';
import { DailyQuestState } from './quests';
import { getStreakFlameTier } from './streak';
import {
  BenchmarkReport,
  BenchmarkRow,
  MoveTraceLogger,
  benchmarkSingleLevel,
  summarizeBenchmarkRows,
  toBenchmarkCsv,
  toMoveTraceCsv,
  toResearchJson,
  downloadTextFile
} from './research';

export type DebugTabId = 'scenes' | 'features' | 'level' | 'meta';
export type DebugBtnTone = 'teal' | 'blue' | 'amber' | 'red' | 'purple' | 'green' | 'slate';

export interface DebugActionItem {
  id: string;
  tab: DebugTabId;
  label: string | (() => string);
  tone?: DebugBtnTone;
  group?: string;
  onClick: (game: Phaser.Game) => void;
}

const registeredActions: DebugActionItem[] = [];
let gameRef: Phaser.Game | null = null;
let currentTab: DebugTabId = 'scenes';
let modalOpen = false;
let lastBenchmarkReport: BenchmarkReport | null = null;

function setDebugWinStreak(g: Phaser.Game, nextStreak: number): void {
  const d = StorageService.load();
  const clamped = Math.max(0, Math.min(999, Math.floor(nextStreak || 0)));
  d.meta.winStreak = clamped;
  if (clamped > 0) {
    d.meta.bestStreak = Math.max(d.meta.bestStreak, clamped);
  }
  StorageService.save(d.progression, d.meta, d.settings, d.energy, d.quests);
  getActiveScene(g)?.scene.restart();
  renderDebugModal();
}
let fpsEnabled = false;
let fpsRafId = 0;
let lastFrameTs = 0;
let lastHudUpdateTs = 0;
const fpsBuffer: number[] = [];
const deltaBuffer: number[] = [];

export function registerDebugAction(item: DebugActionItem): void {
  const idx = registeredActions.findIndex(a => a.id === item.id);
  if (idx >= 0) {
    registeredActions[idx] = item;
  } else {
    registeredActions.push(item);
  }
  if (modalOpen) renderDebugModal();
}

export function getActiveScene(game: Phaser.Game): Phaser.Scene | null {
  const active = game.scene.getScenes(true);
  return active.length > 0 ? active[active.length - 1] : null;
}

function startGameAt(game: Phaser.Game, data?: Record<string, unknown>) {
  const cur = getActiveScene(game);
  if (cur) {
    cur.scene.start('GameScene', data);
  }
}

function runOnGameScene(game: Phaser.Game, cmd: string, arg?: unknown) {
  const gs = game.scene.getScene('GameScene') as (Phaser.Scene & { runDebugCommand?: (c: string, a?: unknown) => void }) | null;
  if (!gs || !gs.scene.isActive()) {
    window.alert('This action requires GameScene to be active. Switch to GameScene first.');
    return;
  }
  gs.runDebugCommand?.(cmd, arg);
}

function registerBuiltInActions() {
  const builtins: DebugActionItem[] = [
    // --- TAB: SCENES ---
    {
      id: 'scene_home',
      group: 'Open scene',
      tab: 'scenes',
      label: 'HomeScene',
      tone: 'blue',
      onClick: g => {
        getActiveScene(g)?.scene.start('HomeScene');
        closeGlobalDebugModal();
      }
    },
    {
      id: 'scene_map',
      group: 'Open scene',
      tab: 'scenes',
      label: 'MapScene',
      tone: 'blue',
      onClick: g => {
        getActiveScene(g)?.scene.start('MapScene');
        closeGlobalDebugModal();
      }
    },
    {
      id: 'scene_game',
      group: 'Open scene',
      tab: 'scenes',
      label: 'GameScene (Current Lv)',
      tone: 'green',
      onClick: g => {
        const saved = StorageService.load();
        startGameAt(g, { level: saved.progression.current_level });
        closeGlobalDebugModal();
      }
    },
    {
      id: 'scene_daily',
      group: 'Open scene',
      tab: 'scenes',
      label: 'Daily Challenge',
      tone: 'purple',
      onClick: g => {
        startGameAt(g, { level: 15, dailyDate: DailyQuestState.todayKey() });
        closeGlobalDebugModal();
      }
    },
    {
      id: 'test_splash',
      tab: 'scenes',
      label: 'Preview Splash Screen (2s)',
      tone: 'teal',
      onClick: () => {
        closeGlobalDebugModal();
        const splash = document.getElementById('splash-screen');
        const setPct = (window as unknown as { __setLoadProgress?: (v: number) => void }).__setLoadProgress;
        if (splash) {
          splash.classList.remove('hidden');
          setPct?.(0.35);
          setTimeout(() => setPct?.(0.75), 600);
          setTimeout(() => setPct?.(1), 1200);
          setTimeout(() => splash.classList.add('hidden'), 2000);
        }
      }
    },
    {
      id: 'reload_app',
      tab: 'scenes',
      label: 'Reload App',
      tone: 'slate',
      onClick: () => window.location.reload()
    },

    // --- TAB: FEATURES ---
    {
      id: 'feat_mascot_switch',
      group: 'Mascot',
      tab: 'features',
      label: () => {
        const m = getMascotOverride();
        return m === 'event'
          ? 'Mascot: EVENT (Winter)'
          : m === 'core'
            ? 'Mascot: CORE DEFAULT'
            : 'Mascot: AUTO (By Theme)';
      },
      tone: 'purple',
      onClick: g => {
        const cur = getMascotOverride();
        const next: MascotOverrideMode = cur === 'auto' ? 'core' : cur === 'core' ? 'event' : 'auto';
        setMascotOverride(next);
        getActiveScene(g)?.scene.restart();
        renderDebugModal();
      }
    },
    {
      id: 'feat_fps',
      tab: 'features',
      label: 'Toggle FPS Overlay',
      tone: 'teal',
      onClick: () => {
        toggleGlobalFpsOverlay();
      }
    },
    {
      id: 'feat_capy_cheer',
      group: 'Mascot',
      tab: 'features',
      label: 'Capybara 2D Cheer',
      tone: 'amber',
      onClick: g => {
        const cur = getActiveScene(g) as (Phaser.Scene & { children: Phaser.GameObjects.DisplayList }) | null;
        if (cur?.scene.key === 'HomeScene') {
          cur.scene.restart();
        } else {
          runOnGameScene(g, 'capy_cheer');
        }
        closeGlobalDebugModal();
      }
    },
    {
      id: 'feat_home_shop',
      group: 'Home panels',
      tab: 'features',
      label: 'Open Shop (Home)',
      tone: 'blue',
      onClick: g => {
        getActiveScene(g)?.scene.start('HomeScene', { openTab: 'shop' });
        closeGlobalDebugModal();
      }
    },
    {
      id: 'feat_home_events',
      group: 'Home panels',
      tab: 'features',
      label: 'Open Events (Home)',
      tone: 'amber',
      onClick: g => {
        getActiveScene(g)?.scene.start('HomeScene', { openTab: 'events' });
        closeGlobalDebugModal();
      }
    },
    {
      id: 'feat_home_settings',
      group: 'Home panels',
      tab: 'features',
      label: 'Open Settings (Home)',
      tone: 'slate',
      onClick: g => {
        getActiveScene(g)?.scene.start('HomeScene', { openTab: 'settings' });
        closeGlobalDebugModal();
      }
    },
    {
      id: 'feat_hint',
      group: 'Solver',
      tab: 'features',
      label: 'Test Hint Engine',
      tone: 'blue',
      onClick: g => {
        closeGlobalDebugModal();
        runOnGameScene(g, 'test_hint');
      }
    },
    {
      id: 'feat_autofinish',
      group: 'Solver',
      tab: 'features',
      label: 'Test Auto-Solve / Finish',
      tone: 'green',
      onClick: g => {
        closeGlobalDebugModal();
        runOnGameScene(g, 'auto_solve');
      }
    },
    {
      id: 'feat_win_modal',
      group: 'Preview dialog',
      tab: 'features',
      label: 'Preview Win Modal',
      tone: 'green',
      onClick: g => {
        closeGlobalDebugModal();
        runOnGameScene(g, 'win_now');
      }
    },
    {
      id: 'feat_fail_modal',
      group: 'Preview dialog',
      tab: 'features',
      label: 'Preview Fail Modal',
      tone: 'red',
      onClick: g => {
        closeGlobalDebugModal();
        runOnGameScene(g, 'fail_now');
      }
    },
    {
      id: 'feat_zero_lives',
      group: 'Preview dialog',
      tab: 'features',
      label: 'Test 0 Lives Modal',
      tone: 'purple',
      onClick: g => {
        closeGlobalDebugModal();
        runOnGameScene(g, 'zero_lives');
      }
    },

    // --- TAB: LEVEL ---
    {
      id: 'lv_checker',
      tab: 'level',
      label: 'Admin Level Checker & Scan',
      tone: 'teal',
      onClick: g => {
        closeGlobalDebugModal();
        runOnGameScene(g, 'level_checker');
      }
    },
    {
      id: 'lv_prev10',
      group: 'Jump to level',
      tab: 'level',
      label: '<< Level -10',
      tone: 'slate',
      onClick: g => {
        const cur = StorageService.load().progression.current_level;
        startGameAt(g, { level: Math.max(1, cur - 10) });
        closeGlobalDebugModal();
      }
    },
    {
      id: 'lv_prev1',
      group: 'Jump to level',
      tab: 'level',
      label: '< Level -1',
      tone: 'slate',
      onClick: g => {
        const cur = StorageService.load().progression.current_level;
        startGameAt(g, { level: Math.max(1, cur - 1) });
        closeGlobalDebugModal();
      }
    },
    {
      id: 'lv_next1',
      group: 'Jump to level',
      tab: 'level',
      label: '> Level +1',
      tone: 'slate',
      onClick: g => {
        const cur = StorageService.load().progression.current_level;
        startGameAt(g, { level: cur + 1 });
        closeGlobalDebugModal();
      }
    },
    {
      id: 'lv_next10',
      group: 'Jump to level',
      tab: 'level',
      label: '>> Level +10',
      tone: 'slate',
      onClick: g => {
        const cur = StorageService.load().progression.current_level;
        startGameAt(g, { level: cur + 10 });
        closeGlobalDebugModal();
      }
    },
    {
      id: 'lv_goto',
      group: 'Jump to level',
      tab: 'level',
      label: 'Enter Level Number...',
      tone: 'blue',
      onClick: g => {
        const cur = StorageService.load().progression.current_level;
        const raw = window.prompt('Enter level number to test:', String(cur));
        if (!raw) return;
        const parsed = parseInt(raw.trim(), 10);
        if (Number.isFinite(parsed) && parsed >= 1) {
          startGameAt(g, { level: parsed });
          closeGlobalDebugModal();
        }
      }
    },
    {
      id: 'lv_tier',
      tab: 'level',
      label: 'Cycle Tier (1..5)',
      tone: 'blue',
      onClick: g => {
        const d = StorageService.load();
        d.progression.tier = (d.progression.tier % 5) + 1;
        StorageService.save(d.progression, d.meta, d.settings, d.energy, d.quests);
        window.alert(`Switched to Tier ${d.progression.tier}`);
        renderDebugModal();
      }
    },
    {
      id: 'lv_reveal',
      group: 'Board tools',
      tab: 'level',
      label: 'Reveal Mystery (?) Balls',
      tone: 'amber',
      onClick: g => {
        closeGlobalDebugModal();
        runOnGameScene(g, 'reveal_hidden');
      }
    },
    {
      id: 'lv_unlock',
      group: 'Board tools',
      tab: 'level',
      label: 'Unlock All Tubes',
      tone: 'amber',
      onClick: g => {
        closeGlobalDebugModal();
        runOnGameScene(g, 'unlock_all');
      }
    },
    {
      id: 'lv_benchmark_100',
      group: 'Benchmark',
      tab: 'level',
      label: 'Benchmark Lv 1..100',
      tone: 'purple',
      onClick: () => {
        runChunkedBenchmark(1, 100);
      }
    },
    {
      id: 'lv_benchmark_500',
      group: 'Benchmark',
      tab: 'level',
      label: 'Benchmark Full Lv 1..500',
      tone: 'purple',
      onClick: () => {
        runChunkedBenchmark(1, 500);
      }
    },

    // --- TAB: META & DATA ---
    {
      id: 'meta_streak_reset',
      group: 'Win streak',
      tab: 'meta',
      label: () => {
        const s = StorageService.load().meta.winStreak;
        return `Reset Streak (Current: ${s})`;
      },
      tone: 'red',
      onClick: g => setDebugWinStreak(g, 0)
    },
    {
      id: 'meta_streak_plus1',
      group: 'Win streak',
      tab: 'meta',
      label: () => {
        const s = StorageService.load().meta.winStreak;
        const tier = getStreakFlameTier(s);
        return `+1 Streak (Tier ${tier.tier}: ${s})`;
      },
      tone: 'amber',
      onClick: g => setDebugWinStreak(g, StorageService.load().meta.winStreak + 1)
    },
    {
      id: 'meta_streak_t1',
      group: 'Win streak',
      tab: 'meta',
      label: 'Preset Tier 1 (1-2 wins)',
      tone: 'amber',
      onClick: g => setDebugWinStreak(g, 1)
    },
    {
      id: 'meta_streak_t2',
      group: 'Win streak',
      tab: 'meta',
      label: 'Preset Tier 2 (3-4 wins)',
      tone: 'amber',
      onClick: g => setDebugWinStreak(g, 3)
    },
    {
      id: 'meta_streak_t3',
      group: 'Win streak',
      tab: 'meta',
      label: 'Preset Tier 3 (5-9 wins)',
      tone: 'green',
      onClick: g => setDebugWinStreak(g, 5)
    },
    {
      id: 'meta_streak_t4',
      group: 'Win streak',
      tab: 'meta',
      label: 'Preset Tier 4 (10+ wins)',
      tone: 'blue',
      onClick: g => setDebugWinStreak(g, 10)
    },
    {
      id: 'meta_streak_custom',
      group: 'Win streak',
      tab: 'meta',
      label: 'Set Custom Streak...',
      tone: 'purple',
      onClick: g => {
        const cur = StorageService.load().meta.winStreak;
        const raw = window.prompt('Enter Win Streak value to test (0 - 999):', String(cur));
        if (raw === null) return;
        setDebugWinStreak(g, Number(raw));
      }
    },
    {
      id: 'meta_coins',
      group: 'Grant resources',
      tab: 'meta',
      label: '+500 Coins',
      tone: 'amber',
      onClick: () => {
        const d = StorageService.load();
        d.meta.coins += 500;
        StorageService.save(d.progression, d.meta, d.settings, d.energy, d.quests);
        renderDebugModal();
      }
    },
    {
      id: 'meta_boosters',
      group: 'Grant resources',
      tab: 'meta',
      label: '+5 All Boosters',
      tone: 'blue',
      onClick: () => {
        const d = StorageService.load();
        d.meta.hints += 5;
        d.meta.extraTubes += 5;
        d.meta.shuffles += 5;
        StorageService.save(d.progression, d.meta, d.settings, d.energy, d.quests);
        renderDebugModal();
      }
    },
    {
      id: 'meta_lives',
      group: 'Grant resources',
      tab: 'meta',
      label: 'Full Lives (5/5)',
      tone: 'green',
      onClick: () => {
        const d = StorageService.load();
        d.energy.lives = MAX_LIVES;
        d.energy.deadlockStrikes = 0;
        StorageService.save(d.progression, d.meta, d.settings, d.energy, d.quests);
        renderDebugModal();
      }
    },
    {
      id: 'meta_export_research_json',
      group: 'Export data',
      tab: 'meta',
      label: 'Export Research JSON',
      tone: 'teal',
      onClick: () => {
        const json = toResearchJson(lastBenchmarkReport);
        const ok = downloadTextFile(`nozvi_research_${Date.now()}.json`, json, 'application/json;charset=utf-8');
        if (!ok) window.alert('File download is not supported in this environment.');
      }
    },
    {
      id: 'meta_export_trace_csv',
      group: 'Export data',
      tab: 'meta',
      label: () => `Export Move Trace CSV (${MoveTraceLogger.getEntries().length})`,
      tone: 'blue',
      onClick: () => {
        const csv = toMoveTraceCsv(MoveTraceLogger.getEntries());
        const ok = downloadTextFile(`nozvi_move_trace_${Date.now()}.csv`, csv, 'text/csv;charset=utf-8');
        if (!ok) window.alert('File download is not supported in this environment.');
      }
    },
    {
      id: 'meta_theme',
      tab: 'meta',
      label: 'Cycle Theme',
      tone: 'purple',
      onClick: g => {
        const d = StorageService.load();
        const themes = getAvailableThemes();
        const idx = themes.findIndex(t => t.id === d.meta.activeTheme);
        const next = themes[(idx + 1) % themes.length];
        if (!d.meta.unlockedThemes.includes(next.id)) d.meta.unlockedThemes.push(next.id);
        d.meta.activeTheme = next.id;
        StorageService.save(d.progression, d.meta, d.settings, d.energy, d.quests);
        getActiveScene(g)?.scene.restart();
        renderDebugModal();
      }
    },
    {
      id: 'meta_quests',
      tab: 'meta',
      label: 'Complete Daily Quests',
      tone: 'green',
      onClick: () => {
        const d = StorageService.load();
        d.quests.record('win_levels', 10);
        d.quests.record('collect_tubes', 50);
        d.quests.record('perfect_win', 5);
        StorageService.save(d.progression, d.meta, d.settings, d.energy, d.quests);
        renderDebugModal();
      }
    },
    {
      id: 'meta_analytics',
      tab: 'meta',
      label: 'Log Analytics',
      tone: 'teal',
      onClick: () => {
        const s = AnalyticsService.summarize();
        console.log('[Analytics Summary]', s);
        console.log('[Analytics Events]', AnalyticsService.getEvents());
        window.alert(`Starts: ${s.totalStarts} | Wins: ${s.totalWins} (${s.winRatePct}%) | Deadlocks: ${s.totalDeadlocks}`);
      }
    },
    {
      id: 'meta_reset',
      tab: 'meta',
      label: 'Reset All Save Data',
      tone: 'red',
      onClick: g => {
        if (!window.confirm('Reset all save data and return to Home Level 1?')) return;
        StorageService.reset();
        closeGlobalDebugModal();
        getActiveScene(g)?.scene.start('HomeScene');
      }
    }
  ];

  builtins.forEach(registerDebugAction);
}

function injectStyles() {
  if (document.getElementById('nozvi-debug-styles')) return;
  const style = document.createElement('style');
  style.id = 'nozvi-debug-styles';
  style.textContent = `
    #nozvi-debug-fab {
      position: fixed;
      left: 0;
      top: 0;
      z-index: 10001;
      width: 46px;
      height: 46px;
      border-radius: 14px;
      border: 1.5px solid rgba(56, 189, 248, 0.75);
      background: rgba(15, 23, 42, 0.9);
      color: #38bdf8;
      font-size: 20px;
      display: none;
      align-items: center;
      justify-content: center;
      cursor: grab;
      touch-action: none;
      user-select: none;
      -webkit-user-select: none;
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.45);
      backdrop-filter: blur(6px);
      transition: left 0.22s cubic-bezier(0.22, 1, 0.36, 1), top 0.22s cubic-bezier(0.22, 1, 0.36, 1);
    }
    #nozvi-debug-fab.dragging {
      cursor: grabbing;
      transition: none;
      transform: scale(1.08);
    }
    #nozvi-debug-fab.visible { display: flex; }
    #nozvi-fps-hud {
      position: fixed;
      left: 12px;
      top: 12px;
      z-index: 10000;
      padding: 8px 12px;
      border-radius: 10px;
      background: rgba(9, 13, 22, 0.86);
      border: 1px solid rgba(56, 189, 248, 0.55);
      color: #34d399;
      font: 700 12px/1.4 monospace;
      pointer-events: none;
      display: none;
      white-space: pre;
    }
    #nozvi-fps-hud.visible { display: block; }
    #nozvi-debug-modal {
      position: fixed;
      inset: 0;
      z-index: 10002;
      background: rgba(0, 0, 0, 0.78);
      display: none;
      align-items: center;
      justify-content: center;
      padding: 16px;
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    }
    #nozvi-debug-modal.open { display: flex; }
    .nd-card {
      width: 100%;
      max-width: 480px;
      box-sizing: border-box;
      max-height: 86vh;
      max-height: 90dvh;
      background: #111620;
      border: 1.5px solid rgba(56, 189, 248, 0.65);
      border-radius: 20px;
      padding: 18px;
      color: #f8fafc;
      display: flex;
      flex-direction: column;
      gap: 12px;
      box-shadow: 0 24px 60px rgba(0,0,0,0.65);
    }
    .nd-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .nd-title { font-size: 18px; font-weight: 800; color: #38bdf8; }
    .nd-meta { font-size: 12px; color: #94a3b8; }
    .nd-close {
      background: #1e293b;
      border: 1px solid #334155;
      color: #cbd5e1;
      border-radius: 10px;
      padding: 6px 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .nd-tabs {
      display: grid;
      grid-template-columns: repeat(4, 1fr);
      gap: 6px;
    }
    .nd-tab {
      padding: 8px 4px;
      border-radius: 10px;
      border: 1px solid #334155;
      background: #1e293b;
      color: #94a3b8;
      font-size: 12px;
      font-weight: 700;
      cursor: pointer;
    }
    .nd-tab.active {
      background: #0284c7;
      border-color: #38bdf8;
      color: #fff;
    }
    .nd-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 8px;
      overflow-y: auto;
      padding-right: 2px;
    }
    .nd-btn {
      padding: 11px 10px;
      border-radius: 12px;
      border: 1px solid #334155;
      background: #1e293b;
      color: #e2e8f0;
      font-size: 13px;
      font-weight: 700;
      cursor: pointer;
      text-align: center;
    }
    .nd-menu { min-width: 0; width: 100%; color-scheme: dark; text-align: left; }
    @media (max-width: 380px) {
      .nd-card { padding: 12px; }
      .nd-grid { grid-template-columns: 1fr; }
    }
    .nd-btn.tone-teal { background: #0d9488; border-color: #2dd4bf; color: #fff; }
    .nd-btn.tone-blue { background: #1d4ed8; border-color: #60a5fa; color: #fff; }
    .nd-btn.tone-amber { background: #92400e; border-color: #f59e0b; color: #fde68a; }
    .nd-btn.tone-red { background: #7f1d1d; border-color: #f87171; color: #fecaca; }
    .nd-btn.tone-purple { background: #5b21b6; border-color: #a78bfa; color: #ede9fe; }
    .nd-btn.tone-green { background: #065f46; border-color: #34d399; color: #d1fae5; }
  `;
  document.head.appendChild(style);
}

function renderDebugModal() {
  const modal = document.getElementById('nozvi-debug-modal');
  if (!modal || !gameRef) return;

  const activeScene = getActiveScene(gameRef);
  const sceneName = activeScene?.scene.key ?? 'None';
  const saved = StorageService.load();

  const tabDefs: { id: DebugTabId; label: string }[] = [
    { id: 'scenes', label: 'Scenes' },
    { id: 'features', label: 'Features' },
    { id: 'level', label: 'Level' },
    { id: 'meta', label: 'Meta' }
  ];

  const items = registeredActions.filter(a => a.tab === currentTab);

  modal.innerHTML = `
    <div class="nd-card">
      <div class="nd-head">
        <div>
          <div class="nd-title">GLOBAL DEBUG HUB</div>
          <div class="nd-meta">Scene: <b>${sceneName}</b> | Lv ${saved.progression.current_level} (T${saved.progression.tier}) | Coins: ${saved.meta.coins} | Lives: ${saved.energy.lives}</div>
        </div>
        <button class="nd-close" id="nd-close-btn">Close</button>
      </div>
      <div class="nd-tabs">
        ${tabDefs.map(t => `<button class="nd-tab ${t.id === currentTab ? 'active' : ''}" data-tab="${t.id}">${t.label}</button>`).join('')}
      </div>
      <div class="nd-grid">

      </div>
    </div>
  `;

  modal.querySelector('#nd-close-btn')?.addEventListener('click', closeGlobalDebugModal);
  modal.querySelectorAll<HTMLButtonElement>('.nd-tab').forEach(btn => {
    btn.addEventListener('click', () => {
      currentTab = btn.dataset.tab as DebugTabId;
      renderDebugModal();
    });
  });
  const grid = modal.querySelector<HTMLElement>('.nd-grid')!;
  const menus = new Map<string, HTMLSelectElement>();
  for (const item of items) {
    const label = typeof item.label === 'function' ? item.label() : item.label;
    if (!item.group) {
      const button = document.createElement('button');
      button.className = 'nd-btn tone-' + (item.tone || 'slate');
      button.textContent = label;
      button.onclick = () => { if (gameRef) item.onClick(gameRef); };
      grid.append(button);
      continue;
    }

    let menu = menus.get(item.group);
    if (!menu) {
      const select = document.createElement('select');
      select.className = 'nd-btn nd-menu';
      select.setAttribute('aria-label', item.group);
      const placeholder = new Option(item.group, '');
      placeholder.disabled = true;
      select.add(placeholder);
      select.onchange = () => {
        const action = items.find(candidate => candidate.id === select.value);
        select.selectedIndex = 0;
        if (action && gameRef) action.onClick(gameRef);
      };
      grid.append(select);
      menus.set(item.group, select);
      menu = select;
    }
    menu.add(new Option(label, item.id));
    menu.selectedIndex = 0;
  }
}

export function openGlobalDebugModal(tab?: DebugTabId) {
  if (tab) currentTab = tab;
  modalOpen = true;
  const modal = document.getElementById('nozvi-debug-modal');
  if (modal) modal.classList.add('open');
  renderDebugModal();
}

export function closeGlobalDebugModal() {
  modalOpen = false;
  const modal = document.getElementById('nozvi-debug-modal');
  if (modal) modal.classList.remove('open');
}

export function refreshGlobalDebugFab() {
  const fab = document.getElementById('nozvi-debug-fab');
  if (fab) {
    fab.classList.toggle('visible', isDebugEnabled());
  }
}

export function toggleGlobalFpsOverlay() {
  fpsEnabled = !fpsEnabled;
  const hud = document.getElementById('nozvi-fps-hud');
  if (!hud) return;

  if (!fpsEnabled) {
    hud.classList.remove('visible');
    if (fpsRafId) cancelAnimationFrame(fpsRafId);
    fpsRafId = 0;
    return;
  }

  hud.classList.add('visible');
  lastFrameTs = performance.now();
  lastHudUpdateTs = 0;
  fpsBuffer.length = 0;
  deltaBuffer.length = 0;

  const tick = (now: number) => {
    if (!fpsEnabled) return;
    const dt = Math.max(0.1, now - lastFrameTs);
    lastFrameTs = now;
    const fps = 1000 / dt;
    fpsBuffer.push(fps);
    deltaBuffer.push(dt);
    if (fpsBuffer.length > 60) fpsBuffer.shift();
    if (deltaBuffer.length > 60) deltaBuffer.shift();

    if (now - lastHudUpdateTs >= 250) {
      lastHudUpdateTs = now;
      const cur = Math.round(fps);
      const min = Math.round(Math.min(...fpsBuffer));
      const avg = Math.round(fpsBuffer.reduce((a, b) => a + b, 0) / fpsBuffer.length);
      const avgDt = (deltaBuffer.reduce((a, b) => a + b, 0) / deltaBuffer.length).toFixed(1);
      const maxDt = Math.max(...deltaBuffer).toFixed(1);
      const sceneKey = gameRef ? (getActiveScene(gameRef)?.scene.key ?? '-') : '-';
      const mem = (performance as unknown as { memory?: { usedJSHeapSize?: number } }).memory?.usedJSHeapSize;
      const memStr = mem ? ` · ${(mem / (1024 * 1024)).toFixed(1)}MB` : '';
      hud.style.color = cur >= 50 ? '#34d399' : cur >= 30 ? '#fbbf24' : '#f87171';
      hud.textContent = `FPS: ${cur} (min ${min} / avg ${avg})\nFrame: ${avgDt}ms (max ${maxDt}ms)\nScene: ${sceneKey}${memStr}`;
    }
    fpsRafId = requestAnimationFrame(tick);
  };
  fpsRafId = requestAnimationFrame(tick);
}

const FAB_SIZE = 46;
const FAB_MARGIN = 14;
const FAB_POS_STORAGE_KEY = 'nozvi_debug_fab_pos_v1';

type FabEdge = 'left' | 'right' | 'top' | 'bottom';
interface FabSavedPos {
  edge: FabEdge;
  ratio: number;
}

function readRootInsetPx(varName: string): number {
  if (typeof window === 'undefined' || typeof document === 'undefined') return 0;
  const val = parseFloat(getComputedStyle(document.documentElement).getPropertyValue(varName).trim());
  return Number.isFinite(val) && val > 0 ? val : 0;
}

function getFabBounds() {
  const vw = window.innerWidth || 360;
  const vh = window.innerHeight || 640;
  const minX = FAB_MARGIN + readRootInsetPx('--sal');
  const maxX = Math.max(minX, vw - FAB_SIZE - FAB_MARGIN - readRootInsetPx('--sar'));
  const minY = FAB_MARGIN + readRootInsetPx('--sat');
  const maxY = Math.max(minY, vh - FAB_SIZE - FAB_MARGIN - readRootInsetPx('--sab'));
  return { minX, maxX, minY, maxY };
}

function loadFabPos(): FabSavedPos {
  try {
    const raw = localStorage.getItem(FAB_POS_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<FabSavedPos>;
      if (
        (parsed.edge === 'left' || parsed.edge === 'right' || parsed.edge === 'top' || parsed.edge === 'bottom') &&
        typeof parsed.ratio === 'number' &&
        Number.isFinite(parsed.ratio)
      ) {
        return { edge: parsed.edge, ratio: Math.max(0, Math.min(1, parsed.ratio)) };
      }
    }
  } catch {
    // ignore storage errors
  }
  return { edge: 'right', ratio: 1 };
}

function saveFabPos(pos: FabSavedPos): void {
  try {
    localStorage.setItem(FAB_POS_STORAGE_KEY, JSON.stringify(pos));
  } catch {
    // ignore storage errors
  }
}

function applyFabPos(fab: HTMLElement, pos: FabSavedPos): { left: number; top: number } {
  const { minX, maxX, minY, maxY } = getFabBounds();
  const r = Math.max(0, Math.min(1, pos.ratio));
  let left = maxX;
  let top = maxY;
  if (pos.edge === 'left') {
    left = minX;
    top = minY + (maxY - minY) * r;
  } else if (pos.edge === 'right') {
    left = maxX;
    top = minY + (maxY - minY) * r;
  } else if (pos.edge === 'top') {
    top = minY;
    left = minX + (maxX - minX) * r;
  } else {
    top = maxY;
    left = minX + (maxX - minX) * r;
  }
  const finalLeft = Math.round(left);
  const finalTop = Math.round(top);
  fab.style.left = `${finalLeft}px`;
  fab.style.top = `${finalTop}px`;
  return { left: finalLeft, top: finalTop };
}

function snapFabFromCoords(fab: HTMLElement, left: number, top: number): void {
  const { minX, maxX, minY, maxY } = getFabBounds();
  const clampedX = Math.max(minX, Math.min(maxX, left));
  const clampedY = Math.max(minY, Math.min(maxY, top));
  const dLeft = clampedX - minX;
  const dRight = maxX - clampedX;
  const dTop = clampedY - minY;
  const dBottom = maxY - clampedY;
  const minD = Math.min(dLeft, dRight, dTop, dBottom);

  const cornerSnapPx = 36;
  const snapAxis = (val: number, min: number, max: number): number => {
    if (val - min <= cornerSnapPx) return 0;
    if (max - val <= cornerSnapPx) return 1;
    return max > min ? (val - min) / (max - min) : 0;
  };

  let nextPos: FabSavedPos;
  if (minD === dLeft) {
    nextPos = { edge: 'left', ratio: snapAxis(clampedY, minY, maxY) };
  } else if (minD === dRight) {
    nextPos = { edge: 'right', ratio: snapAxis(clampedY, minY, maxY) };
  } else if (minD === dTop) {
    nextPos = { edge: 'top', ratio: snapAxis(clampedX, minX, maxX) };
  } else {
    nextPos = { edge: 'bottom', ratio: snapAxis(clampedX, minX, maxX) };
  }

  saveFabPos(nextPos);
  applyFabPos(fab, nextPos);
}

function attachFabDragHandlers(fab: HTMLElement): void {
  let activePointerId: number | null = null;
  let startPointerX = 0;
  let startPointerY = 0;
  let startLeft = 0;
  let startTop = 0;
  let currentLeft = 0;
  let currentTop = 0;
  let moved = false;

  fab.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    activePointerId = e.pointerId;
    startPointerX = e.clientX;
    startPointerY = e.clientY;
    const rect = fab.getBoundingClientRect();
    startLeft = rect.left;
    startTop = rect.top;
    currentLeft = startLeft;
    currentTop = startTop;
    moved = false;
    fab.classList.add('dragging');
    try {
      fab.setPointerCapture(e.pointerId);
    } catch {
      // ignore if capture is unsupported
    }
  });

  fab.addEventListener('pointermove', e => {
    if (activePointerId !== e.pointerId) return;
    const dx = e.clientX - startPointerX;
    const dy = e.clientY - startPointerY;
    if (!moved && Math.hypot(dx, dy) > 6) {
      moved = true;
    }
    if (!moved) return;
    const { minX, maxX, minY, maxY } = getFabBounds();
    currentLeft = Math.max(minX, Math.min(maxX, startLeft + dx));
    currentTop = Math.max(minY, Math.min(maxY, startTop + dy));
    fab.style.left = `${Math.round(currentLeft)}px`;
    fab.style.top = `${Math.round(currentTop)}px`;
  });

  const finishDrag = (e: PointerEvent) => {
    if (activePointerId !== e.pointerId) return;
    activePointerId = null;
    fab.classList.remove('dragging');
    try {
      if (fab.hasPointerCapture(e.pointerId)) {
        fab.releasePointerCapture(e.pointerId);
      }
    } catch {
      // ignore
    }
    if (moved) {
      snapFabFromCoords(fab, currentLeft, currentTop);
    } else {
      if (modalOpen) closeGlobalDebugModal();
      else openGlobalDebugModal();
    }
  };

  fab.addEventListener('pointerup', finishDrag);
  fab.addEventListener('pointercancel', finishDrag);
}

export function initGlobalDebugHub(game: Phaser.Game): void {
  if (typeof document === 'undefined') return;
  gameRef = game;
  injectStyles();
  registerBuiltInActions();

  if (!document.getElementById('nozvi-debug-fab')) {
    const fab = document.createElement('button');
    fab.id = 'nozvi-debug-fab';
    fab.title = 'Open Global Debug Hub (F9) - Drag to move';
    fab.textContent = 'DBG';
    fab.style.fontSize = '12px';
    fab.style.fontWeight = '800';
    fab.style.letterSpacing = '0.5px';
    document.body.appendChild(fab);
    applyFabPos(fab, loadFabPos());
    attachFabDragHandlers(fab);
    window.addEventListener('resize', () => {
      applyFabPos(fab, loadFabPos());
    });
  }

  if (!document.getElementById('nozvi-fps-hud')) {
    const hud = document.createElement('div');
    hud.id = 'nozvi-fps-hud';
    document.body.appendChild(hud);
  }

  if (!document.getElementById('nozvi-debug-modal')) {
    const modal = document.createElement('div');
    modal.id = 'nozvi-debug-modal';
    modal.addEventListener('click', e => {
      if (e.target === modal) closeGlobalDebugModal();
    });
    document.body.appendChild(modal);
  }

  window.addEventListener('keydown', e => {
    if (e.key === 'F9' || (e.shiftKey && (e.key === 'D' || e.key === 'd'))) {
      const next = !isDebugEnabled();
      setDebugEnabled(next);
      refreshGlobalDebugFab();
      if (next) openGlobalDebugModal();
      else closeGlobalDebugModal();
    }
  });

  refreshGlobalDebugFab();
}

function runChunkedBenchmark(fromLevel: number, toLevel: number) {
  const tier = StorageService.load().progression.tier || 2;
  const rows: BenchmarkRow[] = [];
  let cur = fromLevel;
  const chunkSize = 20;

  const step = () => {
    const end = Math.min(toLevel, cur + chunkSize - 1);
    for (let lv = cur; lv <= end; lv++) {
      rows.push(benchmarkSingleLevel(lv, tier, 3500, 45));
    }
    cur = end + 1;
    if (cur <= toLevel) {
      window.setTimeout(step, 0);
      return;
    }

    const summary = summarizeBenchmarkRows(rows);
    lastBenchmarkReport = {
      fromLevel,
      toLevel,
      tier,
      generatedAt: Date.now(),
      rows,
      summary
    };

    const topHard = summary.hardestLevels
      .map(r => `Lv${r.levelNum}(${r.badge}, nodes=${r.nodes}, bf=${r.branchingFactor})`)
      .join(', ');
    const msg =
      `Benchmark Lv ${fromLevel}..${toLevel} (Tier ${tier}) complete!\n` +
      `- Generated: ${summary.generatedOk}/${summary.total} | Solved: ${summary.solvedCount}/${summary.total}\n` +
      `- Avg Nodes: ${summary.avgNodes} | Avg Time: ${summary.avgSolveTimeMs}ms\n` +
      `- Avg Optimal Moves: ${summary.avgOptimalMoves} | Avg Branching: ${summary.avgBranchingFactor}\n` +
      `- Top Hardest: ${topHard}\n\n` +
      `Click OK to download CSV now (Cancel to keep in memory for Export JSON).`;

    if (window.confirm(msg)) {
      downloadTextFile(
        `nozvi_benchmark_lv${fromLevel}_${toLevel}_t${tier}.csv`,
        toBenchmarkCsv(lastBenchmarkReport),
        'text/csv;charset=utf-8'
      );
    }
  };

  window.setTimeout(step, 10);
}
