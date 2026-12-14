<script lang="ts">
  import { untrack } from 'svelte';
  import type { BoardState, DeviceView, EditOperation } from '@pinmapr/model';
  import {
    groupNameFor,
    isLogicalName,
    peripheralFunctions,
    pinsOffering,
    proposePins,
    statusText,
  } from './logic';
  import { layoutPackage } from './package';
  import { changed } from './events';

  interface Props {
    board: BoardState;
    device: DeviceView;
    peripheral: string;
    /** Group to assign into (default: the peripheral's group or a new one named after it). */
    group?: string | null;
    /** Functions already placed on a pin by the user (selected and kept). */
    pinned?: Record<string, string>;
    onedit: (ops: EditOperation[]) => void;
    onclose: () => void;
    /** Pins the plan would use, to highlight them in the package view. */
    onplan?: (pins: string[]) => void;
  }
  let { board, device, peripheral, group = null, pinned = {}, onedit, onclose, onplan }: Props = $props();

  const functions = $derived(peripheralFunctions(device, board, peripheral));
  const layout = $derived(layoutPackage(device));
  const centres = $derived(
    new Map(layout.pins.map((p) => [p.pin.name, { x: p.x + p.w / 2, y: p.y + p.h / 2 }])),
  );

  let groupName = $state('');
  let checked = $state<Record<string, boolean>>({});
  let names = $state<Record<string, string>>({});
  /** Pins the user picked; the rest is proposed. */
  let fixed = $state<Record<string, string>>({});
  let showAll = $state(false);

  // A new peripheral (or group) starts over; board updates keep the user's choices.
  $effect(() => {
    void [peripheral, group, pinned];
    untrack(reset);
  });
  function reset() {
    const fns = functions;
    groupName = group ?? groupNameFor(board, peripheral);
    checked = Object.fromEntries(
      fns.map((f) => [f.function, (f.essential || f.function in pinned) && !f.assigned]),
    );
    names = Object.fromEntries(fns.map((f) => [f.function, f.name]));
    fixed = { ...pinned };
    showAll = !fns.some((f) => f.essential || f.function in pinned);
  }

  const selected = $derived(
    functions.filter((f) => checked[f.function] && !f.assigned).map((f) => f.function),
  );
  const proposal = $derived(
    proposePins(
      device,
      board,
      selected,
      (pin) => centres.get(pin),
      Object.fromEntries(Object.entries(fixed).filter(([fn]) => selected.includes(fn))),
    ),
  );
  $effect(() => onplan?.(selected.map((f) => proposal[f]).filter((p): p is string => !!p)));
  $effect(() => () => onplan?.([]));

  const existingGroup = $derived(board.groups.find((g) => g.name === groupName.trim()) ?? null);
  const takenNames = $derived(new Set(existingGroup?.signals.map((s) => s.name) ?? []));
  const problems = $derived.by(() => {
    const out: string[] = [];
    if (!isLogicalName(groupName.trim()))
      out.push('The group name needs letters, digits or _ (start with a letter).');
    const seen = new Set<string>();
    const pins = new Set<string>();
    for (const fn of selected) {
      const n = (names[fn] ?? '').trim();
      if (!isLogicalName(n)) out.push(`${fn}: invalid signal name.`);
      else if (takenNames.has(n) || seen.has(n)) out.push(`${fn}: the name ${n} is already used.`);
      seen.add(n);
      const pin = proposal[fn];
      if (!pin) out.push(`${fn}: no free pin.`);
      else if (pins.has(pin)) out.push(`${fn}: ${pin} is used twice.`);
      if (pin) pins.add(pin);
    }
    return out;
  });
  const visible = $derived(showAll ? functions : functions.filter((f) => f.essential || checked[f.function]));
  const value = (e: Event) => (e.target as HTMLInputElement).value;

  function assign() {
    if (!selected.length || problems.length) return;
    const g = groupName.trim();
    const ops: EditOperation[] = [];
    if (!existingGroup) ops.push({ op: 'addGroup', group: g, peripheral });
    for (const fn of selected) {
      ops.push({
        op: 'assignSignal',
        group: g,
        name: names[fn]!.trim(),
        pin: proposal[fn]!,
        function: fn,
        // I2C lines need open-drain outputs (rule i2c-push-pull).
        ...(/^(FMP)?I2C\d*_(SCL|SDA|SMBA)$/.test(fn) ? { properties: { output: 'open-drain' } } : {}),
      });
    }
    onedit(ops);
    onclose();
  }
</script>

<section class="card" aria-label="Assign {peripheral}">
  <header>
    <span class="codicon codicon-circuit-board"></span>
    <h2>{peripheral}</h2>
    <span class="muted">{device.peripherals[peripheral] ?? ''} · whole peripheral</span>
    <span class="spacer"></span>
    <button title="Close" aria-label="Close peripheral assign" onclick={onclose}>
      <span class="codicon codicon-close"></span>
    </button>
  </header>
  <p class="muted">
    Pick the signals; free pins close together are proposed (highlighted in the package view). Change any pin,
    the others adapt.
  </p>
  <div class="field">
    <span class="label">Group</span>
    <vscode-textfield aria-label="Group" value={groupName} oninput={(e: Event) => (groupName = value(e))}
    ></vscode-textfield>
    <span class="hint muted">
      {existingGroup
        ? `Adds to the existing group ${existingGroup.name}.`
        : `Creates group with peripheral ${peripheral}.`}
    </span>
  </div>

  <ul class="plan">
    {#each visible as f (f.function)}
      {@const options = pinsOffering(device, board, f.function)}
      <li class:off={!checked[f.function] || f.assigned}>
        <input
          type="checkbox"
          aria-label="Assign {f.function}"
          disabled={!!f.assigned}
          checked={!!checked[f.function] && !f.assigned}
          onchange={(e: Event) =>
            (checked = { ...checked, [f.function]: (e.target as HTMLInputElement).checked })}
        />
        <span class="fn mono" title={f.function}>
          {f.function.slice(peripheral.length + 1) || f.function}
        </span>
        {#if f.assigned}
          <span class="muted assigned">assigned: {f.assigned}</span>
        {:else if checked[f.function]}
          <vscode-textfield
            class="name"
            aria-label="Name for {f.function}"
            value={names[f.function]}
            oninput={(e: Event) => (names = { ...names, [f.function]: value(e) })}
          ></vscode-textfield>
          <vscode-single-select
            class="pin"
            aria-label="Pin for {f.function}"
            value={proposal[f.function] ?? ''}
            {@attach changed((v) => (fixed = { ...fixed, [f.function]: v }))}
          >
            {#if !proposal[f.function]}<vscode-option value="">no free pin</vscode-option>{/if}
            {#each options as o (o.pin)}
              <vscode-option value={o.pin} description={statusText(o.status)}>
                {o.pin} · {o.mux}{o.free ? '' : ' · used'}
              </vscode-option>
            {/each}
          </vscode-single-select>
        {:else}
          <span class="muted">{options.filter((o) => o.free).length} free pins</span>
        {/if}
      </li>
    {/each}
  </ul>
  {#if functions.length > visible.length}
    <button class="link" onclick={() => (showAll = true)}>
      Show all {functions.length} functions of {peripheral}
    </button>
  {/if}
  {#if problems.length && selected.length}
    <ul class="problems">
      {#each problems as p (p)}<li class="error">{p}</li>{/each}
    </ul>
  {/if}
  <div class="actions">
    <vscode-button disabled={!selected.length || problems.length > 0} onclick={assign}>
      Assign {selected.length}
      {selected.length === 1 ? 'signal' : 'signals'}
    </vscode-button>
    <vscode-button secondary onclick={onclose}>Cancel</vscode-button>
  </div>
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
    margin: 4px 0;
  }
  .field .label {
    color: var(--vscode-descriptionForeground);
    display: block;
    margin-bottom: 2px;
  }
  .field vscode-textfield {
    width: 100%;
  }
  .hint {
    font-size: 0.9em;
  }
  ul {
    list-style: none;
    margin: 8px 0 0;
    padding: 0;
  }
  .plan li {
    display: grid;
    grid-template-columns: 18px 64px 1fr 1fr;
    gap: 4px;
    align-items: center;
    padding: 2px 0;
  }
  .plan li .assigned,
  .plan li > .muted {
    grid-column: 3 / 5;
  }
  .plan li.off .fn {
    color: var(--vscode-descriptionForeground);
  }
  .name,
  .pin {
    min-width: 0;
    width: 100%;
  }
  .fn {
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .mono {
    font-family: var(--vscode-editor-font-family, monospace);
  }
  .muted {
    color: var(--vscode-descriptionForeground);
  }
  .error {
    color: var(--vscode-errorForeground);
  }
  .problems li {
    font-size: 0.9em;
  }
  .actions {
    display: flex;
    gap: 6px;
    margin-top: 10px;
  }
  input[type='checkbox'] {
    accent-color: var(--vscode-focusBorder);
    margin: 0;
  }
</style>
