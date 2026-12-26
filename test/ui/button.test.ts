import { describe, expect, it } from 'vitest';
import { addInstance, connect, emptyGraph, cloneGraph } from '../../src/core/graph';
import { BASE_DEFS, DEF_IDS } from '../../src/core/defs/index';
import { createRegistry } from '../../src/core/registry';
import { compile, Simulation } from '../../src/core/net';
import { parseCircuit, serializeCircuit } from '../../src/persist/circuit';
import { bindSandboxIo } from '../../src/levels/checks';
import { SANDBOX_LEVEL, sandboxPins } from '../../src/levels/sandbox';

const registry = createRegistry(BASE_DEFS);

describe('button component', () => {
  it('is registered as a one-bit source with zero cost', () => {
    expect([...DEF_IDS]).toContain('button');
    const def = registry.get('button');
    expect(def.name).toEqual({ zh: '按钮', en: 'Button' });
    expect(def.inputs).toEqual([]);
    expect(def.outputs.map((p) => `${p.id}:${p.width}`)).toEqual(['out:1']);
    expect(def.category).toBe('io');
    expect(def.cost).toBe(0);
    expect(def.sequential).toBe(false);
  });

  it('appears as a sandbox input pin and can be driven through the sandbox IO binding', () => {
    const graph = emptyGraph('sandbox');
    const button = addInstance(graph, 'button', 80, 80, 'BTN_1');
    button.label = '+';
    const output = addInstance(graph, 'level_output', 320, 80, 'OUT_1');
    connect(graph, { inst: button.id, port: 'out' }, { inst: output.id, port: 'in' });
    const pins = sandboxPins(graph, registry);
    expect(pins.inputs).toEqual([{ id: 'BTN_1', width: 1 }]);
    expect(pins.outputs).toEqual([{ id: 'OUT_1', width: 1 }]);

    const net = compile(graph, registry);
    const sim = new Simulation(net, registry);
    const io = bindSandboxIo(sim, net, pins);
    sim.reset();
    expect(io.readOutput('OUT_1')).toBe(0);
    io.writeInput('BTN_1', 1);
    io.settle();
    expect(io.readOutput('OUT_1')).toBe(1);
    io.writeInput('BTN_1', 0);
    io.settle();
    expect(io.readOutput('OUT_1')).toBe(0);
  });

  it('keeps an optional label and group params through graph cloning and circuit files', () => {
    const graph = emptyGraph('sandbox');
    const button = addInstance(graph, 'button', 80, 80, 'BTN_1');
    button.label = '×';
    button.params.group = 2;
    expect(cloneGraph(graph).instances[0]?.label).toBe('×');
    expect(cloneGraph(graph).instances[0]?.params.group).toBe(2);

    const parsed = parseCircuit(serializeCircuit(graph, []));
    expect('graph' in parsed).toBe(true);
    if (!('graph' in parsed)) return;
    expect(parsed.graph.instances[0]?.label).toBe('×');
    expect(parsed.graph.instances[0]?.params.group).toBe(2);
    expect(parsed.graph.level).toBe('sandbox');
    expect(SANDBOX_LEVEL.id).toBe('sandbox');
  });
});
