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

describe('chapter map: gate-level examples', () => {
  it('lists the built-in gate-level examples only when the loader callback exists', () => {
    const without = document.createElement('div');
    mountMap(without, makeStore(), () => {});
    expect(without.querySelector('.map-example-open')).toBeNull();
    expect(without.querySelector('.map-lab-open')).toBeNull();
    expect(without.textContent).not.toContain('开发板实验室');

    const root = document.createElement('div');
    const picked: string[] = [];
    mountMap(root, makeStore(), () => {}, (id) => picked.push(id));
    const entries = [...root.querySelectorAll<HTMLButtonElement>('.map-example-open')];
    expect(entries.map((entry) => entry.dataset.example)).toEqual(
      SANDBOX_EXAMPLES.map((example) => example.id),
    );
    for (const example of SANDBOX_EXAMPLES) {
      expect(root.textContent).toContain(example.name.zh);
    }
    entries.find((entry) => entry.dataset.example === 'boardFullAdder')!.click();
    expect(picked).toEqual(['boardFullAdder']);
    expect(root.querySelector('.map-lab-open')).toBeNull();
  });
});
