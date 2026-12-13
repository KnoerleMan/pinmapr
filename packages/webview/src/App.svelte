<script lang="ts">
  import { OUTPUT_VALUES, PULL_VALUES, SPEED_VALUES } from '@pinmapr/model/values';
  import type { BoardState, DeviceView, EditOperation, GroupView, HostMessage } from '@pinmapr/model';
  import { PROTOCOL_VERSION } from '@pinmapr/model/values';
  import { onHostMessage, post } from './host';
  import { boardDiagnostics, isLogicalName, peripheralOptions, starterPeripherals } from './logic';
  import SignalTable from './SignalTable.svelte';
  import SignalSearch from './SignalSearch.svelte';
  import SignalInspector from './SignalInspector.svelte';
  import PackageView from './PackageView.svelte';
  import type { Viewport } from './package';

  let board = $state<BoardState | null>(null);
  let device = $state<DeviceView | null>(null);
  let failure = $state<string | null>(null);
  let filter = $state('');
  let selected = $state<string | null>(null);
  /** A pin without a signal, selected in the package view. */
  let pin = $state<string | null>(null);
  const selectSignal = (id: string | null) => ((selected = id), (pin = null));
  const selectPin = (name: string | null) => ((pin = name), (selected = null));
  let view = $state<'table' | 'package'>('table');
  let packageViewport = $state<Viewport | null>(null);
  let collapsed = $state<string[]>([]);
  /** "Add signal" on a group, handed to the search panel. */
  let request = $state<{ group: string | null; peripheral: string | null } | null>(null);
  /** Pins of a whole-peripheral plan, highlighted in the package view. */
  let planned = $state<string[]>([]);
  /** New group form. */
  let adding = $state<{ name: string; peripheral: string } | null>(null);
  let showDefaults = $state(false);
  const DEFAULT_PROPERTIES = [
    { property: 'pull', label: 'Pull', values: PULL_VALUES, builtin: 'none' },
    { property: 'speed', label: 'Speed', values: SPEED_VALUES, builtin: 'low' },
    { property: 'output', label: 'Output', values: OUTPUT_VALUES, builtin: 'push-pull' },
  ] as const;
  function setDefault(property: 'pull' | 'speed' | 'output', v: string) {
    if ((board?.defaults[property] ?? '') === v) return;
    edit([{ op: 'setDefault', property, value: v || null }]);
  }

  onHostMessage((m: HostMessage) => {
    if (m.type === 'state') {
      board = m.state;
      failure = null;
      if (selected && !m.state.groups.some((g) => g.signals.some((s) => s.id === selected))) selected = null;
    } else if (m.type === 'device') device = m.device;
    else if (m.type === 'editFailed') failure = m.message;
    else if (m.type === 'focus' && m.signal) selectSignal(m.signal);
  });
  // Say ready until the first state arrives: a webview opened while the host is busy (e.g. right
  // after New Board) can lose the first message, which would leave the editor on "Loading".
  const ready = () => post({ type: 'ready', protocol: PROTOCOL_VERSION });
  ready();
  let readyTries = 0;
  const readyTimer = setInterval(() => {
    if (board || ++readyTries > 30) clearInterval(readyTimer);
    else ready();
  }, 1000);

  function edit(operations: EditOperation[]) {
    if (operations.length === 1) post({ type: 'edit', operation: operations[0]! });
    else if (operations.length > 1) post({ type: 'edits', operations });
  }

  const signals = $derived(board?.groups.flatMap((g) => g.signals) ?? []);
  const selectedSignal = $derived(signals.find((s) => s.id === selected) ?? null);
  const counts = $derived({
    signals: signals.length,
    errors: board?.diagnostics.filter((d) => d.severity === 'error').length ?? 0,
    warnings: board?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0,
  });
  const newGroupOk = $derived(
    !!adding &&
      isLogicalName(adding.name.trim()) &&
      !board?.groups.some((g) => g.name === adding!.name.trim()),
  );

  function addGroup() {
    if (!adding || !newGroupOk) return;
    edit([{ op: 'addGroup', group: adding.name.trim(), peripheral: adding.peripheral || null }]);
    adding = null;
  }

  function addSignal(g: GroupView) {
    selectSignal(null);
    request = { group: g.name, peripheral: g.peripheral };
  }

  const value = (e: Event) => (e.target as HTMLInputElement).value;
</script>

<header class="top">
  <div class="title">
    <span class="codicon codicon-circuit-board"></span>
    <h1>{board?.name ?? 'Board'}</h1>
    {#if board?.part}
      <span class="chip mono">{board.part}</span>
      {#if device}<span class="chip">{device.package}</span>{/if}
    {/if}
  </div>
  <div class="tabs" role="tablist">
    <button
      role="tab"
      aria-selected={view === 'table'}
      class:active={view === 'table'}
      onclick={() => (view = 'table')}
    >
      <span class="codicon codicon-table"></span> Signals
    </button>
    <button
      role="tab"
      aria-selected={view === 'package'}
      class:active={view === 'package'}
      disabled={!device}
      onclick={() => (view = 'package')}
    >
      <span class="codicon codicon-circuit-board"></span> Package
    </button>
  </div>
  <span class="spacer"></span>
  <span class="stat">{counts.signals} signals</span>
  {#if counts.errors || counts.warnings}
    {#if counts.errors}<span class="pill error" title="errors">
        <span class="codicon codicon-error"></span>
        {counts.errors} errors
      </span>{/if}
    {#if counts.warnings}<span class="pill warning" title="warnings">
        <span class="codicon codicon-warning"></span>
        {counts.warnings} warnings
      </span>{/if}
  {:else if board && !board.problem}
    <span class="pill ok"><span class="codicon codicon-pass"></span> no problems</span>
  {/if}
  {#if board && !board.problem}
    <span class="actions">
      <button
        class="tool"
        title="Live preview of the generated files"
        aria-label="Show code preview"
        onclick={() => post({ type: 'command', command: 'showCodePreview' })}
      >
        <span class="codicon codicon-open-preview"></span>
      </button>
      <button
        class="tool"
        title="Open the YAML text"
        aria-label="Open text editor"
        onclick={() => post({ type: 'command', command: 'openText' })}
      >
        <span class="codicon codicon-go-to-file"></span>
      </button>
      <vscode-button
        title="Write the generated files (pinmapr generate)"
        disabled={counts.errors > 0}
        onclick={() => post({ type: 'command', command: 'generate' })}
      >
        <span class="codicon codicon-run-all" slot="content-before"></span>
        Generate
      </vscode-button>
    </span>
  {/if}
</header>

{#if failure}
  <p class="banner failure"><span class="codicon codicon-error"></span> {failure}</p>
{/if}

{#if !board}
  <p class="muted">Loading…</p>
{:else if board.problem}
  <p class="banner failure">{board.problem}</p>
{:else}
  {#if !device}
    <p class="banner failure">
      The vendored device file for {board.part ?? 'this board'} is missing. Run <code>pinmapr pack add</code>
      or
      <em>pinmapr: New Board</em>; until then values cannot be checked.
    </p>
  {/if}
  {#if boardDiagnostics(board).length}
    <ul class="board-diagnostics">
      {#each boardDiagnostics(board) as d (d.rule + d.line + d.message)}
        <li class={d.severity}>
          <span class="codicon codicon-{d.severity === 'info' ? 'info' : d.severity}"></span>
          {d.message} <span class="muted">({d.rule}, line {d.line})</span>
        </li>
      {/each}
    </ul>
  {/if}
  <div class="layout">
    <section class="main">
      {#if view === 'package' && device}
        <PackageView
          {board}
          {device}
          {selected}
          {pin}
          highlight={planned}
          bind:viewport={packageViewport}
          onselect={selectSignal}
          onpinselect={selectPin}
          onedit={edit}
        />
      {:else}
        <div class="toolbar">
          <vscode-textfield
            class="filter"
            placeholder="Filter signals (group, name, pin, function, …)"
            value={filter}
            oninput={(e: Event) => (filter = value(e))}
          >
            <span slot="content-before" class="codicon codicon-filter"></span>
          </vscode-textfield>
          <button
            class="tool"
            title="Collapse all groups"
            aria-label="Collapse all groups"
            onclick={() => (collapsed = board!.groups.map((g) => g.name))}
          >
            <span class="codicon codicon-collapse-all"></span>
          </button>
          <button
            class="tool"
            title="Expand all groups"
            aria-label="Expand all groups"
            onclick={() => (collapsed = [])}
          >
            <span class="codicon codicon-expand-all"></span>
          </button>
          <vscode-button
            secondary
            title="Board-wide pull, speed and output type for signals that do not set them"
            onclick={() => (showDefaults = !showDefaults)}
          >
            <span class="codicon codicon-settings" slot="content-before"></span>
            Defaults
          </vscode-button>
          <vscode-button secondary onclick={() => (adding = adding ? null : { name: '', peripheral: '' })}>
            <span class="codicon codicon-add" slot="content-before"></span>
            Add group
          </vscode-button>
        </div>
        {#if showDefaults}
          <div class="add-group defaults" role="form" aria-label="Board defaults">
            <span class="muted lead">
              Board defaults, used by every signal that does not set its own value:
            </span>
            {#each DEFAULT_PROPERTIES as d (d.property)}
              <span class="default">
                <span aria-hidden="true">{d.label}</span>
                <vscode-single-select
                  aria-label="Default {d.label.toLowerCase()}"
                  value={board.defaults[d.property] ?? ''}
                  onchange={(e: Event) => setDefault(d.property, value(e))}
                >
                  <vscode-option value="">{d.builtin} (built-in)</vscode-option>
                  {#each d.values as v (v)}
                    <vscode-option value={v}>{v}</vscode-option>
                  {/each}
                </vscode-single-select>
              </span>
            {/each}
            <button
              class="tool"
              title="Close"
              aria-label="Close board defaults"
              onclick={() => (showDefaults = false)}
            >
              <span class="codicon codicon-close"></span>
            </button>
          </div>
        {/if}
        {#if adding}
          <div class="add-group" role="form" aria-label="New group">
            <vscode-textfield
              aria-label="New group name"
              placeholder="Group name, e.g. motor_pwm"
              value={adding.name}
              oninput={(e: Event) => (adding!.name = value(e))}
              onkeydown={(e: KeyboardEvent) =>
                e.key === 'Enter' ? addGroup() : e.key === 'Escape' && (adding = null)}
            ></vscode-textfield>
            {#if device}
              <vscode-single-select
                aria-label="New group peripheral"
                value={adding.peripheral}
                onchange={(e: Event) => (adding!.peripheral = value(e))}
              >
                <vscode-option value="">no peripheral</vscode-option>
                {#each peripheralOptions(device, null) as p (p)}
                  <vscode-option value={p}>{p}</vscode-option>
                {/each}
              </vscode-single-select>
            {/if}
            <vscode-button disabled={!newGroupOk} onclick={addGroup}>Create</vscode-button>
            <vscode-button secondary onclick={() => (adding = null)}>Cancel</vscode-button>
          </div>
        {/if}
        {#if board.groups.length === 0}
          <section class="start" aria-label="Get started">
            <h2>Start planning</h2>
            <p class="muted">
              Pick a peripheral below: its signals are proposed on free pins close together. Or search a
              single function on the right (e.g. <code>USART2_TX</code>), click a pin in the <em>Package</em> tab
              to see what it can do, or start with an empty group.
            </p>
            {#if device}
              <div class="starters">
                {#each starterPeripherals(device, board) as p (p)}
                  <vscode-button secondary onclick={() => (request = { group: null, peripheral: p })}>
                    <span class="codicon codicon-circuit-board" slot="content-before"></span>
                    {p}
                  </vscode-button>
                {/each}
              </div>
            {/if}
          </section>
        {:else}
          <SignalTable
            {board}
            {device}
            {filter}
            {selected}
            bind:collapsed
            onselect={selectSignal}
            onedit={edit}
            onaddsignal={addSignal}
            onshowtext={(offset: number) => post({ type: 'showText', offset })}
          />
        {/if}
      {/if}
    </section>
    {#if device}
      <aside>
        {#if selectedSignal}
          <SignalInspector
            {board}
            signal={selectedSignal}
            onedit={edit}
            onclose={() => selectSignal(null)}
            onshowtext={(offset: number) => post({ type: 'showText', offset })}
            onselect={(id: string) => (selected = id)}
          />
        {/if}
        <SignalSearch
          {board}
          {device}
          {selected}
          {request}
          pin={view === 'package' ? pin : null}
          onedit={edit}
          onplan={(pins: string[]) => (planned = pins)}
          onclosepin={() => (pin = null)}
        />
      </aside>
    {/if}
  </div>
{/if}

<style>
  header.top {
    display: flex;
    align-items: center;
    gap: 16px;
    position: sticky;
    top: 0;
    background: var(--vscode-editor-background);
    padding: 8px 0;
    z-index: 3;
    border-bottom: 1px solid var(--vscode-editorGroup-border);
    margin-bottom: 8px;
    height: 28px;
  }
  .title {
    align-items: center;
    display: flex;
    gap: 8px;
  }
  .title > .codicon {
    color: var(--vscode-textLink-foreground);
    font-size: 18px;
  }
  h1 {
    font-size: 1.25em;
    margin: 0;
  }
  .chip {
    background: var(--vscode-badge-background);
    color: var(--vscode-badge-foreground);
    border-radius: 10px;
    padding: 1px 8px;
    font-size: 0.85em;
  }
  .mono {
    font-family: var(--vscode-editor-font-family, monospace);
  }
  .tabs {
    display: flex;
    gap: 2px;
    background: var(--vscode-input-background);
    border-radius: 6px;
    padding: 2px;
  }
  .tabs button {
    align-items: center;
    display: inline-flex;
    gap: 4px;
    background: none;
    border: none;
    border-radius: 4px;
    color: var(--vscode-descriptionForeground);
    cursor: pointer;
    font: inherit;
    padding: 3px 10px;
  }
  .tabs button.active {
    background: var(--vscode-button-background);
    color: var(--vscode-button-foreground);
  }
  .tabs button:not(.active):not(:disabled):hover {
    color: var(--vscode-foreground);
  }
  .tabs button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  .spacer {
    flex: 1;
  }
  .stat {
    color: var(--vscode-descriptionForeground);
  }
  .actions {
    align-items: center;
    display: flex;
    gap: 2px;
  }
  .pill {
    align-items: center;
    border-radius: 10px;
    display: inline-flex;
    gap: 4px;
    padding: 1px 8px;
    font-size: 0.9em;
  }
  .pill.error {
    background: color-mix(in srgb, var(--vscode-errorForeground) 18%, transparent);
    color: var(--vscode-errorForeground);
  }
  .pill.warning {
    background: color-mix(in srgb, var(--vscode-editorWarning-foreground) 18%, transparent);
    color: var(--vscode-editorWarning-foreground);
  }
  .pill.ok {
    background: color-mix(in srgb, var(--vscode-testing-iconPassed, #73c991) 16%, transparent);
    color: var(--vscode-testing-iconPassed, #73c991);
  }
  .muted {
    color: var(--vscode-descriptionForeground);
  }
  .banner {
    border-radius: 6px;
    padding: 6px 10px;
  }
  .failure {
    background: color-mix(in srgb, var(--vscode-errorForeground) 12%, transparent);
    color: var(--vscode-errorForeground);
  }
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 340px;
    gap: 20px;
    align-items: start;
  }
  aside {
    position: sticky;
    top: 56px;
    max-height: calc(100vh - 64px);
    overflow-y: auto;
  }
  @media (max-width: 900px) {
    .layout {
      grid-template-columns: 1fr;
    }
    aside {
      position: static;
      max-height: none;
    }
  }
  .board-diagnostics {
    list-style: none;
    padding: 0;
  }
  .board-diagnostics .error .codicon {
    color: var(--vscode-errorForeground);
  }
  .board-diagnostics .warning .codicon {
    color: var(--vscode-editorWarning-foreground);
  }
  .toolbar {
    align-items: center;
    display: flex;
    gap: 6px;
  }
  .filter {
    flex: 1;
  }
  .tool {
    background: none;
    border: none;
    border-radius: 4px;
    color: var(--vscode-icon-foreground, var(--vscode-foreground));
    cursor: pointer;
    line-height: 0;
    padding: 4px;
  }
  .tool:hover {
    background: var(--vscode-toolbar-hoverBackground);
  }
  .start {
    border: 1px dashed var(--vscode-editorWidget-border, var(--vscode-editorGroup-border));
    border-radius: 6px;
    margin-top: 12px;
    padding: 12px 16px;
  }
  .start h2 {
    font-size: 1.1em;
    margin: 0 0 4px;
  }
  .starters {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
  }
  .defaults {
    flex-wrap: wrap;
  }
  .defaults .lead {
    flex-basis: 100%;
  }
  .defaults vscode-single-select {
    width: 130px;
  }
  .defaults .default {
    align-items: center;
    display: flex;
    gap: 4px;
  }
  .add-group {
    align-items: center;
    border: 1px solid var(--vscode-focusBorder);
    border-radius: 6px;
    display: flex;
    gap: 6px;
    margin-top: 8px;
    padding: 8px;
  }
  .add-group vscode-textfield {
    flex: 1;
  }
</style>
