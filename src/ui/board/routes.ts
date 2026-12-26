/**
 * 画板上每一根导线实际怎么走。
 *
 * `routing.ts` 只回答“两个引脚之间最短的正交路径是什么”，当画板上只有一根线时这就够了。
 * 但画板上还有元件和别的导线，它就不够用，而且两种失败都肉眼可见：
 *
 *   * 目标在源左边的导线会走布线器的“向后绕行”——先向右伸到两个引脚之外，再长距离笔直向左——
 *     这段直路会直接穿过挡在中间的元件。玩家看到导线钻进一个门的身体、又从另一侧冒出来，
 *     而且没法判断那是同一根线。
 *   * 相邻两行之间的两根导线都选了中点转弯，结果落在同一条网格线上、相距五像素。
 *     8 像素宽的芯再加光晕，这么近的两根线看起来就是一根粗线；一块画板里的两个网络看起来像一个，
 *     就会读成短路。
 *
 * 所以布线是一个“选择”，本模块负责做这个选择：每根导线生成若干正交候选，
 * 对每个元件和每根已放好的导线评分，最便宜者胜。权重就是全部策略——
 *
 *   * 穿过元件本体的代价高到任何绕路都更便宜；
 *   * 与另一根导线并行且间距小于 `WIRE_CLEARANCE` 的代价次之；
 *   * 长度与拐角是平局决胜项，让导线仍然大致落在玩家会画的位置。
 *
 * 交叉（十字相交）故意不计价。两根导线直角相交仍然是两根线，任何原理图都充满交叉；
 * 为它定价没有收益，而布线器也负担不起把所有交叉都找出来统计的开销（见下面的车道索引）。
 *
 * 一个信号一根线——2026-10-21 的实验。在一块由数百个门搭成的画板上，
 * 被报告的缺陷不是某根线接错，而是一幅画面：长导线穿过门体满板乱走，
 * 同一个引脚引出的扇出干线被散成几十条平行线。两个改动解决了它，都写在下面的权重里：
 *
 *   * 一个网络的一段走线只计一次，而不是每根导线计一次：扇出干线是一条画出来的线，
 *     若按五十条线计价，下一根导线宁可穿过门体也不肯贴着它走
 *     （`LaneIndex` 在加入时就按网络合并）。
 *   * 沿着“同一个网络”的走线走不要钱，也不算它被穿过：同一个引脚出来的两根线是同一个信号。
 *     正是这一点把扇出变成一条干线，而不是一把扇子。
 *
 * 在合成 900 门画板上的实测效果：穿过元件本体的走线从数百根降到零，
 * 不同网络互相叠画的导线几乎消失。
 *
 * 命中测试用的就是同一条折线：`view.ts` 调用这里，`render.ts` 也调用这里，
 * 而且备忘缓存以电路图为键，所以你点中的导线就是你看到的那根——即使它已经绕过了一个门。
 *
 * 顺序有意义，不是无关紧要：导线按玩家创建的先后规划，于是已有的导线保住自己的车道，
 * 新导线绕开它。画一根新导线永远不会挪动画板上已有的导线。
 */
import type { Graph } from '../../core/graph';
import type { Registry } from '../../core/registry';
import { GRID } from '../theme';
import { partRects, pinPosition, snap, type Rect } from './geometry';
import { WIRE_STUB, type Point } from './routing';

/**
 * 两条平行导线至少相隔多远，才会被玩家看成“两根线”。
 *
 * 1 位导线芯宽 8 世界像素，外面还有一圈更宽的半透明光晕；
 * 16 是网格的整数倍中，第一个能让两根线的“芯”和“光晕”都不相碰的距离。
 * 比这更近时，两段走线会被评分当作同一根粗线。
 */
export const WIRE_CLEARANCE = 16;

/** 布线器愿意付出什么代价（单位：世界像素），以及分别为什么付。 */
export const ROUTE_COST = {
  /** 多一个拐角，等价于多绕这么远。 */
  bend: 26,
  /**
   * 走线每穿过元件本体一个像素的代价。
   *
   * 400 是刻意定高的：在密集画板上，一条穿门而过的路径最多省下两三百像素，
   * 所以哪怕某个车道很挤，也仍然比在原理图上开个洞便宜。
   */
  part: 400,
  /**
   * 与“另一个网络”的平行走线相距小于 `WIRE_CLEARANCE` 时，每像素的代价。
   *
   * 同一网络的走线免费：同一个引脚出来的线是同一个信号，扇出本来就应该并在一起走——
   * 其中两根叠在一起是正确的画法，不是短路（见 `costOf`）。
   *
   * 从 120 降到 24。旧价格让拥挤车道比穿过元件本体还贵，
   * 于是当画板上每条有用车道都拥挤时，布线器宁可选择“打个洞”。
   * 现在网络按一次计数（`LaneIndex`），价格就可以低到让“贴着它走”成为答案，
   * 同时又不至于让两个网络近到看起来像一根粗线。
   */
  parallel: 24,
  /**
   * 车道候选在元件本体边缘外多远处提供；以及本体先向外膨胀多少，走线才算穿过它。
   *
   * 两个数字都是为光晕定的，不是为线芯：一段走线的芯是 8 像素，外面还有更宽的光晕，
   * 所以离本体四像素的车道看起来仍像贴着它。向外让 12、本体膨胀 8，正好把光晕让开。
   */
  lane: 12,
  body: 8,
} as const;

/**
 * 一个方向最多提供多少条车道参与评分。
 *
 * 取 14：真正重要的车道常常不是最靠近中点的那些。一根导线要绕过挡在走廊里的元件时，
 * 需要的恰恰是紧贴该元件外侧的那条车道，而它可能离中点一百像素。
 * 这个上限太低，布线器就永远看不到绕法，只能选择硬穿——那正是本模块要修的缺陷。
 *
 * 这个上限同时也是布线器的性能旋钮：候选要对附近每个元件评分，
 * 所以开销与本数值成线性，并直接体现为“拖拽元件时大画板手感如何”（见预算测试）。
 * 14 是在被报告的那块画板上的拐点：16 几乎买不到额外收益，10 则会丢掉布线器需要的车道。
 */
const MAX_LANES = 14;

/** 元件距“两引脚连线构成的盒子”超过多远后，就不再影响这条走线。 */
const NEARBY = 128 + WIRE_STUB;

/** 拼接一条候选路径：`a`、若干内部点、`b`，并去掉连续重复的点。 */
function path(a: Point, b: Point, middle: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (const p of [a, ...middle, b]) {
    const last = out[out.length - 1];
    if (last && last.x === p.x && last.y === p.y) continue;
    out.push(p);
  }
  return out;
}

/** 区间 `[lo, hi]` 与 `[rLo, rHi]` 是否重叠（端点顺序不限）。 */
function spans(lo: number, hi: number, rLo: number, rHi: number): boolean {
  return Math.max(lo, hi) >= rLo && Math.min(lo, hi) <= rHi;
}

/**
 * 一个方向上值得尝试的车道，按距中点的远近排序。
 *
 * 既有旧布线器本来就会产生的候选（两个引导段坐标、中点、两个四分点），
 * 也有“每个挡在走廊里的元件”外侧的两条车道。后一组正是让导线能从两个门之间的缝隙穿过去、
 * 而不是硬穿一个门的原因。
 *
 * 先按距中点的远近排序再截断：这样玩家会画的形状能活过截断，古怪形状则不会。
 * 实现上维护一个最多 `MAX_LANES` 项的有序表，逐项线性插入并去重；比较键与
 * 原来的 `(距中点, 数值)` 完全一致，省掉大数组的 Set 与全量排序。
 */
class LaneTop {
  readonly values: number[] = [];

  constructor(private readonly centre: number) {}

  add(raw: number): void {
    const values = this.values;
    const value = snap(raw);
    const centre = this.centre;
    const distance = Math.abs(value - centre);
    if (values.length === MAX_LANES) {
      const last = values[MAX_LANES - 1]!;
      const lastDistance = Math.abs(last - centre);
      if (distance > lastDistance || (distance === lastDistance && value >= last)) return;
    }
    let position = values.length;
    for (let index = 0; index < values.length; index += 1) {
      const current = values[index]!;
      if (current === value) return;
      const currentDistance = Math.abs(current - centre);
      if (distance < currentDistance || (distance === currentDistance && value < current)) {
        position = index;
        break;
      }
    }
    if (position >= MAX_LANES) return;
    if (values.length < MAX_LANES) values.push(value);
    for (let index = values.length - 1; index > position; index -= 1) {
      values[index] = values[index - 1]!;
    }
    values[position] = value;
  }
}

/**
 * 两个引脚之间所有值得评分的正交路线，包含引导段；第一个点是 `from`，最后是 `to`。
 *
 * 分两族，因为哪一族正确取决于中间挡了什么：在竖直车道上转弯的路线（按 `x` 取车道），
 * 以及在水平车道上转弯的路线（按 `y` 取车道）。
 * 普通的 L 形从这两族里免费得到——当车道取在对面引导段自己的坐标上时，两次转弯会合并成一次。
 *
 * 是“轨道”，不是“车道”。在紧凑画板上两个本体之间的缝隙宽度是 2 * `lane`，
 * 恰好等于一个 `WIRE_CLEARANCE`，所以每个元件边缘提供两个相距一个 clearance 的候选：
 * 紧贴本体外侧的车道，以及它旁边的轨道。没有第二条轨道时，
 * 两个自然车道重合的网络就没有合法的并排位置，更便宜的答案就是叠在一起画——读起来像短路。
 *
 * 竖直族还多两种形状，原因相同：它的竖直列过去是源引导段自己的 x，
 * 也就是同一列引脚上每根导线都想要的那一条线。一个变体把干线挪到它旁边
 * （`start.x + WIRE_CLEARANCE`），让上下叠放的两个输入连接器不共用一条竖线；
 * 另一个变体把“下降段”（最后进入目标引脚的那段竖线）向左挪一条轨道
 * （`end.x - WIRE_CLEARANCE`），让到达同一门列的两根导线不共用最后一小段。
 * 每种变体只多花几个像素的长度，别的什么都没有。
 *
 * @param from 输出引脚圆心
 * @param to 输入引脚圆心
 * @param parts 附近元件的矩形，用于在走廊里开出绕行车道
 * @returns 候选折线列表，每条都从 `from` 到 `to`
 */
interface LaneSets {
  readonly start: Point;
  readonly end: Point;
  readonly xs: readonly number[];
  readonly ys: readonly number[];
}

function laneSets(from: Point, to: Point, parts: readonly Rect[]): LaneSets {
  const start = { x: from.x + WIRE_STUB, y: from.y };
  const end = { x: to.x - WIRE_STUB, y: to.y };
  const midX = (start.x + end.x) / 2;
  const midY = (start.y + end.y) / 2;
  const lane = ROUTE_COST.lane;
  const track = lane + WIRE_CLEARANCE;
  const xTop = new LaneTop(midX);
  xTop.add(start.x);
  xTop.add(start.x + WIRE_CLEARANCE);
  xTop.add(end.x);
  xTop.add(end.x - WIRE_CLEARANCE);
  xTop.add(midX);
  xTop.add((start.x * 3 + end.x) / 4);
  xTop.add((start.x + end.x * 3) / 4);
  xTop.add(Math.max(start.x, end.x) + WIRE_STUB);
  xTop.add(Math.min(start.x, end.x) - WIRE_STUB);
  for (const r of parts) {
    if (!spans(start.y, end.y, r.y, r.y + r.h)) continue;
    xTop.add(r.x - lane);
    xTop.add(r.x + r.w + lane);
    xTop.add(r.x - track);
    xTop.add(r.x + r.w + track);
  }
  const yTop = new LaneTop(midY);
  yTop.add(start.y);
  yTop.add(start.y + WIRE_CLEARANCE);
  yTop.add(start.y - WIRE_CLEARANCE);
  yTop.add(end.y);
  yTop.add(end.y + WIRE_CLEARANCE);
  yTop.add(end.y - WIRE_CLEARANCE);
  yTop.add(midY);
  yTop.add((start.y * 3 + end.y) / 4);
  yTop.add((start.y + end.y * 3) / 4);
  yTop.add(Math.max(start.y, end.y) + WIRE_STUB);
  yTop.add(Math.min(start.y, end.y) - WIRE_STUB);
  for (const r of parts) {
    if (!spans(start.x, end.x, r.x, r.x + r.w)) continue;
    yTop.add(r.y - lane);
    yTop.add(r.y + r.h + lane);
    yTop.add(r.y - track);
    yTop.add(r.y + r.h + track);
  }
  return { start, end, xs: xTop.values, ys: yTop.values };
}

export function candidateRoutes(from: Point, to: Point, parts: readonly Rect[]): Point[][] {
  const { start, end, xs, ys } = laneSets(from, to, parts);
  return [
    ...xs.map((x) => path(from, to, [start, { x, y: start.y }, { x, y: end.y }, end])),
    // 竖直族的两列也是“轨道”而不是固定线：两个网络的源在同一列引脚上时
    // （一排连接器、一行门），都想要那一列右侧的竖线；若没有旁边的轨道，
    // 第二根导线就会正好叠在第一根上——一条看得见的线承载两个信号。
    // 水平方向的余量不变，只有竖直列移动，所以代价只是长度多两个像素。
    ...ys.flatMap((y) => [
      path(from, to, [start, { x: start.x, y }, { x: end.x, y }, end]),
      path(from, to, [
        start,
        { x: start.x + WIRE_CLEARANCE, y: start.y },
        { x: start.x + WIRE_CLEARANCE, y },
        { x: end.x, y },
        end,
      ]),
      path(from, to, [
        start,
        { x: start.x, y },
        { x: end.x - WIRE_CLEARANCE, y },
        { x: end.x - WIRE_CLEARANCE, y: end.y },
        end,
      ]),
    ]),
  ];
}

/**
 * 元件本体的空间索引：按固定网格分桶，只让每段候选走线查询自己包围盒
 * （外扩 `ROUTE_COST.body`）附近的元件。长导线横跨整块画板时，旧的
 * “附近元件全表扫描”会把上千个元件逐个喂给每个候选的每一段，这正是
 * 大电路布线慢的主因；索引后每个查询只触碰真正可能相交的那几个桶。
 */
const PART_CELL = 128;

export class PartIndex {
  private readonly minCX: number;
  private readonly minCY: number;
  private readonly cols: number;
  private readonly rows: number;
  private readonly denseCells: Array<number[] | undefined> | null;
  private readonly sparseCells: Map<string, number[]> | null;
  private readonly seen: Uint32Array;
  private readonly parts: readonly Rect[];
  private readonly left: Float64Array;
  private readonly right: Float64Array;
  private readonly top: Float64Array;
  private readonly bottom: Float64Array;
  private stamp = 0;

  constructor(parts: readonly Rect[]) {
    this.seen = new Uint32Array(parts.length);
    this.parts = parts;
    this.left = new Float64Array(parts.length);
    this.right = new Float64Array(parts.length);
    this.top = new Float64Array(parts.length);
    this.bottom = new Float64Array(parts.length);
    if (parts.length === 0) {
      this.minCX = 0;
      this.minCY = 0;
      this.cols = 0;
      this.rows = 0;
      this.denseCells = [];
      this.sparseCells = null;
      return;
    }
    let minCX = Number.POSITIVE_INFINITY;
    let maxCX = Number.NEGATIVE_INFINITY;
    let minCY = Number.POSITIVE_INFINITY;
    let maxCY = Number.NEGATIVE_INFINITY;
    for (const rect of parts) {
      const cx0 = Math.floor(rect.x / PART_CELL);
      const cx1 = Math.floor((rect.x + rect.w) / PART_CELL);
      const cy0 = Math.floor(rect.y / PART_CELL);
      const cy1 = Math.floor((rect.y + rect.h) / PART_CELL);
      if (cx0 < minCX) minCX = cx0;
      if (cx1 > maxCX) maxCX = cx1;
      if (cy0 < minCY) minCY = cy0;
      if (cy1 > maxCY) maxCY = cy1;
    }
    this.minCX = minCX;
    this.minCY = minCY;
    this.cols = maxCX - minCX + 1;
    this.rows = maxCY - minCY + 1;
    const dense = this.cols * this.rows <= 1_000_000;
    this.denseCells = dense ? new Array<number[] | undefined>(this.cols * this.rows) : null;
    this.sparseCells = dense ? null : new Map<string, number[]>();
    const inflate = ROUTE_COST.body;
    parts.forEach((rect, id) => {
      this.left[id] = rect.x - inflate;
      this.right[id] = rect.x + rect.w + inflate;
      this.top[id] = rect.y - inflate;
      this.bottom[id] = rect.y + rect.h + inflate;
      const cx0 = Math.floor(rect.x / PART_CELL);
      const cx1 = Math.floor((rect.x + rect.w) / PART_CELL);
      const cy0 = Math.floor(rect.y / PART_CELL);
      const cy1 = Math.floor((rect.y + rect.h) / PART_CELL);
      for (let cx = cx0; cx <= cx1; cx += 1) {
        for (let cy = cy0; cy <= cy1; cy += 1) {
          let bucket: number[] | undefined;
          if (this.denseCells !== null) {
            const cell = (cx - this.minCX) * this.rows + (cy - this.minCY);
            bucket = this.denseCells[cell];
            if (bucket === undefined) {
              bucket = [];
              this.denseCells[cell] = bucket;
            }
          } else {
            const key = `${cx},${cy}`;
            bucket = this.sparseCells!.get(key);
            if (bucket === undefined) {
              bucket = [];
              this.sparseCells!.set(key, bucket);
            }
          }
          bucket.push(id);
        }
      }
    });
  }

  private bucketAt(cx: number, cy: number): number[] | undefined {
    if (this.denseCells !== null) {
      return this.denseCells[(cx - this.minCX) * this.rows + (cy - this.minCY)];
    }
    return this.sparseCells!.get(`${cx},${cy}`);
  }

  private nextStamp(): number {
    this.stamp += 1;
    if (this.stamp === 0xffffffff) {
      this.seen.fill(0);
      this.stamp = 1;
    }
    return this.stamp;
  }

  /** 一段轴对齐走线穿过元件本体（按 `insideRect` 的膨胀规则）的总长度。 */
  segmentHits(a: Point, b: Point): number {
    if (this.seen.length === 0) return 0;
    const inflate = ROUTE_COST.body;
    const x0 = Math.min(a.x, b.x) - inflate;
    const x1 = Math.max(a.x, b.x) + inflate;
    const y0 = Math.min(a.y, b.y) - inflate;
    const y1 = Math.max(a.y, b.y) + inflate;
    const cx0 = Math.max(this.minCX, Math.floor(x0 / PART_CELL));
    const cx1 = Math.min(this.minCX + this.cols - 1, Math.floor(x1 / PART_CELL));
    const cy0 = Math.max(this.minCY, Math.floor(y0 / PART_CELL));
    const cy1 = Math.min(this.minCY + this.rows - 1, Math.floor(y1 / PART_CELL));
    if (cx0 > cx1 || cy0 > cy1) return 0;
    const stamp = this.nextStamp();
    let hits = 0;
    if (a.y === b.y) {
      const y = a.y;
      const segLo = Math.min(a.x, b.x);
      const segHi = Math.max(a.x, b.x);
      for (let cx = cx0; cx <= cx1; cx += 1) {
        for (let cy = cy0; cy <= cy1; cy += 1) {
          const bucket = this.bucketAt(cx, cy);
          if (bucket === undefined) continue;
          for (let index = 0; index < bucket.length; index += 1) {
            const id = bucket[index]!;
            if (this.seen[id] === stamp) continue;
            this.seen[id] = stamp;
            if (y <= this.top[id]! || y >= this.bottom[id]!) continue;
            const lo = segLo > this.left[id]! ? segLo : this.left[id]!;
            const hi = segHi < this.right[id]! ? segHi : this.right[id]!;
            if (hi > lo) hits += hi - lo;
          }
        }
      }
    } else if (a.x === b.x) {
      const x = a.x;
      const segLo = Math.min(a.y, b.y);
      const segHi = Math.max(a.y, b.y);
      for (let cx = cx0; cx <= cx1; cx += 1) {
        for (let cy = cy0; cy <= cy1; cy += 1) {
          const bucket = this.bucketAt(cx, cy);
          if (bucket === undefined) continue;
          for (let index = 0; index < bucket.length; index += 1) {
            const id = bucket[index]!;
            if (this.seen[id] === stamp) continue;
            this.seen[id] = stamp;
            if (x <= this.left[id]! || x >= this.right[id]!) continue;
            const lo = segLo > this.top[id]! ? segLo : this.top[id]!;
            const hi = segHi < this.bottom[id]! ? segHi : this.bottom[id]!;
            if (hi > lo) hits += hi - lo;
          }
        }
      }
    }
    return hits;
  }

  /** 返回与包围盒 `[x0,x1]×[y0,y1]` 相交的全部元件（含边界，不重复）。 */
  query(x0: number, x1: number, y0: number, y1: number): Rect[] {
    if (this.seen.length === 0) return [];
    const cx0 = Math.max(this.minCX, Math.floor(x0 / PART_CELL));
    const cx1 = Math.min(this.minCX + this.cols - 1, Math.floor(x1 / PART_CELL));
    const cy0 = Math.max(this.minCY, Math.floor(y0 / PART_CELL));
    const cy1 = Math.min(this.minCY + this.rows - 1, Math.floor(y1 / PART_CELL));
    if (cx0 > cx1 || cy0 > cy1) return [];
    const stamp = this.nextStamp();
    const ids: number[] = [];
    for (let cx = cx0; cx <= cx1; cx += 1) {
      for (let cy = cy0; cy <= cy1; cy += 1) {
        const bucket = this.bucketAt(cx, cy);
        if (bucket === undefined) continue;
        for (let index = 0; index < bucket.length; index += 1) {
          const id = bucket[index]!;
          if (this.seen[id] === stamp) continue;
          this.seen[id] = stamp;
          const r = this.parts[id]!;
          if (r.x > x1 || r.x + r.w < x0 || r.y > y1 || r.y + r.h < y0) continue;
          ids.push(id);
        }
      }
    }
    const found: Rect[] = new Array<Rect>(ids.length);
    for (let index = 0; index < ids.length; index += 1) found[index] = this.parts[ids[index]!]!;
    return found;
  }
}

/** 一段已经放好的走线：后续候选要对它评分。 */
interface Placed {
  readonly coord: number;
  readonly lo: number;
  readonly hi: number;
  readonly horizontal: boolean;
  /** 这段走线承载的网络 id（数字加速；也接受字符串名以保留旧调用方式）。 */
  readonly net: number | string;
}

/** `near` 的返回项：保留旧的字符串网络名接口。 */
export interface NearRun {
  readonly coord: number;
  readonly lo: number;
  readonly hi: number;
  readonly horizontal: boolean;
  readonly net: string;
}

/**
 * 按所占车道建立索引的已放走线，让评分保持局部。
 *
 * 一段候选线只可能和“垂直坐标相差 `WIRE_CLEARANCE` 以内”的平行走线冲突，
 * 所以按该坐标分桶——每个网格一步一个桶，左右各看两个——就把全画板扫描变成几次查表。
 * 必须局部：后期画板上有数千段走线，而这里每编辑一次、每根导线都要跑一遍。
 *
 * 每个桶里每个网络只有一条记录，加入时合并——不是每根导线一条。
 * 一条扇出干线是数百根同车道、同网络的导线，但画出来只是一条线；
 * 若逐根存储，后面每个候选都要扫完整条干线，把一条车道计价成数百条线的深度，
 * 那正是这个合并要修的缺陷。加入时就合并也让索引保持小，这是评分能负担更多候选车道的原因。
 */
interface LaneBounds {
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
}

const LANE_MARGIN = 512;

export class LaneIndex {
  /** 每条桶是扁平数字数组 [net, coord, lo, hi, ...]，避免热路径对象属性读取。 */
  private readonly horizontalBuckets = new Map<number, number[]>();
  private readonly verticalBuckets = new Map<number, number[]>();
  private readonly horizontalDense: Array<number[] | undefined> | null;
  private readonly verticalDense: Array<number[] | undefined> | null;
  private readonly minHBucket: number;
  private readonly minVBucket: number;
  private readonly netIds = new Map<string, number>();
  private readonly netNames: string[] = [];
  private readonly seen: number[] = [];
  private readonly runLo: number[] = [];
  private readonly runHi: number[] = [];
  private readonly touched: number[] = [];
  private stamp = 0;

  constructor(bounds?: LaneBounds) {
    if (bounds !== undefined) {
      const hLo = Math.round((bounds.minY - LANE_MARGIN) / GRID);
      const hHi = Math.round((bounds.maxY + LANE_MARGIN) / GRID);
      const vLo = Math.round((bounds.minX - LANE_MARGIN) / GRID);
      const vHi = Math.round((bounds.maxX + LANE_MARGIN) / GRID);
      this.minHBucket = hLo;
      this.minVBucket = vLo;
      this.horizontalDense = hHi - hLo <= 100_000 ? new Array<number[] | undefined>(hHi - hLo + 1) : null;
      this.verticalDense = vHi - vLo <= 100_000 ? new Array<number[] | undefined>(vHi - vLo + 1) : null;
    } else {
      this.minHBucket = 0;
      this.minVBucket = 0;
      this.horizontalDense = null;
      this.verticalDense = null;
    }
  }

  private lookupBucket(horizontal: boolean, bucket: number): number[] | undefined {
    if (horizontal) {
      if (this.horizontalDense !== null) {
        const index = bucket - this.minHBucket;
        if (index >= 0 && index < this.horizontalDense.length) return this.horizontalDense[index];
      }
      return this.horizontalBuckets.get(bucket);
    }
    if (this.verticalDense !== null) {
      const index = bucket - this.minVBucket;
      if (index >= 0 && index < this.verticalDense.length) return this.verticalDense[index];
    }
    return this.verticalBuckets.get(bucket);
  }

  private ensureBucket(horizontal: boolean, bucket: number): number[] {
    if (horizontal) {
      if (this.horizontalDense !== null) {
        const index = bucket - this.minHBucket;
        if (index >= 0 && index < this.horizontalDense.length) {
          let runs = this.horizontalDense[index];
          if (runs === undefined) {
            runs = [];
            this.horizontalDense[index] = runs;
          }
          return runs;
        }
      }
      let runs = this.horizontalBuckets.get(bucket);
      if (runs === undefined) {
        runs = [];
        this.horizontalBuckets.set(bucket, runs);
      }
      return runs;
    }
    if (this.verticalDense !== null) {
      const index = bucket - this.minVBucket;
      if (index >= 0 && index < this.verticalDense.length) {
        let runs = this.verticalDense[index];
        if (runs === undefined) {
          runs = [];
          this.verticalDense[index] = runs;
        }
        return runs;
      }
    }
    let runs = this.verticalBuckets.get(bucket);
    if (runs === undefined) {
      runs = [];
      this.verticalBuckets.set(bucket, runs);
    }
    return runs;
  }

  /** 给字符串网络名分配一个稳定的数字 id，布线热路径只传数字。 */
  netId(net: string): number {
    let id = this.netIds.get(net);
    if (id === undefined) {
      id = this.netNames.length;
      this.netIds.set(net, id);
      this.netNames.push(net);
      this.seen.push(0);
      this.runLo.push(0);
      this.runHi.push(0);
    }
    return id;
  }

  add(segments: readonly Placed[]): void {
    for (const segment of segments) {
      const bucket = Math.round(segment.coord / GRID);
      const runs = this.ensureBucket(segment.horizontal, bucket);
      const net = typeof segment.net === 'string' ? this.netId(segment.net) : segment.net;
      let merged = false;
      for (let index = 0; index < runs.length; index += 4) {
        if (runs[index] === net) {
          if (segment.lo < runs[index + 2]!) runs[index + 2] = segment.lo;
          if (segment.hi > runs[index + 3]!) runs[index + 3] = segment.hi;
          merged = true;
          break;
        }
      }
      if (!merged) runs.push(net, segment.coord, segment.lo, segment.hi);
    }
  }

  /**
   * 与这段走线平行且间距小于 clearance 的其他网络共享了多少像素长度。
   * 每个网络跨桶合并成一个区间；与旧 `near` 的评分结果一致，但热路径
   * 不创建任何对象、数组或字符串。
   */
  parallelCost(
    horizontal: boolean,
    coord: number,
    lo: number,
    hi: number,
    net: number,
  ): number {
    const queryNet = net;
    const bucket = Math.round(coord / GRID);
    const stamp = ++this.stamp;
    let touchedCount = 0;
    for (let offset = -2; offset <= 2; offset += 1) {
      const runs = this.lookupBucket(horizontal, bucket + offset);
      if (runs === undefined) continue;
      for (let index = 0; index < runs.length; index += 4) {
        const runNet = runs[index]!;
        if (runNet === queryNet) continue;
        const runCoord = runs[index + 1]!;
        if (Math.abs(runCoord - coord) >= WIRE_CLEARANCE) continue;
        const runLo = runs[index + 2]!;
        const runHi = runs[index + 3]!;
        if (Math.min(hi, runHi) - Math.max(lo, runLo) <= 0) continue;
        if (this.seen[runNet] !== stamp) {
          this.seen[runNet] = stamp;
          this.runLo[runNet] = runLo;
          this.runHi[runNet] = runHi;
          this.touched[touchedCount] = runNet;
          touchedCount += 1;
        } else {
          if (runLo < this.runLo[runNet]!) this.runLo[runNet] = runLo;
          if (runHi > this.runHi[runNet]!) this.runHi[runNet] = runHi;
        }
      }
    }
    let overlap = 0;
    for (let index = 0; index < touchedCount; index += 1) {
      const netId = this.touched[index]!;
      const length = Math.min(hi, this.runHi[netId]!) - Math.max(lo, this.runLo[netId]!);
      if (length > 0) overlap += length;
    }
    return overlap;
  }

  /**
   * 同一车道上、近到足以与这段走线合并的平行走线（对象形式，保留给测试）。
   * 布线热路径改用 `parallelCost`。
   */
  near(horizontal: boolean, coord: number, lo: number, hi: number): NearRun[] {
    const bucket = Math.round(coord / GRID);
    const found = new Map<number, { coord: number; lo: number; hi: number }>();
    for (let offset = -2; offset <= 2; offset += 1) {
      const runs = this.lookupBucket(horizontal, bucket + offset);
      if (runs === undefined) continue;
      for (let index = 0; index < runs.length; index += 4) {
        const net = runs[index]!;
        const runCoord = runs[index + 1]!;
        if (Math.abs(runCoord - coord) >= WIRE_CLEARANCE) continue;
        const runLo = runs[index + 2]!;
        const runHi = runs[index + 3]!;
        if (Math.min(hi, runHi) - Math.max(lo, runLo) <= 0) continue;
        const merged = found.get(net);
        if (merged === undefined) found.set(net, { coord: runCoord, lo: runLo, hi: runHi });
        else {
          merged.lo = Math.min(merged.lo, runLo);
          merged.hi = Math.max(merged.hi, runHi);
        }
      }
    }
    const out: NearRun[] = [];
    for (const [netId, run] of found) {
      out.push({
        horizontal,
        coord: run.coord,
        lo: run.lo,
        hi: run.hi,
        net: this.netNames[netId] ?? String(netId),

      });
    }
    return out;
  }
}

/** 把一条折线拆成可参与评分的水平/竖直线段，并标注它属于哪个网络。 */
function segmentsOf(points: readonly Point[], net: number): Placed[] {
  const out: Placed[] = [];
  for (let i = 1; i < points.length; i += 1) {
    const a = points[i - 1]!;
    const b = points[i]!;
    if (a.x === b.x && a.y === b.y) continue;
    const horizontal = a.y === b.y;
    out.push({
      horizontal,
      coord: horizontal ? a.y : a.x,
      lo: Math.min(horizontal ? a.x : a.y, horizontal ? b.x : b.y),
      hi: Math.max(horizontal ? a.x : a.y, horizontal ? b.x : b.y),
      net,
    });
  }
  return out;
}

/** 一段裸线段的额外代价：穿元件 + 并行冲突（不含长度与拐角）。 */
function segmentOverhead(
  a: Point,
  b: Point,
  partIndex: PartIndex,
  lanes: LaneIndex,
  net: number,
): number {
  const horizontal = a.y === b.y;
  const lo = Math.min(horizontal ? a.x : a.y, horizontal ? b.x : b.y);
  const hi = Math.max(horizontal ? a.x : a.y, horizontal ? b.x : b.y);
  const coord = horizontal ? a.y : a.x;
  let cost = ROUTE_COST.part * partIndex.segmentHits(a, b);
  // 一个信号一根线。同网络的走线画在一起是正确的，不计价；其他网络按共享长度计价。
  cost += ROUTE_COST.parallel * lanes.parallelCost(horizontal, coord, lo, hi, net);
  return cost;
}

function segmentCost(
  a: Point,
  b: Point,
  partIndex: PartIndex,
  lanes: LaneIndex,
  net: number,
): number {
  const length =
    a.y === b.y ? Math.abs(b.x - a.x) : a.x === b.x ? Math.abs(b.y - a.y) : Math.hypot(b.x - a.x, b.y - a.y);
  return length + segmentOverhead(a, b, partIndex, lanes, net);
}

/** 仅算穿过元件的代价；用于在并行扫描之前提前终止候选。 */
function segmentPartCost(a: Point, b: Point, partIndex: PartIndex): number {
  return ROUTE_COST.part * partIndex.segmentHits(a, b);
}

/** 仅算并行冲突代价。 */
function segmentParallelCost(a: Point, b: Point, lanes: LaneIndex, net: number): number {
  const horizontal = a.y === b.y;
  const lo = Math.min(horizontal ? a.x : a.y, horizontal ? b.x : b.y);
  const hi = Math.max(horizontal ? a.x : a.y, horizontal ? b.x : b.y);
  const coord = horizontal ? a.y : a.x;
  return ROUTE_COST.parallel * lanes.parallelCost(horizontal, coord, lo, hi, net);
}

interface MutablePoint {
  x: number;
  y: number;
}

function pushPoint(buffer: MutablePoint[], length: number, x: number, y: number): number {
  if (length > 0) {
    const last = buffer[length - 1]!;
    if (last.x === x && last.y === y) return length;
  }
  const point = buffer[length]!;
  point.x = x;
  point.y = y;
  return length + 1;
}

/**
 * 布线热路径：不构造全部候选折线数组；复用一块点缓冲，按候选取样的顺序
 * 逐个打分。每条候选先用“拐角 + 长度”下界（不含元件/车道查询）筛掉，
 * 剩余候选逐段累加额外代价，一旦达到当前最优就提前终止。
 */
function chooseRouteIndexed(
  from: Point,
  to: Point,
  parts: readonly Rect[],
  partIndex: PartIndex,
  lanes: LaneIndex,
  net: number,
): Point[] {
  const { start, end, xs, ys } = laneSets(from, to, parts);
  const stubCost =
    segmentCost(from, start, partIndex, lanes, net) +
    segmentCost(end, to, partIndex, lanes, net);
  const buffer: MutablePoint[] = [];
  for (let index = 0; index < 8; index += 1) buffer.push({ x: 0, y: 0 });
  let best: Point[] | null = null;
  let bestCost = Number.POSITIVE_INFINITY;

  const consider = (length: number): void => {
    let corners = 0;
    for (let index = 1; index < length - 1; index += 1) {
      const a = buffer[index - 1]!;
      const b = buffer[index]!;
      const c = buffer[index + 1]!;
      if ((a.y === b.y) !== (b.y === c.y)) corners += 1;
    }
    let interiorLength = 0;
    for (let index = 2; index < length - 1; index += 1) {
      const a = buffer[index - 1]!;
      const b = buffer[index]!;
      interiorLength += Math.abs(b.x - a.x) + Math.abs(b.y - a.y);
    }
    let cost = stubCost + ROUTE_COST.bend * corners + interiorLength;
    if (cost >= bestCost) return;
    for (let index = 2; index < length - 1; index += 1) {
      const a = buffer[index - 1]!;
      const b = buffer[index]!;
      cost += segmentPartCost(a, b, partIndex);
      if (cost >= bestCost) return;
      cost += segmentParallelCost(a, b, lanes, net);
      if (cost >= bestCost) return;
    }
    const copy: Point[] = new Array<Point>(length);
    for (let index = 0; index < length; index += 1) {
      const point = buffer[index]!;
      copy[index] = { x: point.x, y: point.y };
    }
    best = copy;
    bestCost = cost;
  };

  for (const x of xs) {
    let length = 0;
    length = pushPoint(buffer, length, from.x, from.y);
    length = pushPoint(buffer, length, start.x, start.y);
    length = pushPoint(buffer, length, x, start.y);
    length = pushPoint(buffer, length, x, end.y);
    length = pushPoint(buffer, length, end.x, end.y);
    length = pushPoint(buffer, length, to.x, to.y);
    consider(length);
  }
  const startShifted = start.x + WIRE_CLEARANCE;
  const endShifted = end.x - WIRE_CLEARANCE;
  for (const y of ys) {
    let length = 0;
    length = pushPoint(buffer, length, from.x, from.y);
    length = pushPoint(buffer, length, start.x, start.y);
    length = pushPoint(buffer, length, start.x, y);
    length = pushPoint(buffer, length, end.x, y);
    length = pushPoint(buffer, length, end.x, end.y);
    length = pushPoint(buffer, length, to.x, to.y);
    consider(length);

    length = 0;
    length = pushPoint(buffer, length, from.x, from.y);
    length = pushPoint(buffer, length, start.x, start.y);
    length = pushPoint(buffer, length, startShifted, start.y);
    length = pushPoint(buffer, length, startShifted, y);
    length = pushPoint(buffer, length, end.x, y);
    length = pushPoint(buffer, length, end.x, end.y);
    length = pushPoint(buffer, length, to.x, to.y);
    consider(length);

    length = 0;
    length = pushPoint(buffer, length, from.x, from.y);
    length = pushPoint(buffer, length, start.x, start.y);
    length = pushPoint(buffer, length, start.x, y);
    length = pushPoint(buffer, length, endShifted, y);
    length = pushPoint(buffer, length, endShifted, end.y);
    length = pushPoint(buffer, length, end.x, end.y);
    length = pushPoint(buffer, length, to.x, to.y);
    consider(length);
  }
  // `laneSets` 至少给出引导段坐标，所以候选必然存在；兜底只为类型完整。
  return best ?? [from, to];
}

/** 一根导线所有候选里最便宜的那条（外部单次调用时现场建索引）。 */
export function chooseRoute(
  from: Point,
  to: Point,
  parts: readonly Rect[],
  lanes: LaneIndex,
  net: string,
): Point[] {
  return chooseRouteIndexed(from, to, parts, new PartIndex(parts), lanes, lanes.netId(net));
}

/** 每根导线的折线，按导线 id 索引。 */
export type RoutePlan = ReadonlyMap<string, readonly Point[]>;

/**
 * 一整块画板的布线方案。
 *
 * 以“布线所依赖的一切”的哈希做备忘：每个元件的 id、定义和位置，以及每根导线的两个端点。
 * 因为它既被画笔调用（每次 store 变化都会跑，包括平移的每一帧），也被命中测试调用：
 * 平移不应该让整块画板重新布线。
 */
let cache: { registry: Registry; key: number; plan: RoutePlan } | null = null;

export function planRoutes(graph: Graph, registry: Registry): RoutePlan {
  const key = fingerprint(graph);
  if (cache && cache.registry === registry && cache.key === key) return cache.plan;
  const plan = compute(graph, registry);
  cache = { registry, key, plan };
  return plan;
}

/** 丢弃备忘缓存；给想观察布线器思考过程的测试用。 */
export function forgetRoutes(): void {
  cache = null;
}

/** 真正计算布线方案：按玩家创建顺序逐根规划，并把已放好的走线加入车道索引。 */
function compute(graph: Graph, registry: Registry): RoutePlan {
  const all = partRects(graph, registry);
  const partIndex = new PartIndex(all);
  const byId = new Map(graph.instances.map((i) => [i.id, i]));
  let minX = Number.POSITIVE_INFINITY;
  let maxX = Number.NEGATIVE_INFINITY;
  let minY = Number.POSITIVE_INFINITY;
  let maxY = Number.NEGATIVE_INFINITY;
  for (const rect of all) {
    if (rect.x < minX) minX = rect.x;
    if (rect.x + rect.w > maxX) maxX = rect.x + rect.w;
    if (rect.y < minY) minY = rect.y;
    if (rect.y + rect.h > maxY) maxY = rect.y + rect.h;
  }
  const lanes = new LaneIndex(
    all.length === 0 ? undefined : { minX, maxX, minY, maxY },
  );
  const plan = new Map<string, readonly Point[]>();

  for (const wire of graph.wires) {
    const from = byId.get(wire.from.inst);
    const to = byId.get(wire.to.inst);
    if (!from || !to) continue;
    if (!registry.has(from.def) || !registry.has(to.def)) continue;
    const fromDef = registry.get(from.def);
    const toDef = registry.get(to.def);
    if (!fromDef.outputs.some((pin) => pin.id === wire.from.port)) continue;
    if (!toDef.inputs.some((pin) => pin.id === wire.to.port)) continue;

    const a = pinPosition(from, fromDef, wire.from.port, false);
    const b = pinPosition(to, toDef, wire.to.port, true);
    const minX = Math.min(a.x, b.x);
    const maxX = Math.max(a.x, b.x);
    const minY = Math.min(a.y, b.y);
    const maxY = Math.max(a.y, b.y);
    const nearby = partIndex.query(minX - NEARBY, maxX + NEARBY, minY - NEARBY, maxY + NEARBY);
    const net = lanes.netId(netOf(wire));
    const points = chooseRouteIndexed(a, b, nearby, partIndex, lanes, net);
    plan.set(wire.id, points);
    lanes.add(segmentsOf(points, net));
  }
  return plan;
}

/**
 * 一根导线承载的网络：它来自哪个输出引脚。
 *
 * 同一个引脚出来的两根导线是同一个信号，因此允许、甚至鼓励共用一条干线
 * （见 `ROUTE_COST.parallel` 的说明：同网络免费）。其他任意两根导线都是两个信号，必须分开。
 */
function netOf(wire: Graph['wires'][number]): string {
  return `${wire.from.inst}.${wire.from.port}`;
}

/**
 * 决定布线的全部输入的哈希。
 *
 * 用哈希而不是它代表的那串键：这段代码每次重绘都跑，每帧拼几 KB 文本再扔掉，
 * 是画板不需要的工作。哈希碰撞最多只会把一根导线放进错误的车道。
 */
function fingerprint(graph: Graph): number {
  let hash = 0x811c9dc5;
  const mix = (value: number): void => {
    hash = Math.imul(hash ^ (value | 0), 0x01000193) >>> 0;
  };
  const text = (value: string): void => {
    for (let i = 0; i < value.length; i += 1) mix(value.charCodeAt(i));
    mix(0);
  };
  for (const inst of graph.instances) {
    text(inst.id);
    text(inst.def);
    mix(inst.x);
    mix(inst.y);
  }
  mix(graph.instances.length);
  for (const wire of graph.wires) {
    text(wire.from.inst);
    text(wire.from.port);
    text(wire.to.inst);
    text(wire.to.port);
  }
  mix(graph.wires.length);
  return hash;
}