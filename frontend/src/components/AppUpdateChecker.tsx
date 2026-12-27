import { useEffect, useState } from "react";
import { Capacitor, registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import { App } from "@capacitor/app";

const GITHUB_LATEST_RELEASE_API =
  "https://api.github.com/repos/Surya-1301/Dairy-Farm/releases/latest";

type DairyFarmUpdaterPlugin = {
  getInstallInfo(): Promise<{
    versionName: string;
    versionCode: number;
    lastUpdateTime: number;
  }>;
  downloadAndInstallApk(options: { url: string }): Promise<{
    needsPermission?: boolean;
    started?: boolean;
  }>;
  addListener(
    eventName: "downloadProgress",
    listenerFunc: (data: {
      progress: number;
      downloadedBytes: number;
      totalBytes: number;
    }) => void
  ): Promise<PluginListenerHandle>;
};

const DairyFarmUpdater =
  registerPlugin<DairyFarmUpdaterPlugin>("DairyFarmUpdater");

type ReleaseInfo = {
  version: string;
  currentVersion: string;
  apkUrl: string;
  apkName: string;
  apkSize: number;
  updatedAt: string;
  notes: string;
};

function parseVersionParts(raw: string): number[] {
  return raw
    .trim()
    .replace(/^v/i, "")
    .split("+")[0]
    .split("-")[0]
    .split(".")
    .map((part) => {
      const n = Number.parseInt(part, 10);
      return Number.isFinite(n) ? n : 0;
    });
}

function compareVersions(latest: string, current: string): number {
  const a = parseVersionParts(latest);
  const b = parseVersionParts(current);
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) {
    const x = a[i] || 0;
    const y = b[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  return 0;
}

function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

function formatUpdatedAt(iso: string): string {
  if (!iso) return "";
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return "";
  return new Date(ms).toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit"
  });
}

function formatMb(bytes: number): string {
  if (!bytes || bytes <= 0) return "";
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AppUpdateChecker() {
  const [release, setRelease] = useState<ReleaseInfo | null>(null);
  const [dismissed, setDismissed] = useState(false);
  const [updating, setUpdating] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [statusNote, setStatusNote] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== "android") return;

    let cancelled = false;

    (async () => {
      try {
        const appInfo = await App.getInfo();
        let currentVersion = appInfo.version || "0.1.0";
        let installedAtMs = 0;
        try {
          const installInfo = await DairyFarmUpdater.getInstallInfo();
          if (installInfo?.versionName) currentVersion = installInfo.versionName;
          if (typeof installInfo?.lastUpdateTime === "number") {
            installedAtMs = installInfo.lastUpdateTime;
          }
        } catch {
          // Older APKs without getInstallInfo() fall back to version comparison only.
        }

        const res = await fetch(GITHUB_LATEST_RELEASE_API, {
          headers: { Accept: "application/vnd.github+json" },
          cache: "no-store"
        });
        if (!res.ok) return;

        const data = (await res.json()) as {
          tag_name?: string;
          body?: string;
          assets?: Array<{
            name?: string;
            size?: number;
            updated_at?: string;
            browser_download_url?: string;
          }>;
        };

        const tag = (data.tag_name || "").trim();
        if (!tag) return;

        const apkAsset = (data.assets || []).find(
          (a) =>
            a.name?.toLowerCase().endsWith(".apk") &&
            Boolean(a.browser_download_url)
        );
        if (!apkAsset?.browser_download_url || cancelled) return;

        const cmp = compareVersions(tag, currentVersion);
        const assetUpdatedAt = (apkAsset.updated_at || "").trim();
        const assetUpdatedAtMs = assetUpdatedAt ? Date.parse(assetUpdatedAt) : 0;
        const isSameVersionNewerAsset =
          cmp === 0 &&
          installedAtMs > 0 &&
          Number.isFinite(assetUpdatedAtMs) &&
          assetUpdatedAtMs > installedAtMs;

        if (!isNewerVersion(tag, currentVersion) && !isSameVersionNewerAsset) {
          return;
        }

        setRelease({
          version: tag.replace(/^v/i, ""),
          currentVersion,
          apkUrl: apkAsset.browser_download_url,
          apkName: apkAsset.name || `DairyFarm-${tag}.apk`,
          apkSize: apkAsset.size || 0,
          updatedAt: assetUpdatedAt,
          notes: (data.body || "").trim()
        });
      } catch {
        // Silent fail on network/offline startup
      }
    })();

    return () => {
      cancelled = true;
    };
  }, []);

  async function handleUpdate() {
    if (!release || updating) return;
    setError("");
    setStatusNote("");
    setUpdating(true);
    setProgress(0);

    let listener: PluginListenerHandle | null = null;
    try {
      listener = await DairyFarmUpdater.addListener(
        "downloadProgress",
        (ev) => {
          setProgress(ev.progress);
        }
      );

      const res = await DairyFarmUpdater.downloadAndInstallApk({
        url: release.apkUrl
      });

      if (res?.needsPermission) {
        setStatusNote(
          'Enable "Allow from this source" in Settings, then tap Update Now again.'
        );
        setProgress(null);
      } else if (res?.started) {
        setStatusNote("Installer opened. Tap Install to complete the update.");
        setProgress(100);
      }
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to download APK update."
      );
      setProgress(null);
    } finally {
      setUpdating(false);
      if (listener) {
        await listener.remove().catch(() => {});
      }
    }
  }

  if (!release || dismissed) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center bg-black/60 p-4 backdrop-blur-sm sm:items-center">
      <div className="w-full max-w-md rounded-2xl border border-slate-200/80 bg-white/95 p-5 text-slate-900 shadow-2xl backdrop-blur-xl dark:border-white/10 dark:bg-[#0d1326]/95 dark:text-slate-100">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500/15 text-brand-500 dark:text-brand-400">
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
                <path d="M3 3v5h5" />
                <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
                <path d="M16 16h5v5" />
              </svg>
            </div>
            <div>
              <h2 className="text-base font-semibold">
                Update Available (v{release.version})
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Current: v{release.currentVersion}
                {release.apkSize ? ` • ${formatMb(release.apkSize)}` : ""}
                {release.updatedAt && formatUpdatedAt(release.updatedAt)
                  ? ` • Updated ${formatUpdatedAt(release.updatedAt)}`
                  : ""}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setDismissed(true)}
            disabled={updating}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-white/10 dark:hover:text-white"
            aria-label="Close update dialog"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
          </button>
        </div>

        {release.notes ? (
          <div className="mt-3 max-h-36 overflow-y-auto whitespace-pre-line rounded-xl bg-slate-100 p-3 text-xs leading-relaxed text-slate-700 dark:bg-white/[0.04] dark:text-slate-300">
            {release.notes}
          </div>
        ) : null}

        {progress !== null ? (
          <div className="mt-4">
            <div className="mb-1 flex justify-between text-xs text-slate-500 dark:text-slate-400">
              <span>Downloading APK...</span>
              <span>{progress}%</span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
              <div
                className="h-full bg-brand-500 transition-all duration-150"
                style={{ width: `${progress}%` }}
              />
            </div>
          </div>
        ) : null}

        {statusNote ? (
          <p className="mt-3 text-xs text-brand-600 dark:text-brand-300">
            {statusNote}
          </p>
        ) : null}

        {error ? (
          <p className="mt-3 text-xs text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}

        <div className="mt-4 flex gap-2.5">
          <button
            type="button"
            onClick={() => setDismissed(true)}
            disabled={updating}
            className="flex-1 rounded-xl border border-slate-300 px-4 py-2.5 text-sm font-medium text-slate-700 transition hover:bg-slate-100 disabled:opacity-40 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
          >
            Later
          </button>
          <button
            type="button"
            onClick={handleUpdate}
            disabled={updating}
            className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-brand-500 px-4 py-2.5 text-sm font-semibold text-white transition hover:bg-brand-600 disabled:opacity-50"
          >
            <svg
              className="h-4 w-4"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
              <polyline points="7 10 12 15 17 10" />
              <line x1="12" x2="12" y1="15" y2="3" />
            </svg>
            {updating ? "Downloading..." : "Update Now"}
          </button>
        </div>
      </div>
    </div>
  );
}
