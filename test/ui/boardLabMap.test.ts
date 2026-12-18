// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { createStore, type AppState, type Store } from '../../src/app/store';
import { emptyProgress } from '../../src/app/progress';
import { createRegistry } from '../../src/core/registry';
import { BASE_DEFS } from '../../src/core/defs/index';
import { emptyGraph } from '../../src/core/graph';
import { getLevel } from '../../src/levels/index';
import { mountMap } from '../../src/ui/map';
import { SANDBOX_EXAMPLES } from '../../src/levels/examples';

const registry = createRegistry(BASE_DEFS);

function makeStore(): Store<AppState> {
  return createStore<AppState>({
    level: getLevel('ch1-01-humble-beginnings'),
    graph: emptyGraph('ch1-01-humble-beginnings'),
    registry,
    progress: emptyProgress(),
    camera: { x: 0, y: 0, zoom: 1 },
    selected: [],
    dragging: null,
    armed: null,
    dev: false,
    programs: {},
    blueprints: {},
    editing: null,
    metrics: null,
    lastGrade: null,
    status: null,
  });
}

describe('chapter map: board lab entry', () => {
  it('shows the lab entry only when the open callback exists and invokes it', () => {
    const without = document.createElement('div');
    mountMap(without, makeStore(), () => {});
    expect(without.querySelector('.map-lab-open')).toBeNull();

    const root = document.createElement('div');
    let opened = 0;
    mountMap(root, makeStore(), () => {}, () => {
      opened += 1;
    });
    const entry = root.querySelector<HTMLButtonElement>('.map-lab-open');
    expect(entry).not.toBeNull();
    expect(entry?.textContent).toContain('开发板实验室');
    entry?.click();
    expect(opened).toBe(1);
    // It sits beside the sandbox, without disturbing the campaign tiles.
    expect(root.querySelectorAll('.map-tile').length).toBeGreaterThan(0);
    expect(root.querySelector('.map-sandbox-open')).not.toBeNull();
  });

  it('lists the built-in 8-bit sandbox examples only when the loader callback exists', () => {
    const without = document.createElement('div');
    mountMap(without, makeStore(), () => {}, () => {});
    expect(without.querySelector('.map-example-open')).toBeNull();

    const root = document.createElement('div');
    const picked: string[] = [];
    mountMap(root, makeStore(), () => {}, () => {}, (id) => picked.push(id));
    const entries = [...root.querySelectorAll<HTMLButtonElement>('.map-example-open')];
    expect(entries.map((entry) => entry.dataset.example)).toEqual(
      SANDBOX_EXAMPLES.map((example) => example.id),
    );
    expect(root.textContent).toContain('8 位加法器');
    expect(root.textContent).toContain('8 位乘法器');
    expect(root.textContent).toContain('8 位计数器');
    expect(root.textContent).toContain('8 位四则计算器');
    entries.find((entry) => entry.dataset.example === 'multiplier8')!.click();
    expect(picked).toEqual(['multiplier8']);
  });
});
