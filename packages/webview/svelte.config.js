// VSCode Elements (<vscode-button>, <vscode-single-select>, ...) are focusable and handle the keyboard
// themselves; Svelte's a11y checks cannot see that for custom elements.
const CUSTOM_ELEMENT_A11Y = new Set([
  'a11y_click_events_have_key_events',
  'a11y_no_static_element_interactions',
]);

export default {
  compilerOptions: {
    warningFilter: (w) => !(CUSTOM_ELEMENT_A11Y.has(w.code) && /<vscode-/.test(w.frame ?? w.message)),
  },
};
