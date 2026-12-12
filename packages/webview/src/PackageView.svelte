<script lang="ts">
  import type { BoardState, DeviceView, EditOperation, SignalView } from '@pinmapr/model';
  import { dropTargets, layoutPackage, pinStates, type PinState } from './package';
  import { pinStatus, statusText } from './logic';

  interface Props {
    board: BoardState;
    device: DeviceView;
    selected: string | null;
    onselect: (id: string | null) => void;
    onedit: (ops: EditOperation[]) => void;
  }
  let { board, device, selected, onselect, onedit }: Props = $props();

  const layout = $derived(layoutPackage(device));
  const states = $derived(pinStates(device, board));
  const signals = $derived(board.groups.flatMap((g) => g.signals));
  const signalOn = (pin: string): SignalView | undefined => signals.find((s) => s.pin === pin);
  const selectedPin = $derived(signals.find((s) => s.id === selected)?.pin ?? null);

  let drag = $state<{ signal: SignalView; targets: Set<string> } | null>(null);
  let over = $state<string | null>(null);

  function tooltip(pin: string, position: string): string {
    const s = signalOn(pin);
    const lines = [`${pin} (${position})`, statusText(pinStatus(board, pin))];
    if (s) lines.push(`${s.function}${s.af !== null ? ` AF${s.af}` : ''}`);
    if (s) lines.push('Drag to another pin to move the signal.');
    return lines.join('\n');
  }

  function down(e: PointerEvent, pin: string) {
    const s = signalOn(pin);
    if (!s || e.button !== 0) return;
    drag = { signal: s, targets: dropTargets(device, s.function, pin) };
  }

  function up(pin: string | null) {
    const d = drag;
    drag = null;
    over = null;
    if (!d || !pin) return;
    if (pin === d.signal.pin) {
      onselect(selected === d.signal.id ? null : d.signal.id);
      return;
    }
    if (d.targets.has(pin)) onedit([{ op: 'moveSignal', group: d.signal.group, name: d.signal.name, pin }]);
  }

  function click(pin: string) {
    if (drag) return;
    const s = signalOn(pin);
    onselect(s ? s.id : null);
  }

  const cls = (pin: string, state: PinState | undefined) => {
    const c: string[] = [state ?? 'other'];
    if (pin === selectedPin) c.push('selected');
    if (drag)
      c.push(drag.targets.has(pin) ? (states.get(pin) === 'free' ? 'target-free' : 'target-used') : 'dimmed');
    if (over === pin) c.push('over');
    return c.join(' ');
  };
</script>

<div class="legend">
  {#each ['assigned', 'conflict', 'reserved', 'free', 'power'] as s (s)}
    <span><svg width="12" height="12"><rect class={s} width="12" height="12" /></svg> {s}</span>
  {/each}
  <span class="muted">{device.package} · click a pin to select its signal, drag it to move</span>
</div>

<svg
  class="package"
  viewBox="0 0 {layout.width} {layout.height}"
  role="application"
  aria-label="{device.package} package view"
  onpointerup={() => up(null)}
  onpointerleave={() => ((drag = null), (over = null))}
>
  <rect
    class="body"
    x={layout.body.x}
    y={layout.body.y}
    width={layout.body.w}
    height={layout.body.h}
    rx="4"
  />
  {#if layout.kind === 'quad'}
    <circle class="mark" cx={layout.body.x + 14} cy={layout.body.y + 14} r="5" />
    <text class="part" x={layout.body.x + layout.body.w / 2} y={layout.body.y + layout.body.h / 2}>
      {device.part}
    </text>
  {:else}
    {#each layout.rows as r, i (r)}
      <text class="axis" x={layout.body.x - 12} y={layout.body.y + i * 34 + 21}>{r}</text>
    {/each}
    {#each layout.columns as c, i (c)}
      <text class="axis" x={layout.body.x + i * 34 + 17} y={layout.body.y - 8}>{c}</text>
    {/each}
  {/if}
  {#each layout.pins as p (p.pin.position)}
    {@const s = signalOn(p.pin.name)}
    <g
      class="pin {cls(p.pin.name, states.get(p.pin.name))}"
      data-pin={p.pin.name}
      role="button"
      tabindex="-1"
      aria-label={p.pin.name}
      onpointerdown={(e: PointerEvent) => down(e, p.pin.name)}
      onpointerup={(e: PointerEvent) => (e.stopPropagation(), up(p.pin.name))}
      onpointerenter={() => (over = p.pin.name)}
      onclick={() => click(p.pin.name)}
      onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && click(p.pin.name)}
    >
      <title>{tooltip(p.pin.name, p.pin.position)}</title>
      {#if layout.kind === 'grid'}
        <circle cx={p.x + p.w / 2} cy={p.y + p.h / 2} r={p.w / 2} />
        <text class="ball" x={p.x + p.w / 2} y={p.y + p.h / 2 + 3}>
          {p.pin.name.length <= 5 ? p.pin.name : p.pin.position}
        </text>
      {:else}
        <rect x={p.x} y={p.y} width={p.w} height={p.h} />
        {#if p.label}
          <text
            class="label"
            text-anchor={p.label.anchor}
            transform="translate({p.label.x} {p.label.y}) rotate({p.label.rotate})"
          >
            {s ? s.id : p.pin.name}
          </text>
        {/if}
      {/if}
    </g>
  {/each}
</svg>

<style>
  svg.package {
    width: 100%;
    max-height: 80vh;
    user-select: none;
    touch-action: none;
  }
  .legend span {
    display: inline-flex;
    align-items: center;
    gap: 4px;
  }
  .legend {
    align-items: center;
    display: flex;
    gap: 12px;
    flex-wrap: wrap;
    margin: 4px 0 8px;
  }
  .muted {
    color: var(--vscode-descriptionForeground);
  }
  .body {
    fill: var(--vscode-editorWidget-background);
    stroke: var(--vscode-editorWidget-border, var(--vscode-contrastBorder, #888));
  }
  .mark {
    fill: var(--vscode-descriptionForeground);
  }
  .part,
  .axis,
  .ball {
    fill: var(--vscode-foreground);
    text-anchor: middle;
    font-size: 11px;
  }
  .ball {
    font-size: 7px;
    pointer-events: none;
  }
  .part {
    font-size: 16px;
  }
  .label {
    dominant-baseline: central;
    fill: var(--vscode-foreground);
    font-size: 8px;
    pointer-events: none;
  }
  .pin {
    cursor: pointer;
  }
  .pin rect,
  .pin circle,
  rect.assigned,
  rect.conflict,
  rect.reserved,
  rect.free,
  rect.power {
    stroke: var(--vscode-editor-background);
    stroke-width: 0.5;
  }
  .assigned rect,
  .assigned circle,
  rect.assigned {
    fill: var(--vscode-charts-blue, #3794ff);
  }
  .conflict rect,
  .conflict circle,
  rect.conflict {
    fill: var(--vscode-charts-red, #f14c4c);
  }
  .reserved rect,
  .reserved circle,
  rect.reserved {
    fill: var(--vscode-charts-orange, #d18616);
  }
  .free rect,
  .free circle,
  rect.free {
    fill: var(--vscode-disabledForeground, #888);
    opacity: 0.45;
  }
  .power rect,
  .power circle,
  .other rect,
  .other circle,
  rect.power {
    fill: var(--vscode-editorWidget-border, #555);
    opacity: 0.25;
  }
  .selected rect,
  .selected circle {
    stroke: var(--vscode-focusBorder);
    stroke-width: 3;
  }
  .target-free rect,
  .target-free circle {
    fill: var(--vscode-charts-green, #89d185);
    opacity: 1;
  }
  .target-used rect,
  .target-used circle {
    fill: var(--vscode-charts-yellow, #cca700);
    opacity: 1;
  }
  .target-free .ball,
  .target-used .ball,
  .assigned .ball,
  .conflict .ball,
  .reserved .ball {
    fill: #1f1f1f;
  }
  .dimmed {
    opacity: 0.25;
  }
  .over rect,
  .over circle {
    stroke: var(--vscode-focusBorder);
    stroke-width: 2;
  }
</style>
