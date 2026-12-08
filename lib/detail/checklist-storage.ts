import {
  DocumentChecklistStateMap,
  DocumentReadinessStatus,
} from '@/lib/detail/detail-types';

const CHECKLIST_STORAGE_KEY = 'maukaloop_doc_checklist_v1';

// In-memory store used alongside localStorage (and for deterministic unit testing in non-DOM runtimes)
let memoryChecklistStore: DocumentChecklistStateMap = {};

/**
 * Loads the complete opportunity document readiness checklist map.
 */
export function loadDocumentChecklistState(): DocumentChecklistStateMap {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(CHECKLIST_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DocumentChecklistStateMap;
        memoryChecklistStore = parsed;
        return parsed;
      }
    } catch {
      // Fallback to in-memory store if localStorage is restricted
    }
  }
  return { ...memoryChecklistStore };
}

/**
 * Persists the document readiness checklist map to localStorage and memory.
 */
export function saveDocumentChecklistState(
  stateMap: DocumentChecklistStateMap
): void {
  memoryChecklistStore = { ...stateMap };
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(stateMap));
    } catch {
      // Ignore storage quota errors
    }
  }
}

/**
 * Retrieves the saved checklist state for a single opportunity ID.
 */
export function getOpportunityChecklistState(
  opportunityId: string
): Record<
  string,
  { status: DocumentReadinessStatus; personalNote: string; updatedAt: string }
> {
  const all = loadDocumentChecklistState();
  return all[opportunityId] ? { ...all[opportunityId] } : {};
}

/**
 * Updates a single document readiness item (status and/or personalNote) for an opportunity
 * and returns the updated opportunity checklist map.
 */
export function updateDocumentChecklistItem(
  opportunityId: string,
  docId: string,
  updates: {
    status?: DocumentReadinessStatus;
    personalNote?: string;
  }
): Record<
  string,
  { status: DocumentReadinessStatus; personalNote: string; updatedAt: string }
> {
  const all = loadDocumentChecklistState();
  const currentOppMap = { ...(all[opportunityId] || {}) };
  const existingItem = currentOppMap[docId] || {
    status: 'not_started' as DocumentReadinessStatus,
    personalNote: '',
    updatedAt: new Date().toISOString(),
  };

  currentOppMap[docId] = {
    status: updates.status !== undefined ? updates.status : existingItem.status,
    personalNote:
      updates.personalNote !== undefined
        ? updates.personalNote
        : existingItem.personalNote,
    updatedAt: new Date().toISOString(),
  };

  const nextAll: DocumentChecklistStateMap = {
    ...all,
    [opportunityId]: currentOppMap,
  };
  saveDocumentChecklistState(nextAll);
  return currentOppMap;
}

/**
 * Resets all document checklist items for a specific opportunity.
 */
export function resetOpportunityChecklist(opportunityId: string): void {
  const all = loadDocumentChecklistState();
  const nextAll = { ...all };
  delete nextAll[opportunityId];
  saveDocumentChecklistState(nextAll);
}
