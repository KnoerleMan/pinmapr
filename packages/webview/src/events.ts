import type { Attachment } from 'svelte/attachments';

/**
 * `change` of a VSCode Elements control (`vscode-single-select`, `vscode-textfield`), with its value.
 * These controls dispatch `change` without bubbling, so Svelte's `onchange` attribute (delegated to the
 * root) never sees it: the listener has to sit on the element itself.
 */
export function changed(handler: (value: string) => void): Attachment<HTMLElement> {
  return (el) => {
    const listener = () => handler((el as HTMLElement & { value: string }).value);
    el.addEventListener('change', listener);
    return () => el.removeEventListener('change', listener);
  };
}
