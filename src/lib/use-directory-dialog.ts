import {useLayoutEffect, useRef, useState} from 'react';

// Keep the same editor mounted across width changes so a draft survives rotation.
export function useDirectoryDialog(embedded: boolean) {
  const dialog = useRef<HTMLDialogElement>(null);
  useLayoutEffect(() => {
    const panel = dialog.current!;
    const narrow = window.matchMedia('(max-width: 900px)');
    function show() {
      const modal = !embedded || narrow.matches;
      if (panel.open && panel.matches(':modal') === modal) return;
      if (panel.open) panel.close();
      if (modal) panel.showModal();
      else {
        panel.open = true;
        panel.scrollIntoView({block:'nearest'});
      }
    }
    show();
    narrow.addEventListener('change', show);
    return () => {
      narrow.removeEventListener('change', show);
      panel.close();
    };
  }, [embedded]);
  return dialog;
}

// Look up the row after React has rendered the saved (possibly re-sorted) list.
export function useDirectoryReturn(query: string, scope: string) {
  // A phone search would otherwise remove the row as soon as that phone is saved.
  // Keep only its key, and still apply every non-search filter to the current data.
  const [editedId,setEditedId] = useState<string>();
  useLayoutEffect(() => { setEditedId(undefined); }, [query,scope]);
  function retainContact(id: string, before?: string, after?: string) {
    const text=query.trim();
    if (!text || before===after) return;
    if (after?.includes(text)) setEditedId(undefined);
    else if (before?.includes(text)) setEditedId(id);
  }
  const list = useRef<HTMLElement>(null);
  function returnToRow(id: string) {
    requestAnimationFrame(() => {
      const aside = list.current;
      if (!aside) return;
      const row = aside.querySelector<HTMLButtonElement>(`[data-directory-id="${CSS.escape(id)}"]`);
      const target = row ?? aside.closest('.recipient-directory-workspace')?.querySelector<HTMLInputElement>('input[type="search"]');
      target?.focus({preventScroll:true});
      target?.scrollIntoView({block:'nearest',inline:'nearest'});
    });
  }
  return {list, returnToRow, editedId, retainContact};
}
