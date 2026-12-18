/**
 * 内置的沙盒示例电路：8 位加法器、乘法器、计数器与四则计算器。
 *
 * 它们等价于之前导出的四个 tc-circuit 文件（adder / multiplier / counter /
 * calculator），但现在直接随软件提供：地图上的「示例电路」一键载入沙盒，
 * 不需要玩家先找到磁盘上的 JSON。每个条目在调用 build() 时新建一张图，
 * 因此重复载入不会共享被编辑过的实例。
 *
 * 这些示例使用的是 8 位内置元件（add8 / neg8 / mul8 / div8 / mux8 /
 * counter8），属于沙盒仿真电路；开发板的独立导出器只接收 1 位元件。
 */

import { addInstance, connect, emptyGraph, type Graph } from '../core/graph';

export type ExampleId = 'adder8' | 'multiplier8' | 'counter8' | 'calculator8';

export interface SandboxExample {
  readonly id: ExampleId;
  readonly name: { readonly zh: string; readonly en: string };
  readonly summary: { readonly zh: string; readonly en: string };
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

/** 四个示例共用的建图辅助：连接器位宽写进 params，元件坐标照文件里的排布。 */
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

function buildAdder(): Graph {
  const b = makeBuilder();
  b.input('IN_A', 8, 40, 40);
  b.input('IN_B', 8, 40, 160);
  b.input('IN_CIN', 1, 40, 280);
  b.part('add8', 360, 140, 'ADD8');
  b.output('OUT_SUM', 8, 720, 100);
  b.output('OUT_COUT', 1, 720, 220);
  b.wire('IN_A', 'out', 'ADD8', 'a');
  b.wire('IN_B', 'out', 'ADD8', 'b');
  b.wire('IN_CIN', 'out', 'ADD8', 'cin');
  b.wire('ADD8', 'out', 'OUT_SUM', 'in');
  b.wire('ADD8', 'cout', 'OUT_COUT', 'in');
  return b.graph;
}

function buildMultiplier(): Graph {
  const b = makeBuilder();
  b.input('IN_A', 8, 40, 60);
  b.input('IN_B', 8, 40, 200);
  b.part('mul8', 360, 140, 'MUL8');
  b.output('OUT_P', 8, 720, 140);
  b.wire('IN_A', 'out', 'MUL8', 'a');
  b.wire('IN_B', 'out', 'MUL8', 'b');
  b.wire('MUL8', 'out', 'OUT_P', 'in');
  return b.graph;
}

function buildCounter(): Graph {
  const b = makeBuilder();
  b.input('IN_RESET', 1, 40, 140);
  b.part('const_on', 40, 280, 'ALWAYS_ON');
  b.part('counter8', 360, 160, 'COUNTER8');
  b.output('OUT_COUNT', 8, 720, 140);
  b.wire('ALWAYS_ON', 'out', 'COUNTER8', 'en');
  b.wire('IN_RESET', 'out', 'COUNTER8', 'reset');
  b.wire('COUNTER8', 'out', 'OUT_COUNT', 'in');
  return b.graph;
}

function buildCalculator(): Graph {
  const b = makeBuilder();
  b.input('IN_A', 8, 40, 40);
  b.input('IN_B', 8, 40, 180);
  b.input('IN_OP0', 1, 40, 340);
  b.input('IN_OP1', 1, 40, 440);
  b.part('const_off', 40, 540, 'ZERO');
  b.part('add8', 320, 40, 'ADD');
  b.part('neg8', 320, 180, 'NEG_B');
  b.part('add8', 520, 180, 'SUB');
  b.part('mul8', 320, 320, 'MUL');
  b.part('div8', 320, 460, 'DIV');
  b.part('mux8', 720, 100, 'MUX_AS');
  b.part('mux8', 720, 320, 'MUX_MD');
  b.part('mux8', 920, 220, 'MUX_OUT');
  b.output('OUT_R', 8, 1160, 220);
  b.wire('IN_A', 'out', 'ADD', 'a');
  b.wire('IN_B', 'out', 'ADD', 'b');
  b.wire('ZERO', 'out', 'ADD', 'cin');
  b.wire('IN_A', 'out', 'SUB', 'a');
  b.wire('IN_B', 'out', 'NEG_B', 'a');
  b.wire('NEG_B', 'out', 'SUB', 'b');
  b.wire('ZERO', 'out', 'SUB', 'cin');
  b.wire('IN_A', 'out', 'MUL', 'a');
  b.wire('IN_B', 'out', 'MUL', 'b');
  b.wire('IN_A', 'out', 'DIV', 'a');
  b.wire('IN_B', 'out', 'DIV', 'b');
  b.wire('ADD', 'out', 'MUX_AS', 'a');
  b.wire('SUB', 'out', 'MUX_AS', 'b');
  b.wire('MUL', 'out', 'MUX_MD', 'a');
  b.wire('DIV', 'out', 'MUX_MD', 'b');
  b.wire('IN_OP0', 'out', 'MUX_AS', 'sel');
  b.wire('IN_OP0', 'out', 'MUX_MD', 'sel');
  b.wire('MUX_AS', 'out', 'MUX_OUT', 'a');
  b.wire('MUX_MD', 'out', 'MUX_OUT', 'b');
  b.wire('IN_OP1', 'out', 'MUX_OUT', 'sel');
  b.wire('MUX_OUT', 'out', 'OUT_R', 'in');
  return b.graph;
}

export const SANDBOX_EXAMPLES: readonly SandboxExample[] = [
  {
    id: 'adder8',
    name: { zh: '8 位加法器', en: '8-Bit Adder' },
    summary: {
      zh: 'A[8] + B[8] + CIN → SUM[8] 与进位 COUT',
      en: 'A[8] + B[8] + CIN → SUM[8] and COUT',
    },
    build: buildAdder,
  },
  {
    id: 'multiplier8',
    name: { zh: '8 位乘法器', en: '8-Bit Multiplier' },
    summary: {
      zh: 'A[8] × B[8] → 乘积的低 8 位 P[8]',
      en: 'A[8] × B[8] → low 8 bits of the product',
    },
    build: buildMultiplier,
  },
  {
    id: 'counter8',
    name: { zh: '8 位计数器', en: '8-Bit Counter' },
    summary: {
      zh: '每个画板时钟沿 +1，IN_RESET 同步清零',
      en: 'Adds one per board clock tick; IN_RESET clears synchronously',
    },
    build: buildCounter,
  },
  {
    id: 'calculator8',
    name: { zh: '8 位四则计算器', en: '8-Bit Calculator' },
    summary: {
      zh: 'A、B 与 OP1/OP0 选择加法、减法、乘法、除法',
      en: 'A and B with OP1/OP0 select add, subtract, multiply or divide',
    },
    build: buildCalculator,
  },
];

export function exampleById(id: string): SandboxExample | null {
  return SANDBOX_EXAMPLES.find((example) => example.id === id) ?? null;
}
