/**
 * 内置的沙盒示例电路：全部从最基础的与/或/非/与非/异或门搭起，不使用
 * `full_adder`、`add8`、`mul8` 这类高级元件，也不使用自定义元件封装。
 *
 * - 两个「板载」示例直接把 9 按钮 / 5 LED 实物板通过引脚映射挂到电路上：
 *   按钮 0–8 = D0–D8，LED D13–D9 = 5 位输出；点击沙盒顶部的实物板按钮即可
 *   驱动电路，并看到中间门与导线的实时电平。
 * - 两个纯组合示例展示基础门的扩展能力：8 位行波进位加法器（8 个用
 *   XOR/AND/OR 展开的全加器）和 8×8 乘法器（320 个基础门，整齐阵列）。
 * - 8 位计数器示例：9 个按钮输入经边沿检测驱动 8 位计数状态，全部用基础门与
 *   1 位存储器搭出；不使用 `counter8` / `reg8` / `add8`，连接器全部是一位，
 *   因此能直接烧录到 Uno。
 * - 8 位四则/科学计算器是纯组合软件示例：两个 8 位输入、带标签按钮（运算符
 *   同组互斥、等号独立）和 16 位输出，加/减/乘/除全部用基础门搭成；科学版
 *   另加取余、平方与平方根，同样不调用任何宽位运算器。
 * - 三个新增板载示例：4 位加法器、按键翻转灯与 5 位时钟秒表；前两个用 100 Hz
 *   按钮边沿采样，秒表用 1 Hz 时钟自动计数。
 *
 * 所有示例都是普通沙盒图：可以继续编辑、导出、导入，也可以用底部「开发板」
 * 面板把 1 位电路烧录到 Uno（板载示例的引脚映射已自动填好）。
 */

import type { Graph, Instance, Wire } from '../core/graph';
import { addInstance, connect, emptyGraph } from '../core/graph';
import {
  buildCalculator8Gates,
  buildScientificCalculator8Gates,
} from './example-circuits/gate-calculator';
import multiplierSource from './example-circuits/8x8-multiplier.json';

export type ExampleId =
  | 'boardLogicGates'
  | 'boardFullAdder'
  | 'adder8Gates'
  | 'multiplier8Gates'
  | 'counter8Gates'
  | 'calculator8Gates'
  | 'scientificCalculator8Gates'
  | 'boardAdder4'
  | 'boardToggleLeds'
  | 'boardClockCounter5';

export interface SandboxExample {
  readonly id: ExampleId;
  readonly name: { readonly zh: string; readonly en: string };
  readonly summary: { readonly zh: string; readonly en: string };
  /**
   * 示例的默认引脚分配：连接器 id → 板卡引脚。板载示例映射到 D0–D8 按钮与
   * D9–D13 LED；计数器把低 5 位映射到 LED、高 3 位映射到 A0–A2。
   * 载入示例时写入开发板设置，底部「开发板」面板与顶部实物板挂载条共用同一份映射。
   */
  readonly pins?: Readonly<Record<string, string>>;
  /** 载入示例时写入运行时钟（Hz）；不提供时保留玩家原来的时钟设置。 */
  readonly clockHz?: number;
  /** 新建一份可以放进沙盒的电路。 */
  build(): Graph;
}

interface Builder {
  readonly graph: Graph;
  input(id: string, width: number, x: number, y: number): string;
  output(id: string, width: number, x: number, y: number): string;
  part(def: string, x: number, y: number, id: string): string;
  wire(from: string, fromPort: string, to: string, toPort: string): void;
}

/** 四个示例共用的建图辅助。坐标由调用方给出，且全部落在 8 像素网格上。 */
function makeBuilder(): Builder {
  const graph = emptyGraph('sandbox');
  const input = (id: string, width: number, x: number, y: number): string => {
    const inst = addInstance(graph, 'level_input', x, y, id);
    inst.params.width = width;
    return inst.id;
  };
  const output = (id: string, width: number, x: number, y: number): string => {
    const inst = addInstance(graph, 'level_output', x, y, id);
    inst.params.width = width;
    return inst.id;
  };
  const part = (def: string, x: number, y: number, id: string): string =>
    addInstance(graph, def, x, y, id).id;
  const wire = (from: string, fromPort: string, to: string, toPort: string): void => {
    connect(graph, { inst: from, port: fromPort }, { inst: to, port: toPort });
  };
  return { graph, input, output, part, wire };
}

/** 基础门 id：示例里只允许出现这些门（以及连接器/连线用的分离器、合并器）。 */
export const BASIC_GATE_IDS = [
  'not',
  'and',
  'or',
  'nand',
  'nor',
  'xor',
  'xnor',
  'and3',
  'or3',
] as const;

const BOARD_LED_PINS = {
  OUT_D13: '13',
  OUT_D12: '12',
  OUT_D11: '11',
  OUT_D10: '10',
  OUT_D9: '9',
} as const;

const BOARD_PINS = {
  IN_0: '0',
  IN_1: '1',
  IN_2: '2',
  IN_3: '3',
  IN_4: '4',
  IN_5: '5',
  IN_6: '6',
  IN_7: '7',
  IN_8: '8',
  ...BOARD_LED_PINS,
} as const;

/** 全加器只有三个按钮（A、B、Cin），名字与电路里的连接器一致。 */
const FULL_ADDER_PINS = {
  IN_A: '0',
  IN_B: '1',
  IN_CIN: '2',
  ...BOARD_LED_PINS,
} as const;

/**
 * 板载逻辑门演示：与实物板「逻辑门」模式一一对应。
 * 按钮 0/1 → AND → D13；2/3 → OR → D12；4 → NOT → D11；
 * 5/6 → NAND → D10；7/8 → XOR → D9。
 * 中间每一根门输入/输出导线都实时着色，可直接看到信号如何传到 LED。
 */
function buildBoardLogicGates(): Graph {
  const b = makeBuilder();
  for (let i = 0; i < 9; i += 1) b.input(`IN_${i}`, 1, 80, 40 + i * 112);
  // 门中心分别对齐各对/单个输入的中间；输出圆与门同高。
  const rows = [
    { gate: 'and', id: 'G_AND', a: 'IN_0', b: 'IN_1', y: 96, out: 'OUT_D13', outY: 96 },
    { gate: 'or', id: 'G_OR', a: 'IN_2', b: 'IN_3', y: 320, out: 'OUT_D12', outY: 320 },
    { gate: 'not', id: 'G_NOT', a: 'IN_4', b: null, y: 544, out: 'OUT_D11', outY: 544 },
    { gate: 'nand', id: 'G_NAND', a: 'IN_5', b: 'IN_6', y: 768, out: 'OUT_D10', outY: 768 },
    { gate: 'xor', id: 'G_XOR', a: 'IN_7', b: 'IN_8', y: 992, out: 'OUT_D9', outY: 992 },
  ] as const;
  for (const row of rows) {
    b.part(row.gate, 352, row.y, row.id);
    b.wire(row.a, 'out', row.id, 'a');
    if (row.b !== null) b.wire(row.b, 'out', row.id, 'b');
    b.output(row.out, 1, 688, row.outY);
    b.wire(row.id, 'out', row.out, 'in');
  }
  return b.graph;
}

/**
 * 板载全加器演示：与实物板「全加器」模式一一对应。
 * 按钮 0/1/2 = A、B、Cin；LED D13/D12/D11/D10/D9 = A、B、Cin、Cout、Sum。
 * 全加器本身也不使用 `full_adder` 高级元件，而是用 2 个 XOR、2 个 AND、1 个 OR
 * 在画板上显式展开：S1 = A XOR B，Sum = S1 XOR Cin，Cout = (A AND B) OR (S1 AND Cin)。
 */
function buildBoardFullAdder(): Graph {
  const b = makeBuilder();
  b.input('IN_A', 1, 80, 40);
  b.input('IN_B', 1, 80, 152);
  b.input('IN_CIN', 1, 80, 280);

  b.output('OUT_D13', 1, 1128, 40);
  b.output('OUT_D12', 1, 1128, 152);
  b.output('OUT_D11', 1, 1128, 280);
  b.output('OUT_D10', 1, 1128, 392);
  b.output('OUT_D9', 1, 1128, 480);

  // 第一级：A XOR B（中间节点 S1）与 A AND B（中间进位 C1）。
  b.part('xor', 280, 88, 'G_XOR_AB');
  b.part('and', 280, 240, 'G_AND_AB');
  // 第二级：Sum = S1 XOR Cin；C2 = S1 AND Cin。
  b.part('xor', 584, 480, 'G_XOR_SUM');
  b.part('and', 584, 320, 'G_AND_CIN');
  // 第三级：Cout = C1 OR C2。
  b.part('or', 856, 392, 'G_OR_COUT');

  // 直通显示 A、B、Cin 到 D13/D12/D11。
  b.wire('IN_A', 'out', 'OUT_D13', 'in');
  b.wire('IN_B', 'out', 'OUT_D12', 'in');
  b.wire('IN_CIN', 'out', 'OUT_D11', 'in');

  // 展开的全加器连线：每一根中间导线都可在画板上看到 0/1。
  b.wire('IN_A', 'out', 'G_XOR_AB', 'a');
  b.wire('IN_B', 'out', 'G_XOR_AB', 'b');
  b.wire('IN_A', 'out', 'G_AND_AB', 'a');
  b.wire('IN_B', 'out', 'G_AND_AB', 'b');
  b.wire('G_XOR_AB', 'out', 'G_XOR_SUM', 'a');
  b.wire('IN_CIN', 'out', 'G_XOR_SUM', 'b');
  b.wire('G_XOR_AB', 'out', 'G_AND_CIN', 'a');
  b.wire('IN_CIN', 'out', 'G_AND_CIN', 'b');
  b.wire('G_AND_AB', 'out', 'G_OR_COUT', 'a');
  b.wire('G_AND_CIN', 'out', 'G_OR_COUT', 'b');
  b.wire('G_XOR_SUM', 'out', 'OUT_D9', 'in');
  b.wire('G_OR_COUT', 'out', 'OUT_D10', 'in');
  return b.graph;
}

/**
 * 8 位行波进位加法器：输入 A[8]、B[8]、CIN，输出 SUM[8]、COUT。
 *
 * 中间没有 `add8` 或 `full_adder`：每一位是一个显式展开的全加器
 * （2 XOR + 2 AND + 1 OR），8 位共 40 个基础门，进位沿列从左到右传播。
 */
function buildAdder8GateLevel(): Graph {
  const b = makeBuilder();
  b.input('IN_A', 8, 80, 120);
  b.input('IN_B', 8, 80, 696);
  b.input('IN_CIN', 1, 80, 1272);
  b.part('splitter', 320, 48, 'SPLIT_A');
  b.part('splitter', 320, 624, 'SPLIT_B');
  b.wire('IN_A', 'out', 'SPLIT_A', 'in');
  b.wire('IN_B', 'out', 'SPLIT_B', 'in');

  const baseY = 248;
  const sliceX = (bit: number): number => 528 + bit * 368;
  for (let bit = 0; bit < 8; bit += 1) {
    const x = sliceX(bit);
    const xor1 = `FA${bit}_XOR1`;
    const xor2 = `FA${bit}_XOR2`;
    const and1 = `FA${bit}_AND1`;
    const and2 = `FA${bit}_AND2`;
    const or1 = `FA${bit}_OR1`;
    b.part('xor', x, baseY, xor1);
    b.part('and', x, baseY + 112, and1);
    b.part('xor', x + 128, baseY + 152, xor2);
    b.part('and', x + 128, baseY + 280, and2);
    b.part('or', x + 256, baseY + 208, or1);
    const cinPort = bit === 0 ? ['IN_CIN', 'out'] as const : [`FA${bit - 1}_OR1`, 'out'] as const;
    b.wire('SPLIT_A', `b${bit}`, xor1, 'a');
    b.wire('SPLIT_B', `b${bit}`, xor1, 'b');
    b.wire('SPLIT_A', `b${bit}`, and1, 'a');
    b.wire('SPLIT_B', `b${bit}`, and1, 'b');
    b.wire(xor1, 'out', xor2, 'a');
    b.wire(cinPort[0], cinPort[1], xor2, 'b');
    b.wire(xor1, 'out', and2, 'a');
    b.wire(cinPort[0], cinPort[1], and2, 'b');
    b.wire(and1, 'out', or1, 'a');
    b.wire(and2, 'out', or1, 'b');
  }

  const makerX = sliceX(8) + 32;
  b.part('maker', makerX, baseY + 96, 'MAKE_SUM');
  for (let bit = 0; bit < 8; bit += 1) b.wire(`FA${bit}_XOR2`, 'out', 'MAKE_SUM', `b${bit}`);
  b.output('OUT_SUM', 8, makerX + 240, baseY + 96);
  b.wire('MAKE_SUM', 'out', 'OUT_SUM', 'in');
  b.output('OUT_COUT', 1, makerX + 240, baseY + 360);
  b.wire('FA7_OR1', 'out', 'OUT_COUT', 'in');
  return b.graph;
}

/**
 * 8 位计数器（基础门 + 1 位存储器）：9 个按钮中任意一个的状态变化加一。
 *
 * 9 个 `mem1` 保存按钮上一次采样值，`XOR(按钮, 上次)` 检测变化并汇总成
 * `ANY_CHANGE`；`ALL_HIGH = AND(btn0…btn8)` 保护物理板的上拉空闲态（未按
 * 全为 1），使物理板上电与松开不计数：按下某键（1→0）时加一、按住不重复；
 * 虚拟板按钮初始全为 0，每次点击翻转 0/1 都加一。`INCREMENT = ANY_CHANGE
 * AND NOT ALL_HIGH`，`LOAD = reset OR INCREMENT`。计数位只在 `LOAD=1` 的时钟
 * 沿采样 `value`：`reset=1` 时 `value=0` 清零，否则是当前值加一；加到 255
 * 后丢弃最高进位自然回绕到 0。加一逻辑对第 0 位取反，第 1–7 位与低位进位
 * 异或，第 1–6 位再产生向高位的进位。
 *
 * 所有连接器都是 1 位：烧录器只接受 1 位连接器，所以 8 位输出拆成
 * `OUT_B0`…`OUT_B7`；预设引脚把 9 个按钮放到 D0–D8、低 5 位输出放到
 * D9–D13、高 3 位输出放到 A0–A2。按钮需要较快采样，示例把运行时钟设为
 * 100 Hz；`IN_RESET` 不占按钮，默认 0，可在 I/O 面板或引脚卡片手动映射。
 */
function buildCounter8GateLevel(): Graph {
  const b = makeBuilder();
  b.input('IN_RESET', 1, 80, 16);
  b.part('not', 288, 16, 'NOT_RESET');
  b.part('or', 480, 16, 'ALWAYS');
  b.wire('IN_RESET', 'out', 'NOT_RESET', 'a');
  b.wire('IN_RESET', 'out', 'ALWAYS', 'a');
  b.wire('NOT_RESET', 'out', 'ALWAYS', 'b');

  for (let index = 0; index < 9; index += 1) {
    const y = 160 + index * 96;
    const button = `IN_BTN${index}`;
    const previous = `PREV_${index}`;
    const change = `CHG_${index}`;
    b.input(button, 1, 80, y);
    b.part('mem1', 288, y, previous);
    b.part('xor', 480, y, change);
    b.wire('ALWAYS', 'out', previous, 'set');
    b.wire(button, 'out', previous, 'value');
    b.wire(button, 'out', change, 'a');
    b.wire(previous, 'out', change, 'b');
  }

  for (let step = 0; step < 8; step += 1) {
    const y = 160 + step * 96;
    const change = `ANY_${step + 1}`;
    b.part('or', 672, y, change);
    if (step === 0) {
      b.wire('CHG_0', 'out', change, 'a');
      b.wire('CHG_1', 'out', change, 'b');
    } else {
      b.wire(`ANY_${step}`, 'out', change, 'a');
      b.wire(`CHG_${step + 1}`, 'out', change, 'b');
    }
  }

  for (let step = 0; step < 8; step += 1) {
    const y = 160 + step * 96;
    const allHigh = `ALL_${step + 1}`;
    b.part('and', 864, y, allHigh);
    if (step === 0) {
      b.wire('IN_BTN0', 'out', allHigh, 'a');
      b.wire('IN_BTN1', 'out', allHigh, 'b');
    } else {
      b.wire(`ALL_${step}`, 'out', allHigh, 'a');
      b.wire(`IN_BTN${step + 1}`, 'out', allHigh, 'b');
    }
  }
  b.part('not', 1056, 832, 'NOT_ALL_HIGH');
  b.wire('ALL_8', 'out', 'NOT_ALL_HIGH', 'a');
  b.part('and', 1056, 928, 'INCREMENT');
  b.wire('ANY_8', 'out', 'INCREMENT', 'a');
  b.wire('NOT_ALL_HIGH', 'out', 'INCREMENT', 'b');

  b.part('or', 1248, 928, 'LOAD');
  b.wire('IN_RESET', 'out', 'LOAD', 'a');
  b.wire('INCREMENT', 'out', 'LOAD', 'b');

  for (let bit = 0; bit < 8; bit += 1) {
    const x = 1520 + bit * 288;
    const ff = `FF_${bit}`;
    const next = bit === 0 ? 'NOT_Q0' : `XOR_${bit}`;
    const value = `VAL_${bit}`;
    const out = `OUT_B${bit}`;

    b.part('mem1', x, 64, ff);
    if (bit === 0) b.part('not', x + 160, 64, next);
    else b.part('xor', x + 160, 64, next);
    b.part('and', x + 160, 176, value);
    b.part('level_output', x + 160, 384, out);

    b.wire('LOAD', 'out', ff, 'set');
    b.wire('NOT_RESET', 'out', value, 'b');
    b.wire(value, 'out', ff, 'value');
    b.wire(ff, 'out', out, 'in');
    b.wire(ff, 'out', next, 'a');
    b.wire(next, 'out', value, 'a');

    if (bit === 0) continue;
    const carryIn = bit === 1 ? 'FF_0' : `CARRY_${bit - 1}`;
    b.wire(carryIn, 'out', next, 'b');
    if (bit <= 6) {
      const carry = `CARRY_${bit}`;
      b.part('and', x + 160, 288, carry);
      b.wire(ff, 'out', carry, 'a');
      b.wire(carryIn, 'out', carry, 'b');
    }
  }
  return b.graph;
}

const ADDER4_PINS = {
  IN_A0: '0',
  IN_A1: '1',
  IN_A2: '2',
  IN_A3: '3',
  IN_B0: '4',
  IN_B1: '5',
  IN_B2: '6',
  IN_B3: '7',
  IN_CIN: '8',
  OUT_S0: '9',
  OUT_S1: '10',
  OUT_S2: '11',
  OUT_S3: '12',
  OUT_COUT: '13',
} as const;

const TOGGLE_LED_PINS = {
  IN_BTN0: '0',
  IN_BTN1: '1',
  IN_BTN2: '2',
  IN_BTN3: '3',
  IN_BTN4: '4',
  IN_RST: '8',
  OUT_Q0: '9',
  OUT_Q1: '10',
  OUT_Q2: '11',
  OUT_Q3: '12',
  OUT_Q4: '13',
} as const;

const CLOCK_COUNTER_PINS = {
  OUT_Q0: '9',
  OUT_Q1: '10',
  OUT_Q2: '11',
  OUT_Q3: '12',
  OUT_Q4: '13',
} as const;

const COUNTER_PINS = {
  IN_BTN0: '0',
  IN_BTN1: '1',
  IN_BTN2: '2',
  IN_BTN3: '3',
  IN_BTN4: '4',
  IN_BTN5: '5',
  IN_BTN6: '6',
  IN_BTN7: '7',
  IN_BTN8: '8',
  OUT_B0: '9',
  OUT_B1: '10',
  OUT_B2: '11',
  OUT_B3: '12',
  OUT_B4: '13',
  OUT_B5: 'A0',
  OUT_B6: 'A1',
  OUT_B7: 'A2',
} as const;

/** 五个门的全加器单元：2 XOR + 2 AND + 1 OR。 */
function addFullAdder(
  b: Builder,
  prefix: string,
  aInst: string,
  bInst: string,
  cinInst: string,
  x: number,
  y: number,
): { readonly sum: string; readonly cout: string } {
  const s1 = `${prefix}_XOR1`;
  const a1 = `${prefix}_AND1`;
  const sum = `${prefix}_XOR2`;
  const a2 = `${prefix}_AND2`;
  const cout = `${prefix}_OR1`;
  b.part('xor', x, y, s1);
  b.part('and', x, y + 104, a1);
  b.part('xor', x, y + 208, sum);
  b.part('and', x, y + 312, a2);
  b.part('or', x, y + 416, cout);
  b.wire(aInst, 'out', s1, 'a');
  b.wire(bInst, 'out', s1, 'b');
  b.wire(aInst, 'out', a1, 'a');
  b.wire(bInst, 'out', a1, 'b');
  b.wire(s1, 'out', sum, 'a');
  b.wire(cinInst, 'out', sum, 'b');
  b.wire(s1, 'out', a2, 'a');
  b.wire(cinInst, 'out', a2, 'b');
  b.wire(a1, 'out', cout, 'a');
  b.wire(a2, 'out', cout, 'b');
  return { sum, cout };
}

/**
 * 板载 4 位加法器：9 个按钮 = A[4] + B[4] + Cin，5 颗 LED 显示 5 位和。
 *
 * 按钮不是直接电平，而是先经过与计数器同款的边沿采样变成状态位：虚拟板每次
 * 点击翻转、物理板每次按下翻转且松开因全高保护被忽略，因此两端初始都为 0，
 * 按一下就是置 1/清 0。四个 5 门全加器只用基础门搭成。
 */
function buildBoardAdder4(): Graph {
  const b = makeBuilder();
  b.input('IN_RESET', 1, 80, 48);
  b.part('not', 248, 48, 'NOT_RESET');
  b.part('or', 416, 48, 'ALWAYS');
  b.wire('IN_RESET', 'out', 'NOT_RESET', 'a');
  b.wire('IN_RESET', 'out', 'ALWAYS', 'a');
  b.wire('NOT_RESET', 'out', 'ALWAYS', 'b');

  const raw = [
    'IN_A0',
    'IN_A1',
    'IN_A2',
    'IN_A3',
    'IN_B0',
    'IN_B1',
    'IN_B2',
    'IN_B3',
    'IN_CIN',
  ];
  for (let index = 0; index < raw.length; index += 1) {
    const y = 160 + index * 96;
    const id = raw[index]!;
    const previous = `PREV_${index}`;
    const change = `CHG_${index}`;
    const toggle = `TOGGLE_${index}`;
    const state = `BIT_${index}`;
    const notState = `NOT_BIT_${index}`;
    const value = `VAL_${index}`;
    const set = `SET_${index}`;
    b.input(id, 1, 80, y);
    b.part('mem1', 248, y, previous);
    b.part('xor', 416, y, change);
    b.part('and', 584, y, toggle);
    b.part('mem1', 752, y, state);
    b.part('not', 904, y, notState);
    b.part('and', 1064, y, value);
    b.part('or', 1224, y, set);

    b.wire('ALWAYS', 'out', previous, 'set');
    b.wire(id, 'out', previous, 'value');
    b.wire(id, 'out', change, 'a');
    b.wire(previous, 'out', change, 'b');
    b.wire(change, 'out', toggle, 'a');
    b.wire('NOT_ALL_HIGH', 'out', toggle, 'b');
    b.wire(state, 'out', notState, 'a');
    b.wire(notState, 'out', value, 'a');
    b.wire('NOT_RESET', 'out', value, 'b');
    b.wire(value, 'out', state, 'value');
    b.wire(toggle, 'out', set, 'a');
    b.wire('IN_RESET', 'out', set, 'b');
    b.wire(set, 'out', state, 'set');
  }

  for (let step = 0; step < 8; step += 1) {
    const allHigh = `ALL_${step + 1}`;
    b.part('and', 1400, 160 + step * 96, allHigh);
    if (step === 0) {
      b.wire(raw[0]!, 'out', allHigh, 'a');
      b.wire(raw[1]!, 'out', allHigh, 'b');
    } else {
      b.wire(`ALL_${step}`, 'out', allHigh, 'a');
      b.wire(raw[step + 1]!, 'out', allHigh, 'b');
    }
  }
  b.part('not', 1552, 832, 'NOT_ALL_HIGH');
  b.wire('ALL_8', 'out', 'NOT_ALL_HIGH', 'a');

  let carry = 'BIT_8';
  for (let bit = 0; bit < 4; bit += 1) {
    const fa = addFullAdder(b, `FA${bit}`, `BIT_${bit}`, `BIT_${bit + 4}`, carry, 1760 + bit * 144, 160);
    b.output(`OUT_S${bit}`, 1, 2400, 160 + bit * 112);
    b.wire(fa.sum, 'out', `OUT_S${bit}`, 'in');
    carry = fa.cout;
  }
  b.output('OUT_COUT', 1, 2400, 624);
  b.wire(carry, 'out', 'OUT_COUT', 'in');
  return b.graph;
}

/**
 * 板载按键翻转灯：按钮 0–4 各自翻转一颗 LED（Q0..Q4），按钮 8 全部清零。
 * 6 个按钮同样经过边沿采样与物理板全高保护，虚拟和实物两端都是“按一下翻转”。
 */
function buildBoardToggleLeds(): Graph {
  const b = makeBuilder();
  b.part('not', 80, 48, 'NOT_PROBE');
  b.part('or', 248, 48, 'ALWAYS');
  b.wire('IN_BTN0', 'out', 'NOT_PROBE', 'a');
  b.wire('IN_BTN0', 'out', 'ALWAYS', 'a');
  b.wire('NOT_PROBE', 'out', 'ALWAYS', 'b');

  const raw = ['IN_BTN0', 'IN_BTN1', 'IN_BTN2', 'IN_BTN3', 'IN_BTN4', 'IN_RST'];
  for (let index = 0; index < raw.length; index += 1) {
    const y = 160 + index * 96;
    const id = raw[index]!;
    const previous = `PREV_${index}`;
    const change = `CHG_${index}`;
    const toggle = `TOGGLE_${index}`;
    b.input(id, 1, 80, y);
    b.part('mem1', 248, y, previous);
    b.part('xor', 416, y, change);
    b.part('and', 584, y, toggle);
    b.wire('ALWAYS', 'out', previous, 'set');
    b.wire(id, 'out', previous, 'value');
    b.wire(id, 'out', change, 'a');
    b.wire(previous, 'out', change, 'b');
    b.wire(change, 'out', toggle, 'a');
    b.wire('NOT_ALL_HIGH', 'out', toggle, 'b');
  }

  for (let step = 0; step < 5; step += 1) {
    const allHigh = `ALL_${step + 1}`;
    b.part('and', 1400, 160 + step * 96, allHigh);
    if (step === 0) {
      b.wire(raw[0]!, 'out', allHigh, 'a');
      b.wire(raw[1]!, 'out', allHigh, 'b');
    } else {
      b.wire(`ALL_${step}`, 'out', allHigh, 'a');
      b.wire(raw[step + 1]!, 'out', allHigh, 'b');
    }
  }
  b.part('not', 1552, 544, 'NOT_ALL_HIGH');
  b.wire('ALL_5', 'out', 'NOT_ALL_HIGH', 'a');
  b.part('not', 1400, 640, 'NOT_RESET_EVENT');
  b.wire('TOGGLE_5', 'out', 'NOT_RESET_EVENT', 'a');

  for (let bit = 0; bit < 5; bit += 1) {
    const y = 160 + bit * 96;
    const state = `Q_${bit}`;
    const notState = `NOT_Q_${bit}`;
    const value = `VAL_${bit}`;
    const set = `SET_${bit}`;
    b.part('mem1', 752, y, state);
    b.part('not', 904, y, notState);
    b.part('and', 1064, y, value);
    b.part('or', 1224, y, set);
    b.wire(state, 'out', notState, 'a');
    b.wire(notState, 'out', value, 'a');
    b.wire('NOT_RESET_EVENT', 'out', value, 'b');
    b.wire(value, 'out', state, 'value');
    b.wire(`TOGGLE_${bit}`, 'out', set, 'a');
    b.wire('TOGGLE_5', 'out', set, 'b');
    b.wire(set, 'out', state, 'set');
    b.output(`OUT_Q${bit}`, 1, 2400, y);
    b.wire(state, 'out', `OUT_Q${bit}`, 'in');
  }
  return b.graph;
}

/**
 * 板载 5 位时钟秒表：板载时钟每拍加一，5 颗 LED 以二进制显示 0–31 并回绕。
 * 纯基础门 + 5 个 mem1；`IN_RESET` 同步清零（不占按钮）。
 */
function buildBoardClockCounter5(): Graph {
  const b = makeBuilder();
  b.input('IN_RESET', 1, 80, 48);
  b.part('not', 248, 48, 'NOT_RESET');
  b.part('or', 416, 48, 'ALWAYS');
  b.wire('IN_RESET', 'out', 'NOT_RESET', 'a');
  b.wire('IN_RESET', 'out', 'ALWAYS', 'a');
  b.wire('NOT_RESET', 'out', 'ALWAYS', 'b');

  b.part('mem1', 752, 160, 'Q_0');
  b.part('not', 928, 160, 'NOT_Q0');
  b.wire('ALWAYS', 'out', 'Q_0', 'set');
  b.wire('Q_0', 'out', 'NOT_Q0', 'a');

  let carry = 'Q_0';
  const next: string[] = ['NOT_Q0'];
  for (let bit = 1; bit < 5; bit += 1) {
    const y = 160 + bit * 96;
    const id = `Q_${bit}`;
    const xor = `XOR_${bit}`;
    b.part('mem1', 752, y, id);
    b.part('xor', 928, y, xor);
    b.wire('ALWAYS', 'out', id, 'set');
    b.wire(id, 'out', xor, 'a');
    b.wire(carry, 'out', xor, 'b');
    next.push(xor);
    if (bit <= 3) {
      const carryGate = `CARRY_${bit}`;
      b.part('and', 1088, y, carryGate);
      b.wire(id, 'out', carryGate, 'a');
      b.wire(carry, 'out', carryGate, 'b');
      carry = carryGate;
    }
  }
  for (let bit = 0; bit < 5; bit += 1) {
    const y = 160 + bit * 96;
    const value = `VAL_${bit}`;
    b.part('and', 1248, y, value);
    b.wire(next[bit]!, 'out', value, 'a');
    b.wire('NOT_RESET', 'out', value, 'b');
    b.wire(value, 'out', `Q_${bit}`, 'value');
    b.output(`OUT_Q${bit}`, 1, 1440, y);
    b.wire(`Q_${bit}`, 'out', `OUT_Q${bit}`, 'in');
  }
  return b.graph;
}

interface RawGraph {
  readonly instances: readonly Instance[];
  readonly wires: readonly Wire[];
}

const referenceMultiplier = multiplierSource as unknown as RawGraph;

/** 深拷贝参考电路的实例/导线：每次 build 返回独立文档，编辑互不影响。 */
function buildMultiplier8GateLevel(): Graph {
  return {
    instances: referenceMultiplier.instances.map((inst) => ({
      id: inst.id,
      def: inst.def,
      x: inst.x,
      y: inst.y,
      rot: inst.rot,
      params: { ...inst.params },
    })),
    wires: referenceMultiplier.wires.map((wire) => ({
      id: wire.id,
      from: { ...wire.from },
      to: { ...wire.to },
    })),
    customComponents: [],
  };
}

export const SANDBOX_EXAMPLES: readonly SandboxExample[] = [
  {
    id: 'boardLogicGates',
    name: { zh: '板载逻辑门演示', en: 'Board Logic Gates' },
    summary: {
      zh: '9 个按钮 → 与/或/非/与非/异或 → 5 个 LED；全部基础门，中间电平实时可见',
      en: '9 buttons → AND/OR/NOT/NAND/XOR → 5 LEDs, all basic gates with live intermediate signals',
    },
    pins: BOARD_PINS,
    build: buildBoardLogicGates,
  },
  {
    id: 'boardFullAdder',
    name: { zh: '板载全加器演示', en: 'Board Full Adder' },
    summary: {
      zh: '按钮 0/1/2 = A/B/Cin → 5 个基础门展开 → LED 显示 A、B、Cin、Cout、Sum',
      en: 'Buttons 0/1/2 = A/B/Cin → five basic gates → LEDs show A, B, Cin, Cout, Sum',
    },
    pins: FULL_ADDER_PINS,
    build: buildBoardFullAdder,
  },
  {
    id: 'adder8Gates',
    name: { zh: '8 位加法器（基础门）', en: '8-Bit Adder (Basic Gates)' },
    summary: {
      zh: '8 位行波进位：40 个 XOR/AND/OR 基础门显式展开，无全加器/8 位高级元件',
      en: '8-bit ripple-carry adder expanded into 40 basic XOR/AND/OR gates',
    },
    build: buildAdder8GateLevel,
  },
  {
    id: 'multiplier8Gates',
    name: { zh: '8×8 乘法器（基础门）', en: '8×8 Multiplier (Basic Gates)' },
    summary: {
      zh: '8 位 × 8 位 → 16 位；320 个 AND/XOR/OR 基础门按阵列整齐排布',
      en: '8-bit × 8-bit → 16-bit, 320 basic AND/XOR/OR gates in an orderly array',
    },
    build: buildMultiplier8GateLevel,
  },
  {
    id: 'counter8Gates',
    name: { zh: '8 位计数器（基础门）', en: '8-Bit Counter (Basic Gates)' },
    summary: {
      zh: '9 个按钮（D0–D8）任意按下加一、reset 清零、255→0 回绕；17 个 1 位存储器 + 52 个基础门，可烧录到 Uno，低 5 位在 D9–D13，高 3 位在 A0–A2',
      en: 'Any of 9 buttons (D0–D8) adds one; reset clears; wraps 255→0; 17 one-bit memories + 52 basic gates, flashable to Uno with bits 0–4 on D9–D13 and bits 5–7 on A0–A2',
    },
    pins: COUNTER_PINS,
    clockHz: 100,
    build: buildCounter8GateLevel,
  },
  {
    id: 'calculator8Gates',
    name: { zh: '8 位四则计算器（基础门）', en: '8-Bit Four-Function Calculator (Basic Gates)' },
    summary: {
      zh: '两个 8 位输入 A、B + “+ − × ÷ =”按钮 → 16 位结果；全部算术只用基础门搭出（含 320 门乘法阵列与 8 级恢复余数除法），不用 add8 / mul8 / div8',
      en: 'Two 8-bit inputs A, B + “+ − × ÷ =” buttons → 16-bit result; all arithmetic built from basic gates (320-gate multiplier array + 8-stage restoring divider), no add8 / mul8 / div8',
    },
    build: buildCalculator8Gates,
  },
  {
    id: 'scientificCalculator8Gates',
    name: { zh: '8 位科学计算器（基础门）', en: '8-Bit Scientific Calculator (Basic Gates)' },
    summary: {
      zh: '两个 8 位输入 + “+ − × ÷ % x² √ =”按钮 → 16 位结果；取余复用除法器余数、平方复用乘法阵列、开方为 4 级恢复余数法，全部基础门实现',
      en: 'Two 8-bit inputs + “+ − × ÷ % x² √ =” buttons → 16-bit result; remainder reuses divider, square reuses multiplier array, square root is a 4-stage restoring circuit, all basic gates',
    },
    build: buildScientificCalculator8Gates,
  },
  {
    id: 'boardAdder4',
    name: { zh: '板载 4 位加法器', en: 'Board 4-Bit Adder' },
    summary: {
      zh: '9 个按钮 = A[4] + B[4] + Cin，5 颗 LED 显示 5 位和；按一下按钮翻转对应位，四个完整全加器全部用基础门搭成，可烧录到 Uno',
      en: '9 buttons = A[4] + B[4] + Cin, 5 LEDs show the 5-bit sum; pressing a button toggles its bit; four full adders built from basic gates, flashable to Uno',
    },
    pins: ADDER4_PINS,
    clockHz: 100,
    build: buildBoardAdder4,
  },
  {
    id: 'boardToggleLeds',
    name: { zh: '板载按键翻转灯', en: 'Board Button Toggle LEDs' },
    summary: {
      zh: '按钮 0–4 各自翻转一颗 LED，按钮 8 全部清零；边沿检测 + 基础门 + mem1，虚拟点击与实物按下行为一致，可烧录',
      en: 'Buttons 0–4 each toggle one LED; button 8 clears all; edge detection + basic gates + mem1, same press behaviour on virtual and physical boards, flashable',
    },
    pins: TOGGLE_LED_PINS,
    clockHz: 100,
    build: buildBoardToggleLeds,
  },
  {
    id: 'boardClockCounter5',
    name: { zh: '板载 5 位时钟秒表', en: 'Board 5-Bit Clock Stopwatch' },
    summary: {
      zh: '板载 1 Hz 时钟自动加一，5 颗 LED 以二进制显示 0–31 并回绕；5 个 mem1 + 15 个基础门，可烧录后脱离电脑独立运行',
      en: 'On-board 1 Hz clock counts up automatically; 5 LEDs show 0–31 in binary and wrap; 5 mem1 + 15 basic gates, runs standalone after flashing',
    },
    pins: CLOCK_COUNTER_PINS,
    clockHz: 1,
    build: buildBoardClockCounter5,
  },
];

export function exampleById(id: string): SandboxExample | null {
  return SANDBOX_EXAMPLES.find((example) => example.id === id) ?? null;
}
