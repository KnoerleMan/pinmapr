<script lang="ts">
  import type { BoardState, DeviceView, EditOperation, HostMessage } from '@pinmapr/model';
  import { PROTOCOL_VERSION } from '@pinmapr/model/values';
  import { onHostMessage, post } from './host';
  import { boardDiagnostics } from './logic';
  import SignalTable from './SignalTable.svelte';
  import SignalSearch from './SignalSearch.svelte';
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

  onHostMessage((m: HostMessage) => {
    if (m.type === 'state') {
      board = m.state;
      failure = null;
      if (selected && !m.state.groups.some((g) => g.signals.some((s) => s.id === selected))) selected = null;
    } else if (m.type === 'device') device = m.device;
    else if (m.type === 'editFailed') failure = m.message;
    else if (m.type === 'focus' && m.signal) selectSignal(m.signal);
  });
  post({ type: 'ready', protocol: PROTOCOL_VERSION });

  function edit(operations: EditOperation[]) {
    if (operations.length === 1) post({ type: 'edit', operation: operations[0]! });
    else if (operations.length > 1) post({ type: 'edits', operations });
  }

  const counts = $derived({
    signals: board?.groups.reduce((n, g) => n + g.signals.length, 0) ?? 0,
    errors: board?.diagnostics.filter((d) => d.severity === 'error').length ?? 0,
    warnings: board?.diagnostics.filter((d) => d.severity === 'warning').length ?? 0,
  });
</script>

<header>
  <h1>{board?.name ?? 'Board'}</h1>
  {#if board?.part}<span class="muted">{board.part}{device ? ` · ${device.package}` : ''}</span>{/if}
  <span class="spacer"></span>
  <span class="muted">{counts.signals} signals</span>
  <vscode-badge variant="counter" title="errors">{counts.errors} errors</vscode-badge>
  <vscode-badge variant="counter" title="warnings">{counts.warnings} warnings</vscode-badge>
</header>

{#if failure}
  <p class="failure"><span class="codicon codicon-error"></span> {failure}</p>
{/if}

{#if !board}
  <p class="muted">Loading…</p>
{:else if board.problem}
  <p class="failure">{board.problem}</p>
{:else}
  {#if !device}
    <p class="failure">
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
    <section class="table">
      <div class="views" role="tablist">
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
      {#if view === 'package' && device}
        <PackageView
          {board}
          {device}
          {selected}
          {pin}
          bind:viewport={packageViewport}
          onselect={selectSignal}
          onpinselect={selectPin}
          onedit={edit}
        />
      {:else}
        <vscode-textfield
          placeholder="Filter signals (group, name, pin, function, …)"
          value={filter}
          oninput={(e: Event) => (filter = (e.target as HTMLInputElement).value)}
        >
          <span slot="content-before" class="codicon codicon-filter"></span>
        </vscode-textfield>
        <SignalTable
          {board}
          {device}
          {filter}
          {selected}
          onselect={selectSignal}
          onedit={edit}
          onshowtext={(offset: number) => post({ type: 'showText', offset })}
        />
      {/if}
    </section>
    {#if device}
      <aside>
        <SignalSearch
          {board}
          {device}
          {selected}
          pin={view === 'package' ? pin : null}
          onedit={edit}
          onclosepin={() => (pin = null)}
        />
      </aside>
    {/if}
  </div>
{/if}

<style>
  header {
    display: flex;
    align-items: center;
    gap: 8px;
    position: sticky;
    top: 0;
    background: var(--vscode-editor-background);
    padding: 8px 0;
    z-index: 2;
  }
  h1 {
    font-size: 1.3em;
    margin: 0;
  }
  .spacer {
    flex: 1;
  }
  .muted {
    color: var(--vscode-descriptionForeground);
  }
  .failure {
    color: var(--vscode-errorForeground);
  }
  .layout {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 320px;
    gap: 16px;
    align-items: start;
  }
  @media (max-width: 900px) {
    .layout {
      grid-template-columns: 1fr;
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
  .views {
    display: flex;
    gap: 4px;
    margin-bottom: 8px;
  }
  .views button {
    background: none;
    border: none;
    border-bottom: 2px solid transparent;
    color: var(--vscode-foreground);
    cursor: pointer;
    padding: 4px 8px;
    font: inherit;
  }
  .views button.active {
    border-bottom-color: var(--vscode-focusBorder);
  }
  .views button:disabled {
    opacity: 0.5;
    cursor: default;
  }
  vscode-textfield {
    width: 100%;
    margin-bottom: 8px;
  }
</style>
