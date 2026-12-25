import type { AppState, Store } from '../app/store';
import { loadFlashPrefs, subscribeFlashPrefs } from '../flash/prefs';
import type { PinMap } from '../flash/pins';
import { boardPins, isSandbox, type BoardPins } from '../levels/sandbox';

/**
 * 沙盒里的实物板挂载条：9 个按钮（D0–D8）+ 5 个 LED（D13–D9）。
 *
 * 它本身没有任何逻辑，也不认识任何模式：按钮和 LED 只是通过「开发板」面板的引脚
 * 分配（`tc.flash.v1` 的 pins）接到沙盒连接器上。点一个按钮就是翻转对应输入连接器
 * 的那一位，LED 则显示对应输出连接器的当前电平。真正的逻辑全部在画布上的电路里：
 * 导线颜色、门输出和 LED 随输入实时变化，中间节点全部可见。
 *
 * 这样一来，同一份电路既可在这里用虚拟板演示，也可交给底部「开发板」面板编译、
 * 烧录到真实 Uno：虚拟板与物理板共用同一套 D0–D8 输入 / D9–D13 输出。
 */
export interface BoardMountOptions {
  /** 当前输入连接器的驱动值：连接器 id → 0/1。 */
  vector(): Readonly<Record<string, number>>;
  /** 当前输出连接器的读数；电路未稳定或尚未编译时为 null。 */
  outputs(): Readonly<Record<string, number>> | null;
  /** 翻转某个输入连接器的一位。 */
  onToggle(pinId: string): void;
  /** 打开底部「开发板」面板，查看引脚映射并烧录。 */
  onOpenFlash(): void;
}

export interface BoardMountPanel {
  render(): void;
  destroy(): void;
}

/** 实物板占用的物理引脚：按钮在 D0–D8，LED 在 D9–D13。 */
export const BOARD_BUTTON_PINS = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;
export const BOARD_LED_PINS = [9, 10, 11, 12, 13] as const;

export interface BoardMountMapping {
  /** 下标即按钮编号 0..8；没有连接器时是 null。 */
  readonly buttons: readonly (string | null)[];
  /** 下标 0..4 对应 D9..D13；没有连接器时是 null。 */
  readonly leds: readonly (string | null)[];
}

/**
 * 从沙盒连接器与引脚映射推导出板上的按钮/LED 对应哪一个连接器。
 *
 * 引脚分配是唯一依据：如果用户把某个输入连接器接到 D4，它就自动成为 4 号按钮；
 * 把输出连接器接到 D13，它就自动成为最左边的 LED。宽连接器不能接单个物理引脚
 * （与 `validatePinMap` 的规则一致），因此不会被挂到板上。
 */
export function boardMountMapping(pins: BoardPins, pinMap: PinMap): BoardMountMapping {
  const buttons: (string | null)[] = new Array<string | null>(9).fill(null);
  const leds: (string | null)[] = new Array<string | null>(5).fill(null);
  for (const pin of pins.inputs) {
    if (pin.width !== 1) continue;
    const boardPin = pinMap[pin.id];
    if (boardPin === undefined) continue;
    const number = /^(?:D)?(\d{1,2})$/.exec(boardPin);
    if (number === null) continue;
    const index = Number(number[1]);
    if (index < 0 || index > 8 || buttons[index] !== null) continue;
    buttons[index] = pin.id;
  }
  for (const pin of pins.outputs) {
    if (pin.width !== 1) continue;
    const boardPin = pinMap[pin.id];
    if (boardPin === undefined) continue;
    const number = /^(?:D)?(\d{1,2})$/.exec(boardPin);
    if (number === null) continue;
    const index = Number(number[1]) - 9;
    if (index < 0 || index > 4 || leds[index] !== null) continue;
    leds[index] = pin.id;
  }
  return { buttons, leds };
}

export function mountBoardMount(
  root: HTMLElement,
  store: Store<AppState>,
  options: BoardMountOptions,
): BoardMountPanel {
  root.className = 'board-mount';
  root.hidden = true;

  const head = document.createElement('div');
  head.className = 'board-mount-head';
  const title = document.createElement('span');
  title.className = 'board-mount-title';
  title.textContent = '实物板';
  const hint = document.createElement('span');
  hint.className = 'board-mount-hint';
  hint.textContent = '9 键 · 5 LED · 与画布电路共用引脚：按钮 D0–D8，LED D9–D13';
  const flashButton = document.createElement('button');
  flashButton.type = 'button';
  flashButton.className = 'board-mount-flash';
  flashButton.textContent = '烧录到板子';
  flashButton.title = '打开底部「开发板」面板，构建映像或烧录到 Uno';
  flashButton.addEventListener('click', () => options.onOpenFlash());
  head.append(title, hint, flashButton);

  const board = document.createElement('div');
  board.className = 'board-mount-body';

  const leds = document.createElement('div');
  leds.className = 'board-mount-leds';
  const ledUnits: Array<{
    readonly pin: number;
    readonly el: HTMLDivElement;
    readonly lamp: HTMLSpanElement;
    readonly bit: HTMLSpanElement;
  }> = [];
  // 与实物板一致：从左到右 D13、D12、D11、D10、D9。
  for (const pin of [...BOARD_LED_PINS].reverse()) {
    const unit = document.createElement('div');
    unit.className = 'board-mount-led';
    unit.dataset.led = String(pin);
    const lamp = document.createElement('span');
    lamp.className = 'board-mount-lamp';
    const label = document.createElement('span');
    label.className = 'board-mount-led-label';
    label.textContent = `D${pin}`;
    const weight = document.createElement('span');
    weight.className = 'board-mount-weight';
    weight.textContent = String(1 << (pin - 9));
    const bit = document.createElement('span');
    bit.className = 'board-mount-led-bit';
    bit.textContent = '0';
    unit.append(lamp, label, weight, bit);
    leds.append(unit);
    ledUnits.push({ pin, el: unit, lamp, bit });
  }

  const keys = document.createElement('div');
  keys.className = 'board-mount-keys';
  const keyUnits: Array<{
    readonly index: number;
    readonly el: HTMLButtonElement;
    readonly state: HTMLSpanElement;
  }> = [];
  for (const index of BOARD_BUTTON_PINS) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'board-mount-key';
    button.dataset.button = String(index);
    const number = document.createElement('span');
    number.className = 'board-mount-key-num';
    number.textContent = String(index);
    const pinLabel = document.createElement('span');
    pinLabel.className = 'board-mount-key-pin';
    pinLabel.textContent = `D${index}`;
    const state = document.createElement('span');
    state.className = 'board-mount-key-state';
    state.textContent = '0';
    button.append(number, pinLabel, state);
    button.addEventListener('click', () => {
      const pinId = button.dataset.connector;
      if (pinId !== undefined && pinId !== '') options.onToggle(pinId);
    });
    keys.append(button);
    keyUnits.push({ index, el: button, state });
  }

  board.append(leds, keys);
  root.append(head, board);

  let mapping: BoardMountMapping = {
    buttons: new Array<string | null>(9).fill(null),
    leds: new Array<string | null>(5).fill(null),
  };

  const render = (): void => {
    const state = store.get();
    if (!isSandbox(state.level)) {
      root.hidden = true;
      return;
    }
    const pins = boardPins(state.level, state.graph, state.registry);
    mapping = boardMountMapping(pins, loadFlashPrefs().pins ?? {});
    const anyButton = mapping.buttons.some((id) => id !== null);
    const anyLed = mapping.leds.some((id) => id !== null);
    root.hidden = !anyButton && !anyLed;
    if (root.hidden) return;

    const vector = options.vector();
    for (const key of keyUnits) {
      const connector = mapping.buttons[key.index] ?? null;
      key.el.dataset.connector = connector ?? '';
      key.el.disabled = connector === null;
      const on = connector !== null && (vector[connector] ?? 0) % 2 === 1;
      key.el.classList.toggle('board-mount-key--on', on);
      key.el.setAttribute('aria-pressed', String(on));
      key.el.title =
        connector === null
          ? `按钮 ${key.index}（D${key.index}）：未连接画布输入连接器`
          : `按钮 ${key.index}（D${key.index}）→ ${connector}：点击切换 0/1`;
      key.state.textContent = on ? '1' : '0';
    }

    const outputs = options.outputs();
    for (const led of ledUnits) {
      const connector = mapping.leds[led.pin - 9] ?? null;
      led.el.dataset.connector = connector ?? '';
      const value = connector === null || outputs === null ? null : (outputs[connector] ?? 0) % 2;
      led.el.classList.toggle('board-mount-led--on', value === 1);
      led.el.classList.toggle('board-mount-led--unknown', connector !== null && outputs === null);
      led.el.title =
        connector === null
          ? `LED D${led.pin}：未连接画布输出连接器`
          : `LED D${led.pin} ← ${connector}：${value === null ? '等待电路稳定' : value === 1 ? '亮' : '灭'}`;
      led.bit.textContent = value === null ? '—' : String(value);
    }
  };

  const unsubscribe = store.subscribe(render);
  const unsubscribePrefs = subscribeFlashPrefs(render);
  render();

  return {
    render,
    destroy() {
      unsubscribe();
      unsubscribePrefs();
      root.replaceChildren();
    },
  };
}
