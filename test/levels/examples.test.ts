import { describe, expect, it } from 'vitest';
import { createRegistry } from '../../src/core/registry';
import { BASE_DEFS } from '../../src/core/defs/index';
import { validateGraph, type Graph } from '../../src/core/graph';
import { compile, Simulation } from '../../src/core/net';
import { bindSandboxIo } from '../../src/levels/checks';
import { SANDBOX_LEVEL, sandboxPins } from '../../src/levels/sandbox';
import { SANDBOX_EXAMPLES, exampleById, type ExampleId } from '../../src/levels/examples';
import { buildImage } from '../../src/flash/build';
import { isImage } from '../../src/flash/image';

const registry = createRegistry(BASE_DEFS);

/** 示例里允许出现的全部元件：只有基础逻辑门、板载连接器，以及纯连线的分离/合并器。 */
const BASIC_GATE_IDS = new Set([
  'not',
  'and',
  'or',
  'nand',
  'nor',
  'xor',
  'xnor',
  'and3',
  'or3',
]);

function ioFor(graph: Graph, allowedWarnings: readonly string[] = []) {
  const issues = validateGraph(graph, registry).filter(
    (issue) => !allowedWarnings.includes(issue.code),
  );
  expect(issues).toEqual([]);
  const net = compile(graph, registry);
  const sim = new Simulation(net, registry);
  const io = bindSandboxIo(sim, net, sandboxPins(graph, registry));
  sim.reset();
  return io;
}

function graphOf(id: ExampleId): Graph {
  const example = exampleById(id);
  expect(example).not.toBeNull();
  return example!.build();
}

describe('built-in sandbox examples', () => {
  it('lists ten gate-level examples with fresh graphs on every build', () => {
    expect(SANDBOX_EXAMPLES.map((example) => example.id)).toEqual([
      'boardLogicGates',
      'boardFullAdder',
      'adder8Gates',
      'multiplier8Gates',
      'counter8Gates',
      'calculator8Gates',
      'scientificCalculator8Gates',
      'boardAdder4',
      'boardToggleLeds',
      'boardClockCounter5',
    ]);
    expect(new Set(SANDBOX_EXAMPLES.map((example) => example.name.zh)).size).toBe(10);
    for (const example of SANDBOX_EXAMPLES) {
      expect(example.name.zh.length).toBeGreaterThan(0);
      expect(example.name.en.length).toBeGreaterThan(0);
      expect(example.summary.zh.length).toBeGreaterThan(0);
      const first = example.build();
      const second = example.build();
      expect(first).not.toBe(second);
      expect(first.instances).not.toBe(second.instances);
      expect(first.wires).not.toBe(second.wires);
      expect(exampleById(example.id)).toBe(example);
    }
    expect(exampleById('missing')).toBeNull();
  });

  it('uses only basic gates, connectors and wiring helpers — never high-level blocks or blueprints', () => {
    const wiring = new Set([
      'level_input',
      'level_output',
      'splitter',
      'splitter16',
      'maker',
      'maker16',
    ]);
    for (const example of SANDBOX_EXAMPLES) {
      const graph = example.build();
      expect(graph.customComponents).toEqual([]);
      for (const inst of graph.instances) {
        const usesMemory =
          example.id === 'counter8Gates' ||
          example.id === 'boardAdder4' ||
          example.id === 'boardToggleLeds' ||
          example.id === 'boardClockCounter5';
        const ok =
          BASIC_GATE_IDS.has(inst.def) ||
          wiring.has(inst.def) ||
          (usesMemory && inst.def === 'mem1') ||
          ((example.id === 'calculator8Gates' || example.id === 'scientificCalculator8Gates') &&
            inst.def === 'button');
        expect(ok, `${example.id}: ${inst.id} (${inst.def})`).toBe(true);
      }
    }
  });

  it('maps boardLogicGates and boardFullAdder connectors to D0–D8 buttons and D9–D13 LEDs', () => {
    const leds = {
      OUT_D13: '13',
      OUT_D12: '12',
      OUT_D11: '11',
      OUT_D10: '10',
      OUT_D9: '9',
    };
    expect(exampleById('boardLogicGates')?.pins).toEqual({
      IN_0: '0',
      IN_1: '1',
      IN_2: '2',
      IN_3: '3',
      IN_4: '4',
      IN_5: '5',
      IN_6: '6',
      IN_7: '7',
      IN_8: '8',
      ...leds,
    });
    expect(exampleById('boardFullAdder')?.pins).toEqual({
      IN_A: '0',
      IN_B: '1',
      IN_CIN: '2',
      ...leds,
    });
    expect(exampleById('adder8Gates')?.pins).toBeUndefined();
    expect(exampleById('multiplier8Gates')?.pins).toBeUndefined();
    expect(exampleById('calculator8Gates')?.pins).toBeUndefined();
  });

  it('maps the three new board examples to their buttons and LEDs', () => {
    expect(exampleById('boardAdder4')?.pins).toEqual({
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
    });
    expect(exampleById('boardAdder4')?.clockHz).toBe(100);

    expect(exampleById('boardToggleLeds')?.pins).toEqual({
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
    });
    expect(exampleById('boardToggleLeds')?.clockHz).toBe(100);

    expect(exampleById('boardClockCounter5')?.pins).toEqual({
      OUT_Q0: '9',
      OUT_Q1: '10',
      OUT_Q2: '11',
      OUT_Q3: '12',
      OUT_Q4: '13',
    });
    expect(exampleById('boardClockCounter5')?.clockHz).toBe(1);
  });

  it('maps counter8Gates to D0–D8 buttons, D9–D13 LEDs and A0–A2 high bits', () => {
    const example = exampleById('counter8Gates');
    expect(example?.pins).toEqual({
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
    });
    expect(example?.pins?.IN_RESET).toBeUndefined();
    expect(example?.clockHz).toBe(100);
  });

  it('scientificCalculator8Gates: seven operators + equals, all basic gates, including divider remainder and restoring sqrt', () => {
    const graph = graphOf('scientificCalculator8Gates');
    const defs = graph.instances.map((inst) => inst.def);
    const count = (def: string): number => defs.filter((d) => d === def).length;
    expect(count('level_input')).toBe(2);
    expect(count('level_output')).toBe(1);
    expect(count('button')).toBe(8);
    expect(count('mem1')).toBe(0);
    expect(count('not')).toBe(15);
    expect(count('xor')).toBe(688);
    expect(count('and')).toBe(594);
    expect(count('or')).toBe(175);
    expect(count('splitter')).toBe(4);
    expect(count('splitter16')).toBe(1);
    expect(count('maker')).toBe(1);
    expect(count('maker16')).toBe(2);
    expect(
      defs.some(
        (d) =>
          d === 'add8' ||
          d === 'mul8' ||
          d === 'div8' ||
          d === 'mux8' ||
          d === 'full_adder' ||
          d === 'const_on' ||
          d === 'const_off',
      ),
    ).toBe(false);
    const buttons = graph.instances.filter((inst) => inst.def === 'button');
    expect(buttons.map((inst) => inst.label).sort()).toEqual(['%', '+', '=', 'x²', '×', '÷', '√', '−'].sort());
    expect(buttons.filter((inst) => inst.params.group === 1)).toHaveLength(7);
    expect(buttons.find((inst) => inst.label === '=')?.params.group).toBeUndefined();
    const inputs = graph.instances.filter((inst) => inst.def === 'level_input');
    expect(inputs.map((inst) => inst.id).sort()).toEqual(['IN_A', 'IN_B']);
    const outputs = graph.instances.filter((inst) => inst.def === 'level_output');
    expect(outputs.map((inst) => `${inst.id}:${inst.params.width ?? 1}`)).toEqual(['OUT_R:16']);
  });

  it('scientificCalculator8Gates computes all seven operations and gates output with =', () => {
    const graph = graphOf('scientificCalculator8Gates');
    const io = ioFor(graph);
    const ops = ['BTN_ADD', 'BTN_SUB', 'BTN_MUL', 'BTN_DIV', 'BTN_MOD', 'BTN_SQ', 'BTN_SQRT'];
    const run = (a: number, b: number, op: string | null, equals = 1): number => {
      io.writeInput('IN_A', a);
      io.writeInput('IN_B', b);
      for (const id of ops) io.writeInput(id, id === op ? 1 : 0);
      io.writeInput('BTN_EQ', equals);
      io.settle();
      return io.readOutput('OUT_R');
    };
    const cases: Array<[number, number, string, number]> = [
      [200, 55, 'BTN_ADD', 255],
      [255, 255, 'BTN_ADD', 510],
      [3, 5, 'BTN_SUB', 65534],
      [255, 255, 'BTN_MUL', 65025],
      [17, 5, 'BTN_DIV', 3],
      [1, 0, 'BTN_DIV', 255],
      [17, 5, 'BTN_MOD', 2],
      [100, 7, 'BTN_MOD', 2],
      [255, 16, 'BTN_MOD', 15],
      [123, 0, 'BTN_MOD', 123],
      [0, 0, 'BTN_SQ', 0],
      [15, 99, 'BTN_SQ', 225],
      [16, 0, 'BTN_SQ', 256],
      [255, 0, 'BTN_SQ', 65025],
      [0, 99, 'BTN_SQRT', 0],
      [1, 0, 'BTN_SQRT', 1],
      [2, 0, 'BTN_SQRT', 1],
      [3, 0, 'BTN_SQRT', 1],
      [4, 0, 'BTN_SQRT', 2],
      [8, 0, 'BTN_SQRT', 2],
      [9, 0, 'BTN_SQRT', 3],
      [15, 0, 'BTN_SQRT', 3],
      [16, 0, 'BTN_SQRT', 4],
      [24, 0, 'BTN_SQRT', 4],
      [25, 0, 'BTN_SQRT', 5],
      [80, 0, 'BTN_SQRT', 8],
      [99, 0, 'BTN_SQRT', 9],
      [100, 0, 'BTN_SQRT', 10],
      [120, 0, 'BTN_SQRT', 10],
      [143, 0, 'BTN_SQRT', 11],
      [144, 0, 'BTN_SQRT', 12],
      [200, 0, 'BTN_SQRT', 14],
      [224, 0, 'BTN_SQRT', 14],
      [225, 0, 'BTN_SQRT', 15],
      [255, 0, 'BTN_SQRT', 15],
    ];
    for (const [a, b, op, want] of cases) {
      expect(run(a, b, op), `${op}(${a}, ${b})`).toBe(want);
    }
    expect(run(9, 4, 'BTN_ADD', 0)).toBe(0);
    expect(run(9, 4, null, 1)).toBe(0);
    expect(run(9, 16, 'BTN_SQRT', 0)).toBe(0);
  });

  it('counter8Gates: 17 mem1 + 52 basic gates count on button changes, reset and wrap', () => {
    const graph = graphOf('counter8Gates');
    const defs = graph.instances.map((inst) => inst.def);
    const count = (def: string): number => defs.filter((d) => d === def).length;
    expect(count('mem1')).toBe(17);
    expect(count('not')).toBe(3);
    expect(count('xor')).toBe(16);
    expect(count('and')).toBe(23);
    expect(count('or')).toBe(10);
    expect(count('level_input')).toBe(10);
    expect(count('level_output')).toBe(8);
    expect(defs.some((d) => d === 'counter8' || d === 'reg8' || d === 'add8' || d === 'full_adder')).toBe(false);
    expect(graph.instances.every((inst) => (inst.params.width ?? 1) === 1)).toBe(true);

    const readOf = (io: ReturnType<typeof ioFor>): number => {
      let value = 0;
      for (let bit = 0; bit < 8; bit += 1) value |= io.readOutput(`OUT_B${bit}`) << bit;
      return value;
    };

    // 虚拟板：初始全 0；点击任意按钮翻转 0/1 一次就加一，reset 清零。
    // 状态反馈回路必然被 validateGraph 提醒；只允许这一条警告。
    const virtual = ioFor(graph, ['feedback-loop']);
    const readVirtual = (): number => readOf(virtual);
    const tick = (io: ReturnType<typeof ioFor>): void => {
      io.settle();
      io.tick();
      io.settle();
    };
    virtual.reset();
    virtual.settle();
    expect(readVirtual()).toBe(0);
    tick(virtual);
    expect(readVirtual()).toBe(0);
    for (const [button, value, expected] of [
      [0, 1, 1],
      [1, 1, 2],
      [0, 0, 3],
      [2, 1, 4],
    ] as const) {
      virtual.writeInput(`IN_BTN${button}`, value);
      tick(virtual);
      expect(readVirtual()).toBe(expected);
    }
    virtual.writeInput('IN_RESET', 1);
    tick(virtual);
    expect(readVirtual()).toBe(0);
    tick(virtual);
    expect(readVirtual()).toBe(0);
    virtual.writeInput('IN_RESET', 0);
    tick(virtual);
    expect(readVirtual()).toBe(0);

    // 物理板：上拉空闲全 1；上电不误加，按下某键 +1，按住不重复，松开不再加。
    const physical = ioFor(graph, ['feedback-loop']);
    physical.reset();
    for (let button = 0; button < 9; button += 1) physical.writeInput(`IN_BTN${button}`, 1);
    physical.settle();
    tick(physical);
    expect(readOf(physical)).toBe(0);
    physical.writeInput('IN_BTN3', 0);
    tick(physical);
    expect(readOf(physical)).toBe(1);
    tick(physical);
    expect(readOf(physical)).toBe(1);
    physical.writeInput('IN_BTN3', 1);
    tick(physical);
    expect(readOf(physical)).toBe(1);
    physical.writeInput('IN_BTN8', 0);
    tick(physical);
    expect(readOf(physical)).toBe(2);

    // 翻转 255 次正好数到 255，再翻一次回绕到 0。
    const wrapping = ioFor(graph, ['feedback-loop']);
    wrapping.reset();
    wrapping.settle();
    tick(wrapping);
    let level = 0;
    for (let step = 1; step <= 255; step += 1) {
      level ^= 1;
      wrapping.writeInput('IN_BTN0', level);
      tick(wrapping);
    }
    expect(readOf(wrapping)).toBe(255);
    level ^= 1;
    wrapping.writeInput('IN_BTN0', level);
    tick(wrapping);
    expect(readOf(wrapping)).toBe(0);
  });

  it('calculator8Gates: only basic gates, two 8-bit inputs, five labelled buttons and one 16-bit output', () => {
    const graph = graphOf('calculator8Gates');
    const defs = graph.instances.map((inst) => inst.def);
    const count = (def: string): number => defs.filter((d) => d === def).length;
    expect(count('level_input')).toBe(2);
    expect(count('level_output')).toBe(1);
    expect(count('button')).toBe(5);
    expect(count('splitter')).toBe(4);
    expect(count('splitter16')).toBe(1);
    expect(count('maker16')).toBe(2);
    expect(count('not')).toBe(9);
    expect(count('xor')).toBe(480);
    expect(count('and')).toBe(458);
    expect(count('or')).toBe(140);
    expect(count('mem1')).toBe(0);
    expect(
      defs.some(
        (d) =>
          d === 'add8' ||
          d === 'mul8' ||
          d === 'div8' ||
          d === 'mux8' ||
          d === 'full_adder' ||
          d === 'const_on' ||
          d === 'const_off',
      ),
    ).toBe(false);
    const inputs = graph.instances.filter((inst) => inst.def === 'level_input');
    expect(inputs.map((inst) => inst.id).sort()).toEqual(['IN_A', 'IN_B']);
    expect(inputs.every((inst) => inst.params.width === 8)).toBe(true);
    const outputs = graph.instances.filter((inst) => inst.def === 'level_output');
    expect(outputs.map((inst) => inst.id)).toEqual(['OUT_R']);
    expect(outputs[0]?.params.width).toBe(16);
    const buttons = graph.instances.filter((inst) => inst.def === 'button');
    expect(buttons.map((inst) => inst.label).sort()).toEqual(['+', '=', '×', '÷', '−'].sort());
    const operatorButtons = buttons.filter((inst) => inst.params.group === 1);
    expect(operatorButtons.map((inst) => inst.label).sort()).toEqual(['+', '×', '÷', '−'].sort());
    expect(buttons.find((inst) => inst.label === '=')?.params.group).toBeUndefined();
    expect(exampleById('calculator8Gates')?.pins).toBeUndefined();
  });

  it('calculator8Gates computes +, −, ×, ÷ and gates output with =', () => {
    const graph = graphOf('calculator8Gates');
    const io = ioFor(graph);
    const buttons = ['BTN_ADD', 'BTN_SUB', 'BTN_MUL', 'BTN_DIV'];
    const setButtons = (active: string | null, equals: number): void => {
      for (const id of buttons) io.writeInput(id, id === active ? 1 : 0);
      io.writeInput('BTN_EQ', equals);
    };
    const run = (a: number, b: number, op: string | null, equals = 1): number => {
      io.writeInput('IN_A', a);
      io.writeInput('IN_B', b);
      setButtons(op, equals);
      io.settle();
      return io.readOutput('OUT_R');
    };

    const cases: Array<[number, number, string, number]> = [
      [0, 0, 'BTN_ADD', 0],
      [1, 2, 'BTN_ADD', 3],
      [127, 1, 'BTN_ADD', 128],
      [255, 1, 'BTN_ADD', 256],
      [255, 255, 'BTN_ADD', 510],
      [200, 100, 'BTN_ADD', 300],
      [0, 0, 'BTN_SUB', 0],
      [5, 3, 'BTN_SUB', 2],
      [3, 5, 'BTN_SUB', 65534],
      [0, 1, 'BTN_SUB', 65535],
      [255, 1, 'BTN_SUB', 254],
      [1, 255, 'BTN_SUB', 65282],
      [0, 255, 'BTN_MUL', 0],
      [1, 255, 'BTN_MUL', 255],
      [12, 11, 'BTN_MUL', 132],
      [15, 15, 'BTN_MUL', 225],
      [16, 16, 'BTN_MUL', 256],
      [37, 91, 'BTN_MUL', 3367],
      [200, 100, 'BTN_MUL', 20000],
      [255, 255, 'BTN_MUL', 65025],
      [0, 1, 'BTN_DIV', 0],
      [7, 2, 'BTN_DIV', 3],
      [255, 1, 'BTN_DIV', 255],
      [255, 16, 'BTN_DIV', 15],
      [200, 100, 'BTN_DIV', 2],
      [100, 200, 'BTN_DIV', 0],
      [1, 0, 'BTN_DIV', 255],
      [123, 0, 'BTN_DIV', 255],
    ];
    for (const [a, b, op, want] of cases) {
      expect(run(a, b, op), `${a} ${op} ${b}`).toBe(want);
    }
    // Equal gates the result; no operator selected also outputs zero.
    expect(run(9, 4, 'BTN_ADD', 0)).toBe(0);
    expect(run(9, 4, null, 1)).toBe(0);
    expect(run(9, 4, null, 0)).toBe(0);
  });

  it('counter8Gates builds a standalone Uno image with nine preset inputs and eight outputs', () => {
    const example = exampleById('counter8Gates')!;
    const result = buildImage(example.build(), registry, SANDBOX_LEVEL, 'arduino:avr:uno', example.pins ?? {}, example.clockHz ?? 1);
    expect(isImage(result)).toBe(true);
    if (!isImage(result)) return;
    expect(result.image.edges).toHaveLength(17);
    expect(result.image.pinInputs).toHaveLength(9);
    expect(result.image.pinOutputs).toHaveLength(8);
  });

  it('boardAdder4: 9 toggle buttons + 4 full adders drive five LEDs consistently on virtual and physical boards', () => {
    const graph = graphOf('boardAdder4');
    const defs = graph.instances.map((inst) => inst.def);
    const count = (def: string): number => defs.filter((d) => d === def).length;
    expect(count('mem1')).toBe(18);
    expect(count('not')).toBe(11);
    expect(count('xor')).toBe(17);
    expect(count('and')).toBe(34);
    expect(count('or')).toBe(14);
    expect(count('level_input')).toBe(10);
    expect(count('level_output')).toBe(5);

    const readSum = (io: ReturnType<typeof ioFor>): number => {
      let value = 0;
      for (let index = 0; index < 4; index += 1) value |= io.readOutput(`OUT_S${index}`) << index;
      value |= io.readOutput('OUT_COUT') << 4;
      return value;
    };
    const tick = (io: ReturnType<typeof ioFor>): void => {
      io.settle();
      io.tick();
      io.settle();
    };
    const set = (io: ReturnType<typeof ioFor>, id: string, value: number): void => {
      io.writeInput(id, value);
      tick(io);
    };

    const virtual = ioFor(graph, ['feedback-loop']);
    virtual.reset();
    virtual.settle();
    tick(virtual);
    expect(readSum(virtual)).toBe(0);
    for (const id of ['IN_A0', 'IN_A1', 'IN_A3', 'IN_B0', 'IN_B1', 'IN_B2', 'IN_CIN']) {
      set(virtual, id, 1);
    }
    // A = 1+2+8 = 11, B = 1+2+4 = 7, Cin = 1 → 19。
    expect(readSum(virtual)).toBe(19);
    set(virtual, 'IN_A0', 0);
    expect(readSum(virtual)).toBe(18);
    virtual.writeInput('IN_RESET', 1);
    tick(virtual);
    expect(readSum(virtual)).toBe(0);
    virtual.writeInput('IN_RESET', 0);
    tick(virtual);
    expect(readSum(virtual)).toBe(0);

    const physical = ioFor(graph, ['feedback-loop']);
    physical.reset();
    for (const id of ['IN_A0', 'IN_A1', 'IN_A2', 'IN_A3', 'IN_B0', 'IN_B1', 'IN_B2', 'IN_B3', 'IN_CIN']) {
      physical.writeInput(id, 1);
    }
    physical.settle();
    tick(physical);
    expect(readSum(physical)).toBe(0); // 上拉空闲全 1 不产生翻转
    set(physical, 'IN_A0', 0);
    expect(readSum(physical)).toBe(1);
    tick(physical);
    expect(readSum(physical)).toBe(1); // 按住不重复
    set(physical, 'IN_A0', 1);
    expect(readSum(physical)).toBe(1); // 松开不重复
    set(physical, 'IN_A0', 0);
    expect(readSum(physical)).toBe(0); // 再按一次翻回 0
  });

  it('boardToggleLeds: five buttons toggle five LEDs independently and button 8 clears all', () => {
    const graph = graphOf('boardToggleLeds');
    const defs = graph.instances.map((inst) => inst.def);
    const count = (def: string): number => defs.filter((d) => d === def).length;
    expect(count('mem1')).toBe(11);
    expect(count('not')).toBe(8);
    expect(count('xor')).toBe(6);
    expect(count('and')).toBe(16);
    expect(count('or')).toBe(6);
    expect(count('level_input')).toBe(6);
    expect(count('level_output')).toBe(5);

    const read = (io: ReturnType<typeof ioFor>): number => {
      let value = 0;
      for (let bit = 0; bit < 5; bit += 1) value |= io.readOutput(`OUT_Q${bit}`) << bit;
      return value;
    };
    const tick = (io: ReturnType<typeof ioFor>): void => {
      io.settle();
      io.tick();
      io.settle();
    };
    const toggle = (io: ReturnType<typeof ioFor>, id: string, value: number): void => {
      io.writeInput(id, value);
      tick(io);
    };

    const virtual = ioFor(graph, ['feedback-loop']);
    virtual.reset();
    virtual.settle();
    tick(virtual);
    expect(read(virtual)).toBe(0);
    toggle(virtual, 'IN_BTN0', 1);
    expect(read(virtual)).toBe(1);
    toggle(virtual, 'IN_BTN2', 1);
    expect(read(virtual)).toBe(5);
    toggle(virtual, 'IN_BTN0', 0);
    expect(read(virtual)).toBe(4);
    toggle(virtual, 'IN_RST', 1);
    expect(read(virtual)).toBe(0);
    toggle(virtual, 'IN_RST', 0);
    expect(read(virtual)).toBe(0);
    toggle(virtual, 'IN_BTN4', 1);
    expect(read(virtual)).toBe(16);

    const physical = ioFor(graph, ['feedback-loop']);
    physical.reset();
    for (const id of ['IN_BTN0', 'IN_BTN1', 'IN_BTN2', 'IN_BTN3', 'IN_BTN4', 'IN_RST']) {
      physical.writeInput(id, 1);
    }
    physical.settle();
    tick(physical);
    expect(read(physical)).toBe(0);
    toggle(physical, 'IN_BTN1', 0);
    expect(read(physical)).toBe(2);
    toggle(physical, 'IN_BTN1', 1);
    expect(read(physical)).toBe(2);
    toggle(physical, 'IN_RST', 0);
    expect(read(physical)).toBe(0);
    toggle(physical, 'IN_RST', 1);
    expect(read(physical)).toBe(0);
  });

  it('boardClockCounter5: a 1 Hz clock counts 0–31, wraps and clears synchronously', () => {
    const graph = graphOf('boardClockCounter5');
    const defs = graph.instances.map((inst) => inst.def);
    const count = (def: string): number => defs.filter((d) => d === def).length;
    expect(count('mem1')).toBe(5);
    expect(count('not')).toBe(2);
    expect(count('xor')).toBe(4);
    expect(count('and')).toBe(8);
    expect(count('or')).toBe(1);
    expect(count('level_input')).toBe(1);
    expect(count('level_output')).toBe(5);

    const io = ioFor(graph, ['feedback-loop']);
    const read = (): number => {
      let value = 0;
      for (let bit = 0; bit < 5; bit += 1) value |= io.readOutput(`OUT_Q${bit}`) << bit;
      return value;
    };
    const tick = (): void => {
      io.settle();
      io.tick();
      io.settle();
    };
    io.reset();
    io.settle();
    tick();
    expect(read()).toBe(1);
    io.writeInput('IN_RESET', 1);
    tick();
    expect(read()).toBe(0);
    tick();
    expect(read()).toBe(0);
    io.writeInput('IN_RESET', 0);
    for (let step = 1; step <= 31; step += 1) {
      tick();
      expect(read()).toBe(step);
    }
    tick();
    expect(read()).toBe(0);
    tick();
    expect(read()).toBe(1);
  });

  it('boardAdder4, boardToggleLeds and boardClockCounter5 build Uno images', () => {
    const desktop = registry;
    for (const [id, edges, inputs, outputs] of [
      ['boardAdder4', 18, 9, 5],
      ['boardToggleLeds', 11, 6, 5],
      ['boardClockCounter5', 5, 0, 5],
    ] as const) {
      const example = exampleById(id)!;
      const result = buildImage(
        example.build(),
        desktop,
        SANDBOX_LEVEL,
        'arduino:avr:uno',
        example.pins ?? {},
        example.clockHz ?? 1,
      );
      expect(isImage(result), id).toBe(true);
      if (!isImage(result)) continue;
      expect(result.image.edges, id).toHaveLength(edges);
      expect(result.image.pinInputs, id).toHaveLength(inputs);
      expect(result.image.pinOutputs, id).toHaveLength(outputs);
    }
  });

  it('boardLogicGates: 9 buttons through AND/OR/NOT/NAND/XOR to D13..D9', () => {
    const graph = graphOf('boardLogicGates');
    expect(graph.instances.filter((inst) => inst.def === 'level_input')).toHaveLength(9);
    expect(graph.instances.filter((inst) => inst.def === 'level_output')).toHaveLength(5);
    expect(graph.instances.filter((inst) => BASIC_GATE_IDS.has(inst.def))).toHaveLength(5);
    const io = ioFor(graph);
    // 初值全 0：NOT 0 = 1、NAND(0,0) = 1，其余为 0。
    expect([
      io.readOutput('OUT_D13'),
      io.readOutput('OUT_D12'),
      io.readOutput('OUT_D11'),
      io.readOutput('OUT_D10'),
      io.readOutput('OUT_D9'),
    ]).toEqual([0, 0, 1, 1, 0]);
    for (let mask = 0; mask < 1 << 9; mask += 1) {
      io.reset();
      for (let i = 0; i < 9; i += 1) io.writeInput(`IN_${i}`, (mask >> i) & 1);
      io.settle();
      const b = (i: number): number => (mask >> i) & 1;
      expect(io.readOutput('OUT_D13')).toBe(b(0) & b(1));
      expect(io.readOutput('OUT_D12')).toBe(b(2) | b(3));
      expect(io.readOutput('OUT_D11')).toBe(1 - b(4));
      expect(io.readOutput('OUT_D10')).toBe(1 - (b(5) & b(6)));
      expect(io.readOutput('OUT_D9')).toBe(b(7) ^ b(8));
    }
  });

  it('boardFullAdder: five basic gates (2 XOR + 2 AND + 1 OR) and exact board LED mapping', () => {
    const graph = graphOf('boardFullAdder');
    expect(graph.instances.filter((inst) => inst.def === 'level_input')).toHaveLength(3);
    expect(graph.instances.filter((inst) => inst.def === 'level_output')).toHaveLength(5);
    expect(graph.instances.map((inst) => inst.def).filter((d) => BASIC_GATE_IDS.has(d)).sort()).toEqual(
      ['and', 'and', 'or', 'xor', 'xor'],
    );
    expect(graph.instances.some((inst) => inst.def === 'full_adder')).toBe(false);
    const io = ioFor(graph);
    for (let a = 0; a <= 1; a += 1) {
      for (let b = 0; b <= 1; b += 1) {
        for (let cin = 0; cin <= 1; cin += 1) {
          io.reset();
          io.writeInput('IN_A', a);
          io.writeInput('IN_B', b);
          io.writeInput('IN_CIN', cin);
          io.settle();
          const sum = a ^ b ^ cin;
          const cout = a + b + cin >= 2 ? 1 : 0;
          expect(io.readOutput('OUT_D13')).toBe(a);
          expect(io.readOutput('OUT_D12')).toBe(b);
          expect(io.readOutput('OUT_D11')).toBe(cin);
          expect(io.readOutput('OUT_D10')).toBe(cout);
          expect(io.readOutput('OUT_D9')).toBe(sum);
        }
      }
    }
  });

  it('adder8Gates: 40 basic gates form an 8-bit ripple-carry adder', () => {
    const graph = graphOf('adder8Gates');
    const defs = graph.instances.map((inst) => inst.def);
    expect(defs.filter((d) => d === 'xor')).toHaveLength(16);
    expect(defs.filter((d) => d === 'and')).toHaveLength(16);
    expect(defs.filter((d) => d === 'or')).toHaveLength(8);
    expect(defs.filter((d) => d === 'full_adder' || d === 'add8')).toHaveLength(0);
    const io = ioFor(graph);
    const cases: Array<[number, number, number]> = [
      [0, 0, 0],
      [1, 2, 0],
      [1, 2, 1],
      [127, 1, 0],
      [128, 127, 1],
      [255, 0, 0],
      [255, 1, 0],
      [200, 100, 1],
      [255, 255, 1],
    ];
    for (const [a, b, cin] of cases) {
      io.reset();
      io.writeInput('IN_A', a);
      io.writeInput('IN_B', b);
      io.writeInput('IN_CIN', cin);
      io.settle();
      const total = a + b + cin;
      expect(io.readOutput('OUT_SUM')).toBe(total & 0xff);
      expect(io.readOutput('OUT_COUT')).toBe(total > 255 ? 1 : 0);
    }
  });

  it('multiplier8Gates: 320 basic gates (168 AND + 104 XOR + 48 OR) compute an 8×8 product', () => {
    const graph = graphOf('multiplier8Gates');
    const defs = graph.instances.map((inst) => inst.def);
    expect(defs.filter((d) => d === 'and')).toHaveLength(168);
    expect(defs.filter((d) => d === 'xor')).toHaveLength(104);
    expect(defs.filter((d) => d === 'or')).toHaveLength(48);
    expect(defs.some((d) => d === 'mul8' || d === 'full_adder' || d === 'add8')).toBe(false);
    const io = ioFor(graph);
    const cases: Array<[number, number]> = [
      [0, 0],
      [1, 255],
      [12, 11],
      [15, 15],
      [16, 16],
      [128, 2],
      [255, 255],
      [37, 91],
      [200, 100],
    ];
    for (const [a, b] of cases) {
      io.reset();
      io.writeInput('IN_1', a);
      io.writeInput('IN_2', b);
      io.settle();
      expect(io.readOutput('OUT_1')).toBe(a * b);
    }
  });
});
