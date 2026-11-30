import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const CLIENT_ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');

function readClient(relPath: string) {
  return readFileSync(join(CLIENT_ROOT, relPath), 'utf8');
}

describe('iOS Capacitor safe-area layout', () => {
  it('uses viewport-fit=cover so env(safe-area-inset-*) is non-zero in WKWebView', () => {
    const html = readClient('index.html');
    expect(html).toMatch(/name="viewport"[^>]*viewport-fit=cover/);
    expect(html).toContain('apple-mobile-web-app-status-bar-style');
    expect(html).toContain('black-translucent');
  });

  it('disables native content insets so the shell can draw edge-to-edge', () => {
    const config = readClient('capacitor.config.ts');
    expect(config).toMatch(/contentInset:\s*'never'/);
    expect(config).not.toMatch(/contentInset:\s*'automatic'/);
    expect(config).toMatch(/backgroundColor:\s*'#e9ecef'/);
  });

  it('pins WKWebView bounce off in the copied SceneDelegate', () => {
    const scene = readClient('native/SceneDelegate.swift');
    expect(scene).toContain('func disableWebViewOverscroll()');
    expect(scene).toContain('webView.scrollView.bounces = false');
    expect(scene).toContain('webView.scrollView.alwaysBounceVertical = false');
    expect(scene).toContain('webView.scrollView.contentInsetAdjustmentBehavior = .never');
    expect(scene).toContain('webView.scrollView.minimumZoomScale = 1');
    expect(scene).toContain('webView.scrollView.maximumZoomScale = 1');
    expect(scene).toContain('webView.scrollView.bouncesZoom = false');
    expect(scene).toContain('disableWebViewOverscroll()');
  });

  it('keeps website pinch zoom and stops sub-16px controls from focusing the page bigger', () => {
    const html = readClient('index.html');
    const viewport = html.match(/name="viewport" content="([^"]+)"/)?.[1] ?? '';
    expect(viewport).toContain('width=device-width');
    expect(viewport).toContain('initial-scale=1.0');
    expect(viewport).toContain('viewport-fit=cover');
    expect(viewport).not.toMatch(/user-scalable\s*=\s*no/);
    expect(viewport).not.toMatch(/maximum-scale/);

    const css = readClient('src/index.css');
    expect(css).toContain('font-size: 16px');
    expect(css).toContain('overflow-x: clip');
    expect(css).not.toMatch(/user-scalable\s*=\s*no/);
    expect(css).not.toMatch(/maximum-scale\s*=/);
  });

  it('pads the sticky header and tab bar with safe-area CSS variables', () => {
    const css = readClient('src/index.css');
    expect(css).toContain('--safe-area-top: env(safe-area-inset-top, 0px)');
    expect(css).toContain('--safe-area-bottom: env(safe-area-inset-bottom, 0px)');
    expect(css).toContain('overscroll-behavior: none');

    const topbar = readClient('src/components/layout/Topbar.tsx');
    expect(topbar).toContain('pt-[calc(0.5rem+var(--safe-area-top))]');
    expect(topbar).toContain('sm:pt-[calc(0.75rem+var(--safe-area-top))]');

    const nav = readClient('src/components/layout/MobileBottomNav.tsx');
    expect(nav).toContain('var(--safe-area-bottom)');
    expect(nav).toContain('MOBILE_BOTTOM_NAV_RESERVE');

    const shell = readClient('src/components/layout/AppShell.tsx');
    expect(shell).toContain('overscroll-none');
  });

  it('pads the in-workout frame under the Dynamic Island and home indicator', () => {
    const chrome = readClient('src/components/exercise/session/workoutSessionChrome.ts');
    expect(chrome).toContain('pt-[calc(1.25rem+var(--safe-area-top))]');
    expect(chrome).toContain('pb-[calc(1.5rem+var(--safe-area-bottom))]');
    expect(chrome).toContain('sticky top-[var(--safe-area-top)]');
    expect(chrome).toContain('w-[75%]');
    expect(chrome).toContain('max-w-[75%]');

    const page = readClient('src/pages/WorkoutSessionPage.tsx');
    expect(page).toContain('workoutSessionFrameClass');
    expect(page).toContain('workoutSessionHeaderClass');
    expect(page).not.toContain('px-5 pb-6 pt-5');

    const card = readClient('src/components/exercise/session/SessionExerciseCard.tsx');
    expect(card).toContain('workoutSessionPrimaryButtonClass');
  });
});
