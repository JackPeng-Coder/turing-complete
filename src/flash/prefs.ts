import { BOARD_CHOICES } from './boards';

/**
 * 开发板面板的持久设置：桥地址、板卡、独立运行时钟与引脚分配。
 *
 * 这些设置属于"电路被烧到哪块板子上"，而不是电路本身。它们同时在两个地方被读取：
 * 底部「开发板」面板（构建映像 / 烧录）与沙盒里的实物板挂载条（把 D0–D8 画成按钮、
 * D9–D13 画成 LED）。因此读写和变更通知只在这里有一份实现，避免两边各自解析
 * `tc.flash.v1` 而产生分叉。
 */
export interface FlashPrefs {
  readonly url?: string;
  /** `BOARD_CHOICES` 里某一行的 id。 */
  readonly board?: string;
  /** 独立运行的时钟频率（Hz）；0 表示只跑组合逻辑。 */
  readonly clockHz?: number;
  /** 连接器 id 到板子引脚的映射，即「引脚」卡里的分配。 */
  readonly pins?: Readonly<Record<string, string>>;
}

/** 面板在两次刷新之间记住桥与开发板的 localStorage 键。 */
export const FLASH_PREFS_KEY = 'tc.flash.v1';

const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

/** 读取设置；存档缺失、损坏或类型不对时回落到"没有偏好"，绝不抛出。 */
export function loadFlashPrefs(): FlashPrefs {
  try {
    const raw = globalThis.localStorage?.getItem(FLASH_PREFS_KEY);
    if (raw === null || raw === undefined) return {};
    const parsed: unknown = JSON.parse(raw);
    if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const record = parsed as Record<string, unknown>;
    const url = typeof record.url === 'string' && record.url.trim() !== '' ? record.url : undefined;
    const board =
      typeof record.board === 'string' && BOARD_CHOICES.some((entry) => entry.id === record.board)
        ? record.board
        : undefined;
    const pins: Record<string, string> = {};
    if (record.pins !== null && typeof record.pins === 'object' && !Array.isArray(record.pins)) {
      for (const [id, value] of Object.entries(record.pins as Record<string, unknown>)) {
        if (typeof value === 'string' && value.trim() !== '') pins[id] = value.trim();
      }
    }
    const clockHz =
      typeof record.clockHz === 'number' &&
      Number.isInteger(record.clockHz) &&
      record.clockHz >= 0 &&
      record.clockHz <= 1000
        ? record.clockHz
        : undefined;
    return {
      ...(url === undefined ? {} : { url }),
      ...(board === undefined ? {} : { board }),
      ...(clockHz === undefined ? {} : { clockHz }),
      ...(Object.keys(pins).length === 0 ? {} : { pins }),
    };
  } catch {
    return {};
  }
}

/** 写入设置。即使浏览器拒绝存储，也会通知订阅者：内存中的视图仍应保持一致。 */
export function saveFlashPrefs(prefs: FlashPrefs): void {
  try {
    globalThis.localStorage?.setItem(FLASH_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // 隐私模式或配额已满：设置只在本次会话生效，不影响编辑器。
  }
  notify();
}

/** 订阅设置变化；返回取消函数。 */
export function subscribeFlashPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * 整体替换引脚映射，其余设置保持不变；传入 `clockHz` 时一并覆盖运行时钟。
 * 示例载入时用它挂上默认接线，并在需要时切到示例的运行时钟。
 */
export function setFlashPins(
  pins: Readonly<Record<string, string>>,
  clockHz?: number,
): void {
  const previous = loadFlashPrefs();
  const clean: Record<string, string> = {};
  for (const [id, value] of Object.entries(pins)) {
    if (value.trim() !== '') clean[id] = value.trim();
  }
  saveFlashPrefs({
    ...previous,
    ...(clockHz === undefined ? {} : { clockHz }),
    pins: clean,
  });
}
