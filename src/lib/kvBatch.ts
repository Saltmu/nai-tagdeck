import * as db from './db';
import type { KVKey } from './db';
import { isStaleWriteError, type TabSyncType } from './tabSync';

export interface KVBatchHandlers {
  onCommitted: (value: unknown) => void;
  onError: (error: unknown) => void;
}

export interface KVBatchStageOptions {
  delayMs: number;
  resetSignal: AbortSignal;
  effectEpoch: number;
}

export interface KVBatchWriter {
  register: (key: KVKey, handlers: KVBatchHandlers) => () => void;
  stage: (key: KVKey, value: unknown, options: KVBatchStageOptions) => void;
  clearKey: (key: KVKey) => void;
  hasPending: (key: KVKey) => boolean;
  isInFlight: (key: KVKey) => boolean;
  flush: () => void;
  reset: () => void;
  dispose: () => void;
}

interface PendingEntry {
  key: KVKey;
  value: unknown;
  delayMs: number;
  resetSignal: AbortSignal;
  effectEpoch: number;
}

interface CreateKVBatchWriterOptions {
  isLocked: () => boolean;
  isAutosaveSuspended: () => boolean;
  getAutosaveEpoch: () => number;
  onPersisted: () => void;
  onStaleWrite: (reason: TabSyncType) => void;
}

async function writeKVUpdates(entries: readonly PendingEntry[]): Promise<void> {
  if (entries.length === 0) return;
  if (entries.length === 1) {
    const entry = entries[0];
    if (!entry) return;
    await db.setKV(entry.key, entry.value);
    return;
  }
  const updates: Partial<Record<KVKey, unknown>> = {};
  for (const entry of entries) {
    updates[entry.key] = entry.value;
  }
  if ('setKVs' in db && typeof db.setKVs === 'function') {
    await db.setKVs(updates);
    return;
  }
  // 一部だけをモックする既存テスト向けのフォールバック
  for (const entry of entries) {
    await db.setKV(entry.key, entry.value);
  }
}

/**
 * 同一 App 内で変更された KV キーを共有キューに集約し、
 * 同じ描画で変更された複数キーを 1 回の setKVs トランザクションで確定する。
 */
export function createKVBatchWriter(options: CreateKVBatchWriterOptions): KVBatchWriter {
  const handlers = new Map<KVKey, KVBatchHandlers>();
  const pending = new Map<KVKey, PendingEntry>();
  const inFlightKeys = new Set<KVKey>();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let inFlight = false;
  let flushRequested = false;
  let writeQueue: Promise<void> = Promise.resolve();

  const clearTimer = () => {
    if (timer !== undefined) {
      clearTimeout(timer);
      timer = undefined;
    }
  };

  const isEntryInvalidated = (entry: PendingEntry) =>
    entry.resetSignal.aborted ||
    options.isLocked() ||
    options.isAutosaveSuspended() ||
    options.getAutosaveEpoch() !== entry.effectEpoch;

  const isEntryEpochStale = (entry: PendingEntry) =>
    entry.resetSignal.aborted ||
    options.getAutosaveEpoch() !== entry.effectEpoch;

  const scheduleTimer = () => {
    clearTimer();
    if (pending.size === 0) return;
    let delayMs = Infinity;
    for (const entry of pending.values()) {
      if (entry.delayMs < delayMs) delayMs = entry.delayMs;
    }
    timer = setTimeout(() => {
      timer = undefined;
      flush();
    }, Number.isFinite(delayMs) ? delayMs : 300);
  };

  const startBatch = () => {
    for (const [key, entry] of pending) {
      if (isEntryEpochStale(entry)) pending.delete(key);
    }
    if (pending.size === 0 || options.isLocked() || options.isAutosaveSuspended()) {
      if (pending.size === 0) {
        clearTimer();
        flushRequested = false;
      }
      return;
    }

    const batchEntries = Array.from(pending.values());
    pending.clear();
    clearTimer();
    flushRequested = false;
    inFlight = true;
    for (const entry of batchEntries) inFlightKeys.add(entry.key);

    writeQueue = writeQueue.then(async () => {
      const validBeforeWrite = batchEntries.filter((entry) => !isEntryInvalidated(entry));
      try {
        if (validBeforeWrite.length === 0) return;
        await writeKVUpdates(validBeforeWrite);
        const committedEntries = validBeforeWrite.filter((entry) => !isEntryEpochStale(entry));
        if (committedEntries.length === 0) return;
        for (const entry of committedEntries) {
          handlers.get(entry.key)?.onCommitted(entry.value);
        }
        options.onPersisted();
      } catch (error) {
        if (isStaleWriteError(error)) {
          options.onStaleWrite(error.reason);
          for (const entry of validBeforeWrite) {
            if (!isEntryEpochStale(entry) && !pending.has(entry.key)) {
              pending.set(entry.key, entry);
            }
          }
          return;
        }
        for (const entry of validBeforeWrite) {
          if (isEntryEpochStale(entry)) continue;
          if (!pending.has(entry.key)) {
            pending.set(entry.key, entry);
          }
          handlers.get(entry.key)?.onError(error);
        }
      } finally {
        for (const entry of batchEntries) inFlightKeys.delete(entry.key);
        inFlight = false;
        if (flushRequested && pending.size > 0) {
          flushRequested = false;
          startBatch();
        }
      }
    });
  };

  const flush = () => {
    clearTimer();
    if (pending.size === 0) return;
    if (inFlight) {
      flushRequested = true;
      return;
    }
    startBatch();
  };

  const register = (key: KVKey, keyHandlers: KVBatchHandlers) => {
    handlers.set(key, keyHandlers);
    return () => {
      if (handlers.get(key) === keyHandlers) {
        handlers.delete(key);
      }
    };
  };

  const stage = (key: KVKey, value: unknown, stageOptions: KVBatchStageOptions) => {
    const entry: PendingEntry = {
      key,
      value,
      delayMs: stageOptions.delayMs,
      resetSignal: stageOptions.resetSignal,
      effectEpoch: stageOptions.effectEpoch,
    };
    if (isEntryInvalidated(entry)) return;
    pending.set(key, entry);
    scheduleTimer();
  };

  const clearKey = (key: KVKey) => {
    pending.delete(key);
    if (pending.size === 0) {
      clearTimer();
      flushRequested = false;
    }
  };

  const reset = () => {
    clearTimer();
    pending.clear();
    flushRequested = false;
  };

  return {
    register,
    stage,
    clearKey,
    hasPending: (key) => pending.has(key),
    isInFlight: (key) => inFlightKeys.has(key),
    flush,
    reset,
    dispose: reset,
  };
}
