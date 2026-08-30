import { renderHook, act } from '@testing-library/react';
import { usePendingTx } from '../usePendingTx';
import type { PendingTxRecord } from '../usePendingTx';

// ─── localStorage mock ────────────────────────────────────────────────────────

const localStorageMock = (() => {
  let store: Record<string, string> = {};
  return {
    getItem: jest.fn((key: string) => store[key] ?? null),
    setItem: jest.fn((key: string, value: string) => { store[key] = value; }),
    removeItem: jest.fn((key: string) => { delete store[key]; }),
    clear: jest.fn(() => { store = {}; }),
    get store() { return store; },
  };
})();

Object.defineProperty(window, 'localStorage', {
  value: localStorageMock,
  writable: true,
});

// ─── helpers ──────────────────────────────────────────────────────────────────

const KEY = 'rwa.pending_tx.CTOKEN123';
const CONTRACT_ID = 'CTOKEN123';

function writeRecord(record: Partial<PendingTxRecord>) {
  const full: PendingTxRecord = {
    phase: 'confirming',
    hash: 'abc123',
    contractId: CONTRACT_ID,
    timestamp: Date.now(),
    ...record,
  };
  localStorageMock.setItem(KEY, JSON.stringify(full));
}

// ─── tests ────────────────────────────────────────────────────────────────────

describe('usePendingTx', () => {
  beforeEach(() => {
    localStorageMock.clear();
    jest.clearAllMocks();
  });

  it('returns saved=null when localStorage has no entry', () => {
    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).toBeNull();
  });

  it('restores a persisted confirming state on mount', () => {
    writeRecord({ phase: 'confirming', hash: 'hash_abc' });

    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).toEqual({ phase: 'confirming', hash: 'hash_abc' });
  });

  it('restores a persisted success state on mount', () => {
    writeRecord({ phase: 'success', hash: 'hash_success' });

    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).toEqual({ phase: 'success', hash: 'hash_success' });
  });

  it('restores a persisted submitting state on mount', () => {
    writeRecord({ phase: 'submitting', hash: 'hash_sub' });

    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).toEqual({ phase: 'submitting', hash: 'hash_sub' });
  });

  it('save() writes to localStorage and updates saved state', () => {
    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).toBeNull();

    act(() => {
      result.current.save('confirming', 'tx_hash_123');
    });

    expect(result.current.saved).toEqual({ phase: 'confirming', hash: 'tx_hash_123' });
    expect(localStorageMock.setItem).toHaveBeenCalledWith(
      KEY,
      expect.stringContaining('"phase":"confirming"'),
    );
    expect(localStorageMock.setItem).toHaveBeenCalledWith(
      KEY,
      expect.stringContaining('"hash":"tx_hash_123"'),
    );
  });

  it('save() does NOT persist non-meaningful phases (building, signing, idle, error)', () => {
    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));

    act(() => { result.current.save('building', null); });
    expect(result.current.saved).toBeNull();
    expect(localStorageMock.setItem).not.toHaveBeenCalled();

    act(() => { result.current.save('signing', null); });
    expect(result.current.saved).toBeNull();

    act(() => { result.current.save('idle', null); });
    expect(result.current.saved).toBeNull();

    act(() => { result.current.save('error', null); });
    expect(result.current.saved).toBeNull();
  });

  it('save() persists success phase with null hash', () => {
    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));

    act(() => { result.current.save('success', null); });
    expect(result.current.saved).toEqual({ phase: 'success', hash: null });
    expect(localStorageMock.setItem).toHaveBeenCalled();
  });

  it('clear() removes from localStorage and sets saved to null', () => {
    writeRecord({ phase: 'confirming', hash: 'hash_to_clear' });

    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).not.toBeNull();

    act(() => {
      result.current.clear();
    });

    expect(result.current.saved).toBeNull();
    expect(localStorageMock.removeItem).toHaveBeenCalledWith(KEY);
  });

  it('auto-expires records older than 1 hour', () => {
    const oneHourAgo = Date.now() - (60 * 60 * 1000 + 1);
    writeRecord({ phase: 'confirming', hash: 'old_hash', timestamp: oneHourAgo });

    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).toBeNull();
    // Also cleans up the stale key
    expect(localStorageMock.removeItem).toHaveBeenCalledWith(KEY);
  });

  it('does NOT expire records less than 1 hour old', () => {
    const fiftyNineMinutesAgo = Date.now() - (59 * 60 * 1000);
    writeRecord({ phase: 'success', hash: 'recent_hash', timestamp: fiftyNineMinutesAgo });

    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).toEqual({ phase: 'success', hash: 'recent_hash' });
  });

  it('handles malformed JSON in localStorage gracefully', () => {
    localStorageMock.setItem(KEY, 'not-valid-json{{{');

    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).toBeNull();
  });

  it('handles missing required fields in stored record gracefully', () => {
    localStorageMock.setItem(KEY, JSON.stringify({ hash: 'abc' /* no phase or timestamp */ }));

    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    expect(result.current.saved).toBeNull();
  });

  it('includes contractId and timestamp in the stored record', () => {
    const { result } = renderHook(() => usePendingTx(KEY, CONTRACT_ID));
    const beforeSave = Date.now();

    act(() => {
      result.current.save('confirming', 'hash_xyz');
    });

    const afterSave = Date.now();
    const stored = JSON.parse(localStorageMock.store[KEY]) as PendingTxRecord;
    expect(stored.contractId).toBe(CONTRACT_ID);
    expect(stored.timestamp).toBeGreaterThanOrEqual(beforeSave);
    expect(stored.timestamp).toBeLessThanOrEqual(afterSave);
  });

  it('different storage keys are independent', () => {
    const KEY_A = 'rwa.pending_tx.CONTRACT_A';
    const KEY_B = 'rwa.pending_tx.CONTRACT_B';

    const { result: a } = renderHook(() => usePendingTx(KEY_A, 'CONTRACT_A'));
    const { result: b } = renderHook(() => usePendingTx(KEY_B, 'CONTRACT_B'));

    act(() => { a.current.save('confirming', 'hash_a'); });

    expect(a.current.saved).toEqual({ phase: 'confirming', hash: 'hash_a' });
    expect(b.current.saved).toBeNull();
  });
});
