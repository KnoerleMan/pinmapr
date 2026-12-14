<script lang="ts">
  import { untrack } from 'svelte';
  import type { BoardState, DeviceView, EditOperation, SignalView } from '@pinmapr/model';
  import {
    dropTargets,
    findPins,
    fitViewport,
    layoutPackage,
    panViewport,
    pinStates,
    revealPoint,
    zoomOf,
    zoomViewport,
    MAX_ZOOM,
    neighbourPin,
    type PinState,
    type Viewport,
  } from './package';
  import { pinStatus, statusText } from './logic';

  interface Props {
    board: BoardState;
    device: DeviceView;
    selected: string | null;
    onselect: (id: string | null) => void;
    /** A pin without a signal was clicked (null: clicked away). */
    onpinselect: (pin: string | null) => void;
    /** Selected pin without a signal. */
    pin?: string | null;
    /** Pins to highlight (a whole-peripheral plan). */
    highlight?: string[];
    onedit: (ops: EditOperation[]) => void;
    /** Zoom and position; kept by the parent so switching tabs does not reset it. */
    viewport?: Viewport | null;
  }
  let {
    board,
    device,
    selected,
    onselect,
    onpinselect,
    pin = null,
    highlight = [],
    onedit,
    viewport = $bindable(null),
  }: Props = $props();

  const layout = $derived(layoutPackage(device));
  const states = $derived(pinStates(device, board));
  const signals = $derived(board.groups.flatMap((g) => g.signals));
  const signalOn = (pin: string): SignalView | undefined => signals.find((s) => s.pin === pin);
  const selectedPin = $derived(signals.find((s) => s.id === selected)?.pin ?? null);

  let drag = $state<{ signal: SignalView; targets: Set<string> } | null>(null);
  let over = $state<string | null>(null);
  let svg = $state<SVGSVGElement | null>(null);
  let pan = $state<{ x: number; y: number; id: number } | null>(null);

  // A viewport of another package (device changed) starts over.
  const view = $derived(
    viewport && viewport.w <= layout.width && viewport.h <= layout.height ? viewport : fitViewport(layout),
  );
  const zoom = $derived(zoomOf(layout, view));

  /** Where the selected signal could go: shown without dragging. */
  const candidates = $derived.by(() => {
    const s = signals.find((x) => x.id === selected);
    return s && !drag ? dropTargets(device, s.function, s.pin) : new Set<string>();
  });

  /** Client coordinates → drawing coordinates. */
  function toDrawing(clientX: number, clientY: number): { x: number; y: number } {
    const m = svg?.getScreenCTM();
    if (!svg || !m) return { x: view.x + view.w / 2, y: view.y + view.h / 2 };
    const p = new DOMPoint(clientX, clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  }

  const zoomBy = (factor: number, at?: { x: number; y: number }) =>
    (viewport = zoomViewport(layout, view, factor, at?.x, at?.y));

  // Ctrl+wheel (and trackpad pinch, which sends ctrlKey) zooms at the cursor; the plain wheel pans
  // when zoomed in and scrolls the page otherwise. Non-passive so the page does not scroll as well;
  // stopPropagation keeps VS Code's webview frame from applying its own Ctrl+wheel zoom.
  $effect(() => {
    if (!svg) return;
    const el = svg;
    const wheel = (e: WheelEvent) => {
      const px = (d: number) => (e.deltaMode === 1 ? d * 16 : e.deltaMode === 2 ? d * 400 : d);
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        zoomBy(Math.exp(-px(e.deltaY) * 0.002), toDrawing(e.clientX, e.clientY));
      } else if (zoom > 1) {
        e.preventDefault();
        const scale = view.w / el.getBoundingClientRect().width;
        const [dx, dy] = e.shiftKey ? [px(e.deltaY), 0] : [px(e.deltaX), px(e.deltaY)];
        viewport = panViewport(layout, view, dx * scale, dy * scale);
      }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  });

  // Selecting a signal elsewhere (table, text) brings its pin into view when zoomed in. Only the
  // selection triggers this, not zooming or panning.
  $effect(() => {
    const pin = selectedPin;
    untrack(() => {
      if (!pin || zoom <= 1) return;
      const shape = layout.pins.find((p) => p.pin.name === pin);
      if (!shape) return;
      const next = revealPoint(layout, view, shape.x + shape.w / 2, shape.y + shape.h / 2);
      if (next !== view) viewport = next;
    });
  });

  function startPan(e: PointerEvent) {
    // Background (left button) or middle button anywhere.
    if (drag || (e.button !== 0 && e.button !== 1) || zoom <= 1) return;
    if (e.button === 0 && (e.target as Element).closest('g.pin')) return;
    e.preventDefault();
    pan = { x: e.clientX, y: e.clientY, id: e.pointerId };
    svg?.setPointerCapture(e.pointerId);
  }

  function movePan(e: PointerEvent) {
    if (!pan || e.pointerId !== pan.id) return;
    const a = toDrawing(pan.x, pan.y);
    const b = toDrawing(e.clientX, e.clientY);
    pan = { ...pan, x: e.clientX, y: e.clientY };
    viewport = panViewport(layout, view, a.x - b.x, a.y - b.y);
  }

  function endPan(e: PointerEvent) {
    if (!pan || e.pointerId !== pan.id) return;
    svg?.releasePointerCapture(e.pointerId);
    pan = null;
  }

  /** Position of the pin under keyboard focus (arrow keys). */
  let focusPos = $state<string | null>(null);
  const focusPin = $derived(layout.pins.find((p) => p.pin.position === focusPos)?.pin.name ?? null);
  const positionOf = (name: string | null) =>
    name ? (layout.pins.find((p) => p.pin.name === name)?.pin.position ?? null) : null;
  /** Pin described in the info line: hovered, else keyboard focus, else the selection. */
  const infoPin = $derived(over ?? focusPin ?? selectedPin ?? pin);

  function key(e: KeyboardEvent) {
    if (e.key === '+' || e.key === '=') zoomBy(1.5);
    else if (e.key === '-') zoomBy(1 / 1.5);
    else if (e.key === '0') viewport = fitViewport(layout);
    else if (
      e.key === 'ArrowUp' ||
      e.key === 'ArrowDown' ||
      e.key === 'ArrowLeft' ||
      e.key === 'ArrowRight'
    ) {
      focusPos = neighbourPin(layout, focusPos ?? positionOf(selectedPin ?? pin), e.key);
      const shape = layout.pins.find((p) => p.pin.position === focusPos);
      if (shape && zoom > 1)
        viewport = revealPoint(layout, view, shape.x + shape.w / 2, shape.y + shape.h / 2);
    } else if ((e.key === 'Enter' || e.key === ' ') && focusPin) click(focusPin);
    else if (e.key === 'Escape') {
      focusPos = null;
      onselect(null);
      onpinselect(null);
    } else return;
    e.preventDefault();
  }

  function info(name: string): string {
    const shape =
      (name === focusPin ? layout.pins.find((p) => p.pin.position === focusPos) : undefined) ??
      layout.pins.find((p) => p.pin.name === name);
    const s = signalOn(name);
    const parts = [name, shape ? `pin ${shape.pin.position}` : '', statusText(pinStatus(board, name))];
    if (s) parts.push(`${s.function}${s.af !== null ? ` AF${s.af}` : ''}`);
    else if (shape?.pin.type === 'io') parts.push(`${shape.pin.functions.length} functions`);
    else if (shape) parts.push(shape.pin.type);
    return parts.filter(Boolean).join(' · ');
  }

  function tooltip(pin: string, position: string): string {
    const s = signalOn(pin);
    const lines = [`${pin} (${position})`, statusText(pinStatus(board, pin))];
    if (s) lines.push(`${s.function}${s.af !== null ? ` AF${s.af}` : ''}`);
    if (s?.note) lines.push(`Note: ${s.note}`);
    if (s) lines.push('Drag to another pin to move the signal.');
    else if (candidates.has(pin)) lines.push('Possible pin for the selected signal: drag it here.');
    else lines.push('Click to see what this pin can do.');
    return lines.join('\n');
  }

  function down(e: PointerEvent, pin: string) {
    const s = signalOn(pin);
    if (!s || e.button !== 0) return;
    e.stopPropagation();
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

  function click(name: string) {
    if (drag) return;
    const s = signalOn(name);
    if (s) onselect(s.id);
    else onpinselect(pin === name ? null : name);
  }

  const pinSelected = $derived(pin);
  const planSet = $derived(new Set(highlight));
  let find = $state('');
  const found = $derived(findPins(device, board, find));

  function findKey(e: KeyboardEvent) {
    if (e.key === 'Escape') find = '';
    else if (e.key === 'Enter' && found?.size === 1) click([...found][0]!);
  }

  const cls = (pin: string, state: PinState | undefined) => {
    const c: string[] = [state ?? 'other'];
    if (found) c.push(found.has(pin) ? 'found' : 'unfound');
    if (pin === selectedPin || pin === pinSelected) c.push('selected');
    if (drag)
      c.push(drag.targets.has(pin) ? (states.get(pin) === 'free' ? 'target-free' : 'target-used') : 'dimmed');
    else if (candidates.has(pin)) c.push('candidate');
    if (planSet.has(pin)) c.push('planned');
    if (over === pin) c.push('over');
    return c.join(' ');
  };
</script>

<div class="toolbar">
  <div class="legend">
    {#each ['assigned', 'conflict', 'reserved', 'free', 'power'] as s (s)}
      <span><svg width="12" height="12"><rect class={s} width="12" height="12" /></svg> {s}</span>
    {/each}
    {#if highlight.length}
      <span>
        <svg width="12" height="12"><rect class="planned-key" width="12" height="12" /></svg> proposed
      </span>
    {/if}
    {#if candidates.size}
      <span>
        <svg width="12" height="12"><rect class="free candidate-key" width="12" height="12" /></svg> possible for
        selection
      </span>
    {/if}
  </div>
  <span class="spacer"></span>
  <vscode-textfield
    class="find"
    placeholder="Find pin, signal, function"
    aria-label="Find pins"
    value={find}
    oninput={(e: Event) => (find = (e.target as HTMLInputElement).value)}
    onkeydown={findKey}
  >
    <span slot="content-before" class="codicon codicon-search"></span>
    {#if found}<span slot="content-after" class="found-count">{found.size}</span>{/if}
  </vscode-textfield>
  <div class="zoom" role="group" aria-label="Zoom">
    <button title="Zoom out (-)" aria-label="Zoom out" disabled={zoom <= 1} onclick={() => zoomBy(1 / 1.5)}>
      <span class="codicon codicon-zoom-out"></span>
    </button>
    <span class="level" aria-live="polite">{Math.round(zoom * 100)}%</span>
    <button title="Zoom in (+)" aria-label="Zoom in" disabled={zoom >= MAX_ZOOM} onclick={() => zoomBy(1.5)}>
      <span class="codicon codicon-zoom-in"></span>
    </button>
    <button
      title="Fit the package (0)"
      aria-label="Fit"
      disabled={zoom <= 1}
      onclick={() => (viewport = fitViewport(layout))}
    >
      <span class="codicon codicon-screen-normal"></span>
    </button>
  </div>
</div>
<p class="hint muted">
  {device.package} · click a pin to select it, drag a signal to move it · Ctrl+wheel to zoom, drag the background
  or use the wheel to pan
</p>

<!-- The drawing is a focusable canvas: +/- /0 zoom from the keyboard (role="application"). -->
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<svg
  bind:this={svg}
  class="package"
  class:panning={pan}
  class:zoomed={zoom > 1}
  viewBox="{view.x} {view.y} {view.w} {view.h}"
  role="application"
  tabindex="0"
  aria-label="{device.package} package view"
  onkeydown={key}
  onpointerdown={startPan}
  onpointermove={movePan}
  onpointerup={(e: PointerEvent) => (pan ? endPan(e) : up(null))}
  onpointercancel={endPan}
  onpointerleave={() => !pan && ((drag = null), (over = null))}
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
      class:focused={p.pin.position === focusPos}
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
<p class="info" aria-live="polite">
  {#if infoPin}{info(infoPin)}{:else}<span class="muted">
      Hover a pin for details · arrow keys walk the pins, Enter selects, Esc clears
    </span>{/if}
</p>

<style>
  svg.package {
    width: 100%;
    max-height: calc(100vh - 150px);
    user-select: none;
    touch-action: none;
    border: 1px solid var(--vscode-editorGroup-border);
    border-radius: 2px;
  }
  svg.package:focus {
    outline: none;
  }
  svg.package:focus-visible {
    outline: 1px solid var(--vscode-focusBorder);
  }
  svg.package.zoomed {
    cursor: grab;
  }
  svg.package.panning {
    cursor: grabbing;
  }
  .toolbar {
    align-items: center;
    display: flex;
    gap: 8px;
    margin: 4px 0 2px;
  }
  .spacer {
    flex: 1;
  }
  .zoom {
    align-items: center;
    display: flex;
    gap: 2px;
  }
  .zoom button {
    background: none;
    border: none;
    border-radius: 4px;
    color: var(--vscode-icon-foreground, var(--vscode-foreground));
    cursor: pointer;
    padding: 3px;
    line-height: 0;
  }
  .zoom button:hover:not(:disabled) {
    background: var(--vscode-toolbar-hoverBackground);
  }
  .zoom button:disabled {
    opacity: 0.4;
    cursor: default;
  }
  .level {
    color: var(--vscode-descriptionForeground);
    font-variant-numeric: tabular-nums;
    min-width: 4ch;
    text-align: center;
  }
  .hint {
    margin: 0 0 6px;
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
  /* Power and other pins: an outline keeps them visible on light themes too. */
  .power rect,
  .power circle,
  .other rect,
  .other circle,
  rect.power {
    fill: color-mix(in srgb, var(--vscode-editorWidget-border, #555) 30%, transparent);
    stroke: color-mix(in srgb, var(--vscode-descriptionForeground, #888) 45%, transparent);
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
  .candidate rect,
  .candidate circle,
  rect.candidate-key {
    fill: var(--vscode-charts-green, #89d185);
    opacity: 0.7;
  }
  rect.planned-key,
  .planned rect,
  .planned circle {
    fill: var(--vscode-charts-purple, #b180d7);
    opacity: 1;
    stroke: var(--vscode-foreground);
    stroke-dasharray: 2 1;
    stroke-width: 1;
  }
  .focused rect,
  .focused circle {
    stroke: var(--vscode-focusBorder);
    stroke-width: 2;
    stroke-dasharray: 3 2;
  }
  .info {
    font-family: var(--vscode-editor-font-family, monospace);
    font-size: 0.9em;
    margin: 4px 0 0;
    min-height: 1.4em;
  }
  .unfound {
    opacity: 0.18;
  }
  .found rect,
  .found circle {
    stroke: var(--vscode-editor-foreground, #ccc);
    stroke-width: 1.5;
  }
  .find {
    width: 220px;
  }
  .found-count {
    color: var(--vscode-descriptionForeground);
    font-size: 0.85em;
    padding-right: 6px;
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
