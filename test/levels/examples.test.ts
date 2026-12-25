import { describe, expect, it } from 'vitest';
import { createRegistry } from '../../src/core/registry';
import { BASE_DEFS } from '../../src/core/defs/index';
import { validateGraph, type Graph } from '../../src/core/graph';
import { compile, Simulation } from '../../src/core/net';
import { bindSandboxIo } from '../../src/levels/checks';
import { sandboxPins } from '../../src/levels/sandbox';
import { SANDBOX_EXAMPLES, exampleById, type ExampleId } from '../../src/levels/examples';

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

function ioFor(graph: Graph) {
  expect(validateGraph(graph, registry)).toEqual([]);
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
  it('lists four gate-level examples with fresh graphs on every build', () => {
    expect(SANDBOX_EXAMPLES.map((example) => example.id)).toEqual([
      'boardLogicGates',
      'boardFullAdder',
      'adder8Gates',
      'multiplier8Gates',
    ]);
    expect(new Set(SANDBOX_EXAMPLES.map((example) => example.name.zh)).size).toBe(4);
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
    const wiring = new Set(['level_input', 'level_output', 'splitter', 'maker', 'maker16']);
    for (const example of SANDBOX_EXAMPLES) {
      const graph = example.build();
      expect(graph.customComponents).toEqual([]);
      for (const inst of graph.instances) {
        const ok = BASIC_GATE_IDS.has(inst.def) || wiring.has(inst.def);
        expect(ok, `${example.id}: ${inst.id} (${inst.def})`).toBe(true);
      }
    }
  });

  it('maps the two board examples to D0–D8 buttons and D9–D13 LEDs', () => {
    const expected = {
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
    };
    expect(exampleById('boardLogicGates')?.pins).toEqual(expected);
    expect(exampleById('boardFullAdder')?.pins).toEqual(expected);
    expect(exampleById('adder8Gates')?.pins).toBeUndefined();
    expect(exampleById('multiplier8Gates')?.pins).toBeUndefined();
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
