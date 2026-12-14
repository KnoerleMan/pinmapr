<script lang="ts">
  import { untrack } from 'svelte';
  import type { BoardState, DeviceView, EditOperation } from '@pinmapr/model';
  import { LEVEL_VALUES } from '@pinmapr/model/values';
  import PeripheralAssign from './PeripheralAssign.svelte';
  import { changed } from './events';
  import {
    missingFunctions,
    muxText,
    pinsOffering,
    pinStatus,
    searchFunctions,
    searchPeripherals,
    statusText,
    suggestNames,
    type PinOption,
  } from './logic';

  interface Props {
    board: BoardState;
    device: DeviceView;
    selected: string | null;
    /** Pin without a signal selected in the package view: "what can this pin do?". */
    pin?: string | null;
    onedit: (ops: EditOperation[]) => void;
    onclosepin?: () => void;
    /** "Add signal" on a group (a new object each time). */
    request?: { group: string | null; peripheral: string | null } | null;
    /** Pins a whole-peripheral plan would use. */
    onplan?: (pins: string[]) => void;
  }
  let { board, device, selected, pin = null, onedit, onclosepin, request = null, onplan }: Props = $props();

  /** Whole-peripheral assign in progress. */
  let peripheralMode = $state<{
    peripheral: string;
    group: string | null;
    pinned?: Record<string, string>;
  } | null>(null);
  /** After assigning one function of a peripheral: the rest it still needs. */
  let followUp = $state<{ peripheral: string; group: string; functions: string[] } | null>(null);
  /** Group new signals go to (from "Add signal" on a group). */
  let targetGroup = $state<string | null>(null);
  let searchField = $state<HTMLElement | null>(null);

  $effect(() => {
    const r = request;
    if (!r) return;
    untrack(() => {
      targetGroup = r.group;
      chosen = null;
      assigning = null;
      followUp = null;
      if (r.peripheral) {
        peripheralMode = { peripheral: r.peripheral, group: r.group };
        query = '';
      } else {
        peripheralMode = null;
        query = '';
        requestAnimationFrame(() => searchField?.focus());
      }
    });
  });

  const pinView = $derived(pin ? (device.pins.find((p) => p.name === pin) ?? null) : null);
  const pinState = $derived(pin ? pinStatus(board, pin) : null);
  let reason = $state('');
  // A newly selected pin starts with a clean search.
  $effect(() => {
    if (!pin) return;
    untrack(() => {
      reason = '';
      query = '';
      chosen = null;
      assigning = null;
      followUp = null;
    });
  });

  /** Assign a function to the selected pin: the form opens next to that pin in the list below. */
  function assignHere(fn: string) {
    choose(fn);
    startAssign(pin!);
  }

  const reserve = (r: string | null) => onedit([{ op: 'setReserved', pin: pin!, reason: r }]);

  let query = $state('');
  let chosen = $state<string | null>(null);
  let assigning = $state<{ pin: string; group: string; name: string; init: string } | null>(null);

  const selectedSignal = $derived(
    board.groups.flatMap((g) => g.signals).find((s) => s.id === selected) ?? null,
  );
  // Selecting a signal in the table asks "where else can it go?".
  $effect(() => {
    if (selectedSignal && selectedSignal.function !== 'TODO') {
      query = selectedSignal.function;
      chosen = selectedSignal.function;
      assigning = null;
    }
  });

  const matches = $derived(searchFunctions(device, query));
  const peripheralMatches = $derived(chosen ? [] : searchPeripherals(device, query, 6));
  const pins = $derived<PinOption[]>(chosen ? pinsOffering(device, board, chosen, selectedSignal?.id) : []);

  function choose(fn: string) {
    chosen = fn;
    query = fn;
    assigning = null;
  }

  function startAssign(pin: string) {
    const names = suggestNames(device, board, chosen!, targetGroup ?? undefined);
    assigning = { pin, ...names, init: 'low' };
    followUp = null;
    requestAnimationFrame(() =>
      document.querySelector('.pins li.form')?.scrollIntoView?.({ block: 'nearest' }),
    );
  }

  function move(pin: string) {
    const s = selectedSignal!;
    const ops: EditOperation[] = [{ op: 'moveSignal', group: s.group, name: s.name, pin }];
    if (chosen && chosen !== s.function) {
      ops.push({ op: 'setProperty', group: s.group, name: s.name, property: 'function', value: chosen });
    }
    onedit(ops);
  }

  function assign() {
    if (!assigning || !chosen) return;
    const { pin, group, name, init } = assigning;
    onedit([
      {
        op: 'assignSignal',
        group,
        name,
        pin,
        function: chosen,
        ...(chosen === 'GPIO_Output' ? { properties: { init } } : {}),
      },
    ]);
    const missing = missingFunctions(device, board, chosen);
    followUp = missing ? { ...missing, group } : null;
    assigning = null;
  }

  /** Assign the rest of the peripheral of the chosen function, keeping the pin picked for it. */
  function wholePeripheral(peripheral: string, group: string | null, pinned: Record<string, string> = {}) {
    peripheralMode = { peripheral, group, pinned };
    assigning = null;
    followUp = null;
  }
  const missing = $derived(assigning && chosen ? missingFunctions(device, board, chosen) : null);
  const short = (fn: string, peripheral: string) =>
    fn.startsWith(`${peripheral}_`) ? fn.slice(peripheral.length + 1) : fn;

  const NAME = /^[a-z][a-z0-9_]*$/;
  const value = (e: Event) => (e.target as HTMLInputElement).value;
</script>

{#if pinView && !selectedSignal}
  <section class="pin-card" aria-label="Pin {pinView.name}">
    <h2>
      {pinView.name}
      <span class="muted">pin {pinView.position} · {pinState ? statusText(pinState) : ''}</span>
      <span class="spacer"></span>
      <button class="close" title="Close" aria-label="Close pin details" onclick={() => onclosepin?.()}>
        <span class="codicon codicon-close"></span>
      </button>
    </h2>
    {#if pinView.type === 'io' && pinView.functions.length}
      <p class="muted">What can this pin do? Pick a function to assign it here.</p>
      <ul class="chips">
        {#each pinView.functions as fn (fn)}
          <li>
            <button class:active={chosen === fn} onclick={() => assignHere(fn)}>
              {fn}{#if muxText(pinView, fn) && muxText(pinView, fn) !== 'GPIO'}<span class="muted">
                  {muxText(pinView, fn)}
                </span>{/if}
            </button>
          </li>
        {/each}
      </ul>
      {#if pinState?.kind === 'reserved'}
        <vscode-button secondary onclick={() => reserve(null)}>Unreserve</vscode-button>
      {:else}
        <div class="reserve">
          <vscode-textfield
            placeholder="Reason, e.g. test point"
            aria-label="Reserve reason"
            value={reason}
            oninput={(e: Event) => (reason = value(e))}
          ></vscode-textfield>
          <vscode-button secondary disabled={!reason.trim()} onclick={() => reserve(reason.trim())}>
            Reserve
          </vscode-button>
        </div>
      {/if}
    {:else}
      <p class="muted">A {pinView.type} pin: nothing to assign.</p>
    {/if}
  </section>
{/if}

{#if peripheralMode}
  <PeripheralAssign
    {board}
    {device}
    peripheral={peripheralMode.peripheral}
    group={peripheralMode.group}
    pinned={peripheralMode.pinned}
    {onedit}
    {onplan}
    onclose={() => ((peripheralMode = null), (targetGroup = null))}
  />
{:else if followUp}
  <section class="offer card" aria-label="Complete {followUp.peripheral}">
    <span class="codicon codicon-lightbulb"></span>
    <div>
      {followUp.peripheral} usually also needs
      <strong>{followUp.functions.map((f) => short(f, followUp!.peripheral)).join(', ')}</strong>.
      <div class="offer-actions">
        <vscode-button onclick={() => wholePeripheral(followUp!.peripheral, followUp!.group)}>
          Configure the rest of {followUp.peripheral}…
        </vscode-button>
        <vscode-button secondary onclick={() => (followUp = null)}>Not now</vscode-button>
      </div>
    </div>
  </section>
{/if}

<h2>Signal search</h2>
<p class="muted">
  {#if selectedSignal}
    Where else can <strong>{selectedSignal.id}</strong> go? Pick a pin to move it.
  {:else if targetGroup}
    Add a signal to <strong>{targetGroup}</strong>: type a function, e.g. <code>GPIO_Output</code>.
    <button class="link" onclick={() => (targetGroup = null)}>Any group</button>
  {:else}
    Type a function (<code>USART2_TX</code>) or a peripheral (<code>SPI2</code>) to assign it whole.
  {/if}
</p>
<vscode-textfield
  bind:this={searchField}
  placeholder="Function or peripheral, e.g. USART2 TX, SPI2"
  value={query}
  aria-label="Function search"
  oninput={(e: Event) => ((query = value(e)), (chosen = null))}
>
  <span slot="content-before" class="codicon codicon-search"></span>
</vscode-textfield>

{#if !chosen && peripheralMatches.length}
  <h3 class="section">Whole peripheral</h3>
  <ul class="chips peripherals">
    {#each peripheralMatches as p (p)}
      <li>
        <button
          aria-label="Assign whole {p}"
          title="Assign several signals of {p} at once"
          onclick={() => (peripheralMode = { peripheral: p, group: targetGroup })}
        >
          <span class="codicon codicon-circuit-board"></span>
          {p}
        </button>
      </li>
    {/each}
  </ul>
{/if}
{#if !chosen && matches.length}
  {#if peripheralMatches.length}<h3 class="section">Functions</h3>{/if}
  <ul class="functions">
    {#each matches as fn (fn)}
      <li><button onclick={() => choose(fn)}>{fn}</button></li>
    {/each}
  </ul>
{:else if !chosen && query.trim() && !peripheralMatches.length}
  <p class="muted">No function or peripheral of {device.part} matches.</p>
{/if}

{#if chosen}
  <h3>{chosen} <span class="muted">· {pins.filter((p) => p.free).length} free of {pins.length}</span></h3>
  <ul class="pins">
    {#each pins as p (p.pin)}
      <li class:free={p.free}>
        <span class="pin">{p.pin}</span>
        <span class="muted">{p.position} · {p.mux}</span>
        <span class="status">{statusText(p.status)}</span>
        {#if selectedSignal}
          {#if selectedSignal.pin === p.pin && selectedSignal.function === chosen}
            <span class="muted">current</span>
          {:else}
            <vscode-button secondary={!p.free} onclick={() => move(p.pin)}>Move here</vscode-button>
          {/if}
        {:else}
          <vscode-button secondary={!p.free} onclick={() => startAssign(p.pin)}>Assign</vscode-button>
        {/if}
      </li>
      {#if assigning?.pin === p.pin}
        <li class="form">
          {#if missing}
            <div class="offer">
              <span class="codicon codicon-lightbulb"></span>
              <div>
                {chosen} is part of {missing.peripheral}, which usually also needs
                <strong>{missing.functions.map((f) => short(f, missing.peripheral)).join(', ')}</strong>.
                <div class="offer-actions">
                  <vscode-button
                    onclick={() =>
                      wholePeripheral(missing.peripheral, targetGroup, { [chosen!]: assigning!.pin })}
                  >
                    Configure all of {missing.peripheral}…
                  </vscode-button>
                </div>
              </div>
            </div>
          {/if}
          <div class="field">
            Group
            <vscode-textfield
              aria-label="Group"
              value={assigning.group}
              oninput={(e: Event) => (assigning!.group = value(e))}
            ></vscode-textfield>
          </div>
          <div class="field">
            Name
            <vscode-textfield
              aria-label="Name"
              value={assigning.name}
              oninput={(e: Event) => (assigning!.name = value(e))}
            ></vscode-textfield>
          </div>
          {#if chosen === 'GPIO_Output'}
            <div class="field">
              Init
              <vscode-single-select
                aria-label="Init"
                value={assigning.init}
                {@attach changed((v) => assigning && (assigning.init = v))}
              >
                {#each LEVEL_VALUES as v (v)}<vscode-option value={v}>{v}</vscode-option>{/each}
              </vscode-single-select>
            </div>
          {/if}
          <vscode-button
            disabled={!NAME.test(assigning.group) || !NAME.test(assigning.name)}
            onclick={assign}
          >
            Assign {chosen} to {p.pin}
          </vscode-button>
          <vscode-button secondary onclick={() => (assigning = null)}>Cancel</vscode-button>
        </li>
      {/if}
    {:else}
      <li class="muted">No pin offers {chosen}.</li>
    {/each}
  </ul>
{/if}

<style>
  h2 {
    font-size: 1.1em;
  }
  .pin-card h2 {
    align-items: baseline;
    display: flex;
    gap: 8px;
  }
  .pin-card h2 .muted {
    font-size: 0.85em;
    font-weight: normal;
  }
  .pin-card {
    border-bottom: 1px solid var(--vscode-editorGroup-border);
    padding-bottom: 12px;
  }
  .spacer {
    flex: 1;
  }
  .close {
    background: none;
    border: none;
    color: var(--vscode-icon-foreground, var(--vscode-foreground));
    cursor: pointer;
    padding: 2px;
    line-height: 0;
  }
  .chips {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }
  .chips button {
    background: var(--vscode-badge-background);
    border: 1px solid transparent;
    border-radius: 10px;
    color: var(--vscode-badge-foreground);
    cursor: pointer;
    font: inherit;
    font-size: 0.9em;
    padding: 1px 8px;
  }
  .chips button:hover,
  .chips button.active {
    border-color: var(--vscode-focusBorder);
  }
  .chips .muted {
    color: inherit;
    margin-left: 4px;
    opacity: 0.7;
  }
  .reserve {
    display: flex;
    gap: 4px;
  }
  .section {
    color: var(--vscode-descriptionForeground);
    font-size: 0.8em;
    letter-spacing: 0.05em;
    margin: 12px 0 4px;
    text-transform: uppercase;
  }
  .peripherals .codicon {
    font-size: 12px;
    vertical-align: -2px;
  }
  .link {
    background: none;
    border: none;
    color: var(--vscode-textLink-foreground);
    cursor: pointer;
    font: inherit;
    padding: 0;
  }
  h3 {
    font-size: 1em;
  }
  ul {
    list-style: none;
    padding: 0;
  }
  .functions button {
    background: none;
    border: none;
    color: var(--vscode-textLink-foreground);
    cursor: pointer;
    padding: 2px 0;
    font: inherit;
  }
  .pins li {
    display: grid;
    grid-template-columns: 48px 1fr auto;
    gap: 2px 8px;
    align-items: center;
    padding: 4px 0;
    border-bottom: 1px solid var(--vscode-editorGroup-border);
  }
  .pins li .status {
    grid-column: 1 / 3;
    color: var(--vscode-descriptionForeground);
  }
  .pins li.free .pin {
    color: var(--vscode-testing-iconPassed);
    font-weight: 600;
  }
  .pins li.form {
    display: flex;
    flex-direction: column;
    gap: 4px;
    align-items: stretch;
  }
  .offer {
    background: color-mix(in srgb, var(--vscode-focusBorder) 10%, transparent);
    border: 1px solid var(--vscode-focusBorder);
    border-radius: 6px;
    display: grid;
    gap: 8px;
    grid-template-columns: 16px 1fr;
    padding: 8px 10px;
  }
  .offer > .codicon {
    color: var(--vscode-editorLightBulb-foreground, var(--vscode-editorWarning-foreground));
    margin-top: 2px;
  }
  .offer.card {
    margin-bottom: 16px;
  }
  .offer-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 6px;
  }
  .muted {
    color: var(--vscode-descriptionForeground);
  }
  vscode-textfield {
    width: 100%;
  }
</style>
