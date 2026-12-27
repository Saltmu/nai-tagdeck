// @vitest-environment jsdom
import { act, StrictMode, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { usePersistence, type PersistenceState } from '../src/hooks/usePersistence';
import type { SyncBridge } from '../src/hooks/useTabSync';
import { clearAllData, getKV, setKV, setKVs, type KVKey } from '../src/lib/db';
import { createKVBatchWriter } from '../src/lib/kvBatch';
import { resetAppData } from '../src/lib/reset';

vi.mock('../src/lib/db', () => ({ clearAllData: vi.fn(), getKV: vi.fn(), setKV: vi.fn(), setKVs: vi.fn() }));
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let state: PersistenceState;
let value: unknown;
let change: (value: unknown) => void;
let renders = 0;

function Harness({ storageKey = 'workspace', onLoad }: { storageKey?: KVKey; onLoad?: (raw: unknown, apply: (v: unknown) => void) => Promise<void> | void }) {
  renders += 1;
  const [stored, setStored] = useState<unknown>('initial');
  change = setStored;
  value = stored;
  state = usePersistence(storageKey, stored, (raw) => (onLoad ? onLoad(raw, setStored) : setStored(raw)), 20);
  return null;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.mocked(getKV).mockReset();
  vi.mocked(setKV).mockReset().mockResolvedValue(undefined);
  vi.mocked(setKVs).mockReset().mockResolvedValue(undefined);
  renders = 0;
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  await act(async () => root.unmount());
  vi.useRealTimers();
});
const tick = async () => { await act(async () => { await vi.advanceTimersByTimeAsync(30); }); };

describe('persistent state', () => {
  it('does not write defaults before a delayed read and skips initial write-back, including StrictMode', async () => {
    let resolve!: (raw: unknown) => void;
    vi.mocked(getKV).mockImplementation(() => new Promise((r) => { resolve = r; }));
    await act(async () => root.render(<StrictMode><Harness /></StrictMode>));
    await tick();
    expect(setKV).not.toHaveBeenCalled();
    await act(async () => resolve('saved'));
    await tick();
    expect(value).toBe('saved');
    expect(state.loaded).toBe(true);
    expect(setKV).not.toHaveBeenCalled();
    await act(async () => change('edited'));
    await tick();
    expect(setKV).toHaveBeenCalledTimes(1);
    expect(setKV).toHaveBeenCalledWith('workspace', 'edited');
  });

  it('blocks all writes after a read failure', async () => {
    vi.mocked(getKV).mockRejectedValue(new Error('read failed'));
    await act(async () => root.render(<Harness />));
    await act(async () => change('edited'));
    await tick();
    expect(state.loaded).toBe(false);
    expect(state.error).toContain('read failed');
    expect(setKV).not.toHaveBeenCalled();
  });

  it('reports save failures and recovers on the next edit', async () => {
    vi.mocked(getKV).mockResolvedValue(undefined);
    vi.mocked(setKV).mockRejectedValueOnce(new Error('quota'));
    await act(async () => root.render(<Harness />));
    await tick();
    expect(setKV).not.toHaveBeenCalled();
    await act(async () => change('first-edit'));
    await tick();
    expect(state.status).toBe('error');
    expect(state.error).toContain('quota');
    await act(async () => change('retry'));
    await tick();
    expect(state.status).toBe('idle');
    expect(state.error).toBeNull();
  });

  it('ignores late reads after unmount', async () => {
    let resolve!: (raw: unknown) => void;
    vi.mocked(getKV).mockImplementation(() => new Promise((r) => { resolve = r; }));
    await act(async () => root.render(<Harness />));
    await act(async () => root.unmount());
    await act(async () => resolve('late'));
    await tick();
    expect(setKV).not.toHaveBeenCalled();
  });

  it('does not save the previous value while a new key loads', async () => {
    vi.mocked(getKV).mockResolvedValueOnce('old').mockRejectedValueOnce(new Error('new key failed'));
    await act(async () => root.render(<Harness />));
    await act(async () => root.render(<Harness storageKey="settings" />));
    await tick();
    expect(state.loaded).toBe(false);
    expect(setKV).not.toHaveBeenCalled();
  });

  it('waits for an async onLoad promise before marking loaded', async () => {
    let finishMigration!: () => void;
    vi.mocked(getKV).mockResolvedValue('legacy');
    const onLoad = vi.fn(async (raw: unknown, apply: (v: unknown) => void) => {
      await new Promise<void>((r) => { finishMigration = r; });
      apply(`${String(raw)}-migrated`);
    });
    await act(async () => root.render(<Harness onLoad={onLoad} />));
    expect(state.loaded).toBe(false);
    await tick();
    expect(setKV).not.toHaveBeenCalled();
    await act(async () => finishMigration());
    expect(state.loaded).toBe(true);
    expect(value).toBe('legacy-migrated');
    await tick();
    expect(setKV).not.toHaveBeenCalled();
  });

  it('does not cause extra re-renders during a normal debounced save', async () => {
    vi.mocked(getKV).mockResolvedValue('saved');
    await act(async () => root.render(<Harness />));
    const rendersAfterLoad = renders;
    await act(async () => change('edited'));
    const rendersAfterEdit = renders;
    expect(rendersAfterEdit).toBe(rendersAfterLoad + 1);
    await tick();
    expect(setKV).toHaveBeenCalledWith('workspace', 'edited');
    expect(renders).toBe(rendersAfterEdit);
  });

  it('flushes pending writes immediately on visibilitychange (hidden) and pagehide without duplicating', async () => {
    vi.mocked(getKV).mockResolvedValue('saved');
    await act(async () => root.render(<Harness />));
    await act(async () => change('unsaved'));
    expect(setKV).not.toHaveBeenCalled();

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
    });
    expect(setKV).toHaveBeenCalledTimes(1);
    expect(setKV).toHaveBeenCalledWith('workspace', 'unsaved');

    // Subsequent pagehide and debounce timer should not duplicate the already-flushed write
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await tick();
    expect(setKV).toHaveBeenCalledTimes(1);
  });

  it('flushes pending writes on pagehide even if unmounted immediately afterward', async () => {
    vi.mocked(getKV).mockResolvedValue('saved');
    await act(async () => root.render(<Harness />));
    await act(async () => change('closing'));
    await act(async () => {
      window.dispatchEvent(new Event('pagehide'));
      root.unmount();
    });
    expect(setKV).toHaveBeenCalledTimes(1);
    expect(setKV).toHaveBeenCalledWith('workspace', 'closing');
  });

  it('persists reverting back to the original value while an intermediate save is in flight', async () => {
    let finishB!: () => void;
    vi.mocked(getKV).mockResolvedValue('A');
    vi.mocked(setKV)
      .mockImplementationOnce(() => new Promise<void>((r) => { finishB = r; }))
      .mockResolvedValueOnce(undefined);

    await act(async () => root.render(<Harness />));
    await act(async () => change('B'));
    await tick();
    expect(setKV).toHaveBeenCalledTimes(1);
    expect(setKV).toHaveBeenLastCalledWith('workspace', 'B');

    // Revert to A while B is still writing
    await act(async () => change('A'));
    await act(async () => finishB());
    await tick();

    expect(setKV).toHaveBeenCalledTimes(2);
    expect(setKV).toHaveBeenNthCalledWith(1, 'workspace', 'B');
    expect(setKV).toHaveBeenNthCalledWith(2, 'workspace', 'A');
  });

  it('discards a queued visibility flush when app data is reset', async () => {
    let finishWrite!: () => void;
    vi.mocked(getKV).mockResolvedValue('saved');
    vi.mocked(setKV).mockImplementationOnce(() => new Promise<void>((resolve) => { finishWrite = resolve; }));

    await act(async () => root.render(<Harness />));
    await act(async () => change('first edit'));
    await tick();
    await act(async () => change('queued edit'));
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));

    await act(async () => root.unmount());
    root = createRoot(document.createElement('div'));
    await resetAppData();
    expect(clearAllData).toHaveBeenCalledOnce();
    await act(async () => finishWrite());

    expect(setKV).toHaveBeenCalledExactlyOnceWith('workspace', 'first edit');
    await act(async () => root.render(<Harness />));
    await act(async () => change('new edit'));
    await tick();
    expect(setKV).toHaveBeenLastCalledWith('workspace', 'new edit');
  });

  it('pauses writes while sync bridge is locked and saves pending edits after unlock', async () => {
    const onStaleWrite = vi.fn();
    const onPersisted = vi.fn();
    let locked = false;
    const makeBridge = (): SyncBridge => ({
      locked,
      isLocked: () => locked,
      onStaleWrite,
      onPersisted,
      snapshot: {
        revision: 1,
        data: {
          dictionary: [],
          kv: { workspace: 'saved', settings: undefined, generation: undefined, presets: undefined, activePreset: undefined },
          meta: { rev: 1, epoch: 0 },
        },
      },
      loadError: null,
      committed: null,
    });
    function SyncHarness({ bridge }: { bridge: SyncBridge }) {
      const [stored, setStored] = useState<unknown>('initial');
      change = setStored;
      value = stored;
      state = usePersistence('workspace', stored, (raw) => setStored(raw), 20, bridge);
      return null;
    }

    await act(async () => root.render(<SyncHarness bridge={makeBridge()} />));
    expect(value).toBe('saved');
    expect(state.loaded).toBe(true);
    expect(setKV).not.toHaveBeenCalled();

    // ロック中は編集＋visibilitychange＋pagehide でも書き込まない
    locked = true;
    await act(async () => root.render(<SyncHarness bridge={makeBridge()} />));
    await act(async () => change('edited-while-locked'));
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('pagehide'));
    await tick();
    expect(setKV).not.toHaveBeenCalled();

    // ロック解除後に未保存変更が自動で保存され onPersisted が呼ばれる
    locked = false;
    await act(async () => root.render(<SyncHarness bridge={makeBridge()} />));
    await tick();
    expect(setKV).toHaveBeenCalledExactlyOnceWith('workspace', 'edited-while-locked');
    expect(onPersisted).toHaveBeenCalledOnce();

    // StaleWriteError 時はエラー状態にせず onStaleWrite を呼ぶ
    vi.mocked(setKV).mockRejectedValueOnce(Object.assign(new Error('stale'), { name: 'StaleWriteError', reason: 'updated' }));
    await act(async () => change('stale-edit'));
    await tick();
    expect(onStaleWrite).toHaveBeenCalledWith('updated');
    expect(state.error).toBeNull();
  });

  it('clears a previous autosave error when a preferred save commits the value', async () => {
    let committed: SyncBridge['committed'] = null;
    const makeBridge = (): SyncBridge => ({
      locked: false,
      isLocked: () => false,
      onStaleWrite: vi.fn(),
      onPersisted: vi.fn(),
      snapshot: {
        revision: 1,
        data: {
          dictionary: [],
          kv: { workspace: 'saved', settings: undefined, generation: undefined, presets: undefined, activePreset: undefined },
          meta: { rev: 1, epoch: 0 },
        },
      },
      loadError: null,
      committed,
    });
    function SyncHarness({ bridge }: { bridge: SyncBridge }) {
      const [stored, setStored] = useState<unknown>('initial');
      change = setStored;
      value = stored;
      state = usePersistence('workspace', stored, (raw) => setStored(raw), 20, bridge);
      return null;
    }

    vi.mocked(setKV).mockRejectedValueOnce(new Error('quota'));
    await act(async () => root.render(<SyncHarness bridge={makeBridge()} />));
    await act(async () => change('failed-edit'));
    await tick();
    expect(state.status).toBe('error');
    expect(state.error).toContain('quota');

    committed = {
      revision: 1,
      kv: { workspace: 'failed-edit', settings: undefined, generation: undefined, presets: undefined, activePreset: undefined },
    };
    await act(async () => root.render(<SyncHarness bridge={makeBridge()} />));
    expect(state.status).toBe('idle');
    expect(state.error).toBeNull();
  });

  it('batches same-render multi-key edits into one setKVs call and notifies once', async () => {
    const onPersisted = vi.fn();
    const onStaleWrite = vi.fn();
    const kvBatch = createKVBatchWriter({
      isLocked: () => false,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => 0,
      onPersisted,
      onStaleWrite,
    });
    const bridge: SyncBridge = {
      locked: false,
      isLocked: () => false,
      onStaleWrite,
      onPersisted,
      snapshot: {
        revision: 1,
        data: {
          dictionary: [],
          kv: { workspace: 'w0', settings: 's0', generation: 'g0', presets: ['p1'], activePreset: 'p1' },
          meta: { rev: 1, epoch: 0 },
        },
      },
      loadError: null,
      committed: null,
      autosaveEpoch: 0,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => 0,
      kvBatch,
    };

    let applyAll!: () => void;
    let states!: { w: PersistenceState; a: PersistenceState; g: PersistenceState; s: PersistenceState };
    function MultiHarness() {
      const [w, setW] = useState<unknown>('init');
      const [a, setA] = useState<unknown>('init');
      const [g, setG] = useState<unknown>('init');
      const [s, setS] = useState<unknown>('init');
      applyAll = () => { setW('w1'); setA(null); setG('g1'); setS('s1'); };
      const ws = usePersistence('workspace', w, (raw) => setW(raw), 20, bridge);
      const as = usePersistence('activePreset', a, (raw) => setA(raw), 20, bridge);
      const gs = usePersistence('generation', g, (raw) => setG(raw), 20, bridge);
      const ss = usePersistence('settings', s, (raw) => setS(raw), 20, bridge);
      states = { w: ws, a: as, g: gs, s: ss };
      return null;
    }

    await act(async () => root.render(<MultiHarness />));
    await tick();
    // 初回読み込みだけでは書き込まない
    expect(setKV).not.toHaveBeenCalled();
    expect(setKVs).not.toHaveBeenCalled();
    expect(onPersisted).not.toHaveBeenCalled();

    await act(async () => applyAll());
    await tick();

    expect(setKVs).toHaveBeenCalledTimes(1);
    expect(setKVs).toHaveBeenCalledWith({
      workspace: 'w1',
      activePreset: null,
      generation: 'g1',
      settings: 's1',
    });
    expect(setKV).not.toHaveBeenCalled();
    expect(onPersisted).toHaveBeenCalledTimes(1);
    expect(Object.values(states).every((st) => st.status === 'idle')).toBe(true);
    kvBatch.dispose();
  });

  it('reports errors on batch failure, keeps unsaved keys for the next save, and avoids double flush on hide', async () => {
    const onPersisted = vi.fn();
    const onStaleWrite = vi.fn();
    const kvBatch = createKVBatchWriter({
      isLocked: () => false,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => 0,
      onPersisted,
      onStaleWrite,
    });
    const bridge: SyncBridge = {
      locked: false,
      isLocked: () => false,
      onStaleWrite,
      onPersisted,
      snapshot: {
        revision: 1,
        data: {
          dictionary: [],
          kv: { workspace: 'w0', settings: undefined, generation: undefined, presets: [], activePreset: 'p1' },
          meta: { rev: 1, epoch: 0 },
        },
      },
      loadError: null,
      committed: null,
      autosaveEpoch: 0,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => 0,
      kvBatch,
    };

    let changeBoth!: (w: unknown, a: unknown) => void;
    let changeW!: (w: unknown) => void;
    let wState!: PersistenceState;
    let aState!: PersistenceState;
    function PairHarness() {
      const [w, setW] = useState<unknown>('init');
      const [a, setA] = useState<unknown>('init');
      changeBoth = (nw, na) => { setW(nw); setA(na); };
      changeW = setW;
      wState = usePersistence('workspace', w, (raw) => setW(raw), 20, bridge);
      aState = usePersistence('activePreset', a, (raw) => setA(raw), 20, bridge);
      return null;
    }

    vi.mocked(setKVs).mockRejectedValueOnce(new Error('second put failed'));
    await act(async () => root.render(<PairHarness />));
    await act(async () => changeBoth('w1', null));
    await act(async () => kvBatch.flush());
    await tick();

    expect(setKVs).toHaveBeenCalledTimes(1);
    expect(onPersisted).not.toHaveBeenCalled();
    expect(wState.status).toBe('error');
    expect(aState.status).toBe('error');

    // 次の保存（workspace だけ再編集）でも、前回失敗した activePreset: null を失わない
    await act(async () => changeW('w2'));
    await act(async () => kvBatch.flush());
    await tick();

    expect(setKVs).toHaveBeenCalledTimes(2);
    expect(setKVs).toHaveBeenLastCalledWith({ workspace: 'w2', activePreset: null });
    expect(onPersisted).toHaveBeenCalledTimes(1);
    expect(wState.status).toBe('idle');
    expect(aState.status).toBe('idle');
    kvBatch.dispose();
  });

  it('clears save error for a reverted key without rewriting it while saving another key', async () => {
    const onPersisted = vi.fn();
    const onStaleWrite = vi.fn();
    const onSavedW = vi.fn();
    const onSavedA = vi.fn();
    const kvBatch = createKVBatchWriter({
      isLocked: () => false,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => 0,
      onPersisted,
      onStaleWrite,
    });
    const bridge: SyncBridge = {
      locked: false,
      isLocked: () => false,
      onStaleWrite,
      onPersisted,
      snapshot: {
        revision: 1,
        data: {
          dictionary: [],
          kv: { workspace: 'w0', settings: undefined, generation: undefined, presets: [], activePreset: 'p1' },
          meta: { rev: 1, epoch: 0 },
        },
      },
      loadError: null,
      committed: null,
      autosaveEpoch: 0,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => 0,
      kvBatch,
    };

    let changeBoth!: (w: unknown, a: unknown) => void;
    let wState!: PersistenceState;
    let aState!: PersistenceState;
    function PairHarness() {
      const [w, setW] = useState<unknown>('init');
      const [a, setA] = useState<unknown>('init');
      changeBoth = (nw, na) => { setW(nw); setA(na); };
      wState = usePersistence('workspace', w, (raw) => setW(raw), 20, bridge, onSavedW);
      aState = usePersistence('activePreset', a, (raw) => setA(raw), 20, bridge, onSavedA);
      return null;
    }

    vi.mocked(setKVs).mockRejectedValueOnce(new Error('second put failed'));
    await act(async () => root.render(<PairHarness />));
    await act(async () => changeBoth('w1', null));
    await act(async () => kvBatch.flush());
    await tick();

    expect(setKVs).toHaveBeenCalledTimes(1);
    expect(onPersisted).not.toHaveBeenCalled();
    expect(wState.status).toBe('error');
    expect(aState.status).toBe('error');

    await act(async () => changeBoth('w2', 'p1'));
    await act(async () => kvBatch.flush());
    await tick();

    expect(setKVs).toHaveBeenCalledTimes(1);
    expect(setKV).toHaveBeenCalledExactlyOnceWith('workspace', 'w2');
    expect(onPersisted).toHaveBeenCalledTimes(1);
    expect(onSavedW).toHaveBeenCalledTimes(1);
    expect(onSavedA).not.toHaveBeenCalled();
    expect(wState).toEqual(expect.objectContaining({ loaded: true, status: 'idle', error: null }));
    expect(aState).toEqual(expect.objectContaining({ loaded: true, status: 'idle', error: null }));
    expect(kvBatch.hasPending('workspace')).toBe(false);
    expect(kvBatch.hasPending('activePreset')).toBe(false);
    kvBatch.dispose();
  });

  it('recovers without writing when all failed keys are reverted and keeps errors on still-unsaved keys', async () => {
    const onPersisted = vi.fn();
    const onStaleWrite = vi.fn();
    const onSavedW = vi.fn();
    const onSavedA = vi.fn();
    const kvBatch = createKVBatchWriter({
      isLocked: () => false,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => 0,
      onPersisted,
      onStaleWrite,
    });
    const bridge: SyncBridge = {
      locked: false,
      isLocked: () => false,
      onStaleWrite,
      onPersisted,
      snapshot: {
        revision: 1,
        data: {
          dictionary: [],
          kv: { workspace: 'w0', settings: undefined, generation: undefined, presets: [], activePreset: 'p1' },
          meta: { rev: 1, epoch: 0 },
        },
      },
      loadError: null,
      committed: null,
      autosaveEpoch: 0,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => 0,
      kvBatch,
    };

    let changeBoth!: (w: unknown, a: unknown) => void;
    let changeA!: (a: unknown) => void;
    let wState!: PersistenceState;
    let aState!: PersistenceState;
    function PairHarness() {
      const [w, setW] = useState<unknown>('init');
      const [a, setA] = useState<unknown>('init');
      changeBoth = (nw, na) => { setW(nw); setA(na); };
      changeA = setA;
      wState = usePersistence('workspace', w, (raw) => setW(raw), 20, bridge, onSavedW);
      aState = usePersistence('activePreset', a, (raw) => setA(raw), 20, bridge, onSavedA);
      return null;
    }

    vi.mocked(setKVs).mockRejectedValueOnce(new Error('second put failed'));
    await act(async () => root.render(<PairHarness />));
    await act(async () => changeBoth('w1', null));
    await act(async () => kvBatch.flush());
    await tick();

    // 片方だけ保存済みの値に戻した場合は、そのキーのエラーのみ解除し、未保存キーのエラーは残す
    await act(async () => changeA('p1'));
    expect(aState).toEqual(expect.objectContaining({ loaded: true, status: 'idle', error: null }));
    expect(kvBatch.hasPending('activePreset')).toBe(false);
    expect(wState.status).toBe('error');
    expect(wState.error).toContain('second put failed');
    expect(kvBatch.hasPending('workspace')).toBe(true);
    expect(onPersisted).not.toHaveBeenCalled();

    // 残りのキーも保存済みの値に戻すと、追加書き込み・保存通知なしで復旧する
    await act(async () => changeBoth('w0', 'p1'));
    await act(async () => kvBatch.flush());
    await tick();

    expect(setKVs).toHaveBeenCalledTimes(1);
    expect(setKV).not.toHaveBeenCalled();
    expect(onPersisted).not.toHaveBeenCalled();
    expect(onSavedW).not.toHaveBeenCalled();
    expect(onSavedA).not.toHaveBeenCalled();
    expect(wState).toEqual(expect.objectContaining({ loaded: true, status: 'idle', error: null }));
    expect(aState).toEqual(expect.objectContaining({ loaded: true, status: 'idle', error: null }));
    expect(kvBatch.hasPending('workspace')).toBe(false);
    expect(kvBatch.hasPending('activePreset')).toBe(false);
    kvBatch.dispose();
  });

  it('preserves edits made during an in-flight batch and discards stale queue items on epoch reset', async () => {
    let finishFirst!: () => void;
    let epoch = 0;
    const onPersisted = vi.fn();
    const onStaleWrite = vi.fn();
    const kvBatch = createKVBatchWriter({
      isLocked: () => false,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => epoch,
      onPersisted,
      onStaleWrite,
    });
    const controller = new AbortController();
    const onCommittedW = vi.fn();
    const onCommittedA = vi.fn();
    kvBatch.register('workspace', { onCommitted: onCommittedW, onError: vi.fn() });
    kvBatch.register('activePreset', { onCommitted: onCommittedA, onError: vi.fn() });

    vi.mocked(setKVs).mockImplementationOnce(() => new Promise<void>((r) => { finishFirst = r; }));
    kvBatch.stage('workspace', 'w1', { delayMs: 20, resetSignal: controller.signal, effectEpoch: 0 });
    kvBatch.stage('activePreset', null, { delayMs: 20, resetSignal: controller.signal, effectEpoch: 0 });
    kvBatch.flush();
    await act(async () => { await Promise.resolve(); });

    // 進行中に追加編集が入っても完了通知で消えない
    kvBatch.stage('workspace', 'w2', { delayMs: 20, resetSignal: controller.signal, effectEpoch: 0 });
    await act(async () => { finishFirst(); });

    expect(onCommittedW).toHaveBeenCalledWith('w1');
    expect(onCommittedA).toHaveBeenCalledWith(null);
    expect(kvBatch.hasPending('workspace')).toBe(true);

    // 次の書き込みが走る
    await tick();
    expect(setKV).toHaveBeenCalledExactlyOnceWith('workspace', 'w2');

    // バックアップ復元・リセットで epoch が進むと、古いキューは復活しない
    kvBatch.stage('workspace', 'stale', { delayMs: 20, resetSignal: controller.signal, effectEpoch: 0 });
    epoch = 1;
    kvBatch.reset();
    await tick();
    expect(setKV).toHaveBeenCalledTimes(1);
    kvBatch.dispose();
  });

  it('does not double-save on flush + timer and treats StaleWriteError as conflict without partial commit', async () => {
    const onPersisted = vi.fn();
    const onStaleWrite = vi.fn();
    const onErrorW = vi.fn();
    const onErrorA = vi.fn();
    const kvBatch = createKVBatchWriter({
      isLocked: () => false,
      isAutosaveSuspended: () => false,
      getAutosaveEpoch: () => 0,
      onPersisted,
      onStaleWrite,
    });
    const controller = new AbortController();
    kvBatch.register('workspace', { onCommitted: vi.fn(), onError: onErrorW });
    kvBatch.register('activePreset', { onCommitted: vi.fn(), onError: onErrorA });

    kvBatch.stage('workspace', 'w1', { delayMs: 20, resetSignal: controller.signal, effectEpoch: 0 });
    kvBatch.stage('activePreset', 'p1', { delayMs: 20, resetSignal: controller.signal, effectEpoch: 0 });
    kvBatch.flush();
    kvBatch.flush();
    await tick();
    expect(setKVs).toHaveBeenCalledTimes(1);
    expect(onPersisted).toHaveBeenCalledTimes(1);

    vi.mocked(setKVs).mockRejectedValueOnce(Object.assign(new Error('stale'), { name: 'StaleWriteError', reason: 'updated' }));
    kvBatch.stage('workspace', 'w2', { delayMs: 20, resetSignal: controller.signal, effectEpoch: 0 });
    kvBatch.stage('activePreset', null, { delayMs: 20, resetSignal: controller.signal, effectEpoch: 0 });
    await tick();

    expect(onStaleWrite).toHaveBeenCalledWith('updated');
    expect(onErrorW).not.toHaveBeenCalled();
    expect(onErrorA).not.toHaveBeenCalled();
    expect(onPersisted).toHaveBeenCalledTimes(1);
    expect(kvBatch.hasPending('workspace')).toBe(true);
    expect(kvBatch.hasPending('activePreset')).toBe(true);
    kvBatch.dispose();
  });
});
