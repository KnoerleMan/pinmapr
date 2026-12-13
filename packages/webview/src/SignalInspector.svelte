<script lang="ts">
  import type { BoardState, EditOperation, SignalView } from '@pinmapr/model';
  import { diagnosticsOf, isLogicalName } from './logic';

  interface Props {
    board: BoardState;
    signal: SignalView;
    onedit: (ops: EditOperation[]) => void;
    onclose: () => void;
    onshowtext: (offset: number) => void;
  }
  let { board, signal, onedit, onclose, onshowtext }: Props = $props();

  const diagnostics = $derived(diagnosticsOf(board, signal.id));
  const ignored = $derived(Object.entries(signal.ignore));
  let name = $state('');
  /** Rule being ignored and the reason typed so far. */
  let ignoring = $state<{ rule: string; reason: string } | null>(null);
  $effect(() => {
    name = signal.name;
    ignoring = null;
  });
  const value = (e: Event) => (e.target as HTMLInputElement).value;
  const taken = $derived(
    board.groups.find((g) => g.name === signal.group)?.signals.some((s) => s.name === name.trim()) ?? false,
  );
  const nameOk = $derived(isLogicalName(name.trim()) && (!taken || name.trim() === signal.name));

  function rename() {
    const to = name.trim();
    if (to !== signal.name && nameOk)
      onedit([{ op: 'renameSignal', group: signal.group, name: signal.name, to }]);
  }

  function ignore() {
    if (!ignoring?.reason.trim()) return;
    onedit([
      {
        op: 'setIgnore',
        group: signal.group,
        name: signal.name,
        rule: ignoring.rule,
        reason: ignoring.reason.trim(),
      },
    ]);
    ignoring = null;
  }
</script>

<section class="card" aria-label="Signal {signal.id}">
  <header>
    <span class="codicon codicon-symbol-field"></span>
    <h2><span class="muted">{signal.group}.</span>{signal.name}</h2>
    <span class="spacer"></span>
    <button
      title="Show in text editor"
      aria-label="Show in text editor"
      onclick={() => onshowtext(signal.offset)}
    >
      <span class="codicon codicon-go-to-file"></span>
    </button>
    <button title="Close (Esc)" aria-label="Close signal details" onclick={onclose}>
      <span class="codicon codicon-close"></span>
    </button>
  </header>
  <dl>
    <dt>Pin</dt>
    <dd class="mono">{signal.pin}</dd>
    <dt>Function</dt>
    <dd class="mono">{signal.function}{signal.af !== null ? ` · AF${signal.af}` : ''}</dd>
    <dt>Mode</dt>
    <dd>{signal.mode}</dd>
  </dl>
  <div class="field">
    <span class="label">Name</span>
    <div class="row">
      <vscode-textfield
        aria-label="Signal name"
        value={name}
        invalid={!nameOk || undefined}
        oninput={(e: Event) => (name = value(e))}
        onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && rename()}
      ></vscode-textfield>
      <vscode-button secondary disabled={!nameOk || name.trim() === signal.name} onclick={rename}>
        Rename
      </vscode-button>
    </div>
    {#if !nameOk}<span class="hint error">
        {taken ? 'Another signal of the group has this name.' : 'Letters, digits and _; start with a letter.'}
      </span>{/if}
  </div>

  {#if diagnostics.length}
    <h3>Problems</h3>
    <ul class="problems">
      {#each diagnostics as d (d.rule + d.message)}
        <li>
          <span class="codicon codicon-{d.severity === 'info' ? 'info' : d.severity} {d.severity}"></span>
          <span class="text">{d.message} <span class="muted">({d.rule})</span></span>
          {#if ignoring?.rule === d.rule}
            <div class="row ignore">
              <vscode-textfield
                aria-label="Reason for ignoring {d.rule}"
                placeholder="Why is this fine?"
                value={ignoring.reason}
                oninput={(e: Event) => (ignoring!.reason = value(e))}
                onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && ignore()}
              ></vscode-textfield>
              <vscode-button disabled={!ignoring.reason.trim()} onclick={ignore}>Ignore</vscode-button>
              <vscode-button secondary onclick={() => (ignoring = null)}>Cancel</vscode-button>
            </div>
          {:else}
            <button class="link" onclick={() => (ignoring = { rule: d.rule, reason: '' })}>
              Ignore with reason…
            </button>
          {/if}
        </li>
      {/each}
    </ul>
  {/if}

  {#if ignored.length}
    <h3>Ignored rules</h3>
    <ul class="ignored">
      {#each ignored as [rule, reason] (rule)}
        <li>
          <span class="codicon codicon-eye-closed muted"></span>
          <span class="text"><span class="mono">{rule}</span> <span class="muted">· {reason}</span></span>
          <button
            title="Check this rule again"
            aria-label="Stop ignoring {rule}"
            onclick={() =>
              onedit([{ op: 'setIgnore', group: signal.group, name: signal.name, rule, reason: null }])}
          >
            <span class="codicon codicon-close"></span>
          </button>
        </li>
      {/each}
    </ul>
  {/if}
</section>

<style>
  .card {
    border: 1px solid var(--vscode-editorGroup-border);
    border-radius: 6px;
    padding: 8px 12px 12px;
    margin-bottom: 16px;
    background: var(--vscode-sideBar-background, var(--vscode-editorWidget-background));
  }
  header {
    align-items: center;
    display: flex;
    gap: 6px;
  }
  h2 {
    font-size: 1.1em;
    margin: 4px 0;
  }
  h3 {
    font-size: 0.8em;
    letter-spacing: 0.05em;
    margin: 12px 0 4px;
    text-transform: uppercase;
    color: var(--vscode-descriptionForeground);
  }
  .spacer {
    flex: 1;
  }
  button {
    background: none;
    border: none;
    border-radius: 4px;
    color: var(--vscode-icon-foreground, var(--vscode-foreground));
    cursor: pointer;
    line-height: 0;
    padding: 3px;
  }
  button:hover {
    background: var(--vscode-toolbar-hoverBackground);
  }
  .link {
    color: var(--vscode-textLink-foreground);
    font: inherit;
    line-height: normal;
    padding: 0;
  }
  .link:hover {
    background: none;
    text-decoration: underline;
  }
  dl {
    display: grid;
    grid-template-columns: max-content 1fr;
    gap: 2px 12px;
    margin: 4px 0 8px;
  }
  dt {
    color: var(--vscode-descriptionForeground);
  }
  dd {
    margin: 0;
  }
  .mono {
    font-family: var(--vscode-editor-font-family, monospace);
  }
  .field .label {
    color: var(--vscode-descriptionForeground);
    display: block;
    margin-bottom: 2px;
  }
  .row {
    display: flex;
    gap: 4px;
  }
  .row vscode-textfield {
    flex: 1;
  }
  .hint {
    font-size: 0.9em;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: grid;
    grid-template-columns: 18px 1fr auto;
    gap: 2px 6px;
    align-items: start;
    padding: 4px 0;
  }
  .problems li > .link,
  .problems li > .ignore {
    grid-column: 2 / 4;
  }
  .muted {
    color: var(--vscode-descriptionForeground);
  }
  .error {
    color: var(--vscode-errorForeground);
  }
  .warning {
    color: var(--vscode-editorWarning-foreground);
  }
</style>
