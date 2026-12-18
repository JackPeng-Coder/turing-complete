import { describe, expect, it } from 'vitest';
import { BoardLab, LAB_MODES, type LabMode } from '../../src/app/boardLab';

/** 用按钮切换二进制位输入 0..15 的数。 */
function enterValue(lab: BoardLab, value: number, firstBitButton: number): void {
  for (let bit = 0; bit < 4; bit += 1) {
    if ((value & (1 << bit)) !== 0) lab.press(firstBitButton + bit);
  }
}

function make(mode: LabMode): BoardLab {
  return new BoardLab(mode);
}

describe('board lab: logic gates', () => {
  it('starts with NOT and NAND high and updates each gate independently', () => {
    const lab = make('gates');
    let snap = lab.snapshot();
    expect(snap.bits).toBe(0b00110); // D11 (NOT) + D10 (NAND)
    expect(snap.blinkBits).toBe(0);
    expect(snap.gateInputs).toHaveLength(9);
    expect(snap.gateInputs.every((on) => !on)).toBe(true);

    lab.press(0);
    expect(lab.snapshot().bits).toBe(0b00110); // AND still needs button 1
    lab.press(1);
    expect(lab.snapshot().bits).toBe(0b10110); // D13 joins

    lab.press(4); // NOT input = 1 -> D11 off
    expect(lab.snapshot().bits).toBe(0b10010);
    lab.press(5); // NAND(1, 0) still 1
    expect(lab.snapshot().bits).toBe(0b10010);
    lab.press(6); // NAND(1, 1) -> D10 off
    expect(lab.snapshot().bits).toBe(0b10000);

    lab.press(7); // XOR(1, 0) -> D9 on
    expect(lab.snapshot().bits).toBe(0b10001);
    lab.press(8); // XOR(1, 1) -> D9 off
    expect(lab.snapshot().bits).toBe(0b10000);
  });

  it('OR is high when either or both of buttons 2 and 3 are on', () => {
    const lab = make('gates');
    lab.press(2);
    expect(lab.snapshot().bits & 0b01000).toBe(0b01000);
    lab.press(3);
    expect(lab.snapshot().bits & 0b01000).toBe(0b01000);
    lab.press(2);
    expect(lab.snapshot().bits & 0b01000).toBe(0b01000);
    lab.press(3);
    expect(lab.snapshot().bits & 0b01000).toBe(0);
    expect(lab.snapshot().bits).toBe(0b00110);
  });

  it('toggles inputs on press and ignores out-of-range buttons and longPress', () => {
    const lab = make('gates');
    lab.press(2);
    expect(lab.snapshot().gateInputs[2]).toBe(true);
    lab.press(2);
    expect(lab.snapshot().gateInputs[2]).toBe(false);
    lab.press(-1);
    lab.press(9);
    lab.press(1.5);
    lab.longPress(8);
    expect(lab.snapshot().bits).toBe(0b00110);
  });

  it('exposes every mode id exactly once', () => {
    expect(new Set(LAB_MODES).size).toBe(LAB_MODES.length);
    expect(LAB_MODES).toEqual(['gates', 'full-adder', 'counter', 'adder', 'calculator']);
  });
});

describe('board lab: full adder', () => {
  it('matches all eight truth-table rows on A, B, Cin, Cout and Sum LEDs', () => {
    const lab = make('full-adder');
    expect(lab.snapshot().bits).toBe(0);
    expect(lab.snapshot().value).toBeNull();
    const state = [false, false, false];

    for (let row = 0; row < 8; row += 1) {
      const want = [((row >> 0) & 1) === 1, ((row >> 1) & 1) === 1, ((row >> 2) & 1) === 1];
      for (let i = 0; i < 3; i += 1) {
        if (state[i] !== want[i]) {
          lab.press(i);
          state[i] = want[i]!;
        }
      }
      const a = want[0] ? 1 : 0;
      const b = want[1] ? 1 : 0;
      const cin = want[2] ? 1 : 0;
      const sum = a ^ b ^ cin;
      const cout = (a & b) | (a & cin) | (b & cin);
      const snap = lab.snapshot();
      expect(snap.mode).toBe('full-adder');
      expect(snap.phase).toBe('full-adder');
      expect(snap.bits).toBe((a ? 16 : 0) | (b ? 8 : 0) | (cin ? 4 : 0) | (cout ? 2 : 0) | (sum ? 1 : 0));
      expect(snap.fullAdderInputs).toEqual([want[0], want[1], want[2]]);
      expect(snap.gateInputs.every((on) => !on)).toBe(true);
      expect(snap.blinkBits).toBe(0);
    }
  });

  it('ignores buttons 3..8, longPress and out-of-range buttons', () => {
    const lab = make('full-adder');
    lab.press(0);
    const before = lab.snapshot().bits;
    lab.press(3);
    lab.press(8);
    lab.press(1.5);
    lab.longPress(8);
    expect(lab.snapshot().bits).toBe(before);
  });
});

describe('board lab: counter', () => {
  it('adds one per press, wraps after 31, and resets only via long press on button 8', () => {
    const lab = make('counter');
    expect(lab.snapshot().bits).toBe(0);
    lab.press(0);
    expect(lab.snapshot().bits).toBe(1);
    lab.press(7);
    expect(lab.snapshot().bits).toBe(2);
    lab.longPress(7);
    expect(lab.snapshot().bits).toBe(2); // only button 8 has the long-press reset
    for (let i = 0; i < 29; i += 1) lab.press(i % 9);
    expect(lab.snapshot().bits).toBe(31);
    expect(lab.snapshot().value).toBe(31);
    lab.press(4);
    expect(lab.snapshot().bits).toBe(0);
    lab.press(1);
    lab.longPress(8);
    expect(lab.snapshot().bits).toBe(0);
    expect(lab.snapshot().blinkBits).toBe(0);
  });

  it('reset clears the count to zero', () => {
    const lab = make('counter');
    lab.press(0);
    lab.press(0);
    lab.reset();
    expect(lab.snapshot().bits).toBe(0);
  });
});

describe('board lab: two-step adder', () => {
  it('takes A, waits for B with D13 blinking, shows the sum and then clears', () => {
    const lab = make('adder');
    enterValue(lab, 3, 1); // buttons 1 and 2 -> 1 + 2
    let snap = lab.snapshot();
    expect(snap.phase).toBe('input-a');
    expect(snap.current).toBe(3);
    expect(snap.bits).toBe(3);
    expect(snap.blinkBits).toBe(0);

    lab.press(0); // confirm A
    snap = lab.snapshot();
    expect(snap.phase).toBe('input-b');
    expect(snap.first).toBe(3);
    expect(snap.current).toBe(0);
    expect(snap.bits).toBe(0);
    expect(snap.blinkBits).toBe(0b10000); // D13 blinks while waiting for B

    enterValue(lab, 4, 1); // button 3 -> 4
    snap = lab.snapshot();
    expect(snap.current).toBe(4);
    expect(snap.bits).toBe(4);
    expect(snap.blinkBits).toBe(0b10000);

    // unused buttons 5..8 do nothing
    lab.press(5);
    lab.press(8);
    expect(lab.snapshot().current).toBe(4);

    lab.press(0); // compute
    snap = lab.snapshot();
    expect(snap.phase).toBe('result');
    expect(snap.result).toBe(7);
    expect(snap.bits).toBe(7);
    expect(snap.value).toBe(7);
    expect(snap.blinkBits).toBe(0);
    expect(snap.first).toBe(3);
    expect(snap.current).toBe(4);

    // bit keys are ignored in result state
    lab.press(1);
    expect(lab.snapshot().bits).toBe(7);
    expect(lab.snapshot().phase).toBe('result');

    lab.press(0); // clear
    snap = lab.snapshot();
    expect(snap.phase).toBe('input-a');
    expect(snap.bits).toBe(0);
    expect(snap.first).toBe(0);
    expect(snap.current).toBe(0);
    expect(snap.result).toBeNull();
  });

  it('handles the largest sum 15 + 15 = 30 in five bits', () => {
    const lab = make('adder');
    enterValue(lab, 15, 1);
    expect(lab.snapshot().bits).toBe(15);
    lab.press(0);
    enterValue(lab, 15, 1);
    lab.press(0);
    expect(lab.snapshot().phase).toBe('result');
    expect(lab.snapshot().result).toBe(30);
    expect(lab.snapshot().bits).toBe(0b11110);
    expect(lab.snapshot().value).toBe(30);
  });

  it('toggles a bit when pressed twice and ignores bits in result state', () => {
    const lab = make('adder');
    lab.press(4); // bit 8
    expect(lab.snapshot().current).toBe(8);
    lab.press(4);
    expect(lab.snapshot().current).toBe(0);
    lab.press(2); // 2
    lab.press(0);
    lab.press(3); // 4
    lab.press(0); // 6
    lab.press(2); // ignored in result
    expect(lab.snapshot().result).toBe(6);
  });
});

describe('board lab: four-operation calculator', () => {
  it('computes addition, subtraction, multiplication and division', () => {
    for (const [opButton, a, b, expected] of [
      [5, 3, 4, 7],
      [6, 9, 4, 5],
      [7, 6, 5, 30],
      [8, 15, 3, 5],
    ] as const) {
      const lab = make('calculator');
      enterValue(lab, a, 0);
      lab.press(opButton);
      let snap = lab.snapshot();
      expect(snap.phase).toBe('input-b');
      expect(snap.blinkBits).toBe(0b10000);
      expect(snap.first).toBe(a);
      enterValue(lab, b, 0);
      lab.press(4);
      snap = lab.snapshot();
      expect(snap.phase).toBe('result');
      expect(snap.result).toBe(expected);
      expect(snap.bits).toBe(expected);
      expect(snap.value).toBe(expected);
      expect(snap.blinkBits).toBe(0);
    }
  });

  it('changes the operator in B-entry without losing A or B', () => {
    const lab = make('calculator');
    enterValue(lab, 3, 0);
    lab.press(5); // +
    enterValue(lab, 4, 0);
    lab.press(7); // change to *
    lab.press(4);
    expect(lab.snapshot().result).toBe(12);
  });

  it('allows chaining a result into the next calculation', () => {
    const lab = make('calculator');
    enterValue(lab, 3, 0);
    lab.press(5);
    enterValue(lab, 4, 0);
    lab.press(4); // 7
    lab.press(5); // use 7 as next A, operator +
    let snap = lab.snapshot();
    expect(snap.phase).toBe('input-b');
    expect(snap.first).toBe(7);
    expect(snap.current).toBe(0);
    expect(snap.result).toBeNull();
    enterValue(lab, 5, 0);
    lab.press(4);
    snap = lab.snapshot();
    expect(snap.result).toBe(12);
    expect(snap.bits).toBe(12);
  });

  it('clears on = in input A and clears on = in result; bit key in result starts a new A', () => {
    const lab = make('calculator');
    enterValue(lab, 9, 0);
    expect(lab.snapshot().bits).toBe(9);
    lab.press(4);
    expect(lab.snapshot().phase).toBe('input-a');
    expect(lab.snapshot().current).toBe(0);

    enterValue(lab, 2, 0);
    lab.press(5);
    enterValue(lab, 3, 0);
    lab.press(4);
    expect(lab.snapshot().result).toBe(5);
    lab.press(4); // clear
    expect(lab.snapshot().phase).toBe('input-a');
    expect(lab.snapshot().bits).toBe(0);

    enterValue(lab, 2, 0);
    lab.press(5);
    enterValue(lab, 3, 0);
    lab.press(4);
    lab.press(3); // bit 8 in result starts new A = 8
    const snap = lab.snapshot();
    expect(snap.phase).toBe('input-a');
    expect(snap.current).toBe(8);
    expect(snap.bits).toBe(8);
    expect(snap.first).toBe(0);
    expect(snap.operator).toBeNull();
    expect(snap.result).toBeNull();
  });

  it('reports negative, overflow and division-by-zero errors and clears on any key', () => {
    const cases = [
      [6, 3, 5, 'negative'],
      [7, 15, 3, 'overflow'],
      [8, 5, 0, 'divide-zero'],
    ] as const;
    for (const [opButton, a, b, error] of cases) {
      const lab = make('calculator');
      enterValue(lab, a, 0);
      lab.press(opButton);
      enterValue(lab, b, 0);
      lab.press(4);
      let snap = lab.snapshot();
      expect(snap.phase).toBe('error');
      expect(snap.error).toBe(error);
      expect(snap.bits).toBe(0b11111);
      expect(snap.blinkBits).toBe(0b11111);
      expect(snap.value).toBeNull();
      expect(snap.first).toBe(a);
      expect(snap.current).toBe(b);

      lab.press(2); // any key clears
      snap = lab.snapshot();
      expect(snap.phase).toBe('input-a');
      expect(snap.bits).toBe(0);
      expect(snap.current).toBe(0);
      expect(snap.error).toBeNull();
      expect(snap.operator).toBeNull();
      expect(snap.result).toBeNull();
    }
  });

  it('supports 15 + 15 = 30 and 15 - 0 = 15', () => {
    const lab = make('calculator');
    enterValue(lab, 15, 0);
    lab.press(5);
    enterValue(lab, 15, 0);
    lab.press(4);
    expect(lab.snapshot().result).toBe(30);
    expect(lab.snapshot().bits).toBe(0b11110);

    const sub = make('calculator');
    enterValue(sub, 15, 0);
    sub.press(6);
    sub.press(4); // B stays 0
    expect(sub.snapshot().result).toBe(15);
  });
});

describe('board lab: mode changes reset state', () => {
  it('setMode resets the target mode and the former mode', () => {
    const lab = make('counter');
    lab.press(0);
    expect(lab.snapshot().bits).toBe(1);
    lab.setMode('adder');
    expect(lab.snapshot().mode).toBe('adder');
    expect(lab.snapshot().phase).toBe('input-a');
    enterValue(lab, 1, 1);
    lab.setMode('counter');
    expect(lab.snapshot().bits).toBe(0);
    lab.setMode('adder');
    expect(lab.snapshot().bits).toBe(0);
    expect(lab.snapshot().phase).toBe('input-a');
  });
});
