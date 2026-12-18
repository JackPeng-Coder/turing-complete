/**
 * 开发板实验室各个模式对应的 Arduino 草图源码。
 *
 * 它们与实物板上验证过的固件行为一致，由实验室面板通过本地桥直接编译并烧录；
 * 这里只放字符串，不引入任何运行时依赖，flash 层也不向上依赖界面。
 */
export interface LabSketch {
  /** 本地桥的草图目录名，必须匹配 ^[a-z0-9_]{1,32}$。 */
  readonly name: string;
  /** 面板里显示的中文名称。 */
  readonly title: string;
  /** 完整的 Arduino 草图源码。 */
  readonly source: string;
}

export const LAB_SKETCHES = {
  gates: {
    name: 'lab_gates',
    title: '逻辑门演示',
    source: `/*
  逻辑门演示（9 按钮 / 5 LED 板）

  按钮（D0~D8，另一端接 GND，INPUT_PULLUP，按下读到 LOW，视为逻辑 1）：
    按钮 0、1 -> 与门   -> D13
    按钮 2、3 -> 或门   -> D12
    按钮 4    -> 非门   -> D11
    按钮 5、6 -> 与非门 -> D10
    按钮 7、8 -> 异或门 -> D9

  LED（D9~D13，高电平点亮）：
    D9  = 1   （最右边）
    D10 = 2
    D11 = 4
    D12 = 8
    D13 = 16  （最左边）

  注意：D0/D1 同时是 Uno 的 USB 串口引脚；本程序不使用 Serial。
        烧录时不要按按钮 0/1。
*/

const uint8_t BUTTON_PINS[9] = {0, 1, 2, 3, 4, 5, 6, 7, 8};

void setup() {
  for (uint8_t i = 0; i < 9; ++i) {
    pinMode(BUTTON_PINS[i], INPUT_PULLUP);
  }
  for (uint8_t i = 9; i <= 13; ++i) {
    pinMode(i, OUTPUT);
    digitalWrite(i, LOW);
  }
}

void loop() {
  bool b[9];
  for (uint8_t i = 0; i < 9; ++i) {
    b[i] = (digitalRead(BUTTON_PINS[i]) == LOW);  // 按下 = 1
  }

  digitalWrite(13, (b[0] && b[1]) ? HIGH : LOW);        // 与门
  digitalWrite(12, (b[2] || b[3]) ? HIGH : LOW);        // 或门
  digitalWrite(11, b[4] ? LOW : HIGH);                  // 非门
  digitalWrite(10, (b[5] && b[6]) ? LOW : HIGH);        // 与非门
  digitalWrite(9, (b[7] != b[8]) ? HIGH : LOW);         // 异或门
}
`,
  },
  'full-adder': {
    name: 'lab_full_adder',
    title: '全加器演示',
    source: `/*
  全加器演示（9 按钮 / 5 LED 板）

  按钮（D0~D8，另一端接 GND，INPUT_PULLUP，按下读到 LOW）：
    按钮 0：切换输入 A（每按一次翻转 0/1）
    按钮 1：切换输入 B
    按钮 2：切换输入 Cin
    按钮 3~8：本程序未使用

  LED（D9~D13，高电平点亮；板上从左到右是 D13 D12 D11 D10 D9）：
    D13 = A
    D12 = B
    D11 = Cin
    D10 = Cout = (A & B) | (A & Cin) | (B & Cin)
    D9  = Sum  = A ^ B ^ Cin

  注意：D0/D1 同时是 Uno 的 USB 串口引脚；本程序不使用 Serial。
        烧录时不要按按钮 0/1。
*/

const uint8_t BUTTON_PINS[3] = {0, 1, 2};

bool inputA = false;
bool inputB = false;
bool inputCin = false;

uint8_t rawState[3];
uint8_t stableState[3];
uint32_t changedAt[3];

void setup() {
  for (uint8_t i = 0; i < 3; ++i) {
    pinMode(BUTTON_PINS[i], INPUT_PULLUP);
    rawState[i] = HIGH;
    stableState[i] = HIGH;
    changedAt[i] = 0;
  }
  for (uint8_t i = 9; i <= 13; ++i) {
    pinMode(i, OUTPUT);
    digitalWrite(i, LOW);
  }
}

void loop() {
  uint32_t now = millis();
  for (uint8_t i = 0; i < 3; ++i) {
    uint8_t reading = digitalRead(BUTTON_PINS[i]);
    if (reading != rawState[i]) {
      rawState[i] = reading;
      changedAt[i] = now;
    }
    if (rawState[i] != stableState[i] && (uint32_t)(now - changedAt[i]) >= 25u) {
      stableState[i] = rawState[i];
      if (stableState[i] == LOW) {
        if (i == 0) inputA = !inputA;
        else if (i == 1) inputB = !inputB;
        else inputCin = !inputCin;
      }
    }
  }

  bool sum = inputA ^ inputB ^ inputCin;
  bool cout = (inputA && inputB) || (inputA && inputCin) || (inputB && inputCin);

  digitalWrite(13, inputA ? HIGH : LOW);
  digitalWrite(12, inputB ? HIGH : LOW);
  digitalWrite(11, inputCin ? HIGH : LOW);
  digitalWrite(10, cout ? HIGH : LOW);
  digitalWrite(9, sum ? HIGH : LOW);
}
`,
  },
  counter: {
    name: 'lab_counter',
    title: '按键计数器',
    source: `/*
  按键计数器（9 按钮 / 5 LED 板）

  功能：
    - 按任意一个按钮一次：计数值加 1（按下沿触发，按住不会连加）。
    - 长按 8 号按钮（最右边）约 1.2 秒：计数值清零。
    - 计数值按 5 位二进制显示在 5 个 LED 上，范围 0~31，31 再加回到 0。

  按钮：0~8 接 D0~D8，另一端接 GND，所以开启内部上拉，按下读到 LOW。
  注意：D0/D1 同时是 Uno 的 USB 串口引脚；本程序不用 Serial。
        烧录时不要按按钮 0/1。

  LED 输出（D9~D13，高电平点亮）：
    D9  = 1   （最右边）
    D10 = 2
    D11 = 4
    D12 = 8
    D13 = 16  （最左边）
*/

const uint8_t BUTTON_COUNT = 9;
const uint8_t BUTTON_PINS[BUTTON_COUNT] = {0, 1, 2, 3, 4, 5, 6, 7, 8};
const uint8_t RESET_BUTTON = 8;   // 长按清零
const uint16_t LONG_PRESS_MS = 1200;

const uint8_t LED_BASE = 9;       // D9..D13
const uint8_t LED_COUNT = 5;

uint8_t count = 0;

uint8_t rawState[BUTTON_COUNT];
uint8_t stableState[BUTTON_COUNT];
uint32_t changedAt[BUTTON_COUNT];

uint32_t resetDownAt = 0;
bool resetFired = false;

void setup() {
  for (uint8_t i = 0; i < LED_COUNT; ++i) {
    pinMode(LED_BASE + i, OUTPUT);
    digitalWrite(LED_BASE + i, LOW);
  }
  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    pinMode(BUTTON_PINS[i], INPUT_PULLUP);
    rawState[i] = HIGH;
    stableState[i] = HIGH;
    changedAt[i] = 0;
  }
  count = 0;
}

void increment() {
  count = (uint8_t)((count + 1u) & 0x1Fu);  // 0..31，32 回到 0
}

void loop() {
  uint32_t now = millis();

  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    uint8_t reading = digitalRead(BUTTON_PINS[i]);
    if (reading != rawState[i]) {
      rawState[i] = reading;
      changedAt[i] = now;
    }
    if (rawState[i] != stableState[i] && (uint32_t)(now - changedAt[i]) >= 25u) {
      stableState[i] = rawState[i];

      if (i == RESET_BUTTON) {
        if (stableState[i] == LOW) {
          resetDownAt = now;
          resetFired = false;
        } else {
          // 短按 8 号按钮：松开时加 1；长按清零后不再加。
          if (!resetFired) {
            increment();
          }
          resetFired = false;
        }
      } else if (stableState[i] == LOW) {
        // 其余按钮在按下时加 1（按住不连加）。
        increment();
      }
    }
  }

  // 长按 8 号按钮清零（按住达到阈值立即生效）。
  if (stableState[RESET_BUTTON] == LOW && !resetFired &&
      (uint32_t)(now - resetDownAt) >= LONG_PRESS_MS) {
    count = 0;
    resetFired = true;
  }

  for (uint8_t i = 0; i < LED_COUNT; ++i) {
    digitalWrite(LED_BASE + i, (count & (uint8_t)(1u << i)) ? HIGH : LOW);
  }
}
`,
  },
  adder: {
    name: 'lab_adder',
    title: '两步加法器',
    source: `/*
  两步加法器（9 按钮 / 5 LED 板）

  按钮（D0~D8，另一端接 GND，INPUT_PULLUP，按下为 LOW）：
    - 最左边按钮 0：确认 / 下一步 / 显示结果 / 清零重新开始
    - 按钮 1~4：切换当前输入数的二进制位，权值分别是 1、2、4、8
    - 按钮 5~8：本程序未使用

  流程：
    1. 输入第一个加数 A（0~15）：按按钮 1~4 切换位，LED 实时显示当前值。
    2. 按一下最左边的按钮 0：保存 A，进入输入第二个加数 B 的状态。
       此时 D13 会闪烁，D9~D12 显示 B（初始为 0）。
    3. 按按钮 1~4 输入第二个加数 B（0~15）。
    4. 再按一下按钮 0：计算 A + B，D9~D13 用 5 位二进制显示结果（0~30）。
    5. 再按一下按钮 0：清零，回到输入第一个加数的状态。

  LED（D9~D13，高电平点亮）：
    D9  = 1   （最右边）
    D10 = 2
    D11 = 4
    D12 = 8
    D13 = 16  （最左边）
  输入 A/B 时 D9~D12 显示当前数（0~15）；输入 B 时 D13 闪烁作提示；
  显示结果时 D9~D13 显示 5 位和（最大 15+15=30，不会溢出）。

  注意：D0/D1 同时是 Uno 的 USB 串口引脚；本程序不使用 Serial。
        烧录时不要按按钮 0/1。
*/

enum Mode {
  MODE_INPUT_A,
  MODE_INPUT_B,
  MODE_RESULT,
};

const uint8_t STEP_BUTTON = 0;  // 最左边的按钮
const uint8_t BUTTON_COUNT = 9;
const uint8_t BUTTON_PINS[BUTTON_COUNT] = {0, 1, 2, 3, 4, 5, 6, 7, 8};

const uint8_t LED_BASE = 9;     // D9..D13
const uint8_t LED_COUNT = 5;

Mode mode = MODE_INPUT_A;
uint8_t value = 0;              // 当前正在输入的加数（0~15）
uint8_t first = 0;              // 已保存的第一个加数（0~15）
uint8_t result = 0;             // 和（0~30）

uint8_t rawState[BUTTON_COUNT];
uint8_t stableState[BUTTON_COUNT];
uint32_t changedAt[BUTTON_COUNT];
bool pressEvent[BUTTON_COUNT];

void setup() {
  for (uint8_t i = 0; i < LED_COUNT; ++i) {
    pinMode(LED_BASE + i, OUTPUT);
    digitalWrite(LED_BASE + i, LOW);
  }
  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    pinMode(BUTTON_PINS[i], INPUT_PULLUP);
    rawState[i] = HIGH;
    stableState[i] = HIGH;
    changedAt[i] = 0;
    pressEvent[i] = false;
  }
  mode = MODE_INPUT_A;
  value = 0;
  first = 0;
  result = 0;
}

void scanButtons() {
  uint32_t now = millis();
  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    uint8_t reading = digitalRead(BUTTON_PINS[i]);
    if (reading != rawState[i]) {
      rawState[i] = reading;
      changedAt[i] = now;
    }
    if (rawState[i] != stableState[i] && (uint32_t)(now - changedAt[i]) >= 25u) {
      stableState[i] = rawState[i];
      if (stableState[i] == LOW) {
        pressEvent[i] = true;  // 按下沿触发，按住不连发
      }
    }
  }
}

void handlePress(uint8_t button) {
  if (button == STEP_BUTTON) {
    if (mode == MODE_INPUT_A) {
      first = value;
      value = 0;
      mode = MODE_INPUT_B;
    } else if (mode == MODE_INPUT_B) {
      result = (uint8_t)(first + value);  // 最大 15+15=30
      mode = MODE_RESULT;
    } else {  // MODE_RESULT
      value = 0;
      first = 0;
      result = 0;
      mode = MODE_INPUT_A;
    }
    return;
  }

  // 按钮 1~4 切换当前输入数的 4 个二进制位。
  if (button >= 1 && button <= 4) {
    if (mode == MODE_INPUT_A || mode == MODE_INPUT_B) {
      value ^= (uint8_t)(1u << (button - 1));
    }
  }
  // 按钮 5~8 未使用。
}

void refreshDisplay() {
  uint8_t bits = 0;
  uint32_t now = millis();

  if (mode == MODE_INPUT_A) {
    bits = value & 0x0F;
  } else if (mode == MODE_INPUT_B) {
    bits = value & 0x0F;
    if ((now / 400u) % 2u == 0u) {
      bits |= 0x10;  // D13 闪烁：等待输入第二个加数
    }
  } else {  // MODE_RESULT
    bits = result & 0x1F;
  }

  for (uint8_t i = 0; i < LED_COUNT; ++i) {
    digitalWrite(LED_BASE + i, (bits & (uint8_t)(1u << i)) ? HIGH : LOW);
  }
}

void loop() {
  scanButtons();

  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    if (pressEvent[i]) {
      pressEvent[i] = false;
      handlePress(i);
    }
  }

  refreshDisplay();
}
`,
  },
  calculator: {
    name: 'lab_calculator',
    title: '四则计算器',
    source: `/*
  5-bit binary calculator for the 9-button / 5-LED board.

  Buttons (D0..D8, wired to GND, INPUT_PULLUP, pressed = LOW):
    Button 0 : toggle bit 0 (value 1)
    Button 1 : toggle bit 1 (value 2)
    Button 2 : toggle bit 2 (value 4)
    Button 3 : toggle bit 3 (value 8)
    Button 4 : "="  (compute; in A entry or result mode, clears to 0)
    Button 5 : "+"
    Button 6 : "-"
    Button 7 : "*"
    Button 8 : "/"

  LEDs (D9..D13, active HIGH, bit 0 is D9):
    D9  = 1
    D10 = 2
    D11 = 4
    D12 = 8
    D13 = 16

  Modes:
    Enter A   : D9..D12 show A (0..15), D13 off
    Enter B   : D9..D12 show B (0..15), D13 blinks to say "operator is pending"
    Result    : D9..D13 show the 5-bit result (0..31)
    Error     : all five LEDs blink (negative, > 31, or divide by zero)
                press any button to clear

  Limits: operands are 0..15 (4 bits), results must fit 0..31 (5 bits).
  The "+" button can chain: from Result press an operator to use the result
  as the next A. Pressing a bit button in Result starts a new A with that bit.

  Note: D0/D1 are also the Uno's USB serial pins. This sketch never uses
  Serial, so they work as buttons; do not hold buttons 0/1 while uploading.
*/

enum Mode {
  MODE_ENTER_A,
  MODE_ENTER_B,
  MODE_RESULT,
  MODE_ERROR,
};

enum Operator {
  OP_ADD,
  OP_SUB,
  OP_MUL,
  OP_DIV,
};

const uint8_t BUTTON_COUNT = 9;
const uint8_t LED_BASE = 9;       // D9..D13
const uint8_t LED_COUNT = 5;

const uint8_t BUTTON_PINS[BUTTON_COUNT] = {0, 1, 2, 3, 4, 5, 6, 7, 8};

Mode mode = MODE_ENTER_A;
Operator op = OP_ADD;
uint8_t value = 0;     // operand currently being edited (0..15)
uint8_t lhs = 0;       // stored left operand (0..31 after chaining)
uint8_t result = 0;    // 5-bit result

uint8_t rawState[BUTTON_COUNT];
uint8_t stableState[BUTTON_COUNT];
uint32_t changedAt[BUTTON_COUNT];
bool pressEvent[BUTTON_COUNT];

void setup() {
  for (uint8_t i = 0; i < LED_COUNT; ++i) {
    pinMode(LED_BASE + i, OUTPUT);
    digitalWrite(LED_BASE + i, LOW);
  }
  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    pinMode(BUTTON_PINS[i], INPUT_PULLUP);
    rawState[i] = HIGH;
    stableState[i] = HIGH;
    changedAt[i] = 0;
    pressEvent[i] = false;
  }
  mode = MODE_ENTER_A;
  value = 0;
  lhs = 0;
  result = 0;
}

void scanButtons() {
  uint32_t now = millis();
  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    uint8_t reading = digitalRead(BUTTON_PINS[i]);
    if (reading != rawState[i]) {
      rawState[i] = reading;
      changedAt[i] = now;
    }
    if (rawState[i] != stableState[i] && (uint32_t)(now - changedAt[i]) >= 25) {
      stableState[i] = rawState[i];
      if (stableState[i] == LOW) {
        pressEvent[i] = true;  // press edge, active low
      }
    }
  }
}

bool computeResult() {
  int16_t r = 0;
  if (op == OP_ADD) {
    r = (int16_t)lhs + (int16_t)value;
  } else if (op == OP_SUB) {
    r = (int16_t)lhs - (int16_t)value;
  } else if (op == OP_MUL) {
    r = (int16_t)lhs * (int16_t)value;
  } else {
    if (value == 0) return false;
    r = (int16_t)lhs / (int16_t)value;
  }
  if (r < 0 || r > 31) return false;
  result = (uint8_t)r;
  return true;
}

void handlePress(uint8_t button) {
  if (mode == MODE_ERROR) {
    // Any key clears the error and returns to entering A.
    mode = MODE_ENTER_A;
    value = 0;
    return;
  }

  if (button <= 3) {
    uint8_t bit = (uint8_t)(1u << button);
    if (mode == MODE_RESULT) {
      // Start a fresh calculation with just this bit set.
      value = bit;
      mode = MODE_ENTER_A;
    } else {
      // Enter A or B: toggle the bit.
      value ^= bit;
    }
    return;
  }

  if (button == 4) {
    if (mode == MODE_ENTER_A) {
      value = 0;  // clear A
    } else if (mode == MODE_ENTER_B) {
      if (computeResult()) {
        mode = MODE_RESULT;
      } else {
        mode = MODE_ERROR;
      }
    } else {  // MODE_RESULT
      mode = MODE_ENTER_A;
      value = 0;
      result = 0;
    }
    return;
  }

  // Buttons 5..8 select the operator.
  Operator chosen = (Operator)(button - 5);
  if (mode == MODE_ENTER_A) {
    lhs = value;
    op = chosen;
    value = 0;
    mode = MODE_ENTER_B;
  } else if (mode == MODE_ENTER_B) {
    op = chosen;  // correct the operator without losing A or B
  } else {        // MODE_RESULT: chain from the current result
    lhs = result;
    op = chosen;
    value = 0;
    mode = MODE_ENTER_B;
  }
}

void refreshDisplay() {
  uint8_t bits = 0;
  uint32_t now = millis();

  switch (mode) {
    case MODE_ENTER_A:
      bits = value & 0x0F;
      break;
    case MODE_ENTER_B:
      bits = value & 0x0F;
      if ((now / 400u) % 2u == 0u) {
        bits |= 0x10;  // D13 blinks: waiting for B
      }
      break;
    case MODE_RESULT:
      bits = result & 0x1F;
      break;
    case MODE_ERROR:
      if ((now / 120u) % 2u == 0u) {
        bits = 0x1F;   // all five LEDs blink
      }
      break;
  }

  for (uint8_t i = 0; i < LED_COUNT; ++i) {
    digitalWrite(LED_BASE + i, (bits & (uint8_t)(1u << i)) ? HIGH : LOW);
  }
}

void loop() {
  scanButtons();

  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    if (pressEvent[i]) {
      pressEvent[i] = false;
      handlePress(i);
    }
  }

  refreshDisplay();
}
`,
  },
} as const satisfies Record<string, LabSketch>;

export type LabSketchId = keyof typeof LAB_SKETCHES;

/** 一次烧录即可在实物板上通过复位选五个模式的总控固件。 */
export const LAB_TOTAL_SKETCH: LabSketch = {
  name: 'lab_all_modes',
  title: '五模式总控固件',
  source: `/*
  多模式演示总控固件（9 按钮 / 5 LED 板）

  这一份固件同时包含开发板实验室的五个模式，适合展台只烧一次、之后通过
  复位选择模式（按住选择按钮，按复位/上电，保持约 2 秒再松开）：

    - 按住按钮 5：全加器
    - 按住按钮 6：计数器
    - 按住按钮 7：两步加法器
    - 按住按钮 8：计算器
    - 不按 5~8：逻辑门（默认）

  选模式的按钮在复位时按住，程序读到后等待它们松开，因此这次选择动作本身
  不会被当成一次普通按键。

  按钮（D0~D8，另一端接 GND，INPUT_PULLUP，按下读到 LOW）：
    逻辑门     : 0/1 -> 与门 D13，2/3 -> 或门 D12，4 -> 非门 D11，
                 5/6 -> 与非门 D10，7/8 -> 异或门 D9；按一下切换输入 0/1。
    全加器     : 0=A，1=B，2=Cin，按一下切换 0/1；D13..D9 显示 A、B、Cin、Cout、Sum。
    计数器     : 短按任意按钮 +1（0~31 回绕），长按按钮 8 约 1.2 秒清零；D9..D13 显示计数值。
    两步加法器 : 1~4 切换当前加数位（1/2/4/8），按钮 0 依次确认 A、显示 A+B、清零。
    计算器     : 0~3 切换当前操作数位（1/2/4/8），4 为 = / 清零，5~8 为 +、-、*、/。

  LED 二进制权值：D9=1（最右）、D10=2、D11=4、D12=8、D13=16（最左）。
  注意：D0/D1 同时是 Uno 的 USB 串口引脚；本固件不使用 Serial，烧录时不要按 0/1。
*/

enum Mode {
  MODE_GATES,
  MODE_FULL_ADDER,
  MODE_COUNTER,
  MODE_ADDER,
  MODE_CALCULATOR,
};

enum AdderPhase { ADDER_A, ADDER_B, ADDER_RESULT };
enum CalcPhase { CALC_A, CALC_B, CALC_RESULT, CALC_ERROR };
enum CalcOp { OP_ADD, OP_SUB, OP_MUL, OP_DIV };

const uint8_t BUTTON_COUNT = 9;
const uint8_t BUTTON_PINS[BUTTON_COUNT] = {0, 1, 2, 3, 4, 5, 6, 7, 8};
const uint8_t LED_BASE = 9;
const uint8_t LED_COUNT = 5;
const uint16_t LONG_PRESS_MS = 1200;

Mode mode = MODE_GATES;

// 所有模式共享的按键消抖状态
uint8_t rawState[BUTTON_COUNT];
uint8_t stableState[BUTTON_COUNT];
uint32_t changedAt[BUTTON_COUNT];
bool pressEvent[BUTTON_COUNT];

// 切换开关型模式（逻辑门 / 全加器）
bool toggleInputs[9];

// 计数器
uint8_t count = 0;
uint32_t resetDownAt = 0;
bool resetFired = false;

// 两步加法器
AdderPhase adderPhase = ADDER_A;
uint8_t adderCurrent = 0;
uint8_t adderFirst = 0;
uint8_t adderResult = 0;

// 计算器
CalcPhase calcPhase = CALC_A;
CalcOp calcOp = OP_ADD;
uint8_t calcCurrent = 0;
uint8_t calcFirst = 0;
uint8_t calcResult = 0;

Mode chooseMode() {
  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    pinMode(BUTTON_PINS[i], INPUT_PULLUP);
  }
  delay(10);
  Mode chosen = MODE_GATES;
  if (digitalRead(5) == LOW) chosen = MODE_FULL_ADDER;
  else if (digitalRead(6) == LOW) chosen = MODE_COUNTER;
  else if (digitalRead(7) == LOW) chosen = MODE_ADDER;
  else if (digitalRead(8) == LOW) chosen = MODE_CALCULATOR;
  while (digitalRead(5) == LOW || digitalRead(6) == LOW ||
         digitalRead(7) == LOW || digitalRead(8) == LOW) {
    delay(5);
  }
  delay(25);
  return chosen;
}

void setup() {
  for (uint8_t i = 0; i < LED_COUNT; ++i) {
    pinMode(LED_BASE + i, OUTPUT);
    digitalWrite(LED_BASE + i, LOW);
  }
  mode = chooseMode();
  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    rawState[i] = HIGH;
    stableState[i] = HIGH;
    changedAt[i] = 0;
    pressEvent[i] = false;
    toggleInputs[i] = false;
  }
  count = 0;
  adderPhase = ADDER_A;
  adderCurrent = 0;
  adderFirst = 0;
  adderResult = 0;
  calcPhase = CALC_A;
  calcOp = OP_ADD;
  calcCurrent = 0;
  calcFirst = 0;
  calcResult = 0;
}

void resetCalculator() {
  calcPhase = CALC_A;
  calcOp = OP_ADD;
  calcCurrent = 0;
  calcFirst = 0;
  calcResult = 0;
}

void pressAdder(uint8_t button) {
  if (button == 0) {
    if (adderPhase == ADDER_A) {
      adderFirst = adderCurrent;
      adderCurrent = 0;
      adderPhase = ADDER_B;
    } else if (adderPhase == ADDER_B) {
      adderResult = (uint8_t)(adderFirst + adderCurrent);
      adderPhase = ADDER_RESULT;
    } else {
      adderFirst = 0;
      adderCurrent = 0;
      adderResult = 0;
      adderPhase = ADDER_A;
    }
  } else if (button >= 1 && button <= 4) {
    if (adderPhase == ADDER_A || adderPhase == ADDER_B) {
      adderCurrent = (uint8_t)((adderCurrent ^ (1u << (button - 1))) & 0x0F);
    }
  }
}

void pressCalculator(uint8_t button) {
  if (calcPhase == CALC_ERROR) {
    resetCalculator();
    return;
  }
  if (button <= 3) {
    uint8_t bit = (uint8_t)(1u << button);
    if (calcPhase == CALC_RESULT) {
      resetCalculator();
      calcCurrent = bit;
    } else {
      calcCurrent = (uint8_t)((calcCurrent ^ bit) & 0x0F);
    }
    return;
  }
  if (button == 4) {
    if (calcPhase == CALC_A) {
      calcCurrent = 0;
    } else if (calcPhase == CALC_B) {
      int16_t value = 0;
      bool ok = true;
      if (calcOp == OP_ADD) {
        value = (int16_t)calcFirst + (int16_t)calcCurrent;
      } else if (calcOp == OP_SUB) {
        value = (int16_t)calcFirst - (int16_t)calcCurrent;
      } else if (calcOp == OP_MUL) {
        value = (int16_t)calcFirst * (int16_t)calcCurrent;
      } else if (calcCurrent == 0) {
        ok = false;
      } else {
        value = (int16_t)calcFirst / (int16_t)calcCurrent;
      }
      if (!ok || value < 0 || value > 31) {
        calcPhase = CALC_ERROR;
      } else {
        calcResult = (uint8_t)value;
        calcPhase = CALC_RESULT;
      }
    } else {
      resetCalculator();
    }
    return;
  }
  CalcOp chosen;
  if (button == 5) chosen = OP_ADD;
  else if (button == 6) chosen = OP_SUB;
  else if (button == 7) chosen = OP_MUL;
  else if (button == 8) chosen = OP_DIV;
  else return;
  if (calcPhase == CALC_A) {
    calcFirst = calcCurrent;
    calcOp = chosen;
    calcCurrent = 0;
    calcPhase = CALC_B;
  } else if (calcPhase == CALC_B) {
    calcOp = chosen;
  } else {
    calcFirst = calcResult;
    calcOp = chosen;
    calcCurrent = 0;
    calcResult = 0;
    calcPhase = CALC_B;
  }
}

void handlePress(uint8_t button) {
  switch (mode) {
    case MODE_GATES:
      toggleInputs[button] = !toggleInputs[button];
      break;
    case MODE_FULL_ADDER:
      if (button <= 2) toggleInputs[button] = !toggleInputs[button];
      break;
    case MODE_COUNTER:
      count = (uint8_t)((count + 1u) & 0x1Fu);
      break;
    case MODE_ADDER:
      pressAdder(button);
      break;
    case MODE_CALCULATOR:
      pressCalculator(button);
      break;
  }
}

void updateLeds() {
  uint8_t bits = 0;
  switch (mode) {
    case MODE_GATES: {
      bool d13 = toggleInputs[0] && toggleInputs[1];
      bool d12 = toggleInputs[2] || toggleInputs[3];
      bool d11 = !toggleInputs[4];
      bool d10 = !(toggleInputs[5] && toggleInputs[6]);
      bool d9 = toggleInputs[7] != toggleInputs[8];
      bits = (uint8_t)((d13 ? 16 : 0) | (d12 ? 8 : 0) | (d11 ? 4 : 0) |
                       (d10 ? 2 : 0) | (d9 ? 1 : 0));
      break;
    }
    case MODE_FULL_ADDER: {
      bool a = toggleInputs[0];
      bool b = toggleInputs[1];
      bool cin = toggleInputs[2];
      bool sum = a ^ b ^ cin;
      bool cout = (a && b) || (a && cin) || (b && cin);
      bits = (uint8_t)((a ? 16 : 0) | (b ? 8 : 0) | (cin ? 4 : 0) |
                       (cout ? 2 : 0) | (sum ? 1 : 0));
      break;
    }
    case MODE_COUNTER:
      bits = (uint8_t)(count & 0x1F);
      break;
    case MODE_ADDER:
      bits = (uint8_t)(adderPhase == ADDER_RESULT ? (adderResult & 0x1F)
                                                   : (adderCurrent & 0x0F));
      break;
    case MODE_CALCULATOR:
      bits = (uint8_t)(calcPhase == CALC_ERROR
                           ? 0x1F
                           : (calcPhase == CALC_RESULT ? (calcResult & 0x1F)
                                                       : (calcCurrent & 0x0F)));
      break;
  }
  for (uint8_t i = 0; i < LED_COUNT; ++i) {
    digitalWrite(LED_BASE + i, (bits & (uint8_t)(1u << i)) ? HIGH : LOW);
  }
}

void loop() {
  uint32_t now = millis();
  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    uint8_t reading = digitalRead(BUTTON_PINS[i]);
    if (reading != rawState[i]) {
      rawState[i] = reading;
      changedAt[i] = now;
    }
    if (rawState[i] != stableState[i] && (uint32_t)(now - changedAt[i]) >= 25u) {
      stableState[i] = rawState[i];
      if (stableState[i] == LOW) {
        if (mode == MODE_COUNTER && i == 8) {
          resetDownAt = now;
          resetFired = false;
        }
        pressEvent[i] = true;
      } else if (mode == MODE_COUNTER && i == 8) {
        resetFired = false;
      }
    }
  }

  for (uint8_t i = 0; i < BUTTON_COUNT; ++i) {
    if (pressEvent[i]) {
      pressEvent[i] = false;
      handlePress(i);
    }
  }

  if (mode == MODE_COUNTER && stableState[8] == LOW && !resetFired &&
      (uint32_t)(now - resetDownAt) >= LONG_PRESS_MS) {
    count = 0;
    resetFired = true;
  }

  updateLeds();
}
`,
};
