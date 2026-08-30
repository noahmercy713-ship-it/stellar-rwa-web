'use client';
import { useEffect, useState } from 'react';
import type { TxPhase } from '@/types';

/** Phases worth persisting — these are meaningful to restore after a refresh. */
const PERSIST_PHASES = new Set<TxPhase>(['submitting', 'confirming', 'success']);

/** How long (ms) to keep a persisted tx before auto-expiring it. */
const TTL_MS = 60 * 60 * 1000; // 1 hour

export interface PendingTxRecord {
  phase: TxPhase;
  hash: string | null;
  contractId: string;
  timestamp: number;
}

export interface PendingTxState {
  phase: TxPhase;
  hash: string | null;
}

export interface UsePendingTxResult {
  /** The persisted state loaded from localStorage on mount (null if none or expired). */
  saved: PendingTxState | null;
  /** Persist phase + hash to localStorage. Only persists relevant phases. */
  save: (phase: TxPhase, hash: string | null) => void;
  /** Remove the persisted record from localStorage. */
  clear: () => void;
}

/**
 * Wraps localStorage to persist an in-flight transaction keyed by storage key.
 *
 * @param storageKey - unique key for this asset, e.g. `rwa.pending_tx.${contractId}`
 * @param contractId - the token contract address (stored in the record for reference)
 */
export function usePendingTx(storageKey: string, contractId: string): UsePendingTxResult {
  const [saved, setSaved] = useState<PendingTxState | null>(() => {
    if (typeof window === 'undefined') return null;
    return readFromStorage(storageKey);
  });

  // Re-read on mount in case the state changed between SSR and hydration.
  useEffect(() => {
    setSaved(readFromStorage(storageKey));
  }, [storageKey]);

  const save = (phase: TxPhase, hash: string | null) => {
    if (!PERSIST_PHASES.has(phase)) return;
    if (typeof window === 'undefined') return;
    const record: PendingTxRecord = {
      phase,
      hash,
      contractId,
      timestamp: Date.now(),
    };
    try {
      localStorage.setItem(storageKey, JSON.stringify(record));
    } catch {
      // Ignore storage errors (private browsing quota, etc.)
    }
    setSaved({ phase, hash });
  };

  const clear = () => {
    if (typeof window !== 'undefined') {
      try {
        localStorage.removeItem(storageKey);
      } catch {
        // Ignore storage errors
      }
    }
    setSaved(null);
  };

  return { saved, save, clear };
}

/** Read and validate a PendingTxRecord from localStorage. Returns null if absent or expired. */
function readFromStorage(key: string): PendingTxState | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const record = JSON.parse(raw) as PendingTxRecord;
    // Validate shape
    if (!record.phase || typeof record.timestamp !== 'number') return null;
    // Auto-expire after TTL
    if (Date.now() - record.timestamp > TTL_MS) {
      localStorage.removeItem(key);
      return null;
    }
    return { phase: record.phase, hash: record.hash ?? null };
  } catch {
    return null;
  }
}
