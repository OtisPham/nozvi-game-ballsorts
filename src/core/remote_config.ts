export const APP_VERSION = '1.0.0';

export interface RemoteEventSchedule {
  id: string;
  themeId: string;
  startAt: string; // ISO date/time, e.g. "2026-12-01T00:00:00"
  endAt: string;
}

export interface RemoteManifest {
  minRequiredVersion: string;
  latestVersion: string;
  contentVersion: number;
  updateMessage?: string;
  events: RemoteEventSchedule[];
}

export interface UpdateCheckResult {
  online: boolean;
  forceUpdate: boolean;
  hasNewContent: boolean;
  updateMessage?: string;
  manifest?: RemoteManifest;
}

function compareSemver(a: string, b: string): number {
  const pa = a.split('.').map(n => parseInt(n, 10) || 0);
  const pb = b.split('.').map(n => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i++) {
    if ((pa[i] || 0) !== (pb[i] || 0)) {
      return (pa[i] || 0) - (pb[i] || 0);
    }
  }
  return 0;
}

export class RemoteConfigService {
  private static readonly CONTENT_VER_KEY = 'nozvi_content_version';
  private static readonly MANIFEST_URL = 'remote_manifest.json';

  static isOnline(): boolean {
    return typeof navigator === 'undefined' ? true : navigator.onLine;
  }

  static isEventActiveAtMidnight(ev: RemoteEventSchedule, now: Date = new Date()): boolean {
    const start = new Date(ev.startAt.includes('T') ? ev.startAt : `${ev.startAt}T00:00:00`);
    const end = new Date(ev.endAt.includes('T') ? ev.endAt : `${ev.endAt}T23:59:59`);
    return now.getTime() >= start.getTime() && now.getTime() <= end.getTime();
  }

  static async checkForUpdates(currentAppVersion: string): Promise<UpdateCheckResult> {
    if (!this.isOnline()) {
      return { online: false, forceUpdate: false, hasNewContent: false };
    }

    try {
      const resp = await fetch(`${this.MANIFEST_URL}?t=${Date.now()}`, { cache: 'no-store' });
      if (!resp.ok) {
        return { online: true, forceUpdate: false, hasNewContent: false };
      }
      const manifest = (await resp.json()) as RemoteManifest;
      const forceUpdate = compareSemver(currentAppVersion, manifest.minRequiredVersion) < 0;
      const cachedVer = Number(localStorage.getItem(this.CONTENT_VER_KEY) || '0');
      const hasNewContent = manifest.contentVersion > cachedVer;

      if (!forceUpdate && hasNewContent) {
        localStorage.setItem(this.CONTENT_VER_KEY, String(manifest.contentVersion));
      }

      return {
        online: true,
        forceUpdate,
        hasNewContent,
        updateMessage: manifest.updateMessage,
        manifest
      };
    } catch {
      return { online: false, forceUpdate: false, hasNewContent: false };
    }
  }
}
