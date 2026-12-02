import { World } from './world';
import { hash2, nextId, randInt, clamp } from './rng';
import {
  Building, City, GodPower, KINGDOM_COLORS, KINGDOM_DARKS, KINGDOM_NAMES,
  Kingdom, LogEntry, MAP_H, MAP_W, Particle, Ring, Task, Terrain, Tile,
  Unit, UnitKind, WorkType,
} from './types';

const MONSTER_ORC = -10;
const MONSTER_NAGA = -11;

export interface KingdomRow {
  id: number;
  name: string;
  color: string;
  dark: string;
  territory: number;
  percent: number;
  population: number;
  cities: number;
}

/** The whole autonomous simulation: citizens, kingdoms, colonization, wars and gods. */
export class Sim {
  world = new World();
  kingdoms: Kingdom[] = [];
  cities = new Map<number, City>();
  units: Unit[] = [];
  logs: LogEntry[] = [];
  particles: Particle[] = [];
  rings: Ring[] = [];
  tickCount = 0;
  shake = 0;
  gameOver = false;
  winnerId = -1;
  onChange: (() => void) | null = null;
  private nextKingdom = 0;

  constructor() {
    this.bootstrap();
  }

  // ---------------------------------------------------------------- lifecycle
  private bootstrap(): void {
    this.kingdoms = [];
    this.cities.clear();
    this.units = [];
    this.particles = [];
    this.rings = [];
    this.nextKingdom = 0;
    this.tickCount = 0;
    this.gameOver = false;
    this.winnerId = -1;
    const land = this.largestLandmass();
    const a = this.findStartIn(land, MAP_W * 0.34);
    this.spawnKingdomAt(a, true);
    const b = this.findStartIn(land, MAP_W * 0.66, a);
    this.spawnKingdomAt(b, true);
    if (this.kingdoms.length < 2) {
      for (let y = 3; y < MAP_H - 3 && this.kingdoms.length < 2; y += 4) {
        for (let x = 3; x < MAP_W - 3 && this.kingdoms.length < 2; x += 4) {
          this.spawnKingdomAt([x, y], true);
        }
      }
    }
    this.log('Dunia diciptakan. Dua kerajaan mulai membangun.', 'good');
    this.notify();
  }

  resetWithIsland(): void {
    this.world.randomIsland();
    this.bootstrap();
  }

  clearMap(): void {
    this.world.clear();
    this.kingdoms = [];
    this.cities.clear();
    this.units = [];
    this.particles = [];
    this.rings = [];
    this.nextKingdom = 0;
    this.gameOver = false;
    this.winnerId = -1;
    this.log('Peta dikosongkan. Gunakan Spawn Manusia untuk memulai.', 'warn');
    this.notify();
  }

  /** Largest connected landmass, so the two starting kingdoms share one island. */
  private largestLandmass(): Set<number> {
    const seen = new Uint8Array(MAP_W * MAP_H);
    let best = new Set<number>();
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const start = this.world.index(x, y);
        if (seen[start] || this.world.tiles[start].terrain === Terrain.Water) continue;
        const comp = new Set<number>();
        const queue = [start];
        seen[start] = 1;
        let head = 0;
        while (head < queue.length) {
          const cur = queue[head++];
          comp.add(cur);
          const cx = cur % MAP_W;
          const cy = (cur / MAP_W) | 0;
          for (const [nx, ny] of this.world.neighbors(cx, cy)) {
            const ni = this.world.index(nx, ny);
            if (seen[ni] || this.world.tiles[ni].terrain === Terrain.Water) continue;
            seen[ni] = 1;
            queue.push(ni);
          }
        }
        if (comp.size > best.size) best = comp;
      }
    }
    return best;
  }

  /** Keeps kingdoms consistent after the player repaints terrain under them. */
  sanitizeAfterPaint(): void {
    for (const k of this.kingdoms) {
      for (const i of [...k.tiles]) {
        if (this.world.tiles[i].owner !== k.id) k.tiles.delete(i);
      }
    }
    for (const city of [...this.cities.values()]) {
      const t = this.world.get(city.x, city.y);
      if (!t || t.owner !== city.owner || t.terrain === Terrain.Water) {
        this.cities.delete(city.id);
        this.kingdomOf(city.owner)?.cities.delete(city.id);
        this.units = this.units.filter(u => u.homeCity !== city.id);
        this.log(`${city.name} hilang tertelan alam.`, 'warn');
      }
    }
    for (const u of [...this.units]) {
      const t = this.world.get(Math.floor(u.x), Math.floor(u.y));
      if (!t || (t.terrain === Terrain.Water && u.kind !== UnitKind.Ship && u.kind !== UnitKind.Naga)) this.removeUnit(u);
    }
    this.cleanupKingdoms();
    this.notify();
  }

  private findStartIn(land: Set<number>, preferX: number, avoid?: [number, number]): [number, number] {
    let best: [number, number] = [Math.floor(preferX), Math.floor(MAP_H / 2)];
    let bestScore = -Infinity;
    for (const i of land) {
      const x = i % MAP_W;
      const y = (i / MAP_W) | 0;
      const t = this.world.tiles[i];
      if (t.owner !== -1) continue;
      let score = 0;
      for (const [nx, ny] of this.world.neighbors(x, y)) {
        const nt = this.world.get(nx, ny);
        if (nt && nt.terrain !== Terrain.Water) score += 1;
        if (nt && (nt.terrain === Terrain.Forest || nt.terrain === Terrain.Gold)) score += 0.4;
      }
      score -= Math.abs(x - preferX) * 0.55 + Math.abs(y - MAP_H / 2) * 0.28;
      if (avoid) {
        const d = Math.abs(x - avoid[0]) + Math.abs(y - avoid[1]);
        if (d < 18) score -= 30;
        score -= Math.abs(d - 26) * 0.3;
      }
      if (score > bestScore) { bestScore = score; best = [x, y]; }
    }
    return best;
  }

  log(text: string, tone: LogEntry['tone'] = 'info'): void {
    this.logs.push({ time: this.tickCount, text, tone });
    if (this.logs.length > 60) this.logs.shift();
  }

  private notify(): void {
    if (this.onChange) this.onChange();
  }

  colorOf(owner: number): string {
    if (owner === MONSTER_ORC) return '#8fd14f';
    if (owner === MONSTER_NAGA) return '#b46bff';
    const k = this.kingdoms.find(king => king.id === owner);
    return k ? k.color : '#9aa9b8';
  }

  darkOf(owner: number): string {
    const k = this.kingdoms.find(king => king.id === owner);
    return k ? k.dark : '#4a5560';
  }

  kingdomOf(id: number): Kingdom | undefined {
    return this.kingdoms.find(k => k.id === id);
  }

  stats(): string {
    const alive = this.kingdoms.filter(k => k.alive).length;
    const pop = [...this.cities.values()].reduce((a, c) => a + c.pop, 0);
    const wars = this.kingdoms.reduce((a, k) => a + k.wars.size, 0) / 2;
    return `${alive} kerajaan · ${pop} warga · ${wars} perang`;
  }

  /** Alive kingdoms with their share of currently claimed land and population. */
  kingdomRows(): KingdomRow[] {
    const alive = this.kingdoms.filter(k => k.alive);
    const totalLand = alive.reduce((sum, k) => sum + k.tiles.size, 0);
    const rows = alive.map(k => {
      let pop = 0;
      for (const cityId of k.cities) {
        const city = this.cities.get(cityId);
        if (city) pop += city.pop;
      }
      return {
        id: k.id,
        name: k.name,
        color: k.color,
        dark: k.dark,
        territory: k.tiles.size,
        percent: totalLand > 0 ? (k.tiles.size / totalLand) * 100 : 0,
        population: pop,
        cities: k.cities.size,
      };
    });
    rows.sort((a, b) => b.percent - a.percent || b.population - a.population);
    return rows;
  }

  territoryPercent(id: number): number {
    return this.kingdomRows().find(r => r.id === id)?.percent ?? 0;
  }

  /** Give every new kingdom a visually distinct name + color, even after the palette runs out. */
  private uniqueKingdomIdentity(id: number): { name: string; color: string; dark: string } {
    const base = KINGDOM_NAMES[id % KINGDOM_NAMES.length];
    const repeats = this.kingdoms.filter(k => k.name === base || k.name.startsWith(`${base} `)).length;
    const name = repeats === 0 ? base : `${base} ${this.roman(repeats + 1)}`;

    if (id < KINGDOM_COLORS.length) {
      return { name, color: KINGDOM_COLORS[id], dark: KINGDOM_DARKS[id] };
    }
    let hue = Math.round((18 + (id - KINGDOM_COLORS.length) * 137.508) % 360);
    let color = `hsl(${hue}, 78%, 60%)`;
    let dark = `hsl(${hue}, 68%, 34%)`;
    let guard = 0;
    while (this.kingdoms.some(k => k.color === color) && guard++ < 24) {
      hue = (hue + 19) % 360;
      color = `hsl(${hue}, 78%, 60%)`;
      dark = `hsl(${hue}, 68%, 34%)`;
    }
    return { name, color, dark };
  }

  private roman(value: number): string {
    const table: Array<[number, string]> = [
      [50, 'L'], [40, 'XL'], [10, 'X'], [9, 'IX'], [5, 'V'], [4, 'IV'], [1, 'I'],
    ];
    let n = Math.max(1, Math.floor(value));
    let out = '';
    for (const [num, sym] of table) {
      while (n >= num) { out += sym; n -= num; }
    }
    return out;
  }

  // ---------------------------------------------------------------- kingdoms
  spawnKingdomAt(pos: [number, number], quiet = false, softLandOnly = false): boolean {
    const [x, y] = pos;
    const t = this.world.get(x, y);
    if (!t || t.terrain === Terrain.Water || t.owner !== -1) return false;
    if (softLandOnly && t.terrain !== Terrain.Grass && t.terrain !== Terrain.Sand) return false;
    const id = this.nextKingdom++;
    const identity = this.uniqueKingdomIdentity(id);
    const k: Kingdom = {
      id,
      name: identity.name,
      color: identity.color,
      dark: identity.dark,
      tiles: new Set(),
      cities: new Set(),
      wood: 30, stone: 16, gold: 5, food: 26,
      wars: new Set(),
      alive: true,
      capital: -1,
      expandTimer: 0,
    };
    this.kingdoms.push(k);
    const city = this.newCity(id, x, y, 9, 'Ibu Kota');
    t.building = Building.City;
    t.hp = 70;
    k.capital = city.id;
    this.claimTile(x, y, k, true);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if ((dx || dy) && hash2(x + dx, y + dy, id + 3) > 0.35) this.claimTile(x + dx, y + dy, k, true);
      }
    }
    for (let i = 0; i < 3; i++) {
      this.units.push(this.makeUnit(UnitKind.Citizen, id, x, y, city.id));
    }
    if (!quiet) this.log(`${k.name} berdiri di (${x}, ${y}).`, 'good');
    this.notify();
    return true;
  }

  private newCity(owner: number, x: number, y: number, pop: number, name: string): City {
    const city: City = {
      id: nextId(), owner, x, y, pop, houses: 1, hp: 70, port: false,
      cooldown: randInt(10, 40), soldierTimer: 30, shipTimer: 80, name,
    };
    this.cities.set(city.id, city);
    this.kingdomOf(owner)?.cities.add(city.id);
    return city;
  }

  private claimTile(x: number, y: number, k: Kingdom, silent = false): boolean {
    const t = this.world.get(x, y);
    if (!t || t.terrain === Terrain.Water || t.owner === k.id) return false;
    if (t.owner >= 0) return false;
    t.owner = k.id;
    k.tiles.add(this.world.index(x, y));
    if (!silent && hash2(x, y, this.tickCount) > 0.7) this.log(`${k.name} memperluas wilayah.`, 'info');
    return true;
  }

  private removeTileFromKingdom(i: number, owner: number): void {
    if (owner < 0) return;
    this.kingdomOf(owner)?.tiles.delete(i);
  }

  private makeUnit(kind: UnitKind, owner: number, x: number, y: number, homeCity = -1): Unit {
    const hp = kind === UnitKind.Soldier ? 26 : kind === UnitKind.Citizen ? 12 :
      kind === UnitKind.Ship ? 18 : kind === UnitKind.Orc ? 44 : 52;
    return {
      id: nextId(), kind, owner, x, y, hp, maxHp: hp, task: Task.Idle,
      work: WorkType.Wood, targetX: x, targetY: y, path: [], pathIndex: 0,
      timer: 0, carry: 0, homeCity, enemyCity: -1, enemyUnit: -1,
      life: kind === UnitKind.Ship ? 900 : kind === UnitKind.Orc || kind === UnitKind.Naga ? 1400 : 600,
      flash: 0, repath: 0,
    };
  }

  // ---------------------------------------------------------------- main tick
  update(): void {
    this.tickCount++;
    const cityArray = [...this.cities.values()];
    for (const city of cityArray) {
      const k = this.kingdomOf(city.owner);
      if (k && k.alive) this.updateCity(city, k);
    }
    this.updateUnits();
    if (this.tickCount % 12 === 0) this.economy();
    if (this.tickCount % 12 === 0) this.expand();
    if (this.tickCount % 20 === 0) { this.detectWars(); this.cleanupKingdoms(); }
    this.updateEffects();
  }

  private economy(): void {
    for (const k of this.kingdoms) {
      if (!k.alive) continue;
      let pop = 0;
      let farms = 0;
      for (const cid of k.cities) pop += this.cities.get(cid)?.pop || 0;
      for (const i of k.tiles) if (this.world.tiles[i].building === Building.Farm) farms++;
      const yieldFood = farms + Math.floor(k.tiles.size * 0.04);
      k.food += yieldFood - Math.max(1, Math.ceil(pop * 0.18));
      // Small passive gathering from the realm keeps the AI from being soft-locked.
      k.wood += 1 + Math.floor(k.tiles.size / 34);
      k.stone += Math.floor(k.tiles.size / 30);
      if (k.food > pop * 1.2) {
        for (const cid of k.cities) {
          const c = this.cities.get(cid);
          if (c && c.pop < 34 && hash2(c.id, this.tickCount, 3) > 0.64) c.pop++;
        }
      }
      if (k.food < 0) {
        k.food = 0;
        for (const cid of k.cities) {
          const c = this.cities.get(cid);
          if (c && c.pop > 3 && hash2(c.id, this.tickCount, 9) > 0.9) c.pop--;
        }
      }
    }
  }

  private updateCity(city: City, k: Kingdom): void {
    city.cooldown--;
    city.soldierTimer--;
    city.shipTimer--;

    if (this.tickCount % 6 === 0) {
      const active = this.units.reduce((a, u) => a + (u.kind === UnitKind.Citizen && u.homeCity === city.id ? 1 : 0), 0);
      const cap = clamp(Math.floor(city.pop / 3), 1, 5);
      if (active < cap && this.units.length < 260) this.assignWork(city, k);
    }

    const soldiers = this.units.reduce((a, u) => a + (u.owner === k.id && u.kind === UnitKind.Soldier ? 1 : 0), 0);
    const soldierCap = Math.min(26, 6 + k.cities.size * 2);
    if (k.wars.size > 0 && city.soldierTimer <= 0 && city.pop >= 9 && k.stone >= 9 && k.food >= 10 && soldiers < soldierCap && this.units.length < 340) {
      k.stone -= 9; k.food -= 10;
      const soldier = this.makeUnit(UnitKind.Soldier, k.id, city.x, city.y, city.id);
      soldier.task = Task.Hunt;
      this.units.push(soldier);
      city.soldierTimer = 38 + randInt(0, 22);
      if (this.units.length < 90) this.log(`${k.name} melatih prajurit di ${city.name}.`, 'warn');
    }

    const ships = this.units.reduce((a, u) => a + (u.owner === k.id && u.kind === UnitKind.Ship ? 1 : 0), 0);
    if (city.shipTimer <= 0 && city.pop >= 11 && k.wood >= 18 && ships < 7 && this.isCoastal(city.x, city.y)) {
      const landing = this.findColonyTarget(city, k);
      if (landing) {
        k.wood -= 18;
        const ship = this.makeUnit(UnitKind.Ship, k.id, city.x, city.y, city.id);
        ship.targetX = landing[0]; ship.targetY = landing[1];
        ship.task = Task.Sail;
        ship.path = this.waterPath(city.x, city.y, landing[0], landing[1]);
        if (ship.path.length) this.units.push(ship);
        city.shipTimer = 220;
        this.log(`${k.name} meluncurkan perahu koloni dari ${city.name}!`, 'good');
      } else {
        city.shipTimer = 90;
      }
    }
  }

  // ---------------------------------------------------------------- citizen AI
  private landPassable(owner: number, allowEnemy = false): (x: number, y: number, i: number) => boolean {
    return (x, y) => {
      const t = this.world.get(x, y);
      if (!t || t.terrain === Terrain.Water) return false;
      if (!allowEnemy && t.owner >= 0 && t.owner !== owner) return false;
      return true;
    };
  }

  private findNearestTile(city: City, k: Kingdom, pred: (t: Tile) => boolean, radius = 13): [number, number] | null {
    let best: [number, number] | null = null;
    let bestD = Infinity;
    for (let dy = -radius; dy <= radius; dy++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = city.x + dx;
        const y = city.y + dy;
        const t = this.world.get(x, y);
        if (!t || !pred(t)) continue;
        if (t.owner >= 0 && t.owner !== k.id) continue;
        const d = dx * dx + dy * dy + hash2(x, y, this.tickCount) * 3;
        if (d < bestD) { bestD = d; best = [x, y]; }
      }
    }
    return best;
  }

  private assignWork(city: City, k: Kingdom): void {
    let work: WorkType;
    let target: [number, number] | null = null;
    const needHouse = city.houses < Math.floor(city.pop / 5) + 1 && k.wood >= 7 && k.stone >= 4 && k.food > city.pop;
    const needPort = !city.port && this.isCoastal(city.x, city.y) && k.wood >= 18 && k.stone >= 6 && k.food > city.pop * 1.5;

    if (needHouse && hash2(city.id, this.tickCount, 1) > 0.35) {
      work = WorkType.House;
      target = this.findNearestTile(city, k, t => t.owner === k.id && t.building === Building.None && t.terrain !== Terrain.Water && !(t.terrain === Terrain.Mountain), 5);
    } else if (needPort && hash2(city.id, this.tickCount, 2) > 0.45) {
      work = WorkType.Port;
      // pick an owned coastal tile adjacent to water
      let bestD = 99;
      for (const i of k.tiles) {
        const tx = i % MAP_W;
        const ty = (i / MAP_W) | 0;
        const t = this.world.tiles[i];
        if (t.building !== Building.None || !this.isCoastal(tx, ty)) continue;
        const d = Math.abs(tx - city.x) + Math.abs(ty - city.y);
        if (d < bestD) { bestD = d; target = [tx, ty]; }
      }
    } else if (k.food < city.pop * 2 && hash2(city.id, this.tickCount, 3) > 0.32) {
      work = WorkType.Food;
      target = this.findNearestTile(city, k, t => (t.terrain === Terrain.Grass || t.terrain === Terrain.Sand) && t.building === Building.None, 7) || [city.x, city.y];
    } else if (k.wood < 34 || hash2(city.id, this.tickCount, 4) > 0.66) {
      work = WorkType.Wood;
      target = this.findNearestTile(city, k, t => t.terrain === Terrain.Forest && t.amount > 0);
    } else if (k.stone < 24) {
      work = WorkType.Stone;
      target = this.findNearestTile(city, k, t => t.terrain === Terrain.Mountain && t.amount > 0);
    } else if (k.gold < 14 && hash2(city.id, this.tickCount, 5) > 0.4) {
      work = WorkType.Gold;
      target = this.findNearestTile(city, k, t => t.terrain === Terrain.Gold && t.amount > 0);
    } else {
      work = WorkType.Food;
      target = this.findNearestTile(city, k, t => (t.terrain === Terrain.Grass || t.terrain === Terrain.Sand) && t.building === Building.None, 7);
    }

    if (!target) {
      work = WorkType.Food;
      target = [city.x, city.y];
    }
    const path = this.world.findPath(city.x, city.y, target[0], target[1], this.landPassable(k.id));
    if (!path.length && (target[0] !== city.x || target[1] !== city.y)) return;
    const u = this.makeUnit(UnitKind.Citizen, k.id, city.x, city.y, city.id);
    u.work = work;
    u.targetX = target[0];
    u.targetY = target[1];
    u.path = path;
    u.task = path.length ? Task.MoveToWork : Task.Work;
    u.timer = work === WorkType.House ? 20 : work === WorkType.Port ? 26 : 10;
    this.units.push(u);
  }

  private completeWork(u: Unit): void {
    const k = this.kingdomOf(u.owner);
    const city = this.cities.get(u.homeCity);
    const t = this.world.get(u.targetX, u.targetY);
    if (!k || !city || !t) return;
    switch (u.work) {
      case WorkType.Wood:
        if (t.terrain === Terrain.Forest && t.amount > 0) {
          const got = Math.min(9, t.amount);
          t.amount -= got; k.wood += got;
          if (t.amount <= 0) { t.terrain = Terrain.Grass; this.world.dirty = true; }
          this.burst(u.targetX, u.targetY, '#7ddc6a', 5);
        }
        break;
      case WorkType.Stone:
        if (t.terrain === Terrain.Mountain && t.amount > 0) {
          const got = Math.min(6, t.amount);
          t.amount -= got; k.stone += got;
          if (t.amount <= 0) { t.terrain = Terrain.Sand; this.world.dirty = true; }
          this.burst(u.targetX, u.targetY, '#c9d1d9', 5);
        }
        break;
      case WorkType.Gold:
        if (t.terrain === Terrain.Gold && t.amount > 0) {
          const got = Math.min(4, t.amount);
          t.amount -= got; k.gold += got;
          if (t.amount <= 0) { t.terrain = Terrain.Mountain; this.world.dirty = true; }
          this.burst(u.targetX, u.targetY, '#ffd54f', 6);
        }
        break;
      case WorkType.Food:
        k.food += 9;
        if (t.terrain === Terrain.Grass && t.building === Building.None && t.owner === k.id && hash2(u.targetX, u.id, 2) > 0.6) {
          t.building = Building.Farm; t.hp = 12;
        }
        this.burst(u.targetX, u.targetY, '#f2e37c', 4);
        break;
      case WorkType.House:
        if (t.owner === k.id && t.building === Building.None && t.terrain !== Terrain.Water) {
          t.building = Building.House; t.hp = 26;
          city.houses++; k.wood -= 5; k.stone -= 3;
          this.claimTile(u.targetX + 1, u.targetY, k);
          this.log(`${k.name} membangun rumah baru.`, 'good');
        }
        break;
      case WorkType.Port:
        if (t.owner === k.id && t.building === Building.None) {
          t.building = Building.Port; t.hp = 30;
          city.port = true; k.wood -= 16; k.stone -= 5;
          this.log(`${k.name} membangun pelabuhan!`, 'good');
        }
        break;
    }
    const path = this.world.findPath(u.targetX, u.targetY, city.x, city.y, this.landPassable(k.id));
    u.path = path;
    u.pathIndex = 0;
    u.task = Task.Return;
  }

  // ---------------------------------------------------------------- expansion
  private isCoastal(x: number, y: number): boolean {
    return this.world.neighbors(x, y).some(([nx, ny]) => this.world.isWater(nx, ny));
  }

  private expand(): void {
    for (const k of this.kingdoms) {
      if (!k.alive || !k.cities.size) continue;
      if (k.wood < 3 || k.food < 2) continue;
      // More houses and citizens means the realm can absorb more land per cycle.
      let totalHouses = 0;
      let totalPop = 0;
      for (const cid of k.cities) {
        const c = this.cities.get(cid);
        if (c) { totalHouses += c.houses; totalPop += c.pop; }
      }
      const claimBudget = Math.min(4, 1 + Math.floor(totalHouses / 6) + Math.floor(totalPop / 90));
      let claims = 0;
      for (const cid of [...k.cities]) {
        const city = this.cities.get(cid);
        if (!city) continue;
        if (claims >= claimBudget) break;
        const frontier: Array<[number, number]> = [];
        for (const i of k.tiles) {
          const x = i % MAP_W;
          const y = (i / MAP_W) | 0;
          if (Math.abs(x - city.x) + Math.abs(y - city.y) > 13) continue;
          for (const [nx, ny] of this.world.neighbors(x, y)) {
            const nt = this.world.get(nx, ny);
            if (!nt || nt.owner !== -1 || nt.terrain === Terrain.Water) continue;
            frontier.push([nx, ny]);
          }
        }
        if (!frontier.length) continue;
        const pick = frontier[Math.floor(hash2(city.id, this.tickCount, 11) * frontier.length)];
        if (this.claimTile(pick[0], pick[1], k)) {
          k.wood -= 2; k.food -= 1;
          claims++;
          this.burst(pick[0], pick[1], k.color, 3);
          const t = this.world.get(pick[0], pick[1]);
          if (t) t.building = hash2(pick[0], pick[1], 12) > 0.62 ? Building.Farm : Building.None;
        }
      }
      // New city when the realm is large enough and there is room.
      const wanted = Math.floor(k.tiles.size / 26);
      if (wanted > k.cities.size && k.cities.size < 16 && k.wood >= 14 && k.food >= 12) {
        let far: [number, number] | null = null;
        let farCoast: [number, number] | null = null;
        let bestD = 0;
        let bestCoastD = 0;
        for (const i of k.tiles) {
          const x = i % MAP_W;
          const y = (i / MAP_W) | 0;
          const t = this.world.tiles[i];
          if (t.building !== Building.None) continue;
          let d = Infinity;
          for (const c of this.cities.values()) d = Math.min(d, Math.abs(c.x - x) + Math.abs(c.y - y));
          if (d > bestD && d > 8) { bestD = d; far = [x, y]; }
          if (d > bestCoastD && d > 8 && this.isCoastal(x, y)) { bestCoastD = d; farCoast = [x, y]; }
        }
        if (farCoast && (k.cities.size < 3 || Math.random() < 0.55)) far = farCoast;
        if (far) {
          k.wood -= 10; k.food -= 10;
          const t = this.world.get(far[0], far[1]);
          if (t) { t.building = Building.City; t.hp = 70; }
          const city = this.newCity(k.id, far[0], far[1], 6, `Kota ${k.cities.size + 1}`);
          for (let n = 0; n < 2; n++) this.units.push(this.makeUnit(UnitKind.Citizen, k.id, city.x, city.y, city.id));
          this.log(`${k.name} mendirikan ${city.name}.`, 'good');
        }
      }
    }
  }

  // ---------------------------------------------------------------- colonies
  private findColonyTarget(city: City, k: Kingdom): [number, number] | null {
    const shore: Array<[number, number]> = [];
    for (const i of k.tiles) {
      const x = i % MAP_W;
      const y = (i / MAP_W) | 0;
      if (!this.isCoastal(x, y)) continue;
      for (const [nx, ny] of this.world.neighbors(x, y)) {
        if (this.world.isWater(nx, ny)) shore.push([nx, ny]);
      }
    }
    if (!shore.length) return null;
    const start = shore[Math.floor(Math.random() * shore.length)];
    const maxNodes = MAP_W * MAP_H;
    const prev = new Int32Array(maxNodes).fill(-1);
    const seen = new Uint8Array(maxNodes);
    const queue = new Int32Array(maxNodes);
    let head = 0, tail = 0;
    const si = this.world.index(start[0], start[1]);
    queue[tail++] = si; seen[si] = 1;
    let found = -1;
    while (head < tail) {
      const cur = queue[head++];
      const cx = cur % MAP_W;
      const cy = (cur / MAP_W) | 0;
      for (const [nx, ny] of this.world.neighbors(cx, cy)) {
        const t = this.world.get(nx, ny);
        if (!t) continue;
        const ni = this.world.index(nx, ny);
        if (seen[ni]) continue;
        if (t.terrain !== Terrain.Water) {
          if (t.owner === -1 && Math.abs(nx - city.x) + Math.abs(ny - city.y) > 10) { found = ni; break; }
          continue;
        }
        seen[ni] = 1; prev[ni] = cur; queue[tail++] = ni;
      }
      if (found >= 0) break;
    }
    if (found < 0) return null;
    return [found % MAP_W, (found / MAP_W) | 0];
  }

  private waterPath(sx: number, sy: number, landX: number, landY: number): number[] {
    let best: number[] = [];
    for (const [nx, ny] of this.world.neighbors(landX, landY)) {
      if (!this.world.isWater(nx, ny)) continue;
      const p = this.world.findPath(sx, sy, nx, ny, (x, y) => this.world.isWater(x, y), 5000);
      if (p.length && (!best.length || p.length < best.length)) best = p;
      if (best.length && best.length < 6) break;
    }
    return best;
  }

  // ---------------------------------------------------------------- movement
  private stepPath(u: Unit, speed: number, canEnter: (x: number, y: number) => boolean): boolean {
    while (u.pathIndex < u.path.length) {
      const i = u.path[u.pathIndex];
      const tx = i % MAP_W;
      const ty = (i / MAP_W) | 0;
      if (!canEnter(tx, ty)) { u.path = []; u.pathIndex = 0; return false; }
      const dx = tx + 0.5 - u.x;
      const dy = ty + 0.5 - u.y;
      const d = Math.hypot(dx, dy);
      if (d <= speed) {
        u.x = tx + 0.5; u.y = ty + 0.5;
        u.pathIndex++;
        continue;
      }
      u.x += (dx / d) * speed;
      u.y += (dy / d) * speed;
      return false;
    }
    return true;
  }

  private updateUnits(): void {
    for (const u of [...this.units]) {
      u.life--;
      if (u.flash > 0) u.flash--;
      if (u.repath > 0) u.repath--;
      if (u.life <= 0 || u.hp <= 0) { this.removeUnit(u); continue; }
      switch (u.kind) {
        case UnitKind.Citizen: this.updateCitizen(u); break;
        case UnitKind.Soldier: this.updateSoldier(u); break;
        case UnitKind.Ship: this.updateShip(u); break;
        default: this.updateMonster(u); break;
      }
    }
  }

  private removeUnit(u: Unit): void {
    const i = this.units.indexOf(u);
    if (i >= 0) this.units.splice(i, 1);
  }

  private updateCitizen(u: Unit): void {
    const k = this.kingdomOf(u.owner);
    if (!k || !k.alive || !this.cities.has(u.homeCity)) { this.removeUnit(u); return; }
    if (u.task === Task.MoveToWork) {
      if (this.stepPath(u, 0.19, (x, y) => this.world.isLand(x, y))) u.task = Task.Work;
    } else if (u.task === Task.Work) {
      u.timer--;
      if (hash2(u.id, this.tickCount, 6) > 0.8) this.burst(u.targetX, u.targetY, '#ffffff', 1);
      if (u.timer <= 0) this.completeWork(u);
    } else if (u.task === Task.Return) {
      if (!u.path.length) {
        const city = this.cities.get(u.homeCity);
        if (city) u.path = this.world.findPath(Math.floor(u.x), Math.floor(u.y), city.x, city.y, this.landPassable(k.id));
        u.pathIndex = 0;
      }
      if (!u.path.length || this.stepPath(u, 0.19, (x, y) => this.world.isLand(x, y))) this.removeUnit(u);
    }
  }

  private nearestEnemyCity(u: Unit): City | null {
    const k = this.kingdomOf(u.owner);
    let best: City | null = null;
    let bestD = Infinity;
    for (const c of this.cities.values()) {
      if (c.owner === u.owner) continue;
      if (k && u.owner >= 0 && !k.wars.has(c.owner)) continue;
      const d = Math.abs(c.x - u.x) + Math.abs(c.y - u.y);
      if (d < bestD) { bestD = d; best = c; }
    }
    return best;
  }

  private updateSoldier(u: Unit): void {
    const k = this.kingdomOf(u.owner);
    if (!k || !k.alive) { this.removeUnit(u); return; }
    if (!k.wars.size) { this.removeUnit(u); return; }
    // fight nearby enemies first
    const foe = this.units.find(o => o !== u && o.owner !== u.owner && Math.abs(o.x - u.x) < 1.2 && Math.abs(o.y - u.y) < 1.2);
    if (foe) {
      foe.hp -= 4; foe.flash = 3; u.flash = 1;
      this.burst(foe.x, foe.y, '#ffb36b', 2);
      return;
    }
    // Destroy enemy houses, farms, ports and city walls when standing next to them.
    const bx = Math.floor(u.x);
    const by = Math.floor(u.y);
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        const bTile = this.world.get(bx + dx, by + dy);
        if (!bTile || bTile.owner < 0 || bTile.owner === u.owner) continue;
        if (bTile.building === Building.None || bTile.building === Building.Ruin) continue;
        if (bTile.building === Building.City) {
          const target = [...this.cities.values()].find(c => c.x === bx + dx && c.y === by + dy);
          if (target) {
            target.hp -= 3;
            this.burst(target.x, target.y, '#ffd0a0', 2);
            if (target.hp <= 0) this.destroyCity(target, u.owner);
          }
        } else {
          bTile.hp -= 3;
          this.burst(bx + dx, by + dy, '#e8cfa0', 2);
          if (bTile.hp <= 0) {
            if (bTile.building === Building.House) {
              const ownerCity = [...this.cities.values()].find(c => c.owner === bTile.owner && Math.abs(c.x - bx - dx) + Math.abs(c.y - by - dy) < 10);
              if (ownerCity) ownerCity.houses = Math.max(0, ownerCity.houses - 1);
            }
            this.removeTileFromKingdom(this.world.index(bx + dx, by + dy), bTile.owner);
            bTile.owner = u.owner;
            bTile.building = Building.Ruin;
            bTile.hp = 0;
            k.tiles.add(this.world.index(bx + dx, by + dy));
          }
        }
        u.flash = 1;
        return;
      }
    }

    let city = this.cities.get(u.enemyCity);
    if (!city || city.owner === u.owner || (k && !k.wars.has(city.owner))) {
      city = this.nearestEnemyCity(u);
      u.enemyCity = city ? city.id : -1;
      u.path = [];
    }
    if (city) {
      const dc = Math.abs(city.x - u.x) + Math.abs(city.y - u.y);
      if (dc <= 1.4) {
        city.hp -= 3;
        this.burst(city.x, city.y, '#ffd0a0', 2);
        if (hash2(u.id, this.tickCount, 21) > 0.96) this.log(`${k.name} menyerang ${city.name}!`, 'warn');
        if (city.hp <= 0) this.destroyCity(city, u.owner);
        return;
      }
      if (!u.path.length && u.repath <= 0) {
        const tx = clamp(Math.round(u.x), 0, MAP_W - 1);
        const ty = clamp(Math.round(u.y), 0, MAP_H - 1);
        u.path = this.world.findPath(tx, ty, city.x, city.y, (x, y) => this.world.isLand(x, y), 4000);
        u.pathIndex = 0;
        if (!u.path.length) u.path = this.world.findPath(tx, ty, city.x, city.y, (_x, _y, i) => this.world.tiles[i].terrain !== Terrain.Water, 4000);
        u.repath = 18;
      }
      if (u.path.length) this.stepPath(u, 0.24, (x, y) => this.world.isLand(x, y));
    }
    // capture empty enemy ground underfoot
    const t = this.world.get(Math.floor(u.x), Math.floor(u.y));
    if (t && t.owner >= 0 && t.owner !== u.owner) {
      u.timer++;
      if (u.timer > 8) {
        this.removeTileFromKingdom(this.world.index(Math.floor(u.x), Math.floor(u.y)), t.owner);
        t.owner = u.owner;
        k.tiles.add(this.world.index(Math.floor(u.x), Math.floor(u.y)));
        u.timer = 0;
      }
    } else u.timer = 0;
  }

  private updateShip(u: Unit): void {
    if (u.task === Task.Sail) {
      if (!u.path.length) {
        u.path = this.waterPath(Math.floor(u.x), Math.floor(u.y), u.targetX, u.targetY);
        u.pathIndex = 0;
        if (!u.path.length) { u.task = Task.Return; return; }
      }
      if (this.stepPath(u, 0.18, (x, y) => this.world.isWater(x, y))) {
        u.task = Task.FoundColony;
        u.path = [];
        u.pathIndex = 0;
      }
    } else if (u.task === Task.FoundColony) {
      const tx = u.targetX, ty = u.targetY;
      const dist = Math.abs(tx - u.x) + Math.abs(ty - u.y);
      if (dist < 0.7) {
        const k = this.kingdomOf(u.owner);
        const t = this.world.get(tx, ty);
        if (k && k.alive && k.cities.size < 20 && t && t.terrain !== Terrain.Water && t.owner === -1) {
          t.owner = k.id; t.building = Building.City; t.hp = 70;
          k.tiles.add(this.world.index(tx, ty));
          const city = this.newCity(k.id, tx, ty, 5, `Koloni ${k.cities.size + 1}`);
          for (let n = 0; n < 2; n++) this.units.push(this.makeUnit(UnitKind.Citizen, k.id, tx, ty, city.id));
          this.burst(tx, ty, k.color, 18);
          this.rings.push({ x: tx, y: ty, r: 0, maxR: 4, life: 30, maxLife: 30, color: k.color });
          this.log(`${k.name} mendirikan koloni di pulau lain!`, 'good');
        }
        this.removeUnit(u);
      } else {
        const cx = clamp(Math.floor(u.x), 0, MAP_W - 1);
        const cy = clamp(Math.floor(u.y), 0, MAP_H - 1);
        if (!u.path.length) {
          u.path = this.world.findPath(cx, cy, tx, ty, (x, y) => this.world.isLand(x, y));
          u.pathIndex = 0;
          if (!u.path.length) { this.removeUnit(u); return; }
        }
        this.stepPath(u, 0.2, (x, y) => this.world.isLand(x, y));
      }
    } else {
      this.removeUnit(u);
    }
  }

  private updateMonster(u: Unit): void {
    const foe = this.units.find(o => o !== u && o.owner >= 0 && Math.abs(o.x - u.x) < 1.1 && Math.abs(o.y - u.y) < 1.1);
    if (foe) {
      foe.hp -= u.kind === UnitKind.Orc ? 5 : 7;
      foe.flash = 3;
      this.burst(foe.x, foe.y, '#ff8b5e', 2);
      return;
    }
    let city = this.cities.get(u.enemyCity);
    if (!city) {
      let bestD = Infinity;
      for (const c of this.cities.values()) {
        const d = Math.abs(c.x - u.x) + Math.abs(c.y - u.y);
        if (d < bestD) { bestD = d; city = c; }
      }
      u.enemyCity = city ? city.id : -1;
      u.path = [];
      u.task = Task.Hunt;
    }
    if (!city) { this.removeUnit(u); return; }
    if (Math.abs(city.x - u.x) + Math.abs(city.y - u.y) <= 1.5) {
      city.hp -= u.kind === UnitKind.Orc ? 5 : 8;
      this.burst(city.x, city.y, '#ff7a59', 3);
      this.shake = Math.max(this.shake, 1.2);
      if (city.hp <= 0) this.destroyCity(city, u.owner);
      return;
    }
    if (!u.path.length && u.repath <= 0) {
      const cx = clamp(Math.floor(u.x), 0, MAP_W - 1);
      const cy = clamp(Math.floor(u.y), 0, MAP_H - 1);
      const onWater = this.world.isWater(cx, cy);
      const tx = onWater ? this.nearestShore(city.x, city.y) : [city.x, city.y];
      if (onWater) {
        u.path = this.world.findPath(cx, cy, tx[0], tx[1], (x, y) => this.world.isWater(x, y), 5000);
        if (!u.path.length) u.path = this.world.findPath(cx, cy, city.x, city.y, (x, y) => this.world.isLand(x, y), 4000);
      } else {
        u.path = this.world.findPath(cx, cy, tx[0], tx[1], (x, y) => this.world.isLand(x, y), 4000);
      }
      u.pathIndex = 0;
      u.repath = 20;
    }
    if (u.path.length) {
      this.stepPath(u, u.kind === UnitKind.Naga ? 0.18 : 0.2, (x, y) =>
        u.kind === UnitKind.Naga || this.world.tiles[this.world.index(x, y)].terrain !== Terrain.Water);
    }
  }

  private nearestShore(x: number, y: number): [number, number] {
    for (const [nx, ny] of this.world.neighbors(x, y)) if (this.world.isWater(nx, ny)) return [nx, ny];
    return [x, y];
  }

  // ---------------------------------------------------------------- wars
  private detectWars(): void {
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const a = this.world.tiles[this.world.index(x, y)].owner;
        if (a < 0) continue;
        for (const [nx, ny] of [[x + 1, y], [x, y + 1]]) {
          if (!this.world.inBounds(nx, ny)) continue;
          const b = this.world.tiles[this.world.index(nx, ny)].owner;
          if (b < 0 || b === a) continue;
          const ka = this.kingdomOf(a), kb = this.kingdomOf(b);
          if (!ka || !kb || !ka.alive || !kb.alive || ka.wars.has(b)) continue;
          ka.wars.add(b); kb.wars.add(a);
          this.log(`⚔ PERANG! ${ka.name} vs ${kb.name} di perbatasan.`, 'warn');
          this.rings.push({ x, y, r: 0, maxR: 3, life: 28, maxLife: 28, color: '#ff6b6b' });
        }
      }
    }
  }

  private destroyCity(city: City, attacker: number): void {
    const k = this.kingdomOf(city.owner);
    const t = this.world.get(city.x, city.y);
    if (t) {
      this.removeTileFromKingdom(this.world.index(city.x, city.y), city.owner);
      if (attacker >= 0 && this.kingdomOf(attacker)?.alive) {
        t.owner = attacker;
        this.kingdomOf(attacker)!.tiles.add(this.world.index(city.x, city.y));
      } else t.owner = -1;
      t.building = Building.Ruin;
      t.hp = 0;
    }
    if (k) k.cities.delete(city.id);
    this.cities.delete(city.id);
    this.units = this.units.filter(u => u.homeCity !== city.id || u.kind !== UnitKind.Citizen);
    this.burst(city.x, city.y, '#ff9b54', 22);
    this.rings.push({ x: city.x, y: city.y, r: 0, maxR: 5, life: 32, maxLife: 32, color: '#ff7043' });
    this.log(`${city.name} dihancurkan!`, 'warn');
    this.shake = Math.max(this.shake, 3);
    this.notify();
  }

  private cleanupKingdoms(): void {
    for (const k of this.kingdoms) {
      if (!k.alive || k.cities.size) continue;
      k.alive = false;
      for (const i of k.tiles) {
        const t = this.world.tiles[i];
        if (t.owner === k.id) { t.owner = -1; if (t.building === Building.Farm) t.building = Building.None; }
      }
      k.tiles.clear();
      for (const other of this.kingdoms) other.wars.delete(k.id);
      this.units = this.units.filter(u => u.owner !== k.id);
      this.log(`${k.name} runtuh. Wilayahnya kembali kosong.`, 'warn');
    }
    if (this.kingdoms.every(k => !k.alive)) this.log('Dunia sunyi. Spawn manusia untuk memulai kembali.', 'info');
    this.checkVictory();
    this.notify();
  }

  /** Latch victory when exactly one kingdom remains after real competition. */
  private checkVictory(): void {
    if (this.gameOver || this.kingdoms.length < 2) return;
    const alive = this.kingdoms.filter(k => k.alive);
    if (alive.length !== 1) return;
    this.gameOver = true;
    this.winnerId = alive[0].id;
    this.log(`👑 ${alive[0].name} menguasai seluruh dunia!`, 'good');
  }

  // ---------------------------------------------------------------- gods
  cast(power: GodPower, x: number, y: number): void {
    const t = this.world.get(x, y);
    if (!t) return;
    this.shake = Math.max(this.shake, power === GodPower.Earthquake ? 7 : power === GodPower.Meteor ? 5 : 2);
    switch (power) {
      case GodPower.Orc: {
        let n = 0;
        for (let dy = -1; dy <= 1 && n < 4; dy++) {
          for (let dx = -1; dx <= 1 && n < 4; dx++) {
            if (!this.world.isLand(x + dx, y + dy)) continue;
            const u = this.makeUnit(UnitKind.Orc, MONSTER_ORC, x + dx + 0.5, y + dy + 0.5);
            u.task = Task.Hunt;
            this.units.push(u);
            this.burst(x + dx, y + dy, '#8fd14f', 6);
            n++;
          }
        }
        this.log(`⚡ Dewa mengirim ${n} Orc ke (${x}, ${y})!`, 'god');
        break;
      }
      case GodPower.Naga: {
        let wx = x, wy = y;
        if (!this.world.isWater(wx, wy)) {
          for (const [nx, ny] of this.world.neighbors(x, y)) if (this.world.isWater(nx, ny)) { wx = nx; wy = ny; break; }
        }
        for (let i = 0; i < 3; i++) {
          const u = this.makeUnit(UnitKind.Naga, MONSTER_NAGA, wx + 0.5 + (i - 1) * 0.3, wy + 0.5);
          u.task = Task.Hunt;
          this.units.push(u);
          this.burst(wx, wy, '#b46bff', 6);
        }
        this.log('⚡ Naga bangkit dari laut!', 'god');
        break;
      }
      case GodPower.Meteor: {
        const R = 3;
        for (let dy = -R; dy <= R; dy++) {
          for (let dx = -R; dx <= R; dx++) {
            if (dx * dx + dy * dy > R * R) continue;
            const tt = this.world.get(x + dx, y + dy);
            if (!tt) continue;
            const d = Math.hypot(dx, dy);
            this.hitTile(tt, x + dx, y + dy, Math.round(70 - d * 14));
            if (tt.terrain !== Terrain.Water) {
              tt.terrain = d < 2 ? Terrain.Sand : tt.terrain;
              tt.amount = 0;
            }
            if (hash2(x + dx, y + dy, this.tickCount) > 0.6) this.burst(x + dx, y + dy, '#ff9b42', 3);
          }
        }
        this.hitUnitsInRadius(x, y, R, 70);
        this.rings.push({ x, y, r: 0, maxR: 5, life: 34, maxLife: 34, color: '#ffb14e' });
        this.log(`☄ METEOR menghantam (${x}, ${y})!`, 'god');
        break;
      }
      case GodPower.Lightning: {
        const tile = this.world.get(x, y);
        if (tile) {
          this.hitTile(tile, x, y, 90);
          if (tile.terrain === Terrain.Forest) { tile.terrain = Terrain.Sand; tile.amount = 0; }
        }
        this.hitUnitsInRadius(x, y, 1, 85);
        for (let i = 0; i < 16; i++) {
          this.particles.push({ x: x + 0.5, y: y + 0.5, vx: (Math.random() - 0.5) * 4, vy: (Math.random() - 0.5) * 4, life: 16, maxLife: 16, color: '#e8f7ff', size: 1 + Math.random() * 2, gravity: 0.05 });
        }
        this.log(`⚡ PETIR menyambar (${x}, ${y})!`, 'god');
        break;
      }
      case GodPower.Earthquake: {
        const R = 5;
        for (let dy = -R; dy <= R; dy++) {
          for (let dx = -R; dx <= R; dx++) {
            if (dx * dx + dy * dy > R * R) continue;
            const tt = this.world.get(x + dx, y + dy);
            if (!tt) continue;
            const d = Math.hypot(dx, dy);
            this.hitTile(tt, x + dx, y + dy, Math.round(85 - d * 10));
            if (tt.terrain !== Terrain.Water && hash2(x + dx, y + dy, this.tickCount + 4) > 0.76) {
              tt.terrain = hash2(x + dx, y + dy, this.tickCount + 8) > 0.7 ? Terrain.Gold : Terrain.Mountain;
              tt.amount = randInt(3, 9);
            }
            if (hash2(x + dx, y + dy, this.tickCount + 2) > 0.72) this.burst(x + dx, y + dy, '#a89070', 3);
          }
        }
        this.hitUnitsInRadius(x, y, R, 60);
        this.rings.push({ x, y, r: 0, maxR: 7, life: 40, maxLife: 40, color: '#d7a86e' });
        this.log(`🌋 GEMPA BUMI mengguncang (${x}, ${y})!`, 'god');
        break;
      }
    }
    this.world.dirty = true;
    this.notify();
  }

  private hitUnitsInRadius(x: number, y: number, r: number, dmg: number): void {
    for (const u of [...this.units]) {
      const d = Math.hypot(u.x - x - 0.5, u.y - y - 0.5);
      if (d > r) continue;
      u.hp -= dmg * (1 - d / (r + 1));
      u.flash = 6;
      this.burst(u.x, u.y, '#ff6b6b', 3);
      if (u.hp <= 0) this.removeUnit(u);
    }
  }

  private hitTile(t: Tile, x: number, y: number, dmg: number): void {
    if (t.terrain === Terrain.Water) return;
    if (t.building === Building.City) {
      const city = [...this.cities.values()].find(c => c.x === x && c.y === y);
      if (city) {
        city.hp -= dmg;
        city.pop = Math.max(0, city.pop - Math.ceil(dmg / 16));
        if (city.hp <= 0) this.destroyCity(city, -1);
      }
      return;
    }
    if (t.building !== Building.None && t.building !== Building.Ruin) {
      t.hp -= dmg;
      if (t.hp <= 0) {
        if (t.building === Building.House) {
          const city = [...this.cities.values()].find(c => c.owner === t.owner && Math.abs(c.x - x) + Math.abs(c.y - y) < 10);
          if (city) city.houses = Math.max(0, city.houses - 1);
        }
        t.building = Building.Ruin;
      }
    }
  }

  // ---------------------------------------------------------------- effects
  burst(x: number, y: number, color: string, n: number): void {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = 0.02 + Math.random() * 0.06;
      this.particles.push({
        x: x + 0.5, y: y + 0.5,
        vx: Math.cos(a) * s, vy: Math.sin(a) * s - 0.02,
        life: 12 + Math.random() * 16, maxLife: 28,
        color, size: 1 + Math.random() * 2, gravity: 0.002,
      });
    }
    if (this.particles.length > 420) this.particles.splice(0, this.particles.length - 420);
  }

  private updateEffects(): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx; p.y += p.vy; p.vy += p.gravity; p.life--;
      if (p.life <= 0) this.particles.splice(i, 1);
    }
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life--;
      r.r = r.maxR * (1 - r.life / r.maxLife);
      if (r.life <= 0) this.rings.splice(i, 1);
    }
    if (this.shake > 0) this.shake *= 0.87;
    if (this.shake < 0.05) this.shake = 0;
  }
}
