import { useWorkspace } from '../state/workspace';

/** The table can be changed: the session is live and nothing else is running. */
export const useEditable = () => useWorkspace((s) => s.status === 'active' && !s.busy && s.rowsState !== 'loading');

export const focusComposer = () => setTimeout(() => document.getElementById('ask-field')?.focus(), 60);
