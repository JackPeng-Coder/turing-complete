// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import type { BridgeBuild, BridgeHealth, SketchRequest } from '../../src/flash/client';
import { mountBoardLab, type LabFlashClient } from '../../src/ui/boardLab';

interface StubClient extends LabFlashClient {
  readonly calls: Array<SketchRequest & { readonly port: string }>;
}

function stubClient(options: {
  readonly health: BridgeHealth;
  readonly build: BridgeBuild;
}): StubClient {
  const calls: Array<SketchRequest & { readonly port: string }> = [];
  return {
    calls,
    health: async () => options.health,
    flash: async (request) => {
      calls.push(request);
      return options.build;
    },
  };
}

const healthOk: BridgeHealth = {
  ok: true,
  cli: '1.5.0',
  core: true,
  ports: [{ address: 'COM3', label: 'WCH CH340' }],
};

const buildOk: BridgeBuild = {
  ok: true,
  code: 0,
  log: 'Sketch uses 1234 bytes (3%) of program storage space.',
  flashBytes: 1234,
  ramBytes: 50,
};

function mount(client: LabFlashClient = stubClient({ health: healthOk, build: buildOk })): {
  root: HTMLElement;
  panel: ReturnType<typeof mountBoardLab>;
} {
  const root = document.createElement('div');
  document.body.append(root);
  const panel = mountBoardLab(root, { flashClient: client });
  return { root, panel };
}

const button = (root: HTMLElement, index: number): HTMLButtonElement =>
  root.querySelector<HTMLButtonElement>(`.lab-key[data-button="${index}"]`)!;

const modeTab = (root: HTMLElement, mode: string): HTMLButtonElement =>
  root.querySelector<HTMLButtonElement>(`.lab-mode[data-mode="${mode}"]`)!;

const led = (root: HTMLElement, bit: number): HTMLElement =>
  root.querySelector<HTMLElement>(`.lab-led[data-bit="${bit}"]`)!;

const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 15));

describe('board lab panel: virtual board', () => {
  it('renders 5 LEDs, 9 buttons and the five modes; clicking gate buttons updates LEDs', () => {
    const { root, panel } = mount();
    expect(root.querySelector('h2')?.textContent).toBe('开发板实验室');
    expect(root.querySelectorAll('.lab-mode')).toHaveLength(5);
    expect(root.querySelectorAll('.lab-key')).toHaveLength(9);
    expect(root.querySelectorAll('.lab-led')).toHaveLength(5);
    expect(root.querySelectorAll('.lab-led--on')).toHaveLength(2); // D11 + D10 at idle
    expect(root.querySelector('.lab-readout-bits')?.textContent).toContain('00110');
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 6');
    expect(modeTab(root, 'gates').getAttribute('aria-pressed')).toBe('true');

    button(root, 0).click();
    expect(button(root, 0).classList.contains('lab-key--high')).toBe(true);
    expect(button(root, 0).querySelector('.lab-key-state')?.textContent).toBe('1');
    expect(root.querySelectorAll('.lab-led--on')).toHaveLength(2); // AND not yet satisfied
    button(root, 1).click();
    expect(root.querySelectorAll('.lab-led--on')).toHaveLength(3);
    expect(led(root, 4).classList.contains('lab-led--on')).toBe(true); // D13 on
    expect(root.querySelector('.lab-readout-bits')?.textContent).toContain('10110');
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 22');

    panel.destroy();
    root.remove();
  });

  it('full-adder mode toggles A/B/Cin and shows A, B, Cin, Cout and Sum on the five LEDs', () => {
    const { root, panel } = mount();
    modeTab(root, 'full-adder').click();
    expect(root.querySelector('.lab-phase')?.textContent).toBe('全加器');
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('SUM=0 COUT=0');
    expect(button(root, 3).disabled).toBe(true);
    expect(root.querySelectorAll('.lab-led--on')).toHaveLength(0);

    button(root, 0).click(); // A = 1
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('SUM=1 COUT=0');
    expect(root.querySelector('.lab-detail')?.textContent).toContain('A=1，B=0，Cin=0 → Sum=1，Cout=0');
    expect(led(root, 4).classList.contains('lab-led--on')).toBe(true); // D13=A
    expect(led(root, 0).classList.contains('lab-led--on')).toBe(true); // D9=Sum
    expect(button(root, 0).classList.contains('lab-key--high')).toBe(true);

    button(root, 1).click(); // A=1, B=1 -> Sum=0, Cout=1
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('SUM=0 COUT=1');
    expect(led(root, 3).classList.contains('lab-led--on')).toBe(true); // D12=B
    expect(led(root, 1).classList.contains('lab-led--on')).toBe(true); // D10=Cout
    expect(led(root, 0).classList.contains('lab-led--on')).toBe(false); // D9=Sum off

    button(root, 2).click(); // A=1, B=1, Cin=1 -> Sum=1, Cout=1
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('SUM=1 COUT=1');
    expect(led(root, 2).classList.contains('lab-led--on')).toBe(true); // D11=Cin
    expect(root.querySelector('.lab-flash-mode')?.textContent).toContain('lab_full_adder.ino');

    panel.destroy();
    root.remove();
  });

  it('counter mode increments by one and long-pressing button 8 clears the count', () => {
    vi.useFakeTimers();
    try {
      const { root, panel } = mount();
      modeTab(root, 'counter').click();
      expect(root.querySelector('.lab-phase')?.textContent).toBe('计数值');
      button(root, 0).click();
      expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 1');
      button(root, 8).click();
      expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 2');

      const key8 = button(root, 8);
      key8.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
      vi.advanceTimersByTime(1200);
      expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 0');
      key8.dispatchEvent(new MouseEvent('pointerup', { button: 0, bubbles: true }));
      key8.click(); // suppressed after the long press
      expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 0');
      vi.runAllTimers();

      // A short press increments on click after release.
      key8.dispatchEvent(new MouseEvent('pointerdown', { button: 0, bubbles: true }));
      vi.advanceTimersByTime(300);
      key8.dispatchEvent(new MouseEvent('pointerup', { button: 0, bubbles: true }));
      key8.click();
      expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 1');

      panel.destroy();
      root.remove();
    } finally {
      vi.useRealTimers();
    }
  });

  it('two-step adder uses button 0 to confirm A, blink D13 while waiting for B, show sum and clear', () => {
    const { root, panel } = mount();
    modeTab(root, 'adder').click();
    expect(root.querySelector('.lab-phase')?.textContent).toBe('输入第一个加数 A');
    expect(button(root, 5).disabled).toBe(true);
    expect(button(root, 8).disabled).toBe(true);

    button(root, 1).click(); // bit 1
    button(root, 2).click(); // bit 2 -> A = 3
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 3');
    button(root, 0).click(); // confirm A
    expect(root.querySelector('.lab-phase')?.textContent).toBe('输入第二个加数 B');
    expect(led(root, 4).classList.contains('lab-led--blink')).toBe(true);
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 0');

    button(root, 3).click(); // B = 4
    button(root, 0).click(); // sum
    expect(root.querySelector('.lab-phase')?.textContent).toBe('加法结果');
    expect(root.querySelector('.lab-detail')?.textContent).toContain('3 + 4 = 7');
    expect(root.querySelector('.lab-readout-bits')?.textContent).toContain('00111');
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 7');
    expect(led(root, 4).classList.contains('lab-led--blink')).toBe(false);
    expect(root.querySelectorAll('.lab-led--on')).toHaveLength(3);

    button(root, 0).click(); // clear
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 0');
    expect(root.querySelector('.lab-phase')?.textContent).toBe('输入第一个加数 A');

    panel.destroy();
    root.remove();
  });

  it('calculator mode computes 3+4 and shows error blink for 8*4 then clears on any key', () => {
    const { root, panel } = mount();
    modeTab(root, 'calculator').click();
    button(root, 0).click(); // 1
    button(root, 1).click(); // 2 -> A=3
    button(root, 5).click(); // +
    expect(led(root, 4).classList.contains('lab-led--blink')).toBe(true);
    button(root, 2).click(); // 4
    button(root, 4).click(); // =
    expect(root.querySelector('.lab-phase')?.textContent).toBe('运算结果');
    expect(root.querySelector('.lab-detail')?.textContent).toContain('3 + 4 = 7');
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 7');

    root.querySelector<HTMLButtonElement>('.lab-reset')!.click();
    button(root, 3).click(); // 8
    button(root, 7).click(); // *
    button(root, 2).click(); // 4 -> 32 overflows
    button(root, 4).click();
    expect(root.querySelector('.lab-phase')?.textContent).toBe('错误');
    expect(root.querySelector('.lab-detail')?.textContent).toContain('结果超过 31');
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('错误');
    expect(root.querySelectorAll('.lab-led--blink')).toHaveLength(5);
    button(root, 0).click(); // any key clears
    expect(root.querySelector('.lab-phase')?.textContent).toBe('输入第一个操作数 A');
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 0');

    panel.destroy();
    root.remove();
  });

  it('downloads a printable label card covering the pin map and every mode', () => {
    const downloads: Array<{ fileName: string; html: string }> = [];
    const root = document.createElement('div');
    document.body.append(root);
    const panel = mountBoardLab(root, {
      flashClient: stubClient({ health: healthOk, build: buildOk }),
      onDownloadLabels: (fileName, html) => downloads.push({ fileName, html }),
    });
    root.querySelector<HTMLButtonElement>('.lab-labels')!.click();
    expect(downloads).toHaveLength(1);
    expect(downloads[0]!.fileName).toBe('board-labels.html');
    const html = downloads[0]!.html;
    expect(html).toContain('逻辑工坊 · 开发板实验室');
    expect(html).toContain('AND A');
    expect(html).toContain('全加器');
    expect(html).toContain('CIN');
    expect(html).toContain('D13');
    expect(html).toContain('window.print()');
    panel.destroy();
    root.remove();
  });

  it('keyboard digits 0..8 work only while the panel is visible', () => {
    const { root, panel } = mount();
    modeTab(root, 'counter').click();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '0' }));
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 0'); // hidden

    panel.setVisible(true);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '0' }));
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 1');
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '8', repeat: true }));
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 1');

    panel.setVisible(false);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '1' }));
    expect(root.querySelector('.lab-readout-value')?.textContent).toBe('= 1');

    panel.destroy();
    root.remove();
  });
});

describe('board lab panel: flashing from the bridge', () => {
  it('refreshes ports and flashes the current mode sketch as Uno firmware', async () => {
    const client = stubClient({ health: healthOk, build: buildOk });
    const { root, panel } = mount(client);
    const port = root.querySelector<HTMLSelectElement>('.lab-flash-port')!;
    const status = root.querySelector<HTMLElement>('.lab-flash-status')!;
    expect(port.disabled).toBe(true);
    expect(root.querySelector('.lab-flash-mode')?.textContent).toContain('lab_gates.ino');

    root.querySelector<HTMLButtonElement>('.lab-flash-refresh')!.click();
    await flush();
    expect(port.disabled).toBe(false);
    expect(port.value).toBe('COM3');
    expect(status.dataset.tone).toBe('good');
    expect(status.textContent).toContain('本地桥就绪');

    root.querySelector<HTMLButtonElement>('.lab-flash-go')!.click();
    await flush();
    expect(client.calls).toHaveLength(1);
    expect(client.calls[0]).toMatchObject({
      name: 'lab_gates',
      fqbn: 'arduino:avr:uno',
      port: 'COM3',
    });
    expect(client.calls[0]!.sketch).toContain('逻辑门演示');
    expect(status.dataset.tone).toBe('good');
    expect(status.textContent).toContain('已把「逻辑门」烧录到 COM3');
    expect(status.textContent).toContain('1234');
    const log = root.querySelector<HTMLElement>('.lab-flash-log')!;
    expect(log.hidden).toBe(false);
    expect(log.textContent).toContain('Sketch uses 1234 bytes');

    modeTab(root, 'counter').click();
    expect(root.querySelector('.lab-flash-mode')?.textContent).toContain('lab_counter.ino');
    root.querySelector<HTMLButtonElement>('.lab-flash-go')!.click();
    await flush();
    expect(client.calls[1]!.name).toBe('lab_counter');
    expect(client.calls[1]!.sketch).toContain('按键计数器');

    root.querySelector<HTMLButtonElement>('.lab-flash-total')!.click();
    await flush();
    expect(client.calls[2]!.name).toBe('lab_all_modes');
    expect(client.calls[2]!.sketch).toContain('chooseMode');
    expect(client.calls[2]!.sketch).toContain('MODE_CALCULATOR');
    expect(status.textContent).toContain('已把「五模式总控固件」烧录到 COM3');

    panel.destroy();
    root.remove();
  });

  it('reports a missing bridge and a failed flash without throwing', async () => {
    const missing = stubClient({
      health: { ok: false, cli: null, core: false, ports: [], error: '连不上本地桥' },
      build: buildOk,
    });
    const first = mount(missing);
    first.root.querySelector<HTMLButtonElement>('.lab-flash-refresh')!.click();
    await flush();
    const status1 = first.root.querySelector<HTMLElement>('.lab-flash-status')!;
    expect(status1.dataset.tone).toBe('bad');
    expect(status1.textContent).toContain('连不上本地桥');
    expect(first.root.querySelector<HTMLSelectElement>('.lab-flash-port')!.disabled).toBe(true);
    first.panel.destroy();
    first.root.remove();

    const failing = stubClient({
      health: healthOk,
      build: { ok: false, code: 1, log: 'avrdude: stk500_recv(): programmer is not responding', flashBytes: null, ramBytes: null },
    });
    const second = mount(failing);
    second.root.querySelector<HTMLButtonElement>('.lab-flash-go')!.click();
    await flush();
    const status2 = second.root.querySelector<HTMLElement>('.lab-flash-status')!;
    expect(status2.dataset.tone).toBe('bad');
    expect(status2.textContent).toContain('烧录失败');
    const log2 = second.root.querySelector<HTMLElement>('.lab-flash-log')!;
    expect(log2.hidden).toBe(false);
    expect(log2.textContent).toContain('programmer is not responding');
    second.panel.destroy();
    second.root.remove();
  });
});
