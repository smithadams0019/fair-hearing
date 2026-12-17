// One door to the back end. Inside Jira it is @forge/bridge; opened on its own (local preview and the
// Playwright screens) it is the in-browser stand-in in devBackend.ts, which runs the same engine.

// @forge/bridge is loaded only inside Jira; it expects the host frame to be there.
const forge = () => import('@forge/bridge');

export type ModuleKey = 'fh-casebook' | 'fh-rulebook' | 'fh-rail' | 'fh-glance' | 'fh-portal' | 'fh-check-step';

export interface UiContext {
  moduleKey: ModuleKey;
  accountId: string | null;
  siteUrl: string | null;
  issueKey: string | null;
  theme: 'light' | 'dark';
}

export const inForge = (): boolean => typeof window !== 'undefined' && window.self !== window.top && !new URLSearchParams(window.location.search).has('screen');

export async function getUiContext(): Promise<UiContext> {
  if (!inForge()) {
    const { devContext } = await import('./devBackend');
    return devContext();
  }
  const { view } = await forge();
  await view.theme.enable().catch(() => undefined);
  const ctx = (await view.getContext()) as unknown as {
    moduleKey: ModuleKey;
    accountId?: string;
    siteUrl?: string;
    extension?: { issue?: { key?: string }; request?: { key?: string } };
    theme?: { colorMode?: string };
  };
  return {
    moduleKey: ctx.moduleKey,
    accountId: ctx.accountId ?? null,
    siteUrl: ctx.siteUrl ?? null,
    issueKey: ctx.extension?.issue?.key ?? ctx.extension?.request?.key ?? null,
    theme: ctx.theme?.colorMode === 'dark' ? 'dark' : 'light',
  };
}

export async function call<T>(name: string, payload: Record<string, unknown> = {}): Promise<T> {
  if (!inForge()) {
    const { devInvoke } = await import('./devBackend');
    return devInvoke(name, payload) as Promise<T>;
  }
  const { invoke } = await forge();
  return invoke(name, payload) as Promise<T>;
}

/** Live updates for a case. Returns an unsubscribe function. Falls back to polling every 5 seconds if Realtime is unavailable. */
export function watchCase(channel: string, onChange: () => void): () => void {
  if (!inForge()) return () => undefined;
  let stopped = false;
  let unsubscribe: (() => Promise<void>) | null = null;
  let poll: number | null = null;
  const startPolling = () => {
    if (poll === null && !stopped) poll = window.setInterval(() => !document.hidden && onChange(), 5000);
  };
  forge()
    .then(({ realtime }) => realtime.subscribeGlobal(channel, () => onChange()))
    .then((s) => {
      unsubscribe = s.unsubscribe;
      if (stopped) void s.unsubscribe();
    })
    .catch(startPolling);
  return () => {
    stopped = true;
    if (poll !== null) window.clearInterval(poll);
    if (unsubscribe) void unsubscribe();
  };
}

export async function openInJira(path: string): Promise<void> {
  if (!inForge()) {
    window.open(path, '_blank');
    return;
  }
  const { router } = await forge();
  await router.navigate(path);
}

/** Opens a Jira or portal page in a new browser tab. */
export async function openInNewTab(path: string): Promise<void> {
  if (!inForge()) {
    window.open(path, '_blank');
    return;
  }
  const { router } = await forge();
  await router.open(path);
}
