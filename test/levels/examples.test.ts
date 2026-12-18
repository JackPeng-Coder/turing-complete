import { describe, expect, it } from 'vitest';
import { createRegistry } from '../../src/core/registry';
import { BASE_DEFS } from '../../src/core/defs/index';
import { validateGraph, type Graph } from '../../src/core/graph';
import { compile, Simulation } from '../../src/core/net';
import { bindSandboxIo } from '../../src/levels/checks';
import { sandboxPins } from '../../src/levels/sandbox';
import { SANDBOX_EXAMPLES, exampleById, type ExampleId } from '../../src/levels/examples';

const registry = createRegistry(BASE_DEFS);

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
  it('lists four uniquely named examples with fresh graphs on every build', () => {
    expect(SANDBOX_EXAMPLES.map((example) => example.id)).toEqual([
      'adder8',
      'multiplier8',
      'counter8',
      'calculator8',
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
      expect(exampleById(example.id)).toBe(example);
    }
    expect(exampleById('missing')).toBeNull();
  });

  it('8-bit adder computes SUM and COUT', () => {
    const io = ioFor(graphOf('adder8'));
    const cases: Array<[number, number, number]> = [
      [0, 0, 0],
      [1, 2, 0],
      [1, 2, 1],
      [127, 1, 0],
      [128, 127, 1],
      [255, 0, 0],
      [255, 1, 0],
      [200, 100, 1],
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

  it('8-bit multiplier outputs the low 8 bits of the product', () => {
    const io = ioFor(graphOf('multiplier8'));
    for (const [a, b] of [
      [0, 0],
      [1, 255],
      [12, 11],
      [15, 15],
      [16, 16],
      [128, 2],
      [255, 255],
      [37, 91],
    ] as const) {
      io.reset();
      io.writeInput('IN_A', a);
      io.writeInput('IN_B', b);
      io.settle();
      expect(io.readOutput('OUT_P')).toBe((a * b) & 0xff);
    }
  });

  it('8-bit counter adds one per clock tick and resets synchronously', () => {
    const io = ioFor(graphOf('counter8'));
    io.writeInput('IN_RESET', 0);
    io.settle();
    expect(io.readOutput('OUT_COUNT')).toBe(0);
    for (let n = 1; n <= 260; n += 1) {
      io.tick();
      expect(io.readOutput('OUT_COUNT')).toBe(n & 0xff);
    }
    io.writeInput('IN_RESET', 1);
    io.settle();
    expect(io.readOutput('OUT_COUNT')).toBe(4); // reset waits for the clock edge
    io.tick();
    expect(io.readOutput('OUT_COUNT')).toBe(0);
    io.tick();
    expect(io.readOutput('OUT_COUNT')).toBe(0);
    io.writeInput('IN_RESET', 0);
    io.settle();
    io.tick();
    expect(io.readOutput('OUT_COUNT')).toBe(1);
  });

  it('8-bit calculator maps OP1 OP0 to add, subtract, multiply and divide', () => {
    const io = ioFor(graphOf('calculator8'));
    const run = (op: number, a: number, b: number): number => {
      io.reset();
      io.writeInput('IN_A', a);
      io.writeInput('IN_B', b);
      io.writeInput('IN_OP0', op & 1);
      io.writeInput('IN_OP1', (op >> 1) & 1);
      io.settle();
      return io.readOutput('OUT_R');
    };
    expect(run(0, 3, 4)).toBe(7);
    expect(run(0, 255, 1)).toBe(0);
    expect(run(1, 9, 4)).toBe(5);
    expect(run(1, 3, 5)).toBe(254);
    expect(run(2, 12, 11)).toBe(132);
    expect(run(2, 255, 255)).toBe(1);
    expect(run(3, 15, 4)).toBe(3);
    expect(run(3, 200, 1)).toBe(200);
    expect(run(3, 7, 0)).toBe(255); // division by zero -> all ones
  });
});
