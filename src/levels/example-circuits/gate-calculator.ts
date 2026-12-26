import type { Graph, Instance, WireEnd } from '../../core/graph';
import { addInstance, connect, emptyGraph } from '../../core/graph';
import multiplierSource from './8x8-multiplier.json';

/** 一段已驱动信号的位端点（某个实例的输出引脚）。 */
type Bit = WireEnd;

interface RawWire {
  readonly id: string;
  readonly from: WireEnd;
  readonly to: WireEnd;
}

interface RawGraph {
  readonly instances: readonly Instance[];
  readonly wires: readonly RawWire[];
}

interface Packer {
  /** 在本模块的网格里放下一个门并返回实例 id。 */
  add(def: string): string;
}

interface Ops {
  not(a: Bit): Bit;
  and(a: Bit, b: Bit): Bit;
  or(a: Bit, b: Bit): Bit;
  xor(a: Bit, b: Bit): Bit;
}

function bit(inst: string, port = 'out'): Bit {
  return { inst, port };
}

/** 每个模块自己的网格布局：元件不重叠、坐标全部落在 8 像素网格上。 */
function packer(graph: Graph, prefix: string, x0: number, y0: number, cols: number): Packer {
  let next = 0;
  return {
    add(def: string): string {
      const index = next;
      next += 1;
      const id = `${prefix}${index + 1}`;
      const x = x0 + (index % cols) * 144;
      const y = y0 + Math.floor(index / cols) * 104;
      addInstance(graph, def, x, y, id);
      return id;
    },
  };
}

function ops(graph: Graph, pack: Packer): Ops {
  const gate = (def: string, inputs: readonly Bit[]): Bit => {
    const id = pack.add(def);
    const ports = def === 'not' ? ['a'] : ['a', 'b'];
    inputs.forEach((input, index) => connect(graph, input, { inst: id, port: ports[index]! }));
    return bit(id);
  };
  return {
    not: (a) => gate('not', [a]),
    and: (a, b) => gate('and', [a, b]),
    or: (a, b) => gate('or', [a, b]),
    xor: (a, b) => gate('xor', [a, b]),
  };
}

/** 5 门全加器：两个 XOR、两个 AND、一个 OR（与示例里的门级加法器同构）。 */
function fullAdder(
  g: Ops,
  a: Bit,
  b: Bit,
  cin: Bit,
): { readonly sum: Bit; readonly cout: Bit } {
  const s1 = g.xor(a, b);
  const a1 = g.and(a, b);
  const sum = g.xor(s1, cin);
  const a2 = g.and(s1, cin);
  return { sum, cout: g.or(a1, a2) };
}

/** 16 位二选一：sel=1 取 whenOne，sel=0 取 whenZero。每位 3 门。 */
function mux16(
  g: Ops,
  sel: Bit,
  whenOne: readonly Bit[],
  whenZero: readonly Bit[],
): Bit[] {
  return whenZero.map((fallback, index) => {
    const chosen = whenOne[index]!;
    const difference = g.xor(fallback, chosen);
    const masked = g.and(sel, difference);
    return g.xor(fallback, masked);
  });
}

/**
 * 把已导出的 8×8 门级乘法器克隆进当前图里，去掉它自己的 IN/OUT 连接器，
 * 把输入改接到计算器的输入端点，并返回它的 16 位输出端点。
 */
function cloneMultiplier(
  graph: Graph,
  inputA: Bit,
  inputB: Bit,
  offsetX: number,
  offsetY: number,
): Bit {
  const reference = multiplierSource as unknown as RawGraph;
  const removed = new Set(['IN_1', 'IN_2', 'OUT_1']);
  for (const inst of reference.instances) {
    if (removed.has(inst.id)) continue;
    const clone = addInstance(graph, inst.def, inst.x + offsetX, inst.y + offsetY, `MUL_${inst.id}`);
    clone.rot = inst.rot;
    Object.assign(clone.params, inst.params);
  }
  const remap = (end: WireEnd): WireEnd => {
    if (end.inst === 'IN_1') return inputA;
    if (end.inst === 'IN_2') return inputB;
    return { inst: `MUL_${end.inst}`, port: end.port };
  };
  let output: Bit | null = null;
  let wireNumber = 0;
  for (const wire of reference.wires) {
    if (wire.to.inst === 'OUT_1') {
      output = remap(wire.from);
      continue;
    }
    if (wire.from.inst === 'OUT_1' || wire.to.inst === 'IN_1' || wire.to.inst === 'IN_2') continue;
    wireNumber += 1;
    connect(graph, remap(wire.from), remap(wire.to), `MW_${wireNumber}`);
  }
  if (output === null) throw new Error('8x8 multiplier reference has no output wire');
  return output;
}

/**
 * 8 位整数平方根（向下取整）：4 级恢复余数法，返回零扩展的 16 位结果。
 * 每级 8 个全加器做一次 8 位试减，再由 8 位选择器决定余数；根位就是试减进位。
 */
function buildSqrt8(
  g: Ops,
  aBits: readonly Bit[],
  zero: Bit,
  one: Bit,
): Bit[] {
  let rootBits: Bit[] = [];
  let remainder: Bit[] = new Array<Bit>(8).fill(zero);
  const quotient: Bit[] = new Array<Bit>(4);
  for (let stage = 3; stage >= 0; stage -= 1) {
    const temp: Bit[] = [
      aBits[2 * stage]!,
      aBits[2 * stage + 1]!,
      ...remainder.slice(0, 6),
    ];
    // ~((root << 2) | 1) = ~1 at bit0, ~0 at bit1, ~root[j] at bit j+2, 1 above.
    const negCandidate: Bit[] = [zero, one];
    for (const rootBit of rootBits) negCandidate.push(g.not(rootBit));
    while (negCandidate.length < 8) negCandidate.push(one);
    let carry = one;
    const difference: Bit[] = [];
    for (let index = 0; index < 8; index += 1) {
      const fa = fullAdder(g, temp[index]!, negCandidate[index]!, carry);
      difference.push(fa.sum);
      carry = fa.cout;
    }
    const greaterOrEqual = carry;
    quotient[stage] = greaterOrEqual;
    remainder = mux16(g, greaterOrEqual, difference, temp).slice(0, 8);
    rootBits = [greaterOrEqual, ...rootBits];
  }
  return [...quotient, ...new Array<Bit>(12).fill(zero)];
}

interface CalculatorVariant {
  readonly scientific: boolean;
}

/**
 * 8 位计算器（基础门）：四则或科学版共用同一套算术数据通路。
 *
 * 数据通路全部由基础门组成（AND/OR/NOT/XOR，不调用 add8/mul8/div8/mux8，
 * 也没有 full_adder、mem1 或 const_on/off）：
 * - 16 位加减共用一条行波进位链；减法用 XOR 取反 B、进位输入接 BTN_SUB；
 * - 8×8 乘法克隆 320 门阵列；科学版在 B 前加 8 位选择器，BTN_SQ 时把 B 换成 A
 *   得到 A²；
 * - 8÷8 恢复余数除法器同时给出商和余数（BTN_DIV / BTN_MOD）；除以 0 商为 255、
 *   余数等于被除数；
 * - 科学版额外有 4 级恢复余数平方根器（BTN_SQRT），输出向下取整的 √A；
 * - 选择器网络把各结果选成 16 位，BTN_EQ 与任一运算符按钮相与作为输出使能。
 *
 * 所有按钮都是 `button` 元件：运算符按钮用 params.group=1 互斥，等号按钮独立
 * 拨动；标签直接写在按钮身上。
 */
function buildCalculator(variant: CalculatorVariant): Graph {
  const scientific = variant.scientific;
  const graph = emptyGraph('sandbox');

  const inputA = addInstance(graph, 'level_input', 80, 80, 'IN_A');
  inputA.params.width = 8;
  const inputB = addInstance(graph, 'level_input', 80, 200, 'IN_B');
  inputB.params.width = 8;

  const button = (
    id: string,
    label: string,
    x: number,
    group: number | undefined,
  ): Instance => {
    const inst = addInstance(graph, 'button', x, 80, id);
    inst.label = label;
    if (group !== undefined) inst.params.group = group;
    return inst;
  };
  const operatorSpecs: ReadonlyArray<readonly [string, string]> = scientific
    ? [
        ['ADD', '+'],
        ['SUB', '−'],
        ['MUL', '×'],
        ['DIV', '÷'],
        ['MOD', '%'],
        ['SQ', 'x²'],
        ['SQRT', '√'],
      ]
    : [
        ['ADD', '+'],
        ['SUB', '−'],
        ['MUL', '×'],
        ['DIV', '÷'],
      ];
  const operatorButtons = new Map<string, Instance>();
  operatorSpecs.forEach(([key, label], index) => {
    operatorButtons.set(key, button(`BTN_${key}`, label, 360 + index * 112, 1));
  });
  const buttonEq = button('BTN_EQ', '=', 360 + operatorSpecs.length * 112, undefined);
  const select = (key: string): Bit => bit(operatorButtons.get(key)!.id);
  const addSel = select('ADD');
  const subSel = select('SUB');
  const mulSel = select('MUL');
  const divSel = select('DIV');
  const eqSel = bit(buttonEq.id);

  const splitA = addInstance(graph, 'splitter', 80, 340, 'SPLIT_A');
  const splitB = addInstance(graph, 'splitter', 200, 340, 'SPLIT_B');
  connect(graph, bit(inputA.id), { inst: splitA.id, port: 'in' });
  connect(graph, bit(inputB.id), { inst: splitB.id, port: 'in' });
  const aBits = Array.from({ length: 8 }, (_, index) => bit(splitA.id, `b${index}`));
  const bBits = Array.from({ length: 8 }, (_, index) => bit(splitB.id, `b${index}`));

  // 共享的 0/1 常量：AND(x, NOT x) = 0、OR(x, NOT x) = 1。
  const constants = ops(graph, packer(graph, 'CT', 360, 360, 3));
  const probe = aBits[0]!;
  const probeNot = constants.not(probe);
  const zero = constants.and(probe, probeNot);
  const one = constants.or(probe, probeNot);

  // 16 位加减：低 8 位用 B XOR sub，高 8 位 A=0、B=sub；进位输入=sub。
  const adder = ops(graph, packer(graph, 'AD', 80, 560, 16));
  const addSubBits: Bit[] = [];
  let carry = subSel;
  for (let index = 0; index < 8; index += 1) {
    const bControlled = adder.xor(bBits[index]!, subSel);
    const fa = fullAdder(adder, aBits[index]!, bControlled, carry);
    addSubBits.push(fa.sum);
    carry = fa.cout;
  }
  for (let index = 0; index < 8; index += 1) {
    const fa = fullAdder(adder, zero, subSel, carry);
    addSubBits.push(fa.sum);
    carry = fa.cout;
  }

  // 结果选择器门库；科学版的乘法操作数选择先占前面的格子。
  const mux = ops(
    graph,
    packer(graph, 'MX', 2440, 360, scientific ? 30 : 24),
  );
  let secondMultiplierInput = bit(inputB.id);
  if (scientific) {
    const sqSel = select('SQ');
    const pickedB = bBits.map((bBit, index) => {
      const aBit = aBits[index]!;
      const difference = mux.xor(bBit, aBit);
      const masked = mux.and(sqSel, difference);
      return mux.xor(bBit, masked);
    });
    const makeMulB = addInstance(graph, 'maker', 4480, 1400, 'MAKE_MULB');
    pickedB.forEach((value, index) => connect(graph, value, { inst: makeMulB.id, port: `b${index}` }));
    secondMultiplierInput = bit(makeMulB.id);
  }

  // 8×8 乘法：克隆参考乘法器，输出 16 位再拆成位。
  const mulOutput = scientific
    ? cloneMultiplier(graph, bit(inputA.id), secondMultiplierInput, 32, 2600)
    : cloneMultiplier(graph, bit(inputA.id), secondMultiplierInput, 32, 2200);
  const splitMul = addInstance(
    graph,
    'splitter16',
    4880,
    scientific ? 5344 : 2200,
    'SPLIT_MUL',
  );
  connect(graph, mulOutput, { inst: splitMul.id, port: 'in' });
  const mulBits = Array.from({ length: 16 }, (_, index) => bit(splitMul.id, `b${index}`));

  // 8÷8 恢复余数除法：同时保留最后的余数供 `%` 使用。
  const divider = ops(graph, packer(graph, 'DV', 80, scientific ? 5800 : 5448, 30));
  const notB = bBits.map((value) => divider.not(value));
  const negB: Bit[] = [...notB, one];
  let remainder: Bit[] = new Array<Bit>(8).fill(zero);
  const quotient: Bit[] = new Array<Bit>(8);
  for (let index = 7; index >= 0; index -= 1) {
    const shifted: Bit[] = [aBits[index]!, ...remainder];
    let trialCarry = one;
    const difference: Bit[] = [];
    for (let bitIndex = 0; bitIndex < 9; bitIndex += 1) {
      const fa = fullAdder(divider, shifted[bitIndex]!, negB[bitIndex]!, trialCarry);
      difference.push(fa.sum);
      trialCarry = fa.cout;
    }
    const greaterOrEqual = trialCarry;
    quotient[index] = greaterOrEqual;
    const next: Bit[] = [];
    for (let bitIndex = 0; bitIndex < 8; bitIndex += 1) {
      const selected = divider.xor(shifted[bitIndex]!, difference[bitIndex]!);
      const masked = divider.and(greaterOrEqual, selected);
      next.push(divider.xor(shifted[bitIndex]!, masked));
    }
    remainder = next;
  }
  const divBits: Bit[] = [...quotient, ...new Array<Bit>(8).fill(zero)];
  const modBits: Bit[] = [...remainder, ...new Array<Bit>(8).fill(zero)];

  let resultBits: Bit[];
  if (scientific) {
    const modSel = select('MOD');
    const sqSel = select('SQ');
    const sqrtSel = select('SQRT');
    const sqrtBits = buildSqrt8(
      ops(graph, packer(graph, 'SQ', 80, 1400, 30)),
      aBits,
      zero,
      one,
    );
    const useMul = mux.or(mulSel, sqSel);
    const afterMul = mux16(mux, useMul, mulBits, addSubBits);
    const divOrMod = mux16(mux, modSel, modBits, divBits);
    const useDiv = mux.or(divSel, modSel);
    const afterDiv = mux16(mux, useDiv, divOrMod, afterMul);
    const afterSqrt = mux16(mux, sqrtSel, sqrtBits, afterDiv);
    const addOrSub = mux.or(addSel, subSel);
    const withMul = mux.or(addOrSub, useMul);
    const withDiv = mux.or(withMul, useDiv);
    const anyOperator = mux.or(withDiv, sqrtSel);
    const outputEnable = mux.and(eqSel, anyOperator);
    resultBits = afterSqrt.map((value) => mux.and(value, outputEnable));
  } else {
    const afterMul = mux16(mux, mulSel, mulBits, addSubBits);
    const afterDiv = mux16(mux, divSel, divBits, afterMul);
    const addOrSub = mux.or(addSel, subSel);
    const mulOrDiv = mux.or(mulSel, divSel);
    const anyOperator = mux.or(addOrSub, mulOrDiv);
    const outputEnable = mux.and(eqSel, anyOperator);
    resultBits = afterDiv.map((value) => mux.and(value, outputEnable));
  }

  const makerX = scientific ? 6900 : 6200;
  const maker = addInstance(graph, 'maker16', makerX, 400, 'MAKE_R');
  resultBits.forEach((value, index) => connect(graph, value, { inst: maker.id, port: `b${index}` }));
  const output = addInstance(graph, 'level_output', makerX + 200, 456, 'OUT_R');
  output.params.width = 16;
  connect(graph, bit(maker.id), { inst: output.id, port: 'in' });

  return graph;
}

/** 8 位四则计算器：+ − × ÷ 与 =，全基础门。 */
export function buildCalculator8Gates(): Graph {
  return buildCalculator({ scientific: false });
}

/** 8 位科学计算器：在四则上增加 %、x² 与 √，全基础门。 */
export function buildScientificCalculator8Gates(): Graph {
  return buildCalculator({ scientific: true });
}
