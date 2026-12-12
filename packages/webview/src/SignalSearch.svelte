<script lang="ts">
  import type { BoardState, DeviceView, EditOperation } from '@pinmapr/model';
  import { LEVEL_VALUES } from '@pinmapr/model/values';
  import { pinsOffering, searchFunctions, statusText, suggestNames, type PinOption } from './logic';

  interface Props {
    board: BoardState;
    device: DeviceView;
    selected: string | null;
    onedit: (ops: EditOperation[]) => void;
  }
  let { board, device, selected, onedit }: Props = $props();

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
  const pins = $derived<PinOption[]>(chosen ? pinsOffering(device, board, chosen, selectedSignal?.id) : []);

  function choose(fn: string) {
    chosen = fn;
    query = fn;
    assigning = null;
  }

  function startAssign(pin: string) {
    const names = suggestNames(device, board, chosen!);
    assigning = { pin, ...names, init: 'low' };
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
    assigning = null;
  }

  const NAME = /^[a-z][a-z0-9_]*$/;
  const value = (e: Event) => (e.target as HTMLInputElement).value;
</script>

<h2>Signal search</h2>
<p class="muted">
  {#if selectedSignal}
    Where else can <strong>{selectedSignal.id}</strong> go? Pick a pin to move it.
  {:else}
    Where can a signal go? Type a function, e.g. <code>USART2_TX</code>.
  {/if}
</p>
<vscode-textfield
  placeholder="Function, e.g. USART2 TX"
  value={query}
  aria-label="Function search"
  oninput={(e: Event) => ((query = value(e)), (chosen = null))}
></vscode-textfield>

{#if !chosen && matches.length}
  <ul class="functions">
    {#each matches as fn (fn)}
      <li><button onclick={() => choose(fn)}>{fn}</button></li>
    {/each}
  </ul>
{:else if !chosen && query.trim()}
  <p class="muted">No function of {device.part} matches.</p>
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
                onchange={(e: Event) => (assigning!.init = value(e))}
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
  .muted {
    color: var(--vscode-descriptionForeground);
  }
  vscode-textfield {
    width: 100%;
  }
</style>
