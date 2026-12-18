// Keeps a List's selected item while the user edits the search text.

import { useEffect, useRef, useState } from "react";

const RESTORE_DELAY_MS = 30;

/**
 * Raycast moves the selection back to the first item whenever the search text changes.
 * Remember the item the user picked and select it again after each edit.
 * Pass the returned values to List's `selectedItemId`, `onSelectionChange`, and `onSearchTextChange`.
 */
export function useKeptSelection(setSearchText: (text: string) => void) {
  const [selectedItemId, setSelectedItemId] = useState<string>();
  const chosenId = useRef<string | undefined>(undefined);
  const ignoreResetUntil = useRef(0);
  const restoreTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(restoreTimer.current), []);

  function onSearchTextChange(text: string) {
    setSearchText(text);
    if (!chosenId.current) return;
    // selectedItemId only takes effect when its value changes, so clear it first.
    setSelectedItemId(undefined);
    ignoreResetUntil.current = Date.now() + RESTORE_DELAY_MS + 150;
    clearTimeout(restoreTimer.current);
    restoreTimer.current = setTimeout(() => setSelectedItemId(chosenId.current), RESTORE_DELAY_MS);
  }

  function onSelectionChange(id: string | null) {
    if (!id) return;
    // Ignore the automatic jump to the first item that follows a search text change.
    if (id !== chosenId.current && Date.now() < ignoreResetUntil.current) return;
    chosenId.current = id;
    setSelectedItemId(id);
  }

  return { selectedItemId, onSelectionChange, onSearchTextChange };
}
