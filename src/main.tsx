import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { DashboardErrorBoundary } from '@/components/dashboard/DashboardErrorBoundary';
import { getSmoothMode, applySmoothModeToDocument } from '@/utils/smoothMode';
import { getBoardlyUIMode, applyBoardlyUIModeToDocument } from '@/utils/uiMode';
import {
  clearChunkRecoveryQueryParam,
  clearChunkReloadGuard,
  isChunkLoadError,
  performCacheBustingReload,
} from '@/utils/chunkRecovery';
import App from './App';
import './index.css';
import './styles/glass.css';
import './styles/motion.css';
import './styles/mobileScroll.css';
import './styles/scrollbars.css';

// Initialize Smooth Mode and Boardly UI Mode synchronously before first render
applySmoothModeToDocument(getSmoothMode());
applyBoardlyUIModeToDocument(getBoardlyUIMode());
clearChunkRecoveryQueryParam();

if (typeof window !== 'undefined' && typeof document !== 'undefined') {
  const buildInfo = {
    buildId: typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev',
    buildTime: typeof __BUILD_TIME__ === 'string' ? __BUILD_TIME__ : '',
  };
  window.__BOARDLY_BUILD__ = buildInfo;
  document.documentElement.setAttribute('data-build-id', buildInfo.buildId);
  if (buildInfo.buildTime) {
    document.documentElement.setAttribute('data-build-time', buildInfo.buildTime);
  }

  // In production builds, compare running buildId against freshly deployed /version.json
  if (import.meta.env.PROD && buildInfo.buildId && buildInfo.buildId !== 'dev') {
    let lastVersionCheckMs = 0;
    const checkForNewerBuild = () => {
      const now = Date.now();
      if (now - lastVersionCheckMs < 30_000) return;
      lastVersionCheckMs = now;
      fetch(`/version.json?t=${now}`, { cache: 'no-store', credentials: 'same-origin' })
        .then((res) => (res.ok ? res.json() : null))
        .then((data: { buildId?: string } | null) => {
          if (data?.buildId && data.buildId !== buildInfo.buildId) {
            console.warn(
              `[Boardly] Newer build detected (running=${buildInfo.buildId}, deployed=${data.buildId}); reloading fresh bundle.`
            );
            performCacheBustingReload(false);
          }
        })
        .catch(() => {
          // Non-fatal: network offline or version manifest unavailable
        });
    };
    window.addEventListener('load', () => {
      setTimeout(checkForNewerBuild, 2000);
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        checkForNewerBuild();
      }
    });
  }
}

function renderFatalFallbackIfRootUnmounted(errorMessage?: string) {
  if (typeof document === 'undefined') return;
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  // Only replace #root if React has not mounted or only the boot splash is present
  const hasOnlyBootShell =
    rootEl.children.length === 0 ||
    (rootEl.children.length === 1 &&
      (rootEl.firstElementChild?.classList.contains('b-boot-screen') ||
        rootEl.firstElementChild?.classList.contains('b-boot-shell')));
  if (!hasOnlyBootShell) return;

  const safeMsg = String(errorMessage || 'Unable to load the application bundle.')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');

  rootEl.innerHTML = `
    <div style="min-height:100vh;display:flex;align-items:center;justify-content:center;padding:24px;box-sizing:border-box;background:var(--bg,#0a0a0c);color:var(--text,#f5f5f7);font-family:'Inter',system-ui,-apple-system,sans-serif;">
      <div style="width:100%;max-width:460px;padding:28px 24px;border-radius:24px;background:var(--surface,#121216);border:1px solid rgba(255,255,255,0.1);text-align:center;">
        <div style="width:48px;height:48px;border-radius:9999px;background:rgba(215,25,33,0.12);border:1px solid #D71921;color:#D71921;display:flex;align-items:center;justify-content:center;margin:0 auto 16px;font-weight:700;font-size:20px;">!</div>
        <h2 style="margin:0 0 8px;font-size:18px;font-weight:700;">Something went wrong</h2>
        <p style="margin:0 0 16px;font-size:13px;line-height:1.5;opacity:0.75;">We couldn't finish loading Boardly. Please reload the page or return to the home screen.</p>
        <div style="margin:0 0 20px;padding:10px 12px;border-radius:12px;background:rgba(255,255,255,0.04);border:1px solid rgba(255,255,255,0.08);font-family:monospace;font-size:11px;opacity:0.75;word-break:break-word;text-align:left;max-height:80px;overflow-y:auto;">${safeMsg}</div>
        <div style="display:flex;align-items:center;justify-content:center;gap:12px;flex-wrap:wrap;">
          <button type="button" onclick="try{sessionStorage.removeItem('boardly_chunk_retry_reloaded');}catch(e){}var u=new URL(window.location.href);u.searchParams.set('_cb',String(Date.now()));window.location.replace(u.toString());" style="padding:10px 20px;border-radius:9999px;background:#D71921;color:#fff;border:none;font-size:13px;font-weight:600;cursor:pointer;">Reload</button>
          <a href="/" onclick="try{sessionStorage.removeItem('boardly_chunk_retry_reloaded');}catch(e){}" style="padding:10px 20px;border-radius:9999px;background:rgba(255,255,255,0.06);color:inherit;border:1px solid rgba(255,255,255,0.14);font-size:13px;font-weight:600;text-decoration:none;">Home</a>
        </div>
      </div>
    </div>
  `;
}

if (typeof window !== 'undefined') {
  // Handle Vite module preload errors (e.g. stale hashed chunk after deploy)
  window.addEventListener('vite:preloadError', (event) => {
    console.error('[Boardly] vite:preloadError:', event);
    if (performCacheBustingReload(false)) {
      event.preventDefault();
    } else {
      renderFatalFallbackIfRootUnmounted('A newer version of Boardly is available. Please reload.');
    }
  });

  // Capture-phase stylesheet 404 detector (stale HTML referencing missing hashed /assets/*.css)
  window.addEventListener(
    'error',
    (event) => {
      const target = event.target as HTMLElement | null;
      if (target && target.tagName === 'LINK') {
        const linkEl = target as HTMLLinkElement;
        if (linkEl.rel === 'stylesheet' && /\/assets\/.*\.css/i.test(linkEl.href || '')) {
          console.error('[Boardly] Stylesheet failed to load, refreshing bundle:', linkEl.href);
          performCacheBustingReload(false);
          return;
        }
      }
      if (target && target.tagName === 'SCRIPT') {
        const scriptEl = target as HTMLScriptElement;
        if (/\/assets\/.*\.js/i.test(scriptEl.src || '')) {
          console.error('[Boardly] Script chunk failed to load, refreshing bundle:', scriptEl.src);
          performCacheBustingReload(false);
          return;
        }
      }
    },
    true
  );

  // Verify primary stylesheet CSS custom property applied after load
  window.addEventListener('load', () => {
    try {
      const bgToken = window.getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
      if (!bgToken) {
        console.error('[Boardly] Primary stylesheet token --bg missing after load; refreshing bundle.');
        performCacheBustingReload(false);
      }
    } catch {
      // ignore
    }
  });

  // Global window.onerror & unhandledrejection protection
  window.addEventListener('error', (event) => {
    const err = event.error || event.message;
    console.error('[Boardly] Global error:', err);
    if (isChunkLoadError(err)) {
      if (performCacheBustingReload(false)) return;
    }
    renderFatalFallbackIfRootUnmounted(
      event.error?.message || event.message || 'Unexpected runtime error'
    );
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    console.error('[Boardly] Unhandled promise rejection:', reason);
    if (isChunkLoadError(reason)) {
      event.preventDefault();
      if (performCacheBustingReload(false)) return;
      renderFatalFallbackIfRootUnmounted(
        reason?.message || String(reason || 'Failed to load page module')
      );
    }
  });
}

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000 * 60 * 5, // 5 minutes fresh
      gcTime: 1000 * 60 * 30, // 30 minutes in memory
      retry: 1,
      refetchOnWindowFocus: false,
    },
  },
});

const rootElement = document.getElementById('root');
if (rootElement) {
  try {
    createRoot(rootElement).render(
      <StrictMode>
        <DashboardErrorBoundary>
          <QueryClientProvider client={queryClient}>
            <BrowserRouter>
              <App />
            </BrowserRouter>
          </QueryClientProvider>
        </DashboardErrorBoundary>
      </StrictMode>
    );
    // Clear the chunk reload guard once the app has stayed alive for 10s
    setTimeout(() => {
      clearChunkReloadGuard();
    }, 10000);
  } catch (err) {
    console.error('[Boardly] Root mount failure:', err);
    renderFatalFallbackIfRootUnmounted(
      err instanceof Error ? err.message : 'Application failed to mount'
    );
  }
}
