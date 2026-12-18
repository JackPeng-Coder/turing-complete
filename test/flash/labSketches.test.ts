import { describe, expect, it } from 'vitest';
import { LAB_SKETCHES, LAB_TOTAL_SKETCH, type LabSketchId } from '../../src/flash/labSketches';

const IDS: readonly LabSketchId[] = ['gates', 'full-adder', 'counter', 'adder', 'calculator'];

describe('board lab built-in sketches', () => {
  it('provides five uniquely named sketches with bridge-safe names', () => {
    expect(Object.keys(LAB_SKETCHES).sort()).toEqual([...IDS].sort());
    const names = IDS.map((id) => LAB_SKETCHES[id].name);
    expect(new Set(names).size).toBe(names.length);
    for (const id of IDS) {
      const sketch = LAB_SKETCHES[id];
      expect(sketch.name).toMatch(/^[a-z0-9_]{1,32}$/);
      expect(sketch.title.length).toBeGreaterThan(0);
      expect(sketch.source.length).toBeGreaterThan(200);
      expect(sketch.source.length).toBeLessThan(64 * 1024);
      expect(sketch.source).toContain('void setup()');
      expect(sketch.source).toContain('void loop()');
      expect(sketch.source).toContain('INPUT_PULLUP');
      expect(sketch.source).not.toContain('Serial.');
    }
  });

  it('matches the four board behaviours the virtual lab implements', () => {
    expect(LAB_SKETCHES.gates.source).toContain('digitalWrite(13, (b[0] && b[1]) ? HIGH : LOW);');
    expect(LAB_SKETCHES.gates.source).toContain('digitalWrite(12, (b[2] || b[3]) ? HIGH : LOW);');
    expect(LAB_SKETCHES.gates.source).toContain('digitalWrite(11, b[4] ? LOW : HIGH);');
    expect(LAB_SKETCHES.gates.source).toContain('digitalWrite(10, (b[5] && b[6]) ? LOW : HIGH);');
    expect(LAB_SKETCHES.gates.source).toContain('digitalWrite(9, (b[7] != b[8]) ? HIGH : LOW);');

    expect(LAB_SKETCHES['full-adder'].source).toContain('bool sum = inputA ^ inputB ^ inputCin;');
    expect(LAB_SKETCHES['full-adder'].source).toContain(
      'bool cout = (inputA && inputB) || (inputA && inputCin) || (inputB && inputCin);',
    );
    expect(LAB_SKETCHES['full-adder'].source).toContain('digitalWrite(13, inputA ? HIGH : LOW);');
    expect(LAB_SKETCHES['full-adder'].source).toContain('digitalWrite(9, sum ? HIGH : LOW);');

    expect(LAB_SKETCHES.counter.source).toContain('LONG_PRESS_MS = 1200');
    expect(LAB_SKETCHES.counter.source).toContain('count = (uint8_t)((count + 1u) & 0x1Fu);');
    expect(LAB_SKETCHES.counter.source).toContain('count = 0;');

    expect(LAB_SKETCHES.adder.source).toContain('result = (uint8_t)(first + value);');
    expect(LAB_SKETCHES.adder.source).toContain('MODE_INPUT_B');
    expect(LAB_SKETCHES.adder.source).toContain('MODE_RESULT');

    expect(LAB_SKETCHES.calculator.source).toContain('MODE_ENTER_B');
    expect(LAB_SKETCHES.calculator.source).toContain('MODE_ERROR');
    expect(LAB_SKETCHES.calculator.source).toContain('computeResult');
    expect(LAB_SKETCHES.calculator.source).toContain('value ^= bit;');
  });

  it('provides one total-control sketch selecting all five modes at reset', () => {
    expect(LAB_TOTAL_SKETCH.name).toMatch(/^[a-z0-9_]{1,32}$/);
    expect(LAB_TOTAL_SKETCH.name).not.toBe(LAB_SKETCHES.gates.name);
    expect(LAB_TOTAL_SKETCH.title).toContain('总控');
    const source = LAB_TOTAL_SKETCH.source;
    expect(source).toContain('Mode chooseMode()');
    expect(source).toContain('MODE_FULL_ADDER');
    expect(source).toContain('MODE_COUNTER');
    expect(source).toContain('MODE_ADDER');
    expect(source).toContain('MODE_CALCULATOR');
    expect(source).toContain('digitalRead(5) == LOW');
    expect(source).toContain('LONG_PRESS_MS = 1200');
    expect(source).toContain('void setup()');
    expect(source).toContain('void loop()');
    expect(source).not.toContain('Serial.');
  });
});
