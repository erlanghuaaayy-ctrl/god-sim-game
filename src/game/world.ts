import { MAP_W, MAP_H, Terrain, Building, Tile } from './types';
import { fbm, hash2, randInt } from './rng';

/** Grid world. Terrain ownership & buildings live on the same tile array. */
export class World {
  readonly width = MAP_W;
  readonly height = MAP_H;
  tiles: Tile[] = [];
  dirty = true;
  seed = 1;

  constructor() {
    this.randomIsland();
  }

  index(x: number, y: number): number {
    return y * this.width + x;
  }

  inBounds(x: number, y: number): boolean {
    return x >= 0 && y >= 0 && x < this.width && y < this.height;
  }

  get(x: number, y: number): Tile | null {
    if (!this.inBounds(x, y)) return null;
    return this.tiles[this.index(x, y)];
  }

  neighbors(x: number, y: number): Array<[number, number]> {
    const out: Array<[number, number]> = [];
    if (x > 0) out.push([x - 1, y]);
    if (x < this.width - 1) out.push([x + 1, y]);
    if (y > 0) out.push([x, y - 1]);
    if (y < this.height - 1) out.push([x, y + 1]);
    return out;
  }

  isLand(x: number, y: number): boolean {
    const t = this.get(x, y);
    return !!t && t.terrain !== Terrain.Water;
  }

  isWater(x: number, y: number): boolean {
    const t = this.get(x, y);
    return !!t && t.terrain === Terrain.Water;
  }

  clear(): void {
    this.seed++;
    this.tiles = [];
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        this.tiles.push({ terrain: Terrain.Water, amount: 0, owner: -1, building: Building.None, hp: 0, variant: hash2(x, y, this.seed) });
      }
    }
    this.dirty = true;
  }

  /** Instantly paints an irregular archipelago with beaches, forest, stone and gold. */
  randomIsland(): void {
    this.clear();
    const cx = this.width / 2;
    const cy = this.height / 2;
    const main = { x: cx + (Math.random() - 0.5) * 8, y: cy + (Math.random() - 0.5) * 6, r: 22 + Math.random() * 5 };
    const isles: Array<{ x: number; y: number; r: number }> = [main];
    const count = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < count; i++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = 26 + Math.random() * 20;
      isles.push({
        x: cx + Math.cos(angle) * dist * 1.35,
        y: cy + Math.sin(angle) * dist * 0.85,
        r: 6 + Math.random() * 8,
      });
    }
    for (let y = 1; y < this.height - 1; y++) {
      for (let x = 1; x < this.width - 1; x++) {
        let best = 99;
        for (const isle of isles) {
          const dx = (x - isle.x) / (isle.r * 1.15);
          const dy = (y - isle.y) / (isle.r * 0.95);
          const d = Math.sqrt(dx * dx + dy * dy);
          const wobble = (fbm(x * 0.13, y * 0.13, this.seed) - 0.5) * 0.42;
          best = Math.min(best, d + wobble);
        }
        if (best > 1) continue;
        const t = this.tiles[this.index(x, y)];
        const n = fbm(x * 0.09, y * 0.09, this.seed + 31);
        if (best > 0.84 || n < 0.32) {
          t.terrain = Terrain.Sand;
          t.amount = 0;
        } else if (n > 0.72) {
          t.terrain = Terrain.Mountain;
          t.amount = randInt(4, 10);
        } else if (n > 0.60) {
          t.terrain = Terrain.Forest;
          t.amount = randInt(6, 15);
        } else if (hash2(x, y, this.seed + 88) > 0.972 && best < 0.7) {
          t.terrain = Terrain.Gold;
          t.amount = randInt(3, 8);
        } else {
          t.terrain = Terrain.Grass;
          t.amount = 0;
        }
      }
    }
    this.dirty = true;
  }

  paint(x: number, y: number, terrain: Terrain, size: number): boolean {
    let changed = false;
    const r = size - 1;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (size > 1 && dx * dx + dy * dy > r * r + 0.5) continue;
        const px = x + dx;
        const py = y + dy;
        const t = this.get(px, py);
        if (!t) continue;
        if (t.terrain !== terrain || t.building !== Building.None || t.owner !== -1) changed = true;
        t.terrain = terrain;
        t.amount = terrain === Terrain.Forest ? randInt(6, 15) : terrain === Terrain.Mountain ? randInt(4, 10) : terrain === Terrain.Gold ? randInt(3, 8) : 0;
        t.building = Building.None;
        t.hp = 0;
        t.owner = -1;
        t.variant = hash2(px, py, this.seed);
      }
    }
    if (changed) this.dirty = true;
    return changed;
  }

  /** BFS over tile indices. Passable callback receives (x, y, index). */
  findPath(sx: number, sy: number, gx: number, gy: number, passable: (x: number, y: number, i: number) => boolean, limit = 2600): number[] {
    if (sx === gx && sy === gy) return [];
    if (!this.inBounds(gx, gy)) return [];
    const start = this.index(sx, sy);
    const goal = this.index(gx, gy);
    const prev = new Int32Array(this.width * this.height).fill(-1);
    const seen = new Uint8Array(this.width * this.height);
    const queue = new Int32Array(this.width * this.height);
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    seen[start] = 1;
    while (head < tail && head < limit) {
      const cur = queue[head++];
      if (cur === goal) break;
      const cx = cur % this.width;
      const cy = (cur / this.width) | 0;
      for (const [nx, ny] of this.neighbors(cx, cy)) {
        const ni = this.index(nx, ny);
        if (seen[ni]) continue;
        if (!passable(nx, ny, ni)) continue;
        seen[ni] = 1;
        prev[ni] = cur;
        queue[tail++] = ni;
      }
    }
    if (!seen[goal]) return [];
    const path: number[] = [];
    let cur = goal;
    while (cur !== start && cur >= 0) {
      path.push(cur);
      cur = prev[cur];
    }
    path.reverse();
    return path;
  }
}
