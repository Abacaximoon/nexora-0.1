import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useCan } from '@/features/auth/session';

const SEARCH_INPUT = '#conteudo input[type="search"]';

/** "/" ou Ctrl/⌘+K, fora de campos de texto e diálogos. */
export function isSearchShortcut(event: KeyboardEvent): boolean {
  const command = (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'k';
  const slash = event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey;
  if (event.defaultPrevented || (!command && !slash)) return false;
  const target = event.target instanceof HTMLElement ? event.target : null;
  return !target?.closest('input, textarea, select, [contenteditable="true"], [role="dialog"], [role="menu"], [role="listbox"]');
}

/** Busca do cabeçalho, igual nas duas interfaces: abre Explorar com o campo focado. */
export function useSearch() {
  const can = useCan();
  const navigate = useNavigate();
  const location = useLocation();
  const canSearch = can('library.view');

  const openSearch = () => {
    if (location.pathname === '/explore') document.querySelector<HTMLInputElement>(SEARCH_INPUT)?.focus();
    else navigate('/explore', { state: { focusSearch: true } });
  };

  useEffect(() => {
    if ((location.state as { focusSearch?: boolean } | null)?.focusSearch) {
      document.querySelector<HTMLInputElement>(SEARCH_INPUT)?.focus();
    }
  }, [location.key, location.state]);

  useEffect(() => {
    if (!canSearch) return;
    const onKey = (event: KeyboardEvent) => {
      if (!isSearchShortcut(event)) return;
      event.preventDefault();
      openSearch();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  return { canSearch, openSearch };
}
