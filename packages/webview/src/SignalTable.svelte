<script lang="ts">
  import type { BoardState, DeviceView, EditOperation, GroupView, SignalView } from '@pinmapr/model';
  import { LEVEL_VALUES, OUTPUT_VALUES, PULL_VALUES, SPEED_VALUES, TODO_VALUE } from '@pinmapr/model/values';
  import {
    applies,
    cellText,
    COLUMNS,
    diagnosticsOf,
    filterSignals,
    functionOptions,
    isLogicalName,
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
    /** "Add signal" on a group: the search panel assigns into that group. */
    onaddsignal?: (group: GroupView) => void;
    /** Collapsed group names; kept by the parent. */
    collapsed?: string[];
  }
  let {
    board,
    device,
    filter,
    selected,
    onselect,
    onedit,
    onshowtext,
    onaddsignal,
    collapsed = $bindable([]),
  }: Props = $props();

  let sortColumn = $state<Column | null>(null);
  let descending = $state(false);
  let editing = $state<{ id: string; column: Column } | null>(null);
  /** Group header field being edited. */
  let editingGroup = $state<{ group: string; field: 'name' | 'note' } | null>(null);
  /** Group whose remove button was clicked once (the second click removes it). */
  let confirmRemove = $state<string | null>(null);

  const matching = $derived(filterSignals(board, filter));
  const matchingIds = $derived(new Set(matching.map((s) => s.id)));
  const sorted = $derived(sortSignals(matching, sortColumn, descending));
  /** Grouped view (group cards) in file order; sorting shows one flat list with a group column. */
  const grouped = $derived(sortColumn === null);
  const columns = $derived(grouped ? COLUMNS.filter((c) => c !== 'group') : COLUMNS);
  const visibleGroups = $derived(
    board.groups.filter((g) => !filter.trim() || g.signals.some((s) => matchingIds.has(s.id))),
  );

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
  /** Column explanations for the header tooltips. */
  const HINTS: Partial<Record<Column, string>> = {
    af: 'Alternate function number the pin mux selects (STM32 AFx)',
    pull: 'Internal pull resistor. Grey values come from the board Defaults',
    speed: 'Output slew rate. Grey values come from the board Defaults',
    output: 'Output driver: push-pull or open-drain. Grey values come from the board Defaults',
    init: 'Level a GPIO output is set to at initialization (required for outputs)',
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
    if (c === 'group' || c === 'af') return false;
    if (c === 'name') return true;
    if (!applies(s, c) && !s.explicit.includes(c)) return false;
    if (c === 'init') return s.function === 'GPIO_Output' || s.init !== null;
    if ((c === 'pin' || c === 'function') && !device) return false;
    return true;
  }

  const value = (e: Event) => (e.target as HTMLInputElement).value;

  function commit(s: SignalView, c: Column, v: string) {
    editing = null;
    if (c === 'name') {
      const to = v.trim();
      if (to !== s.name && isLogicalName(to))
        onedit([{ op: 'renameSignal', group: s.group, name: s.name, to }]);
      return;
    }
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

  function commitGroup(g: GroupView, field: 'name' | 'note', v: string) {
    editingGroup = null;
    const text = v.trim();
    if (field === 'name') {
      if (text !== g.name && isLogicalName(text)) onedit([{ op: 'renameGroup', group: g.name, to: text }]);
    } else if (text !== (g.note ?? '')) {
      onedit([{ op: 'setGroupNote', group: g.name, note: text || null }]);
    }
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

  function toggle(name: string) {
    collapsed = collapsed.includes(name) ? collapsed.filter((n) => n !== name) : [...collapsed, name];
  }

  function removeGroup(g: GroupView) {
    if (confirmRemove !== g.name && g.signals.length) {
      confirmRemove = g.name;
      return;
    }
    confirmRemove = null;
    onedit([{ op: 'removeGroup', group: g.name }]);
  }

  /** Rows in display order, for keyboard navigation. */
  const order = $derived(
    grouped
      ? visibleGroups
          .filter((g) => !collapsed.includes(g.name))
          .flatMap((g) => g.signals.filter((s) => matchingIds.has(s.id)))
      : sorted,
  );

  function key(e: KeyboardEvent) {
    const target = e.target as HTMLElement;
    if (target.closest('vscode-textfield, vscode-single-select, input')) return;
    if (e.key === 'Escape') {
      onselect(null);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const i = order.findIndex((s) => s.id === selected);
    const next = e.key === 'ArrowDown' ? Math.min(i + 1, order.length - 1) : Math.max(i - 1, 0);
    const row = order[i < 0 ? 0 : next];
    if (row) {
      onselect(row.id);
      requestAnimationFrame(() =>
        document
          .querySelector(`tr[data-signal="${CSS.escape(row.id)}"]`)
          ?.scrollIntoView?.({ block: 'nearest' }),
      );
    }
  }

  const severityOfGroup = (g: GroupView) =>
    worstSeverity(
      board.diagnostics.filter((d) => d.group === g.name || g.signals.some((s) => s.id === d.signal)),
    );
</script>

{#snippet cell(s: SignalView, c: Column)}
  {#if editing?.id === s.id && editing.column === c}
    {#if c === 'note' || c === 'name'}
      <vscode-textfield
        value={c === 'note' ? (s.note ?? '') : s.name}
        aria-label={LABELS[c]}
        onchange={(e: Event) => editing && commit(s, c, value(e))}
        onkeydown={(e: KeyboardEvent) =>
          e.key === 'Enter' ? commit(s, c, value(e)) : e.key === 'Escape' && (editing = null)}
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
  {:else if c === 'pin'}
    <span class="mono pin" class:todo={s.pin === TODO_VALUE}>{s.pin}</span>
  {:else if c === 'function'}
    <span class="mono" class:todo={s.function === TODO_VALUE}>{s.function}</span>
  {:else if c === 'af'}
    {#if s.af !== null}<span class="af">AF{s.af}</span>{/if}
  {:else if c === 'name'}
    <span class="name">{s.name}</span>
  {:else if c === 'init' && s.init}
    <span class="level {s.init}">{s.init}</span>
  {:else}
    {cellText(s, c)}
  {/if}
{/snippet}

{#snippet row(s: SignalView)}
  {@const diags = diagnosticsOf(board, s.id)}
  {@const severity = worstSeverity(diags)}
  <tr
    data-signal={s.id}
    class="signal {severity ?? ''}"
    class:selected={selected === s.id}
    onclick={() => onselect(selected === s.id ? null : s.id)}
  >
    <td class="icon" title={diags.map((d) => `${d.message} (${d.rule})`).join('\n')}>
      {#if severity}<span class="codicon codicon-{severity} {severity}"></span>{/if}
      {#if Object.keys(s.ignore).length}
        <span
          class="codicon codicon-eye-closed muted"
          title="Ignored: {Object.entries(s.ignore)
            .map(([r, why]) => `${r} (${why})`)
            .join(', ')}"
        ></span>
      {/if}
    </td>
    {#each columns as c (c)}
      <td
        class="col-{c}"
        class:inherited={['pull', 'speed', 'output'].includes(c) && !s.explicit.includes(c)}
        class:editable={editable(s, c)}
        ondblclick={() => editable(s, c) && (editing = { id: s.id, column: c })}
        onkeydown={(e: KeyboardEvent) =>
          e.key === 'Enter' && editable(s, c) && !editing && (editing = { id: s.id, column: c })}
        tabindex={editable(s, c) ? 0 : -1}
        title={editable(s, c) && !(editing?.id === s.id && editing.column === c)
          ? ['pull', 'speed', 'output'].includes(c) && !s.explicit.includes(c)
            ? 'From the board Defaults. Double-click or press Enter to set it for this signal'
            : 'Double-click or press Enter to edit'
          : undefined}
      >
        {@render cell(s, c)}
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
{/snippet}

<!-- Arrow keys move the selection, Escape clears it. -->
<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<table onkeydown={key} aria-label="Signals">
  <thead>
    <tr>
      <th class="icon"></th>
      {#each columns as c (c)}
        <th class="col-{c}">
          <button
            class="sort"
            onclick={() => sortBy(c)}
            title={`${HINTS[c] ? HINTS[c] + '. ' : ''}Click to sort by ${LABELS[c]}`}
          >
            {LABELS[c]}
            {#if sortColumn === c}<span class="codicon codicon-arrow-{descending ? 'down' : 'up'}"
              ></span>{/if}
          </button>
        </th>
      {/each}
      <th class="actions"></th>
    </tr>
  </thead>
  {#if grouped}
    {#each visibleGroups as g (g.name)}
      {@const open = !collapsed.includes(g.name)}
      {@const gSeverity = severityOfGroup(g)}
      <tbody class="group" class:closed={!open}>
        <tr class="spacer-row" aria-hidden="true"><td colspan={columns.length + 2}></td></tr>
        <tr class="group-row">
          <td colspan={columns.length + 2}>
            <div class="group-head">
              <button
                class="chevron"
                aria-expanded={open}
                aria-label="{open ? 'Collapse' : 'Expand'} {g.name}"
                onclick={() => toggle(g.name)}
              >
                <span class="codicon codicon-chevron-{open ? 'down' : 'right'}"></span>
              </button>
              {#if editingGroup?.group === g.name && editingGroup.field === 'name'}
                <vscode-textfield
                  class="group-name-field"
                  value={g.name}
                  aria-label="Group name"
                  onchange={(e: Event) => editingGroup && commitGroup(g, 'name', value(e))}
                  onkeydown={(e: KeyboardEvent) =>
                    e.key === 'Enter'
                      ? commitGroup(g, 'name', value(e))
                      : e.key === 'Escape' && (editingGroup = null)}
                ></vscode-textfield>
              {:else}
                <button
                  class="group-name"
                  title="Double-click to rename"
                  ondblclick={() => (editingGroup = { group: g.name, field: 'name' })}
                >
                  {g.name}
                </button>
              {/if}
              {#if gSeverity}<span class="codicon codicon-{gSeverity} {gSeverity}"></span>{/if}
              {#if device}
                <vscode-single-select
                  class="inline"
                  value={g.peripheral ?? ''}
                  aria-label="Peripheral of {g.name}"
                  title="Peripheral instance: changing it re-routes the signals' functions"
                  onchange={(e: Event) => changePeripheral(g.name, g.peripheral, value(e))}
                >
                  <vscode-option value="">no peripheral</vscode-option>
                  {#each peripheralOptions(device, g.peripheral) as p (p)}
                    <vscode-option value={p}>{p}</vscode-option>
                  {/each}
                </vscode-single-select>
              {:else if g.peripheral}
                <span class="chip">{g.peripheral}</span>
              {/if}
              <span class="count">{g.signals.length} {g.signals.length === 1 ? 'signal' : 'signals'}</span>
              {#if editingGroup?.group === g.name && editingGroup.field === 'note'}
                <vscode-textfield
                  class="note-field"
                  value={g.note ?? ''}
                  placeholder="Group note"
                  aria-label="Group note"
                  onchange={(e: Event) => editingGroup && commitGroup(g, 'note', value(e))}
                  onkeydown={(e: KeyboardEvent) =>
                    e.key === 'Enter'
                      ? commitGroup(g, 'note', value(e))
                      : e.key === 'Escape' && (editingGroup = null)}
                ></vscode-textfield>
              {:else if g.note}
                <button
                  class="group-note"
                  title="Double-click to edit the note"
                  ondblclick={() => (editingGroup = { group: g.name, field: 'note' })}
                >
                  {g.note}
                </button>
              {/if}
              <span class="spacer"></span>
              <span class="group-actions">
                {#if onaddsignal && device}
                  <button
                    title="Add a signal to {g.name}"
                    aria-label="Add signal to {g.name}"
                    onclick={() => onaddsignal(g)}
                  >
                    <span class="codicon codicon-add"></span>
                  </button>
                {/if}
                {#if !g.note}
                  <button
                    title="Add a note"
                    aria-label="Add note to {g.name}"
                    onclick={() => (editingGroup = { group: g.name, field: 'note' })}
                  >
                    <span class="codicon codicon-comment"></span>
                  </button>
                {/if}
                <button
                  title="Rename group"
                  aria-label="Rename {g.name}"
                  onclick={() => (editingGroup = { group: g.name, field: 'name' })}
                >
                  <span class="codicon codicon-edit"></span>
                </button>
                {#if confirmRemove === g.name}
                  <button class="danger" onclick={() => removeGroup(g)} onblur={() => (confirmRemove = null)}>
                    Remove {g.signals.length} signals?
                  </button>
                {:else}
                  <button
                    title="Remove group"
                    aria-label="Remove group {g.name}"
                    onclick={() => removeGroup(g)}
                  >
                    <span class="codicon codicon-trash"></span>
                  </button>
                {/if}
              </span>
            </div>
          </td>
        </tr>
        {#if open}
          {#each g.signals.filter((s) => matchingIds.has(s.id)) as s (s.id)}
            {@render row(s)}
          {:else}
            <tr class="empty">
              <td colspan={columns.length + 2} class="muted">
                No signals yet: use <span class="codicon codicon-add"></span> or the search on the right.
              </td>
            </tr>
          {/each}
        {/if}
      </tbody>
    {:else}
      <tbody>
        <tr class="empty">
          <td colspan={columns.length + 2} class="muted">
            {filter ? 'No signals match the filter.' : 'No signals yet: use the search to assign one.'}
          </td>
        </tr>
      </tbody>
    {/each}
  {:else}
    <tbody class="flat">
      {#each sorted as s (s.id)}
        {@render row(s)}
      {:else}
        <tr class="empty">
          <td colspan={columns.length + 2} class="muted">No signals match the filter.</td>
        </tr>
      {/each}
    </tbody>
  {/if}
</table>

<style>
  table {
    border-collapse: separate;
    border-spacing: 0;
    width: 100%;
  }
  th,
  td {
    text-align: left;
    padding: 4px 8px;
    white-space: nowrap;
  }
  th {
    position: sticky;
    top: 44px;
    z-index: 1;
    background: var(--vscode-editor-background);
    border-bottom: 1px solid var(--vscode-editorGroup-border);
    color: var(--vscode-descriptionForeground);
    font-size: 0.8em;
    text-transform: uppercase;
    letter-spacing: 0.05em;
  }
  .sort {
    font-weight: 600;
    color: inherit;
  }
  .sort:hover {
    color: var(--vscode-foreground);
  }
  button {
    background: none;
    border: none;
    color: inherit;
    cursor: pointer;
    padding: 2px;
    font: inherit;
  }

  /* Group cards: a header row and the signal rows inside one rounded border. */
  .spacer-row td {
    height: 8px;
    padding: 0;
  }
  .group-row td {
    background: var(--vscode-sideBar-background, var(--vscode-editorWidget-background));
    border: 1px solid var(--vscode-editorGroup-border);
    border-radius: 6px 6px 0 0;
    padding: 4px 8px;
  }
  tbody.group.closed .group-row td {
    border-radius: 6px;
  }
  .group-head {
    align-items: center;
    display: flex;
    gap: 8px;
    min-height: 26px;
  }
  .group-name {
    font-weight: 600;
    font-size: 1.05em;
    padding: 0;
  }
  .group-note {
    color: var(--vscode-descriptionForeground);
    padding: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 40ch;
  }
  .note-field {
    width: 30ch;
  }
  .group-name-field {
    width: 20ch;
  }
  .count {
    color: var(--vscode-descriptionForeground);
    font-size: 0.9em;
  }
  .chevron {
    line-height: 0;
    color: var(--vscode-descriptionForeground);
  }
  .group-actions {
    display: flex;
    gap: 2px;
    opacity: 0;
    transition: opacity 0.1s;
  }
  .group-row:hover .group-actions,
  .group-row:focus-within .group-actions {
    opacity: 1;
  }
  .group-actions button {
    border-radius: 4px;
    line-height: 0;
    padding: 3px;
  }
  .group-actions button:hover {
    background: var(--vscode-toolbar-hoverBackground);
  }
  .group-actions .danger {
    background: var(--vscode-inputValidation-errorBackground, #5a1d1d);
    color: var(--vscode-errorForeground);
    line-height: normal;
    padding: 1px 8px;
  }
  .spacer {
    flex: 1;
  }
  .chip {
    background: var(--vscode-badge-background);
    color: var(--vscode-badge-foreground);
    border-radius: 10px;
    padding: 0 8px;
    font-size: 0.9em;
  }
  tbody.group tr.signal td,
  tbody.group tr.empty td {
    border-bottom: 1px solid var(--vscode-editorGroup-border);
  }
  tbody.group tr.signal td:first-child,
  tbody.group tr.empty td:first-child {
    border-left: 1px solid var(--vscode-editorGroup-border);
  }
  tbody.group tr.signal td:last-child,
  tbody.group tr.empty td:last-child {
    border-right: 1px solid var(--vscode-editorGroup-border);
  }
  tbody.group tr:last-child td:first-child {
    border-bottom-left-radius: 6px;
  }
  tbody.group tr:last-child td:last-child {
    border-bottom-right-radius: 6px;
  }
  tbody.flat tr td {
    border-bottom: 1px solid var(--vscode-editorGroup-border);
  }

  /* Rows */
  tr.signal:hover td {
    background: var(--vscode-list-hoverBackground);
  }
  tr.signal.selected td {
    background: var(--vscode-list-activeSelectionBackground);
    color: var(--vscode-list-activeSelectionForeground);
  }
  tr.signal.error td:first-child {
    box-shadow: inset 3px 0 0 var(--vscode-errorForeground);
  }
  tr.signal.warning td:first-child {
    box-shadow: inset 3px 0 0 var(--vscode-editorWarning-foreground);
  }
  td.icon,
  th.icon {
    width: 34px;
    padding-right: 0;
  }
  .name {
    font-weight: 500;
  }
  .mono {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.95em;
  }
  .pin {
    font-weight: 600;
  }
  .af {
    border: 1px solid var(--vscode-editorWidget-border, var(--vscode-editorGroup-border));
    border-radius: 4px;
    color: var(--vscode-descriptionForeground);
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.85em;
    padding: 0 4px;
  }
  .level {
    border-radius: 4px;
    font-size: 0.9em;
    padding: 0 6px;
  }
  .level.high {
    background: color-mix(in srgb, var(--vscode-charts-orange, #d18616) 25%, transparent);
  }
  .level.low {
    background: color-mix(in srgb, var(--vscode-charts-blue, #3794ff) 22%, transparent);
  }
  td.col-note {
    white-space: normal;
    color: var(--vscode-descriptionForeground);
    min-width: 12ch;
  }
  .editable {
    cursor: text;
  }
  .editable:focus-visible {
    outline: 1px solid var(--vscode-focusBorder);
    outline-offset: -1px;
  }
  /* Values from defaults: quieter than explicit ones (color only, so the selection background stays). */
  .inherited {
    color: color-mix(in srgb, var(--vscode-descriptionForeground) 80%, transparent);
  }
  tr.signal.selected td.inherited {
    color: color-mix(in srgb, var(--vscode-list-activeSelectionForeground) 65%, transparent);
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
  td.actions,
  th.actions {
    text-align: right;
    width: 1%;
  }
  td.actions button {
    border-radius: 4px;
    line-height: 0;
    opacity: 0;
    padding: 3px;
  }
  tr.signal:hover td.actions button,
  tr.signal.selected td.actions button,
  td.actions button:focus-visible {
    opacity: 1;
  }
  td.actions button:hover {
    background: var(--vscode-toolbar-hoverBackground);
  }
  .inline {
    display: inline-block;
    width: 150px;
  }
  tr.empty td {
    padding: 8px;
  }
</style>
