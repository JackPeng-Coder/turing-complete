/**
 * 开发板实验室：把实物板上的四个 9 按钮 / 5 LED 演示搬进软件。
 *
 * 它是一块完全在浏览器里运行的虚拟开发板，四个模式共用同一套按钮和 LED：
 * 逻辑门、计数器、两步加法器、计算器。状态机在 `app/boardLab.ts`，这里只负责
 * 把点击/键盘事件送进去、按快照点亮 LED，以及通过本地桥把同一模式的 Arduino
 * 草图烧录到真实的 Uno。
 *
 * LED 从左到右固定是 D13、D12、D11、D10、D9；按钮从左到右固定是 0..8。
 * 键盘数字键 0..8 等价于按对应按钮；计数器模式下按住 8 号（鼠标或键盘）约
 * 1.2 秒清零，和实物板固件一致。
 */

import { BoardLab, LAB_MODES, type LabError, type LabMode, type LabOperator, type LabSnapshot } from '../app/boardLab';
import {
  FlashClient,
  NO_BRIDGE,
  type BridgeBuild,
  type BridgeHealth,
  type SketchRequest,
} from '../flash/client';
import { LAB_SKETCHES, LAB_TOTAL_SKETCH } from '../flash/labSketches';

/** 面板只依赖本地桥客户端的这两个方法，测试可以注入一个四行的替代品。 */
export interface LabFlashClient {
  health(): Promise<BridgeHealth>;
  flash(request: SketchRequest & { readonly port: string }): Promise<BridgeBuild>;
}

export interface BoardLabOptions {
  /** 本地桥客户端注入缝；默认使用真实的 `FlashClient`。 */
  readonly flashClient?: LabFlashClient;
  /** 下载标签卡的注入缝；默认用 Blob 触发浏览器下载。 */
  readonly onDownloadLabels?: (fileName: string, html: string) => void;
}

export interface BoardLabPanel {
  render(): void;
  setVisible(visible: boolean): void;
  destroy(): void;
}

interface ModeInfo {
  readonly label: string;
  readonly hint: string;
  readonly roles: readonly string[];
  readonly disabled: readonly number[];
  /** LED 下方的一行说明，从左到右对应 D13..D9。 */
  readonly ledNotes: readonly string[];
  /** 按钮是否是“点一下切换 0/1”的开关模式（逻辑门与全加器）。 */
  readonly toggle: boolean;
}

const LED_WEIGHTS: readonly string[] = ['16', '8', '4', '2', '1'];

const LONG_PRESS_MS = 1200;

const MODE_INFO: Readonly<Record<LabMode, ModeInfo>> = {
  gates: {
    label: '逻辑门',
    hint: '点击任意按钮切换它的输入电平（1 再点回 0）。输出固定为：D13 = 0 AND 1，D12 = 2 OR 3，D11 = NOT 4，D10 = NAND(5,6)，D9 = 7 XOR 8。空闲全 0 时 D11、D10 亮。',
    roles: ['AND A', 'AND B', 'OR A', 'OR B', 'NOT', 'NAND A', 'NAND B', 'XOR A', 'XOR B'],
    disabled: [],
    ledNotes: LED_WEIGHTS,
    toggle: true,
  },
  'full-adder': {
    label: '全加器',
    hint: '点击按钮 0、1、2 分别切换输入 A、B、Cin（1 再点回 0）。五盏灯从左到右显示：D13=A，D12=B，D11=Cin，D10=Cout，D9=Sum；其中 Sum = A XOR B XOR Cin，Cout 为多数进位。按钮 3–8 未使用。',
    roles: ['A', 'B', 'CIN', '未用', '未用', '未用', '未用', '未用', '未用'],
    disabled: [3, 4, 5, 6, 7, 8],
    ledNotes: ['A', 'B', 'CIN', 'COUT', 'SUM'],
    toggle: true,
  },
  counter: {
    label: '计数器',
    hint: '短按任意按钮一次，计数加 1（0–31 循环）；按住 8 号按钮约 1.2 秒清零。LED 显示 5 位二进制计数。',
    roles: ['+1', '+1', '+1', '+1', '+1', '+1', '+1', '+1', '+1 · 长按清零'],
    disabled: [],
    ledNotes: LED_WEIGHTS,
    toggle: false,
  },
  adder: {
    label: '两步加法器',
    hint: '按钮 1–4 切换当前加数的二进制位（1/2/4/8）。按最左边按钮 0 确认第一个加数 A，再输入第二个加数 B（此时 D13 闪烁），再按 0 显示 A+B（5 位，0–30）；再按 0 清零。',
    roles: ['确认 / 清零', '位 1', '位 2', '位 4', '位 8', '未用', '未用', '未用', '未用'],
    disabled: [5, 6, 7, 8],
    ledNotes: LED_WEIGHTS,
    toggle: false,
  },
  calculator: {
    label: '计算器',
    hint: '按钮 0–3 切换当前操作数的二进制位（1/2/4/8）；按钮 4 是 =（输入 A 或结果状态下为清零）；按钮 5–8 是 +、−、×、÷。输入 B 时 D13 闪烁；结果为负、超过 31 或除以 0 时五灯闪烁，按任意键清除。',
    roles: ['位 1', '位 2', '位 4', '位 8', '= / 清零', '+', '−', '×', '÷'],
    disabled: [],
    ledNotes: LED_WEIGHTS,
    toggle: false,
  },
};

const OPERATOR_SYMBOL: Readonly<Record<LabOperator, string>> = {
  add: '+',
  sub: '−',
  mul: '×',
  div: '÷',
};

const ERROR_TEXT: Readonly<Record<LabError, string>> = {
  negative: '结果为负，5 位 LED 只能显示 0–31',
  overflow: '结果超过 31',
  'divide-zero': '除数不能为 0',
};

/**
 * 生成一张自包含的打印标签 / 展台对照卡。
 *
 * 返回的是完整 HTML（内联样式，无外部资源），既可以直接用浏览器打印，也可以
 * 在展台上贴着看按钮各模式的分工和 LED 权值；这样「标签打印稿」也是软件里的
 * 一个功能，而不是仓库外的一张静态图片。
 */
export function boardLabelSheetHtml(): string {
  const ledCells = [4, 3, 2, 1, 0]
    .map((bit) => `<td><b>D${9 + bit}</b><br>${1 << bit}</td>`)
    .join('');
  const buttonHeads = Array.from({ length: 9 }, (_, index) => `<th>${index}</th>`).join('');
  const modeRows = LAB_MODES.map((id) => {
    const info = MODE_INFO[id];
    const cells = Array.from({ length: 9 }, (_, index) => {
      const label = info.disabled.includes(index) ? '—' : (info.roles[index] ?? '');
      return `<td>${label}</td>`;
    }).join('');
    return `<tr><th class="mode">${info.label}</th>${cells}</tr>`;
  }).join('\n');
  const hints = LAB_MODES.map(
    (id) => `<li><b>${MODE_INFO[id].label}</b>：${MODE_INFO[id].hint}</li>`,
  ).join('\n');
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>逻辑工坊 · 开发板实验室标签卡</title>
<style>
  @page { size: A4 portrait; margin: 12mm; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 16px 20px; color: #111; background: #fff; font: 13px/1.5 system-ui, "Microsoft YaHei", "PingFang SC", sans-serif; }
  h1 { margin: 0 0 2px; font-size: 20px; letter-spacing: 0.06em; }
  .sub { margin: 0 0 12px; color: #444; font-size: 12px; }
  h2 { margin: 14px 0 6px; padding-bottom: 3px; border-bottom: 1px solid #222; font-size: 14px; }
  table { width: 100%; border-collapse: collapse; margin: 4px 0 8px; font-size: 12px; }
  th, td { border: 1px solid #444; padding: 4px 5px; text-align: center; vertical-align: middle; }
  th { background: #eee; font-weight: 600; }
  th.mode { text-align: left; white-space: nowrap; background: #f5f5f5; }
  .leds td { font-size: 13px; }
  .note { margin: 4px 0 0; font-size: 11.5px; color: #333; }
  ol { margin: 4px 0 0 20px; padding: 0; }
  li { margin: 2px 0; font-size: 12px; }
  .print { margin-top: 12px; padding: 6px 12px; border: 1px solid #111; background: #fff; color: #111; font: inherit; cursor: pointer; }
  @media print { .print { display: none; } body { padding: 0; } }
</style>
</head>
<body>
<h1>逻辑工坊 · 开发板实验室</h1>
<p class="sub">9 个按钮（左→右 0–8）· 5 个 LED（左→右 D13–D9）· 与实物板对照的快速标签卡</p>
<h2>LED 与引脚</h2>
<table class="leds"><tr>${ledCells}</tr></table>
<table>
  <tr><th>按钮</th>${buttonHeads}</tr>
  <tr><th class="mode">引脚</th>${Array.from({ length: 9 }, (_, index) => `<td>D${index}</td>`).join('')}</tr>
  ${modeRows}
</table>
<p class="note">接线：按钮一端接 D0–D8、另一端接 GND，启用内部上拉（按下读到 LOW，程序里按“按下 = 1”处理）；LED 由 D9–D13 高电平点亮，D9 权值 1（最右）……D13 权值 16（最左）。D0/D1 同时是 Uno 的串口脚，烧录时不要按按钮 0/1。</p>
<h2>各模式玩法</h2>
<ol>
${hints}
</ol>
<p class="note">软件内路径：章节地图 → 开发板实验室；可在页面底部选择串口，把当前模式的固件通过本地桥烧录到 Uno。</p>
<button class="print" type="button" onclick="window.print()">打印这张标签卡</button>
</body>
</html>
`;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function option(value: string, label: string): HTMLOptionElement {
  const node = document.createElement('option');
  node.value = value;
  node.textContent = label;
  return node;
}

function describe(lab: LabSnapshot): { phase: string; detail: string } {
  switch (lab.mode) {
    case 'gates': {
      const inputs = lab.gateInputs.map((on, index) => `${index}=${on ? 1 : 0}`).join(' ');
      return { phase: '组合逻辑输入', detail: `输入：${inputs}` };
    }
    case 'full-adder': {
      const a = lab.fullAdderInputs[0] === true ? 1 : 0;
      const b = lab.fullAdderInputs[1] === true ? 1 : 0;
      const cin = lab.fullAdderInputs[2] === true ? 1 : 0;
      const sum = lab.bits & 1;
      const cout = (lab.bits >> 1) & 1;
      return {
        phase: '全加器',
        detail: `A=${a}，B=${b}，Cin=${cin} → Sum=${sum}，Cout=${cout}`,
      };
    }
    case 'counter':
      return { phase: '计数值', detail: `当前计数 ${lab.value ?? 0}（0–31）` };
    case 'adder': {
      if (lab.phase === 'input-a') {
        return {
          phase: '输入第一个加数 A',
          detail: `A = ${lab.current}；按最左按钮 0 确认并进入输入 B`,
        };
      }
      if (lab.phase === 'input-b') {
        return {
          phase: '输入第二个加数 B',
          detail: `A = ${lab.first}，B = ${lab.current}；D13 闪烁，再按按钮 0 显示结果`,
        };
      }
      return {
        phase: '加法结果',
        detail: `${lab.first} + ${lab.current} = ${lab.result ?? 0}；按按钮 0 清零`,
      };
    }
    case 'calculator': {
      const symbol = lab.operator === null ? '?' : OPERATOR_SYMBOL[lab.operator];
      if (lab.phase === 'input-a') {
        return { phase: '输入第一个操作数 A', detail: `A = ${lab.current}` };
      }
      if (lab.phase === 'input-b') {
        return {
          phase: '输入第二个操作数 B',
          detail: `${lab.first} ${symbol} B = ?（B = ${lab.current}）；D13 闪烁`,
        };
      }
      if (lab.phase === 'error') {
        const reason = lab.error === null ? '无法计算' : ERROR_TEXT[lab.error];
        return {
          phase: '错误',
          detail: `${lab.first} ${symbol} ${lab.current}：${reason}；按任意按钮清零`,
        };
      }
      return {
        phase: '运算结果',
        detail: `${lab.first} ${symbol} ${lab.current} = ${lab.result ?? 0}`,
      };
    }
  }
}

export function mountBoardLab(root: HTMLElement, options: BoardLabOptions = {}): BoardLabPanel {
  const lab = new BoardLab('gates');
  const client: LabFlashClient = options.flashClient ?? new FlashClient();
  let visible = false;

  const wrap = el('section', 'lab');
  root.append(wrap);

  // ------------------------------------------------------------------ 标题 --
  const head = el('header', 'lab-head');
  const heading = el('div', 'lab-heading');
  const h2 = el('h2', undefined, '开发板实验室');
  const sub = el(
    'p',
    'lab-sub',
    '9 个按钮（左→右 0–8）· 5 个 LED（左→右 D13–D9）· 与实物板相同的五个演示模式；也可以把当前模式烧录到 Uno。',
  );
  heading.append(h2, sub);

  const tabs = el('div', 'lab-modes');
  tabs.setAttribute('role', 'tablist');
  const tabButtons = new Map<LabMode, HTMLButtonElement>();
  for (const id of LAB_MODES) {
    const btn = el('button', 'lab-mode', MODE_INFO[id].label);
    btn.type = 'button';
    btn.dataset.mode = id;
    btn.setAttribute('role', 'tab');
    btn.addEventListener('click', () => {
      if (lab.mode === id) return;
      cancelInteractions();
      lab.setMode(id);
      render();
    });
    tabButtons.set(id, btn);
    tabs.append(btn);
  }
  const resetButton = el('button', 'lab-reset', '重置当前模式');
  resetButton.type = 'button';
  resetButton.addEventListener('click', () => {
    cancelInteractions();
    lab.reset();
    render();
  });
  const labelsButton = el('button', 'lab-reset lab-labels', '下载标签卡');
  labelsButton.type = 'button';
  labelsButton.title = '下载一张可打印的按钮 / LED 对照标签卡（HTML）';
  labelsButton.addEventListener('click', () => {
    const fileName = 'board-labels.html';
    const html = boardLabelSheetHtml();
    if (options.onDownloadLabels !== undefined) {
      options.onDownloadLabels(fileName, html);
      return;
    }
    try {
      const url = URL.createObjectURL(new Blob([html], { type: 'text/html;charset=utf-8' }));
      const link = document.createElement('a');
      link.href = url;
      link.download = fileName;
      link.click();
      URL.revokeObjectURL(url);
    } catch {
      // 浏览器拒绝下载时静默忽略；页面里的实验室本身仍然可用。
    }
  });
  head.append(heading, tabs, resetButton, labelsButton);
  wrap.append(head);

  const hint = el('p', 'lab-hint');
  wrap.append(hint);

  // ------------------------------------------------------------------ 板面 --
  const board = el('section', 'lab-board');
  board.setAttribute('aria-label', '虚拟开发板');

  const ledRow = el('div', 'lab-leds');
  const ledEls = new Map<number, HTMLDivElement>();
  const ledNoteEls = new Map<number, HTMLSpanElement>();
  for (let bit = 4; bit >= 0; --bit) {
    const unit = el('div', 'lab-led-unit');
    const port = el('span', 'lab-led-port', `D${9 + bit}`);
    const lamp = el('div', 'lab-led');
    lamp.dataset.bit = String(bit);
    const weight = el('span', 'lab-led-weight', String(1 << bit));
    unit.append(port, lamp, weight);
    ledRow.append(unit);
    ledEls.set(bit, lamp);
    ledNoteEls.set(bit, weight);
  }

  const readout = el('div', 'lab-readout');
  const readoutBits = el('span', 'lab-readout-bits');
  const readoutValue = el('span', 'lab-readout-value');
  readout.append(el('span', 'lab-readout-label', 'LED'), readoutBits, readoutValue);

  const status = el('div', 'lab-status');
  const phaseLine = el('div', 'lab-phase');
  const detailLine = el('div', 'lab-detail');
  status.append(phaseLine, detailLine);
  status.setAttribute('role', 'status');
  status.setAttribute('aria-live', 'polite');

  const keys = el('div', 'lab-keys');
  const keyEntries: Array<{
    readonly index: number;
    readonly button: HTMLButtonElement;
    readonly role: HTMLSpanElement;
    readonly state: HTMLSpanElement;
  }> = [];

  let keyHoldTimer: number | null = null;
  let pointerHoldTimer: number | null = null;
  let pointerHoldFired = false;
  let suppressClick = false;

  const clearKeyHold = (): void => {
    if (keyHoldTimer !== null) {
      window.clearTimeout(keyHoldTimer);
      keyHoldTimer = null;
    }
  };
  const clearPointerHold = (): void => {
    if (pointerHoldTimer !== null) {
      window.clearTimeout(pointerHoldTimer);
      pointerHoldTimer = null;
    }
  };
  const cancelInteractions = (): void => {
    clearKeyHold();
    clearPointerHold();
    pointerHoldFired = false;
    suppressClick = false;
    for (const entry of keyEntries) entry.button.classList.remove('is-down');
  };

  for (let index = 0; index < 9; ++index) {
    const btn = el('button', 'lab-key');
    btn.type = 'button';
    btn.dataset.button = String(index);
    const idx = el('span', 'lab-key-index', String(index));
    const role = el('span', 'lab-key-role');
    const state = el('span', 'lab-key-state');
    btn.append(idx, role, state);

    btn.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || btn.disabled) return;
      btn.classList.add('is-down');
      suppressClick = false;
      if (lab.mode === 'counter' && index === 8) {
        clearPointerHold();
        pointerHoldFired = false;
        pointerHoldTimer = window.setTimeout(() => {
          pointerHoldTimer = null;
          pointerHoldFired = true;
          lab.longPress(8);
          render();
        }, LONG_PRESS_MS);
      }
    });
    const endPointer = (): void => {
      btn.classList.remove('is-down');
      if (pointerHoldTimer !== null) {
        window.clearTimeout(pointerHoldTimer);
        pointerHoldTimer = null;
      }
    };
    btn.addEventListener('pointerup', () => {
      const fired = pointerHoldFired;
      pointerHoldFired = false;
      endPointer();
      if (fired) {
        suppressClick = true;
        window.setTimeout(() => {
          suppressClick = false;
        }, 0);
      }
    });
    btn.addEventListener('pointerleave', () => {
      endPointer();
      pointerHoldFired = false;
    });
    btn.addEventListener('pointercancel', () => {
      endPointer();
      pointerHoldFired = false;
    });
    btn.addEventListener('click', () => {
      if (btn.disabled) return;
      if (suppressClick) {
        suppressClick = false;
        return;
      }
      lab.press(index);
      render();
    });

    keyEntries.push({ index, button: btn, role, state });
    keys.append(btn);
  }

  board.append(ledRow, readout, status, keys);
  wrap.append(board);

  // --------------------------------------------------------------- 烧录区 --
  const flashSection = el('section', 'lab-flash');
  const flashHead = el('div', 'lab-flash-head');
  const flashTitle = el('h3', undefined, '烧录到实物板（Uno）');
  const flashMode = el('span', 'lab-flash-mode');
  flashHead.append(flashTitle, flashMode);

  const flashNote = el(
    'p',
    'lab-flash-note',
    '通过本地桥把当前模式的固件烧录到插在电脑上的 Uno（9 按钮 / 5 只 LED）。需要本地桥正在运行（pnpm dev 或 node tools/arduino-bridge.mjs）。「烧录五模式总控固件」一次写入全部模式：复位时按住按钮 5/6/7/8 分别选择全加器/计数器/两步加法器/计算器，不按则默认逻辑门。',
  );

  const flashControls = el('div', 'lab-flash-controls');
  const portSelect = el('select', 'flash-input lab-flash-port');
  portSelect.setAttribute('aria-label', '串口');
  portSelect.replaceChildren(option('', '点击刷新串口'));
  portSelect.disabled = true;
  let portsAvailable = false;
  const refreshButton = el('button', 'flash-button lab-flash-refresh', '刷新串口');
  refreshButton.type = 'button';
  const flashButton = el('button', 'flash-button flash-primary lab-flash-go', '烧录当前模式');
  flashButton.type = 'button';
  const totalButton = el('button', 'flash-button lab-flash-total', '烧录五模式总控固件');
  totalButton.type = 'button';
  totalButton.title = '一次烧录五个模式；复位时按住按钮 5/6/7/8 分别选择全加器/计数器/两步加法器/计算器';
  flashControls.append(portSelect, refreshButton, flashButton, totalButton);

  const flashStatus = el('p', 'flash-note lab-flash-status');
  flashStatus.dataset.tone = 'info';
  flashStatus.textContent = '尚未检查本地桥。';
  const flashLog = el('pre', 'flash-log lab-flash-log');
  flashLog.hidden = true;

  flashSection.append(flashHead, flashNote, flashControls, flashStatus, flashLog);
  wrap.append(flashSection);

  let flashBusy = false;

  const setFlashStatus = (text: string, tone: 'info' | 'good' | 'bad' | 'warn'): void => {
    flashStatus.textContent = text;
    flashStatus.dataset.tone = tone;
  };

  const syncFlashControls = (): void => {
    refreshButton.disabled = flashBusy;
    flashButton.disabled = flashBusy;
    totalButton.disabled = flashBusy;
    portSelect.disabled = flashBusy || !portsAvailable;
  };

  const fillPorts = (health: BridgeHealth): void => {
    const previous = portSelect.value;
    portSelect.replaceChildren();
    if (!health.ok || health.ports.length === 0) {
      portsAvailable = false;
      portSelect.append(option('', health.ok ? '未发现可用串口' : '本地桥不可用'));
      syncFlashControls();
      return;
    }
    portsAvailable = true;
    for (const port of health.ports) {
      const label = port.label === port.address ? port.address : `${port.label} (${port.address})`;
      portSelect.append(option(port.address, label));
    }
    portSelect.value = health.ports.some((port) => port.address === previous)
      ? previous
      : health.ports[0]!.address;
    syncFlashControls();
  };

  const checkBridge = async (): Promise<BridgeHealth> => {
    setFlashStatus('正在检查本地桥…', 'info');
    let health: BridgeHealth;
    try {
      health = await client.health();
    } catch {
      health = { ok: false, cli: null, core: false, ports: [], error: NO_BRIDGE };
    }
    fillPorts(health);
    if (!health.ok) {
      setFlashStatus(health.error ?? NO_BRIDGE, 'bad');
    } else if (health.ports.length === 0) {
      setFlashStatus('本地桥正常，但没有发现串口：确认开发板已通过 USB 连接。', 'warn');
    } else {
      setFlashStatus(`本地桥就绪，发现 ${health.ports.length} 个串口。`, 'good');
    }
    return health;
  };

  refreshButton.addEventListener('click', () => {
    if (flashBusy) return;
    flashBusy = true;
    syncFlashControls();
    void checkBridge().finally(() => {
      flashBusy = false;
      syncFlashControls();
    });
  });

  const startFlash = (target: 'current' | 'total'): void => {
    if (flashBusy) return;
    flashBusy = true;
    syncFlashControls();
    void (async () => {
      try {
        const health = await checkBridge();
        if (!health.ok) return;
        const port = portSelect.value;
        if (health.ports.length === 0 || port === '') return;
        const sketch = target === 'total' ? LAB_TOTAL_SKETCH : LAB_SKETCHES[lab.mode];
        const label = target === 'total' ? LAB_TOTAL_SKETCH.title : MODE_INFO[lab.mode].label;
        setFlashStatus(`正在编译并烧录「${label}」到 ${port}…`, 'info');
        flashLog.hidden = true;
        flashLog.textContent = '';
        let result: BridgeBuild;
        try {
          result = await client.flash({
            name: sketch.name,
            sketch: sketch.source,
            fqbn: 'arduino:avr:uno',
            port,
          });
        } catch {
          setFlashStatus(NO_BRIDGE, 'bad');
          return;
        }
        const logText = result.log.trim();
        if (logText !== '' || result.error !== undefined) {
          flashLog.textContent = logText !== '' ? logText : (result.error ?? '');
          flashLog.hidden = false;
        }
        if (result.ok) {
          const sizes =
            result.flashBytes === null
              ? ''
              : `（Flash ${result.flashBytes} B${result.ramBytes === null ? '' : ` / RAM ${result.ramBytes} B`}）`;
          setFlashStatus(`已把「${label}」烧录到 ${port}${sizes}。`, 'good');
        } else {
          setFlashStatus(result.error ?? '烧录失败：请查看下方编译与上传日志。', 'bad');
        }
      } finally {
        flashBusy = false;
        syncFlashControls();
      }
    })();
  };

  flashButton.addEventListener('click', () => startFlash('current'));
  totalButton.addEventListener('click', () => startFlash('total'));

  // ---------------------------------------------------------------- 键盘 -----
  const typingTarget = (target: EventTarget | null): boolean => {
    if (!(target instanceof HTMLElement)) return false;
    const tag = target.tagName;
    return tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || target.isContentEditable;
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!visible) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (typingTarget(event.target)) return;
    if (event.key.length !== 1 || event.key < '0' || event.key > '8') return;
    const index = Number(event.key);
    if (MODE_INFO[lab.mode].disabled.includes(index)) return;
    event.preventDefault();
    if (event.repeat) return;
    if (lab.mode === 'counter' && index === 8) {
      clearKeyHold();
      keyHoldTimer = window.setTimeout(() => {
        keyHoldTimer = null;
        lab.longPress(8);
        render();
      }, LONG_PRESS_MS);
    }
    lab.press(index);
    render();
  };

  const onKeyUp = (event: KeyboardEvent): void => {
    if (event.key === '8') clearKeyHold();
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', cancelInteractions);

  // ------------------------------------------------------------------ 渲染 --
  const ledString = (bits: number): string => {
    let out = '';
    for (let bit = 4; bit >= 0; --bit) out += (bits & (1 << bit)) !== 0 ? '1' : '0';
    return out;
  };

  function render(): void {
    const snap = lab.snapshot();
    const info = MODE_INFO[lab.mode];
    for (const [id, btn] of tabButtons) {
      const active = id === lab.mode;
      btn.setAttribute('aria-pressed', String(active));
      btn.classList.toggle('lab-mode--active', active);
    }
    hint.textContent = info.hint;
    for (const [bit, noteEl] of ledNoteEls) {
      noteEl.textContent = info.ledNotes[4 - bit] ?? '';
    }

    for (const [bit, lamp] of ledEls) {
      const on = (snap.bits & (1 << bit)) !== 0;
      const blink = (snap.blinkBits & (1 << bit)) !== 0;
      lamp.classList.toggle('lab-led--on', on);
      lamp.classList.toggle('lab-led--blink', blink);
      const state = blink ? '闪烁' : on ? '亮' : '灭';
      lamp.setAttribute('aria-label', `D${9 + bit} ${state}`);
    }

    readoutBits.textContent = `D13..D9  ${ledString(snap.bits)}`;
    if (snap.mode === 'full-adder') {
      readoutValue.textContent = `SUM=${snap.bits & 1} COUT=${(snap.bits >> 1) & 1}`;
    } else {
      readoutValue.textContent = snap.value === null ? '错误' : `= ${snap.value}`;
    }
    const text = describe(snap);
    phaseLine.textContent = text.phase;
    detailLine.textContent = text.detail;
    status.dataset.phase = snap.phase;

    const toggleInputs = info.toggle
      ? snap.mode === 'full-adder'
        ? snap.fullAdderInputs
        : snap.gateInputs
      : null;
    for (const entry of keyEntries) {
      const role = info.roles[entry.index] ?? '';
      entry.role.textContent = role;
      const disabled = info.disabled.includes(entry.index);
      entry.button.disabled = disabled;
      const high = toggleInputs?.[entry.index] === true;
      entry.button.classList.toggle('lab-key--high', high);
      if (toggleInputs !== null) {
        entry.state.hidden = false;
        entry.state.textContent = high ? '1' : '0';
        entry.button.setAttribute('aria-pressed', String(high));
      } else {
        entry.state.hidden = true;
        entry.state.textContent = '';
        entry.button.removeAttribute('aria-pressed');
      }
      const label = disabled ? `按钮 ${entry.index}：此模式未使用` : `按钮 ${entry.index}：${role}`;
      entry.button.setAttribute('aria-label', label);
      entry.button.title = label;
    }

    const sketch = LAB_SKETCHES[lab.mode];
    flashMode.textContent = `当前模式：${info.label} · ${sketch.name}.ino`;
  }

  render();

  return {
    render,
    setVisible(next: boolean): void {
      visible = next;
      if (!next) cancelInteractions();
    },
    destroy(): void {
      cancelInteractions();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', cancelInteractions);
      wrap.remove();
    },
  };
}
