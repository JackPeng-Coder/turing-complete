/**
 * 开发板实验室的纯状态机：与实物板 9 个按钮 / 5 个 LED 的四个演示模式一致。
 *
 * 这个模块不碰 DOM，也不认识引脚电平。它把“按了哪个按钮”翻译成 LED 的 5 位
 * 输出、当前处于哪个阶段，以及给界面读的文字之外的原始数值。界面与测试都只
 * 通过 `snapshot()` 读取它，因此下面这些规则可以脱离浏览器逐条验证。
 *
 * LED 位编号约定（与实物板相同）：
 *   bit0 = D9 = 1（最右） … bit4 = D13 = 16（最左）
 *   所以 `bits` 为 5 位整数：0..31。
 *
 * 每个模式对应一份 Arduino 草图（也内置在 `flash/labSketches.ts` 里）：
 *   - gates      : 0&1→D13，2|3→D12，!4→D11，!(5&6)→D10，7^8→D9；
 *   - full-adder : 按钮 0/1/2 切换 A、B、Cin；D13..D9 显示 A、B、Cin、Cout、Sum；
 *   - counter    : 任意按钮短按 +1（0..31 回绕），8 号按钮长按清零；
 *   - adder      : 按钮 1..4 切换当前加数位（1/2/4/8），按钮 0 依次
 *                  确认 A → 输入 B → 显示 A+B（0..30）→ 清零；
 *   - calculator : 按钮 0..3 切换当前操作数位，4 为 = / 清零，
 *                  5..8 为 + - × ÷；结果必须是 0..31，否则进入错误态，
 *                  错误态下按任意按钮清零。
 */

export type LabMode = 'gates' | 'full-adder' | 'counter' | 'adder' | 'calculator';

export const LAB_MODES: readonly LabMode[] = [
  'gates',
  'full-adder',
  'counter',
  'adder',
  'calculator',
];

export type LabOperator = 'add' | 'sub' | 'mul' | 'div';

export type LabError = 'negative' | 'overflow' | 'divide-zero';

export type LabPhase =
  | 'gates'
  | 'full-adder'
  | 'counter'
  | 'input-a'
  | 'input-b'
  | 'result'
  | 'error';

export interface LabSnapshot {
  readonly mode: LabMode;
  readonly phase: LabPhase;
  /** 应该常亮的 LED 位（bit0=D9 … bit4=D13）。 */
  readonly bits: number;
  /** 需要闪烁的 LED 位掩码（输入第二个数时 D13，错误时全部五盏）。 */
  readonly blinkBits: number;
  /** 当前读数对应的十进制值；错误状态或全加器模式没有可显示的十进制数，为 null。 */
  readonly value: number | null;
  /** gates 模式下 9 个虚拟“输入开关”的状态，其余模式全为 false。 */
  readonly gateInputs: readonly boolean[];
  /** full-adder 模式下 A、B、Cin 三个输入开关的状态，其余模式全为 false。 */
  readonly fullAdderInputs: readonly boolean[];
  /** 已保存的第一个加数 / 被操作数（0..31，链式运算可超过 15）。 */
  readonly first: number;
  /** 当前正在输入的加数 / 操作数（0..15），或计算后保留的第二个操作数。 */
  readonly current: number;
  /** calculator 模式当前运算符；其余阶段为 null。 */
  readonly operator: LabOperator | null;
  /** 已完成的结果（0..31）；未在结果阶段时为 null。 */
  readonly result: number | null;
  /** calculator 模式失败原因；不是错误态时为 null。 */
  readonly error: LabError | null;
}

interface CalcState {
  phase: Extract<LabPhase, 'input-a' | 'input-b' | 'result' | 'error'>;
  current: number;
  first: number;
  operator: LabOperator | null;
  result: number | null;
  error: LabError | null;
}

/** 把 9 个按钮的 `press` 事件映射到同一个状态机。 */
export class BoardLab {
  #mode: LabMode;

  // gates
  #gateInputs: boolean[] = new Array<boolean>(9).fill(false);

  // full-adder: A, B, Cin
  #fullAdderInputs: boolean[] = new Array<boolean>(3).fill(false);

  // counter
  #count = 0;

  // adder
  #adderPhase: Extract<LabPhase, 'input-a' | 'input-b' | 'result'> = 'input-a';
  #adderFirst = 0;
  #adderCurrent = 0;
  #adderResult: number | null = null;

  // calculator
  #calc: CalcState = BoardLab.#freshCalc();

  constructor(mode: LabMode = 'gates') {
    this.#mode = mode;
  }

  static #freshCalc(): CalcState {
    return {
      phase: 'input-a',
      current: 0,
      first: 0,
      operator: null,
      result: null,
      error: null,
    };
  }

  get mode(): LabMode {
    return this.#mode;
  }

  /** 切换模式会重置该模式的状态，像给实物板换了一份固件。 */
  setMode(mode: LabMode): void {
    this.#mode = mode;
    this.reset();
  }

  reset(): void {
    this.#gateInputs = new Array<boolean>(9).fill(false);
    this.#fullAdderInputs = new Array<boolean>(3).fill(false);
    this.#count = 0;
    this.#adderPhase = 'input-a';
    this.#adderFirst = 0;
    this.#adderCurrent = 0;
    this.#adderResult = null;
    this.#calc = BoardLab.#freshCalc();
  }

  /** 按下一个按钮一次。按钮编号 0..8 越界时忽略。 */
  press(button: number): void {
    if (!Number.isInteger(button) || button < 0 || button > 8) return;
    switch (this.#mode) {
      case 'gates':
        this.#gateInputs[button] = !this.#gateInputs[button];
        break;
      case 'full-adder':
        if (button <= 2) {
          this.#fullAdderInputs[button] = !this.#fullAdderInputs[button];
        }
        break;
      case 'counter':
        this.#count = (this.#count + 1) & 0x1f;
        break;
      case 'adder':
        this.#pressAdder(button);
        break;
      case 'calculator':
        this.#pressCalculator(button);
        break;
    }
  }

  /** 长按：只有 counter 模式的 8 号按钮有作用，清零计数。 */
  longPress(button: number): void {
    if (this.#mode !== 'counter' || button !== 8) return;
    this.#count = 0;
  }

  snapshot(): LabSnapshot {
    switch (this.#mode) {
      case 'gates': {
        const g = this.#gateInputs;
        const d13 = g[0] === true && g[1] === true;
        const d12 = g[2] === true || g[3] === true;
        const d11 = g[4] !== true;
        const d10 = !(g[5] === true && g[6] === true);
        const d9 = (g[7] === true) !== (g[8] === true);
        const bits = (d13 ? 16 : 0) | (d12 ? 8 : 0) | (d11 ? 4 : 0) | (d10 ? 2 : 0) | (d9 ? 1 : 0);
        return {
          mode: 'gates',
          phase: 'gates',
          bits,
          blinkBits: 0,
          value: bits,
          gateInputs: [...g],
          fullAdderInputs: this.#falseFullAdderInputs(),
          first: 0,
          current: 0,
          operator: null,
          result: null,
          error: null,
        };
      }
      case 'full-adder': {
        const a = this.#fullAdderInputs[0] === true;
        const b = this.#fullAdderInputs[1] === true;
        const cin = this.#fullAdderInputs[2] === true;
        const sum = a !== (b !== cin);
        const cout = (a && b) || (a && cin) || (b && cin);
        const bits =
          (a ? 16 : 0) | (b ? 8 : 0) | (cin ? 4 : 0) | (cout ? 2 : 0) | (sum ? 1 : 0);
        return {
          mode: 'full-adder',
          phase: 'full-adder',
          bits,
          blinkBits: 0,
          value: null,
          gateInputs: this.#falseInputs(),
          fullAdderInputs: [...this.#fullAdderInputs],
          first: 0,
          current: 0,
          operator: null,
          result: null,
          error: null,
        };
      }
      case 'counter':
        return {
          mode: 'counter',
          phase: 'counter',
          bits: this.#count,
          blinkBits: 0,
          value: this.#count,
          gateInputs: this.#falseInputs(),
          fullAdderInputs: this.#falseFullAdderInputs(),
          first: 0,
          current: 0,
          operator: null,
          result: null,
          error: null,
        };
      case 'adder': {
        const blinkBits = this.#adderPhase === 'input-b' ? 0x10 : 0;
        const bits =
          this.#adderPhase === 'result'
            ? (this.#adderResult ?? 0) & 0x1f
            : this.#adderCurrent & 0x0f;
        const value =
          this.#adderPhase === 'result' ? (this.#adderResult ?? 0) : this.#adderCurrent;
        return {
          mode: 'adder',
          phase: this.#adderPhase,
          bits,
          blinkBits,
          value,
          gateInputs: this.#falseInputs(),
          fullAdderInputs: this.#falseFullAdderInputs(),
          first: this.#adderFirst,
          current: this.#adderCurrent,
          operator: null,
          result: this.#adderResult,
          error: null,
        };
      }
      case 'calculator': {
        const s = this.#calc;
        const error = s.phase === 'error';
        const bits = error ? 0x1f : s.phase === 'result' ? (s.result ?? 0) & 0x1f : s.current & 0x0f;
        const blinkBits = error ? 0x1f : s.phase === 'input-b' ? 0x10 : 0;
        return {
          mode: 'calculator',
          phase: s.phase,
          bits,
          blinkBits,
          value: error ? null : s.phase === 'result' ? (s.result ?? 0) : s.current,
          gateInputs: this.#falseInputs(),
          fullAdderInputs: this.#falseFullAdderInputs(),
          first: s.first,
          current: s.current,
          operator: s.operator,
          result: s.result,
          error: s.error,
        };
      }
    }
  }

  #falseInputs(): readonly boolean[] {
    return new Array<boolean>(9).fill(false);
  }

  #falseFullAdderInputs(): readonly boolean[] {
    return new Array<boolean>(3).fill(false);
  }

  #pressAdder(button: number): void {
    if (button === 0) {
      if (this.#adderPhase === 'input-a') {
        this.#adderFirst = this.#adderCurrent;
        this.#adderCurrent = 0;
        this.#adderPhase = 'input-b';
      } else if (this.#adderPhase === 'input-b') {
        this.#adderResult = this.#adderFirst + this.#adderCurrent;
        this.#adderPhase = 'result';
      } else {
        this.#adderFirst = 0;
        this.#adderCurrent = 0;
        this.#adderResult = null;
        this.#adderPhase = 'input-a';
      }
      return;
    }
    if (button >= 1 && button <= 4) {
      if (this.#adderPhase === 'input-a' || this.#adderPhase === 'input-b') {
        this.#adderCurrent = (this.#adderCurrent ^ (1 << (button - 1))) & 0x0f;
      }
    }
    // 按钮 5..8 未使用。
  }

  #pressCalculator(button: number): void {
    const s = this.#calc;
    if (s.phase === 'error') {
      // 与实物板一致：错误态下按任意键回到输入 A、清零。
      this.#calc = BoardLab.#freshCalc();
      return;
    }

    if (button <= 3) {
      const bit = 1 << button;
      if (s.phase === 'result') {
        this.#calc = { ...BoardLab.#freshCalc(), current: bit };
      } else {
        s.current = (s.current ^ bit) & 0x0f;
      }
      return;
    }

    if (button === 4) {
      if (s.phase === 'input-a') {
        s.current = 0;
      } else if (s.phase === 'input-b') {
        const outcome = BoardLab.#compute(s.operator ?? 'add', s.first, s.current);
        if ('error' in outcome) {
          s.phase = 'error';
          s.error = outcome.error;
          s.result = null;
        } else {
          s.result = outcome.result;
          s.error = null;
          s.phase = 'result';
        }
      } else {
        // result：清零，开始新一轮。
        this.#calc = BoardLab.#freshCalc();
      }
      return;
    }

    const chosen = (['add', 'sub', 'mul', 'div'] as const)[button - 5];
    if (chosen === undefined) return;
    if (s.phase === 'input-a') {
      s.first = s.current;
      s.operator = chosen;
      s.current = 0;
      s.phase = 'input-b';
    } else if (s.phase === 'input-b') {
      s.operator = chosen;
    } else {
      s.first = s.result ?? 0;
      s.operator = chosen;
      s.current = 0;
      s.result = null;
      s.error = null;
      s.phase = 'input-b';
    }
  }

  static #compute(
    operator: LabOperator,
    a: number,
    b: number,
  ): { readonly result: number } | { readonly error: LabError } {
    if (operator === 'div') {
      if (b === 0) return { error: 'divide-zero' };
      return { result: Math.floor(a / b) };
    }
    const raw = operator === 'add' ? a + b : operator === 'sub' ? a - b : a * b;
    if (raw < 0) return { error: 'negative' };
    if (raw > 31) return { error: 'overflow' };
    return { result: raw };
  }
}
