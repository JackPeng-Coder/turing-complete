/**
 * 内置的沙盒示例电路：全部从最基础的与/或/非/与非/异或门搭起，不使用
 * `full_adder`、`add8`、`mul8` 这类高级元件，也不使用自定义元件封装。
 *
 * - 两个「板载」示例直接把 9 按钮 / 5 LED 实物板通过引脚映射挂到电路上：
 *   按钮 0–8 = D0–D8，LED D13–D9 = 5 位输出；点击沙盒顶部的实物板按钮即可
 *   驱动电路，并看到中间门与导线的实时电平。
 * - 两个纯组合示例展示基础门的扩展能力：8 位行波进位加法器（8 个用
 *   XOR/AND/OR 展开的全加器）和 8×8 乘法器（320 个基础门，整齐阵列）。
 *
 * 所有示例都是普通沙盒图：可以继续编辑、导出、导入，也可以用底部「开发板」
 * 面板把 1 位电路烧录到 Uno（板载示例的引脚映射已自动填好）。
 */

import type { Graph, Instance, Wire } from '../core/graph';
import { addInstance, connect, emptyGraph } from '../core/graph';
import multiplierSource from './example-circuits/8x8-multiplier.json';

export type ExampleId =
  | 'boardLogicGates'
  | 'boardFullAdder'
  | 'adder8Gates'
  | 'multiplier8Gates';

export interface SandboxExample {
  readonly id: ExampleId;
  readonly name: { readonly zh: string; readonly en: string };
  readonly summary: { readonly zh: string; readonly en: string };
  /**
   * 板载示例的默认引脚分配：连接器 id → 实物板引脚（D0–D8 按钮，D9–D13 LED）。
   * 载入示例时写入开发板设置，底部「开发板」面板与顶部实物板挂载条共用同一份映射。
   */
  readonly pins?: Readonly<Record<string, string>>;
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
  OUT_D13: '13',
  OUT_D12: '12',
  OUT_D11: '11',
  OUT_D10: '10',
  OUT_D9: '9',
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
    pins: BOARD_PINS,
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
];

export function exampleById(id: string): SandboxExample | null {
  return SANDBOX_EXAMPLES.find((example) => example.id === id) ?? null;
}
