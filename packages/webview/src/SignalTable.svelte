<script lang="ts">
  import type { BoardState, DeviceView, EditOperation, SignalView } from '@pinmapr/model';
  import { LEVEL_VALUES, OUTPUT_VALUES, PULL_VALUES, SPEED_VALUES, TODO_VALUE } from '@pinmapr/model/values';
  import {
    applies,
    cellText,
    COLUMNS,
    diagnosticsOf,
    filterSignals,
    functionOptions,
    peripheralOptions,
    pinsOffering,
    sortSignals,
    statusText,
    worstSeverity,
    type Column,
  } from './logic';

  interface Props {
    board: BoardState;
    device: DeviceView | null;
    filter: string;
    selected: string | null;
    onselect: (id: string | null) => void;
    onedit: (ops: EditOperation[]) => void;
    onshowtext: (offset: number) => void;
  }
  let { board, device, filter, selected, onselect, onedit, onshowtext }: Props = $props();

  let sortColumn = $state<Column | null>(null);
  let descending = $state(false);
  let editing = $state<{ id: string; column: Column } | null>(null);

  const rows = $derived(sortSignals(filterSignals(board, filter), sortColumn, descending));
  /** Grouped view (with group header rows) only in file order. */
  const grouped = $derived(sortColumn === null);

  const LABELS: Record<Column, string> = {
    group: 'Group',
    name: 'Signal',
    pin: 'Pin',
    function: 'Function',
    af: 'AF',
    pull: 'Pull',
    speed: 'Speed',
    output: 'Output',
    init: 'Init',
    note: 'Note',
  };
  const ENUMS: Partial<Record<Column, readonly string[]>> = {
    pull: PULL_VALUES,
    speed: SPEED_VALUES,
    output: OUTPUT_VALUES,
    init: LEVEL_VALUES,
  };

  function sortBy(c: Column) {
    if (sortColumn !== c) {
      sortColumn = c;
      descending = false;
    } else if (!descending) descending = true;
    else sortColumn = null;
  }

  function editable(s: SignalView, c: Column): boolean {
    if (c === 'group' || c === 'name' || c === 'af') return false;
    if (!applies(s, c) && !s.explicit.includes(c)) return false;
    if (c === 'init') return s.function === 'GPIO_Output' || s.init !== null;
    if ((c === 'pin' || c === 'function') && !device) return false;
    return true;
  }

  const value = (e: Event) => (e.target as HTMLInputElement).value;

  function commit(s: SignalView, c: Column, v: string) {
    editing = null;
    const property = c as Exclude<Column, 'group' | 'name' | 'af'>;
    if (c === 'pin') {
      if (v !== s.pin) onedit([{ op: 'moveSignal', group: s.group, name: s.name, pin: v }]);
      return;
    }
    if (c === 'note') {
      const note = v.trim();
      if (note !== (s.note ?? '')) {
        onedit([{ op: 'setProperty', group: s.group, name: s.name, property: 'note', value: note || null }]);
      }
      return;
    }
    if (c === 'function') {
      if (v === s.function) return;
      const ops: EditOperation[] = [
        { op: 'setProperty', group: s.group, name: s.name, property: 'function', value: v },
      ];
      // Outputs need an initial level; start with the safe default the user can change.
      if (v === 'GPIO_Output' && s.init === null) {
        ops.push({ op: 'setProperty', group: s.group, name: s.name, property: 'init', value: 'low' });
      }
      onedit(ops);
      return;
    }
    // Enumerations: '' means "use the default" (remove the explicit value).
    const next = v === '' ? null : v;
    const explicit = s.explicit.includes(property);
    if ((next === null && !explicit) || (explicit && next === cellText(s, c))) return;
    onedit([{ op: 'setProperty', group: s.group, name: s.name, property, value: next }]);
  }

  function pinChoices(s: SignalView) {
    if (!device) return [];
    const offering = s.function === TODO_VALUE ? [] : pinsOffering(device, board, s.function, s.id);
    const list = offering.map((o) => ({
      value: o.pin,
      label: `${o.pin} · ${o.mux} · ${statusText(o.status)}`,
    }));
    if (!offering.some((o) => o.pin === s.pin)) list.unshift({ value: s.pin, label: `${s.pin} (current)` });
    if (s.pin !== TODO_VALUE) list.push({ value: TODO_VALUE, label: 'TODO (open decision)' });
    return list;
  }

  function changePeripheral(group: string, current: string | null, v: string) {
    const next = v === '' ? null : v;
    if (next !== current) onedit([{ op: 'changePeripheral', group, peripheral: next }]);
  }

  const groupOf = (name: string) => board.groups.find((g) => g.name === name)!;
  const isGroupStart = (i: number) => grouped && (i === 0 || rows[i - 1]!.group !== rows[i]!.group);
</script>

<table>
  <thead>
    <tr>
      <th class="icon"></th>
      {#each COLUMNS as c (c)}
        <th>
          <button class="sort" onclick={() => sortBy(c)} title="Sort by {LABELS[c]}">
            {LABELS[c]}
            {#if sortColumn === c}<span class="codicon codicon-arrow-{descending ? 'down' : 'up'}"
              ></span>{/if}
          </button>
        </th>
      {/each}
      <th class="actions"></th>
    </tr>
  </thead>
  <tbody>
    {#each rows as s, i (s.id)}
      {#if isGroupStart(i)}
        {@const g = groupOf(s.group)}
        <tr class="group-row">
          <td></td>
          <td colspan={COLUMNS.length + 1}>
            <strong>{g.name}</strong>
            {#if device}
              <span class="muted">peripheral</span>
              <vscode-single-select
                class="inline"
                value={g.peripheral ?? ''}
                aria-label="Peripheral of {g.name}"
                onchange={(e: Event) => changePeripheral(g.name, g.peripheral, value(e))}
              >
                <vscode-option value="">(none)</vscode-option>
                {#each peripheralOptions(device, g.peripheral) as p (p)}
                  <vscode-option value={p}>{p}</vscode-option>
                {/each}
              </vscode-single-select>
            {:else if g.peripheral}
              <span class="muted">peripheral {g.peripheral}</span>
            {/if}
            {#if g.note}<span class="muted"> · {g.note}</span>{/if}
          </td>
        </tr>
      {/if}
      {@const diags = diagnosticsOf(board, s.id)}
      {@const severity = worstSeverity(diags)}
      <tr class:selected={selected === s.id} onclick={() => onselect(selected === s.id ? null : s.id)}>
        <td class="icon" title={diags.map((d) => `${d.message} (${d.rule})`).join('\n')}>
          {#if severity}<span class="codicon codicon-{severity} {severity}"></span>{/if}
        </td>
        {#each COLUMNS as c (c)}
          <td
            class:inherited={['pull', 'speed', 'output'].includes(c) && !s.explicit.includes(c)}
            class:editable={editable(s, c)}
            class:todo={cellText(s, c) === TODO_VALUE}
            ondblclick={() => editable(s, c) && (editing = { id: s.id, column: c })}
            onkeydown={(e: KeyboardEvent) =>
              e.key === 'Enter' && editable(s, c) && (editing = { id: s.id, column: c })}
            tabindex={editable(s, c) ? 0 : -1}
            title={editable(s, c) && !(editing?.id === s.id && editing.column === c)
              ? 'Double-click or press Enter to edit'
              : undefined}
          >
            {#if editing?.id === s.id && editing.column === c}
              {#if c === 'note'}
                <vscode-textfield
                  value={s.note ?? ''}
                  aria-label="Note"
                  onchange={(e: Event) => commit(s, c, value(e))}
                  onkeydown={(e: KeyboardEvent) => e.key === 'Escape' && (editing = null)}
                ></vscode-textfield>
              {:else if c === 'pin'}
                <vscode-single-select
                  combobox
                  value={s.pin}
                  aria-label="Pin"
                  onchange={(e: Event) => commit(s, c, value(e))}
                >
                  {#each pinChoices(s) as o (o.value)}
                    <vscode-option value={o.value}>{o.label}</vscode-option>
                  {/each}
                </vscode-single-select>
              {:else if c === 'function' && device}
                <vscode-single-select
                  combobox
                  value={s.function}
                  aria-label="Function"
                  onchange={(e: Event) => commit(s, c, value(e))}
                >
                  {#each functionOptions(device, s) as f (f)}
                    <vscode-option value={f}>{f}</vscode-option>
                  {/each}
                </vscode-single-select>
              {:else}
                <vscode-single-select
                  value={s.explicit.includes(c) ? cellText(s, c) : ''}
                  aria-label={LABELS[c]}
                  onchange={(e: Event) => commit(s, c, value(e))}
                >
                  {#if c !== 'init'}<vscode-option value="">(default: {cellText(s, c)})</vscode-option>{/if}
                  {#each ENUMS[c] ?? [] as v (v)}
                    <vscode-option value={v}>{v}</vscode-option>
                  {/each}
                </vscode-single-select>
              {/if}
            {:else if !(grouped && c === 'group')}
              {cellText(s, c)}
            {/if}
          </td>
        {/each}
        <td class="actions">
          <button
            title="Show in text editor"
            aria-label="Show {s.id} in text editor"
            onclick={(e: MouseEvent) => (e.stopPropagation(), onshowtext(s.offset))}
          >
            <span class="codicon codicon-go-to-file"></span>
          </button>
          <button
            title="Remove signal"
            aria-label="Remove {s.id}"
            onclick={(e: MouseEvent) => (
              e.stopPropagation(),
              onedit([{ op: 'removeSignal', group: s.group, name: s.name }])
            )}
          >
            <span class="codicon codicon-trash"></span>
          </button>
        </td>
      </tr>
    {:else}
      <tr>
        <td colspan={COLUMNS.length + 2} class="muted">
          No signals{filter ? ' match the filter' : ' yet: use the search to assign one'}.
        </td>
      </tr>
    {/each}
  </tbody>
</table>

<style>
  table {
    border-collapse: collapse;
    width: 100%;
  }
  th,
  td {
    text-align: left;
    padding: 2px 6px;
    border-bottom: 1px solid var(--vscode-editorGroup-border);
    white-space: nowrap;
  }
  td:nth-last-child(2) {
    white-space: normal;
  }
  th {
    position: sticky;
    top: 40px;
    background: var(--vscode-editor-background);
  }
  button {
    background: none;
    border: none;
    color: inherit;
    cursor: pointer;
    padding: 2px;
    font: inherit;
  }
  .sort {
    font-weight: 600;
  }
  tr:hover td {
    background: var(--vscode-list-hoverBackground);
  }
  tr.selected td {
    background: var(--vscode-list-activeSelectionBackground);
    color: var(--vscode-list-activeSelectionForeground);
  }
  .group-row td {
    padding-top: 10px;
    border-bottom: none;
  }
  .editable {
    cursor: text;
  }
  .inherited {
    color: var(--vscode-descriptionForeground);
    font-style: italic;
  }
  .todo {
    color: var(--vscode-editorWarning-foreground);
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
  .actions {
    text-align: right;
  }
  .inline {
    display: inline-block;
    width: 140px;
    vertical-align: middle;
  }
</style>
