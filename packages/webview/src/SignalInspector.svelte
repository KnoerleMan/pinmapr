<script lang="ts">
  import { untrack } from 'svelte';
  import type { BoardState, DeviceView, EditOperation, SignalView } from '@pinmapr/model';
  import { LEVEL_VALUES, OUTPUT_VALUES, PULL_VALUES, SPEED_VALUES } from '@pinmapr/model/values';
  import { changed } from './events';
  import {
    BUILTIN_DEFAULTS,
    diagnosticsOf,
    editsProperty,
    functionOptions,
    isLogicalName,
    pinChoices,
    propertyEdits,
    type EditableProperty,
  } from './logic';

  interface Props {
    board: BoardState;
    device: DeviceView | null;
    signal: SignalView;
    onedit: (ops: EditOperation[]) => void;
    onclose: () => void;
    onshowtext: (offset: number) => void;
    /** The signal got a new id (renamed or moved to another group). */
    onselect: (id: string) => void;
  }
  let { board, device, signal, onedit, onclose, onshowtext, onselect }: Props = $props();

  /** Target group of a move; `NEW` asks for a name. */
  const NEW = '\u0000new';
  const ELECTRICAL = [
    { property: 'pull', label: 'Pull', values: PULL_VALUES, hint: 'Internal pull resistor' },
    { property: 'speed', label: 'Speed', values: SPEED_VALUES, hint: 'Output slew rate' },
    { property: 'output', label: 'Output', values: OUTPUT_VALUES, hint: 'Output driver' },
    {
      property: 'init',
      label: 'Init',
      values: LEVEL_VALUES,
      hint: 'Level the output is set to at initialization (required for outputs)',
    },
  ] as const;

  const diagnostics = $derived(diagnosticsOf(board, signal.id));
  const ignored = $derived(Object.entries(signal.ignore));
  // Primitive deriveds: the fields below reset only when the value really changes, not on every state.
  const id = $derived(signal.id);
  const currentName = $derived(signal.name);
  const currentNote = $derived(signal.note ?? '');
  let name = $state('');
  let note = $state('');
  let target = $state('');
  let newGroup = $state('');
  /** Rule being ignored and the reason typed so far. */
  let ignoring = $state<{ rule: string; reason: string } | null>(null);
  $effect(() => {
    name = currentName;
  });
  $effect(() => {
    note = currentNote;
  });
  $effect(() => {
    void id;
    untrack(() => {
      ignoring = null;
      target = signal.group;
      newGroup = '';
    });
  });

  function set(property: EditableProperty, v: string) {
    const ops = propertyEdits(signal, property, v);
    if (ops.length) onedit(ops);
  }

  const taken = $derived(
    board.groups.find((g) => g.name === signal.group)?.signals.some((s) => s.name === name.trim()) ?? false,
  );
  const nameOk = $derived(isLogicalName(name.trim()) && (!taken || name.trim() === signal.name));

  function rename() {
    const to = name.trim();
    if (to === signal.name || !nameOk) return;
    onedit([{ op: 'renameSignal', group: signal.group, name: signal.name, to }]);
    onselect(`${signal.group}.${to}`);
  }

  const moveTo = $derived(target === NEW ? newGroup.trim() : target);
  const moveProblem = $derived.by(() => {
    if (target === NEW && !isLogicalName(moveTo)) return 'Letters, digits and _; start with a letter.';
    const g = board.groups.find((x) => x.name === moveTo);
    if (g && moveTo !== signal.group && g.signals.some((x) => x.name === signal.name))
      return `${moveTo} already has a signal ${signal.name}; rename it first.`;
    return null;
  });

  function move() {
    if (moveProblem || !moveTo || moveTo === signal.group) return;
    onedit([{ op: 'moveSignalToGroup', group: signal.group, name: signal.name, to: moveTo }]);
    onselect(`${moveTo}.${signal.name}`);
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

  const value = (e: Event) => (e.target as HTMLInputElement).value;
  /** Text fields apply on Enter or when they lose focus (both fire `change`); Escape restores. */
  function textKeys(e: KeyboardEvent, restore: () => void) {
    if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur();
    else if (e.key === 'Escape') {
      e.stopPropagation();
      restore();
    }
  }
  const defaultOf = (p: 'pull' | 'speed' | 'output') => board.defaults[p] ?? BUILTIN_DEFAULTS[p];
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

  {#if diagnostics.length}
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

  <div class="form">
    <label for="signal-name">Name</label>
    <div>
      <vscode-textfield
        id="signal-name"
        aria-label="Signal name"
        value={name}
        invalid={!nameOk || undefined}
        oninput={(e: Event) => (name = value(e))}
        onkeydown={(e: KeyboardEvent) => textKeys(e, () => (name = currentName))}
        {@attach changed(rename)}
      ></vscode-textfield>
      {#if !nameOk}<span class="hint error">
          {taken
            ? 'Another signal of the group has this name.'
            : 'Letters, digits and _; start with a letter.'}
        </span>{/if}
    </div>

    <label for="signal-group">Group</label>
    <div>
      <vscode-single-select
        id="signal-group"
        aria-label="Group"
        value={target}
        {@attach changed((v) => ((target = v), v !== NEW && move()))}
      >
        {#each board.groups as g (g.name)}
          <vscode-option value={g.name}>{g.name}{g.peripheral ? ` (${g.peripheral})` : ''}</vscode-option>
        {/each}
        <vscode-option value={NEW}>New group…</vscode-option>
      </vscode-single-select>
      {#if target === NEW}
        <div class="row">
          <vscode-textfield
            aria-label="New group name"
            placeholder="Group name, e.g. imu_irq"
            value={newGroup}
            oninput={(e: Event) => (newGroup = value(e))}
            onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && move()}
          ></vscode-textfield>
          <vscode-button disabled={!!moveProblem} onclick={move}>Move</vscode-button>
        </div>
      {/if}
      {#if moveProblem && (target !== NEW || newGroup)}<span class="hint error">{moveProblem}</span>{/if}
    </div>

    <label for="signal-pin">Pin</label>
    {#if device}
      <vscode-single-select
        id="signal-pin"
        combobox
        aria-label="Pin"
        value={signal.pin}
        {@attach changed((v) => set('pin', v))}
      >
        {#each pinChoices(device, board, signal) as o (o.value)}
          <vscode-option value={o.value}>{o.label}</vscode-option>
        {/each}
      </vscode-single-select>
    {:else}
      <span class="mono">{signal.pin}</span>
    {/if}

    <label for="signal-function">Function</label>
    <div>
      {#if device}
        <vscode-single-select
          id="signal-function"
          combobox
          aria-label="Function"
          value={signal.function}
          {@attach changed((v) => set('function', v))}
        >
          {#each functionOptions(device, signal) as f (f)}
            <vscode-option value={f}>{f}</vscode-option>
          {/each}
        </vscode-single-select>
      {:else}
        <span class="mono">{signal.function}</span>
      {/if}
      <span class="hint muted">{signal.mode}{signal.af !== null ? ` · AF${signal.af}` : ''}</span>
    </div>

    {#each ELECTRICAL as p (p.property)}
      {#if editsProperty(signal, p.property)}
        <label for="signal-{p.property}" title={p.hint}>{p.label}</label>
        <vscode-single-select
          id="signal-{p.property}"
          aria-label={p.label}
          title={p.hint}
          value={p.property === 'init'
            ? (signal.init ?? '')
            : signal.explicit.includes(p.property)
              ? signal[p.property]
              : ''}
          {@attach changed((v) => set(p.property, v))}
        >
          {#if p.property !== 'init'}
            <vscode-option value="" description="board default">
              default ({defaultOf(p.property)})
            </vscode-option>
          {:else if signal.init === null}
            <vscode-option value="">not set</vscode-option>
          {/if}
          {#each p.values as v (v)}
            <vscode-option value={v}>{v}</vscode-option>
          {/each}
        </vscode-single-select>
      {/if}
    {/each}

    <label for="signal-note">Note</label>
    <vscode-textfield
      id="signal-note"
      aria-label="Note"
      placeholder="Shown in reports and generated code"
      value={note}
      oninput={(e: Event) => (note = value(e))}
      onkeydown={(e: KeyboardEvent) => textKeys(e, () => (note = currentNote))}
      {@attach changed((v) => set('note', v))}
    ></vscode-textfield>
  </div>
  <p class="hint muted applied">
    <span class="codicon codicon-info"></span>
    Changes go straight into the board file: lists apply on selection, text on Enter or when you leave the field.
    Save with Ctrl+S, undo with Ctrl+Z.
  </p>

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
    border: 1px solid var(--vscode-focusBorder);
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
    overflow: hidden;
    text-overflow: ellipsis;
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
  .form {
    align-items: center;
    display: grid;
    gap: 6px 10px;
    grid-template-columns: max-content minmax(0, 1fr);
    margin-top: 8px;
  }
  .form label {
    color: var(--vscode-descriptionForeground);
  }
  .form vscode-textfield,
  .form vscode-single-select {
    width: 100%;
  }
  .mono {
    font-family: var(--vscode-editor-font-family, monospace);
  }
  .row {
    display: flex;
    gap: 4px;
    margin-top: 4px;
  }
  .row vscode-textfield {
    flex: 1;
  }
  .hint {
    display: block;
    font-size: 0.9em;
  }
  .applied {
    margin: 10px 0 0;
  }
  .applied .codicon {
    font-size: 12px;
    vertical-align: -2px;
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
