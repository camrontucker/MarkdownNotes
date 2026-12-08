import { useCallback, useEffect, useRef, useState } from 'react';
import { cloudProvider, type CloudId } from './sync/cloudProviders';
import { folderSupported, forgetFolder, pickFolder, resumeFolder, savedFolder } from './sync/folderTarget';
import { FILE_NAME, NeedsSignIn, type SyncTarget } from './sync/target';
import { loadTokens } from './sync/tokens';
import { mergeData, sameData } from './syncMerge';
import type { NotesData } from './useNotesStore';
import type { Folder, Note, Tombstones } from './types';

/**
 * Keeps notes in sync with a notes.json in the user's own storage: a local folder (usually one
 * a drive app syncs) or a cloud drive signed in to from the browser. The browser copy stays the
 * working copy; each sync merges per item with what's in the file.
 */

const POLL_MS = 15_000;
const SAVE_DELAY_MS = 1_000;
const EXPIRY_WARNING_MS = 5 * 60_000;
/** How long before a sign-in that can't renew itself runs out it's renewed quietly. */
const RENEW_BEFORE_MS = 10 * 60_000;
/** Which storage is chosen: 'folder' or a cloud provider id. */
const KIND_KEY = 'mdnotes.sync.kind';

export type SyncKind = 'folder' | CloudId;

export type SyncStatus =
  | { state: 'off' }
  | { state: 'needs-permission'; place: string }
  | { state: 'syncing'; place: string }
  | { state: 'synced'; place: string; at: number }
  | { state: 'error'; place: string; message: string };

interface Store extends NotesData {
  replaceAll: (data: NotesData) => void;
}

function parseFile(text: string): NotesData {
  const data = JSON.parse(text) as { app?: string; notes?: Note[]; folders?: Folder[]; deleted?: Tombstones };
  if (data.app !== 'mdnotes' || !Array.isArray(data.notes) || !Array.isArray(data.folders)) {
    throw new Error(`${FILE_NAME} there isn't a notes file.`);
  }
  return { notes: data.notes, folders: data.folders, deleted: data.deleted ?? {} };
}

const hasCloudTarget = (kind: SyncKind | null) => !!kind && kind !== 'folder' && !!cloudProvider(kind)?.configured();
const placeOf = (kind: SyncKind | null) => (kind === 'folder' ? 'your folder' : (cloudProvider(kind ?? '')?.name ?? ''));

export function useSync(store: Store) {
  const [kind, setKind] = useState<SyncKind | null>(() => localStorage.getItem(KIND_KEY) as SyncKind | null);
  // A signed-in cloud drive reconnects at once; a folder is looked up below (it lives in IndexedDB).
  const [target, setTarget] = useState<SyncTarget | null>(() => (kind && kind !== 'folder' && cloudProvider(kind)?.configured() ? cloudProvider(kind)!.target() : null));
  const [status, setStatus] = useState<SyncStatus>(() => (hasCloudTarget(kind) ? { state: 'syncing', place: placeOf(kind) } : { state: 'off' }));
  const ready = status.state === 'syncing' || status.state === 'synced' || status.state === 'error';

  // Latest local data, read by the async sync without re-creating it on every edit.
  const local = useRef<Store>(store);
  useEffect(() => {
    local.current = store;
  });
  /** The file's version as of our last read or write; a different one means another device wrote it. */
  const knownVersion = useRef<string | null>(null);
  const running = useRef<Promise<void> | null>(null);

  const syncNow = useCallback(async () => {
    if (!target) return;
    // One sync at a time; a request during a sync runs after it.
    while (running.current) await running.current;
    const run = (async () => {
      const place = target.label;
      setStatus({ state: 'syncing', place });
      try {
        const file = await target.read();
        const mine: NotesData = { notes: local.current.notes, folders: local.current.folders, deleted: local.current.deleted };
        const theirs = file.text ? parseFile(file.text) : null;
        const merged = theirs ? mergeData(mine, theirs) : mine;
        if (!sameData(merged, mine)) local.current.replaceAll(merged);
        let version = file.version;
        if (!theirs || !sameData(merged, theirs)) {
          version = await target.write(JSON.stringify({ app: 'mdnotes', version: 1, savedAt: new Date().toISOString(), ...merged }, null, 1));
        }
        knownVersion.current = version;
        setStatus({ state: 'synced', place, at: Date.now() });
      } catch (err) {
        if (err instanceof NeedsSignIn) setStatus({ state: 'needs-permission', place });
        else setStatus({ state: 'error', place, message: (err as Error).message });
      }
    })();
    running.current = run;
    await run;
    running.current = null;
  }, [target]);

  const activate = useCallback((next: SyncTarget, nextKind: SyncKind) => {
    localStorage.setItem(KIND_KEY, nextKind);
    knownVersion.current = null;
    setKind(nextKind);
    setTarget(next);
    setStatus({ state: 'syncing', place: next.label });
  }, []);

  // On start, reconnect to the chosen storage; it may need a click to grant access again.
  useEffect(() => {
    if (kind === 'folder') {
      void savedFolder().then((saved) => {
        if (!saved) return;
        setTarget(saved.target);
        setStatus(saved.granted ? { state: 'syncing', place: saved.target.label } : { state: 'needs-permission', place: saved.target.label });
      });
    }
    // Only at startup.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync when storage is connected.
  useEffect(() => {
    if (target && knownVersion.current === null && status.state === 'syncing') void syncNow();
    // Only when the target changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target, syncNow]);

  // Save local edits shortly after they happen.
  useEffect(() => {
    if (!ready) return;
    const timer = setTimeout(() => void syncNow(), SAVE_DELAY_MS);
    return () => clearTimeout(timer);
    // Edits are the trigger; the sync reads the data itself.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store.notes, store.folders, store.deleted]);

  // Pick up changes other devices wrote: poll the file's version, and check on returning to the tab.
  useEffect(() => {
    if (!ready || !target) return;
    const check = async () => {
      if (document.hidden) return;
      try {
        if ((await target.version()) !== knownVersion.current) void syncNow();
      } catch (err) {
        if (err instanceof NeedsSignIn) setStatus({ state: 'needs-permission', place: target.label });
      }
    };
    const timer = setInterval(check, POLL_MS);
    const onFocus = () => void check();
    window.addEventListener('focus', onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener('focus', onFocus);
    };
  }, [ready, target, syncNow]);

  // A sign-in that can't renew itself (Google's) is about to run out: say so while there's time to renew it.
  const [expiresSoon, setExpiresSoon] = useState(false);
  useEffect(() => {
    if (!kind || kind === 'folder' || status.state === 'off' || status.state === 'needs-permission') return setExpiresSoon(false);
    const check = () => {
      const tokens = loadTokens(kind);
      setExpiresSoon(!!tokens && !tokens.refresh && tokens.expiresAt - Date.now() < EXPIRY_WARNING_MS);
    };
    check();
    const timer = setInterval(check, 30_000);
    return () => clearInterval(timer);
  }, [kind, status.state]);

  // Renewing a sign-in that lasts an hour (Google's) without asking: in a hidden frame shortly before it runs
  // out, which needs no click but only works where the browser lets the frame see the Google sign-in; failing
  // that, on the next click anywhere (a window that opens and closes by itself). If both fail, the banner asks.
  const [renewals, setRenewals] = useState(0);
  const needsSignIn = status.state === 'needs-permission';
  const syncOff = status.state === 'off';
  useEffect(() => {
    const provider = kind && kind !== 'folder' ? cloudProvider(kind) : undefined;
    const renew = provider?.renew;
    const tokens = provider && loadTokens(provider.id);
    if (!provider || !renew || !tokens || tokens.refresh || syncOff) return;
    let cancelled = false;
    const renewed = () => {
      if (cancelled) return;
      if (needsSignIn) activate(provider.target(), provider.id);
      setRenewals((n) => n + 1);
    };
    const onClick = (e: MouseEvent) => {
      // A sign-in button opens the full sign-in itself.
      if ((e.target as Element).closest?.('[data-signin]')) return;
      document.removeEventListener('click', onClick, true);
      renew('popup').then(renewed, () => {});
    };
    const timer = setTimeout(
      () => renew('frame').then(renewed, () => !cancelled && document.addEventListener('click', onClick, true)),
      Math.max(0, tokens.expiresAt - RENEW_BEFORE_MS - Date.now())
    );
    return () => {
      cancelled = true;
      clearTimeout(timer);
      document.removeEventListener('click', onClick, true);
    };
  }, [kind, needsSignIn, syncOff, renewals, activate]);

  const fail = (err: unknown) => {
    if ((err as Error).name !== 'AbortError') setStatus({ state: 'error', place: placeOf(kind), message: (err as Error).message });
  };

  /** Connects to a folder or cloud provider; must run from a click (it opens a picker or sign-in). */
  async function connect(next: SyncKind) {
    try {
      if (next === 'folder') return activate(await pickFolder(), 'folder');
      const provider = cloudProvider(next)!;
      await provider.signIn();
      activate(provider.target(), next);
    } catch (err) {
      fail(err);
    }
  }

  /** Restores lapsed access (folder permission or an expired cloud sign-in); must run from a click. */
  async function resume() {
    try {
      if (kind === 'folder') {
        const next = await resumeFolder();
        if (next) activate(next, 'folder');
      } else if (kind) {
        const provider = cloudProvider(kind)!;
        await provider.signIn();
        activate(provider.target(), kind);
      }
    } catch (err) {
      fail(err);
    }
  }

  async function disconnect() {
    if (kind === 'folder') await forgetFolder();
    else if (kind) cloudProvider(kind)?.signOut();
    localStorage.removeItem(KIND_KEY);
    knownVersion.current = null;
    setKind(null);
    setTarget(null);
    setStatus({ state: 'off' });
  }

  return { status, kind, expiresSoon, fileName: FILE_NAME, folderSupported: folderSupported(), connect, resume, disconnect, syncNow };
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export function describeSync(status: SyncStatus): string {
  switch (status.state) {
    case 'off':
      return 'Saved in this browser only';
    case 'needs-permission':
      return `Click to resume syncing to ${status.place}`;
    case 'syncing':
      return `Syncing to ${status.place}…`;
    case 'synced':
      return `Synced to ${status.place} at ${time(status.at)}`;
    case 'error':
      return `Sync failed: ${status.message}`;
  }
}

export type Sync = ReturnType<typeof useSync>;
