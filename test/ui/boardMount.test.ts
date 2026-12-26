// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createStore, type AppState, type Store } from '../../src/app/store';
import { emptyProgress } from '../../src/app/progress';
import { createRegistry } from '../../src/core/registry';
import { BASE_DEFS } from '../../src/core/defs/index';
import { getLevel } from '../../src/levels/index';
import { SANDBOX_LEVEL } from '../../src/levels/sandbox';
import { exampleById } from '../../src/levels/examples';
import { boardMountMapping, mountBoardMount, type BoardMountPanel } from '../../src/ui/boardMount';
import { saveFlashPrefs } from '../../src/flash/prefs';

const registry = createRegistry(BASE_DEFS);

type MountExampleId =
  | 'boardLogicGates'
  | 'boardFullAdder'
  | 'counter8Gates'
  | 'boardAdder4'
  | 'boardToggleLeds'
  | 'boardClockCounter5';

function sandboxStore(exampleId: MountExampleId): Store<AppState> {
  const example = exampleById(exampleId)!;
  return createStore<AppState>({
    level: SANDBOX_LEVEL,
    graph: example.build(),
    registry,
    progress: emptyProgress(),
    camera: { x: 0, y: 0, zoom: 1 },
    selected: [],
    dragging: null,
    armed: null,
    dev: false,
    programs: {},
    blueprints: {},
    editing: null,
    metrics: null,
    lastGrade: null,
    status: null,
  });
}

describe('board mount mapping', () => {
  it('maps single-bit input connectors to buttons D0–D8 and outputs to LEDs D9–D13', () => {
    const pins = {
      inputs: [
        { id: 'IN_0', width: 1 },
        { id: 'IN_4', width: 1 },
        { id: 'IN_WIDE', width: 8 },
        { id: 'IN_UNMAPPED', width: 1 },
      ],
      outputs: [
        { id: 'OUT_D13', width: 1 },
        { id: 'OUT_D10', width: 1 },
        { id: 'OUT_WIDE', width: 8 },
      ],
    };
    const mapping = boardMountMapping(pins, {
      IN_0: '0',
      IN_4: 'D4',
      IN_WIDE: '1',
      OUT_D13: '13',
      OUT_D10: '10',
      OUT_WIDE: '11',
    });
    expect(mapping.buttons[0]).toBe('IN_0');
    expect(mapping.buttons[4]).toBe('IN_4');
    expect(mapping.buttons[1]).toBeNull();
    expect(mapping.buttons.filter((id) => id !== null)).toEqual(['IN_0', 'IN_4']);
    expect(mapping.leds[4]).toBe('OUT_D13'); // index 0..4 = D9..D13
    expect(mapping.leds[1]).toBe('OUT_D10');
    expect(mapping.leds[0]).toBeNull();
  });

  it('ignores duplicate assignments to the same physical pin', () => {
    const pins = {
      inputs: [
        { id: 'A', width: 1 },
        { id: 'B', width: 1 },
      ],
      outputs: [],
    };
    const mapping = boardMountMapping(pins, { A: '3', B: '3' });
    expect(mapping.buttons[3]).toBe('A');
    expect(mapping.buttons.filter((id) => id !== null)).toEqual(['A']);
  });
});

describe('mountBoardMount', () => {
  let root: HTMLElement;
  let panel: BoardMountPanel | null = null;

  beforeEach(() => {
    localStorage.clear();
    root = document.createElement('div');
    document.body.append(root);
  });

  afterEach(() => {
    panel?.destroy();
    panel = null;
    root.remove();
    vi.restoreAllMocks();
  });

  it('shows the 9 keys and 5 LEDs, toggles inputs, reflects outputs and reacts to pin map updates', () => {
    const example = exampleById('boardLogicGates')!;
    saveFlashPrefs({ pins: example.pins ?? {} });
    const store = sandboxStore('boardLogicGates');
    let vector: Record<string, number> = {};
    let outputs: Record<string, number> | null = {
      OUT_D13: 0,
      OUT_D12: 0,
      OUT_D11: 1,
      OUT_D10: 1,
      OUT_D9: 0,
    };
    const toggled: string[] = [];
    const openFlash = vi.fn();
    panel = mountBoardMount(root, store, {
      vector: () => vector,
      outputs: () => outputs,
      onToggle: (pinId) => {
        toggled.push(pinId);
        vector = { ...vector, [pinId]: ((vector[pinId] ?? 0) ^ 1) & 1 };
        panel?.render();
      },
      onOpenFlash: openFlash,
    });

    expect(root.hidden).toBe(false);
    const keys = [...root.querySelectorAll<HTMLButtonElement>('.board-mount-key')];
    const leds = [...root.querySelectorAll<HTMLDivElement>('.board-mount-led')];
    expect(keys).toHaveLength(9);
    expect(leds).toHaveLength(5);
    expect(keys.every((key) => !key.disabled)).toBe(true);
    expect(leds.map((led) => led.dataset.led)).toEqual(['13', '12', '11', '10', '9']);
    expect(leds.find((led) => led.dataset.led === '11')!.classList.contains('board-mount-led--on')).toBe(true);
    expect(leds.find((led) => led.dataset.led === '10')!.classList.contains('board-mount-led--on')).toBe(true);
    expect(leds.find((led) => led.dataset.led === '13')!.classList.contains('board-mount-led--on')).toBe(false);

    keys[0]!.click();
    keys[1]!.click();
    expect(toggled).toEqual(['IN_0', 'IN_1']);
    expect(keys[0]!.classList.contains('board-mount-key--on')).toBe(true);
    expect(keys[0]!.getAttribute('aria-pressed')).toBe('true');

    outputs = { OUT_D13: 1, OUT_D12: 0, OUT_D11: 1, OUT_D10: 0, OUT_D9: 1 };
    panel.render();
    expect(leds.find((led) => led.dataset.led === '13')!.classList.contains('board-mount-led--on')).toBe(true);
    expect(leds.find((led) => led.dataset.led === '10')!.classList.contains('board-mount-led--on')).toBe(false);

    outputs = null;
    panel.render();
    expect(leds.find((led) => led.dataset.led === '13')!.classList.contains('board-mount-led--unknown')).toBe(true);

    // 从共享偏好里清空引脚：板条自动隐藏。
    saveFlashPrefs({ pins: {} });
    expect(root.hidden).toBe(true);

    root.querySelector<HTMLButtonElement>('.board-mount-flash')!.click();
    expect(openFlash).toHaveBeenCalledTimes(1);
  });

  it('shows counter8Gates nine mapped buttons and low five bits on D9–D13', () => {
    const example = exampleById('counter8Gates')!;
    saveFlashPrefs({ pins: example.pins ?? {} });
    const store = sandboxStore('counter8Gates');
    panel = mountBoardMount(root, store, {
      vector: () => ({}),
      outputs: () => ({
        OUT_B0: 1,
        OUT_B1: 0,
        OUT_B2: 1,
        OUT_B3: 0,
        OUT_B4: 1,
        OUT_B5: 1,
        OUT_B6: 1,
        OUT_B7: 1,
      }),
      onToggle: () => {},
      onOpenFlash: () => {},
    });
    expect(root.hidden).toBe(false);
    const keys = [...root.querySelectorAll<HTMLButtonElement>('.board-mount-key')];
    expect(keys.every((key) => !key.disabled)).toBe(true);
    expect(keys.map((key) => key.dataset.connector)).toEqual([
      'IN_BTN0',
      'IN_BTN1',
      'IN_BTN2',
      'IN_BTN3',
      'IN_BTN4',
      'IN_BTN5',
      'IN_BTN6',
      'IN_BTN7',
      'IN_BTN8',
    ]);
    const leds = [...root.querySelectorAll<HTMLDivElement>('.board-mount-led')];
    expect(leds.map((led) => led.dataset.led)).toEqual(['13', '12', '11', '10', '9']);
    expect(leds.map((led) => led.classList.contains('board-mount-led--on'))).toEqual([
      true,
      false,
      true,
      false,
      true,
    ]);
  });

  it('maps the new board examples to enabled buttons and five LEDs', () => {
    const check = (id: MountExampleId, enabled: number): void => {
      const example = exampleById(id)!;
      saveFlashPrefs({ pins: example.pins ?? {} });
      const store = sandboxStore(id);
      panel?.destroy();
      root.replaceChildren();
      panel = mountBoardMount(root, store, {
        vector: () => ({}),
        outputs: () => ({}),
        onToggle: () => {},
        onOpenFlash: () => {},
      });
      expect(root.hidden, id).toBe(false);
      const keys = [...root.querySelectorAll<HTMLButtonElement>('.board-mount-key')];
      expect(keys.filter((key) => !key.disabled).length, id).toBe(enabled);
      expect(root.querySelectorAll('.board-mount-led'), id).toHaveLength(5);
    };
    check('boardAdder4', 9);
    check('boardToggleLeds', 6);
    check('boardClockCounter5', 0);
  });

  it('disables keys without a connector and hides outside the sandbox', () => {
    const example = exampleById('boardFullAdder')!;
    saveFlashPrefs({ pins: example.pins ?? {} });
    const store = sandboxStore('boardFullAdder');
    panel = mountBoardMount(root, store, {
      vector: () => ({}),
      outputs: () => ({ OUT_D13: 0, OUT_D12: 0, OUT_D11: 0, OUT_D10: 0, OUT_D9: 0 }),
      onToggle: () => {},
      onOpenFlash: () => {},
    });
    const keys = [...root.querySelectorAll<HTMLButtonElement>('.board-mount-key')];
    expect(keys.slice(0, 3).every((key) => !key.disabled)).toBe(true);
    expect(keys.slice(3).every((key) => key.disabled)).toBe(true);
    expect(root.hidden).toBe(false);

    store.set({ level: getLevel('ch1-01-humble-beginnings') });
    expect(root.hidden).toBe(true);
  });
});
