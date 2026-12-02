import { Sim } from './sim';
import { hash2 } from './rng';
import { Building, GodPower, MAP_H, MAP_W, TILE, Terrain, Tile, Tool, Unit, UnitKind } from './types';

interface Camera { x: number; y: number; zoom: number }

/** Canvas-only procedural pixel art renderer. No image assets are used. */
export class Renderer {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  cache: HTMLCanvasElement;
  cctx: CanvasRenderingContext2D;
  camera: Camera = { x: 0, y: 0, zoom: 1 };
  dpr = 1;
  width = 0;
  height = 0;
  cursor: { x: number; y: number } | null = null;

  constructor(canvas: HTMLCanvasElement, private sim: Sim) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false })!;
    this.cache = document.createElement('canvas');
    this.cache.width = MAP_W * TILE;
    this.cache.height = MAP_H * TILE;
    this.cctx = this.cache.getContext('2d')!;
    this.resize();
    this.rebuildTerrain();
    this.center();
  }

  resize(): void {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = Math.max(1, rect.width);
    this.height = Math.max(1, rect.height);
    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.clampCamera();
  }

  center(): void {
    const fit = Math.max(0.6, Math.min(1.25, (this.width / (MAP_W * TILE)) * 1.15));
    this.camera.zoom = fit;
    this.camera.x = (MAP_W * TILE - this.width / this.camera.zoom) / 2;
    this.camera.y = (MAP_H * TILE - this.height / this.camera.zoom) / 2;
    this.clampCamera();
  }

  zoomBy(factor: number, anchorX = this.width / 2, anchorY = this.height / 2): void {
    const old = this.camera.zoom;
    const next = Math.max(0.5, Math.min(3.2, old * factor));
    const wx = this.camera.x + anchorX / old;
    const wy = this.camera.y + anchorY / old;
    this.camera.zoom = next;
    this.camera.x = wx - anchorX / next;
    this.camera.y = wy - anchorY / next;
    this.clampCamera();
  }

  clampCamera(): void {
    const worldW = MAP_W * TILE;
    const worldH = MAP_H * TILE;
    const viewW = this.width / this.camera.zoom;
    const viewH = this.height / this.camera.zoom;
    this.camera.x = viewW >= worldW ? (worldW - viewW) / 2 : Math.max(0, Math.min(worldW - viewW, this.camera.x));
    this.camera.y = viewH >= worldH ? (worldH - viewH) / 2 : Math.max(0, Math.min(worldH - viewH, this.camera.y));
  }

  screenToTile(clientX: number, clientY: number): [number, number] {
    const rect = this.canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    const wx = this.camera.x + sx / this.camera.zoom;
    const wy = this.camera.y + sy / this.camera.zoom;
    return [Math.floor(wx / TILE), Math.floor(wy / TILE)];
  }

  pan(dxScreen: number, dyScreen: number): void {
    this.camera.x -= dxScreen / this.camera.zoom;
    this.camera.y -= dyScreen / this.camera.zoom;
    this.clampCamera();
  }

  rebuildTerrain(): void {
    const c = this.cctx;
    c.clearRect(0, 0, this.cache.width, this.cache.height);
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const t = this.sim.world.tiles[this.sim.world.index(x, y)];
        this.tile(c, x * TILE, y * TILE, t);
      }
    }
    this.sim.world.dirty = false;
  }

  /** Fast path used while the player drags a brush: only changed tiles are redrawn. */
  repaintTiles(cx: number, cy: number, size: number): void {
    const r = size - 1;
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (size > 1 && dx * dx + dy * dy > r * r + 0.5) continue;
        const x = cx + dx;
        const y = cy + dy;
        if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
        this.tile(this.cctx, x * TILE, y * TILE, this.sim.world.tiles[this.sim.world.index(x, y)]);
      }
    }
    this.sim.world.dirty = false;
  }

  // ------------------------------------------------------------- pixel art
  private px(c: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, color: string): void {
    c.fillStyle = color;
    c.fillRect(x, y, w, h);
  }

  private tile(c: CanvasRenderingContext2D, ox: number, oy: number, t: Tile): void {
    const v = t.variant;
    switch (t.terrain) {
      case Terrain.Water: {
        this.px(c, ox, oy, TILE, TILE, v > 0.5 ? '#245e86' : '#28688f');
        this.px(c, ox, oy + 2, 6, 1, '#377fa8');
        this.px(c, ox + 8, oy + 6, 7, 1, '#1d4f74');
        this.px(c, ox + 2, oy + 11, 5, 1, '#3b87ad');
        if (v > 0.72) this.px(c, ox + 11, oy + 13, 3, 1, '#8bc6dd');
        break;
      }
      case Terrain.Sand: {
        this.px(c, ox, oy, TILE, TILE, '#dec27d');
        this.px(c, ox + 2, oy + 3, 3, 1, '#c9a760');
        this.px(c, ox + 10, oy + 7, 2, 2, '#efd99c');
        this.px(c, ox + 5, oy + 12, 4, 1, '#c2a05b');
        if (v > 0.6) this.px(c, ox + 13, oy + 2, 1, 1, '#f6e6b5');
        break;
      }
      case Terrain.Grass: {
        this.px(c, ox, oy, TILE, TILE, '#477c3f');
        this.px(c, ox + 1, oy + 2, 2, 1, '#5d9b4d');
        this.px(c, ox + 7, oy + 5, 2, 2, '#3c6c36');
        this.px(c, ox + 12, oy + 9, 3, 1, '#6aab56');
        this.px(c, ox + 4, oy + 13, 1, 2, '#39662f');
        if (v > 0.75) this.px(c, ox + 10, oy + 1, 1, 1, '#d9e885');
        break;
      }
      case Terrain.Forest: {
        this.px(c, ox, oy, TILE, TILE, '#3f7137');
        this.px(c, ox + 2, oy + 12, 3, 1, '#5d9b4d');
        const count = Math.max(1, Math.min(3, Math.ceil(t.amount / 5)));
        for (let i = 0; i < count; i++) {
          const tx = ox + 2 + ((hash2(i, t.variant * 1000, 4) * 10) | 0);
          const ty = oy + 2 + ((hash2(i, t.variant * 1000, 7) * 8) | 0);
          this.px(c, tx + 2, ty + 5, 2, 3, '#5b3b21');
          this.px(c, tx, ty + 2, 6, 4, '#24612f');
          this.px(c, tx + 1, ty, 4, 2, '#2f7b38');
          this.px(c, tx + 1, ty + 1, 2, 1, '#54a94c');
        }
        break;
      }
      case Terrain.Mountain: {
        this.px(c, ox, oy, TILE, TILE, '#817d73');
        this.px(c, ox + 1, oy + 4, 14, 11, '#6b6860');
        this.px(c, ox + 3, oy + 2, 10, 12, '#949189');
        this.px(c, ox + 5, oy + 1, 6, 10, '#a9a69e');
        this.px(c, ox + 7, oy + 3, 2, 6, '#c3c0b7');
        this.px(c, ox + 3, oy + 12, 10, 2, '#57544e');
        if (v > 0.6) this.px(c, ox + 5, oy + 1, 5, 2, '#e8eef0');
        break;
      }
      case Terrain.Gold: {
        this.px(c, ox, oy, TILE, TILE, '#8a7550');
        this.px(c, ox + 1, oy + 3, 14, 11, '#6f5e40');
        this.px(c, ox + 3, oy + 6, 4, 3, '#d3a83d');
        this.px(c, ox + 4, oy + 6, 2, 1, '#ffe98a');
        this.px(c, ox + 9, oy + 10, 4, 3, '#c9932b');
        this.px(c, ox + 10, oy + 10, 2, 1, '#ffe98a');
        if (v > 0.5) this.px(c, ox + 12, oy + 3, 1, 1, '#fff3b0');
        break;
      }
    }
  }

  private building(c: CanvasRenderingContext2D, t: Tile, x: number, y: number): void {
    const color = this.sim.colorOf(t.owner);
    const dark = this.sim.darkOf(t.owner);
    const ox = x * TILE;
    const oy = y * TILE;
    switch (t.building) {
      case Building.House:
        this.px(c, ox + 4, oy + 7, 8, 6, '#e8d7ab');
        this.px(c, ox + 3, oy + 5, 10, 3, dark);
        this.px(c, ox + 5, oy + 6, 6, 1, color);
        this.px(c, ox + 7, oy + 10, 2, 3, '#5b4127');
        this.px(c, ox + 10, oy + 9, 1, 1, '#ffe9a8');
        break;
      case Building.City:
        this.px(c, ox + 2, oy + 6, 12, 8, '#e3d2a5');
        this.px(c, ox + 1, oy + 4, 14, 3, dark);
        this.px(c, ox + 3, oy + 2, 3, 2, '#e3d2a5');
        this.px(c, ox + 10, oy + 2, 3, 2, '#e3d2a5');
        this.px(c, ox + 7, oy + 9, 3, 5, '#5b4127');
        this.px(c, ox + 3, oy + 8, 2, 2, '#ffe9a8');
        this.px(c, ox + 11, oy + 8, 2, 2, '#ffe9a8');
        this.px(c, ox + 13, oy, 1, 7, '#4a3a2a');
        this.px(c, ox + 14, oy, 3, 2, color);
        this.px(c, ox + 14, oy + 2, 2, 1, dark);
        break;
      case Building.Port:
        this.px(c, ox + 1, oy + 10, 14, 3, '#7c5a38');
        this.px(c, ox + 3, oy + 11, 2, 1, '#a87f52');
        this.px(c, ox + 8, oy + 11, 2, 1, '#a87f52');
        this.px(c, ox + 4, oy + 5, 8, 3, '#5d4028');
        this.px(c, ox + 5, oy + 2, 6, 3, '#e9e4d3');
        this.px(c, ox + 7, oy + 1, 2, 1, color);
        break;
      case Building.Farm:
        this.px(c, ox + 2, oy + 4, 12, 2, '#6a4f2a');
        this.px(c, ox + 2, oy + 8, 12, 2, '#6a4f2a');
        this.px(c, ox + 2, oy + 12, 12, 2, '#6a4f2a');
        this.px(c, ox + 3, oy + 3, 2, 1, '#a8cf55');
        this.px(c, ox + 8, oy + 3, 2, 1, '#d8d468');
        this.px(c, ox + 5, oy + 7, 2, 1, '#a8cf55');
        this.px(c, ox + 11, oy + 11, 2, 1, '#d8d468');
        break;
      case Building.Ruin:
        this.px(c, ox + 3, oy + 10, 5, 3, '#77736c');
        this.px(c, ox + 9, oy + 9, 4, 4, '#66625c');
        this.px(c, ox + 5, oy + 7, 3, 2, '#949089');
        this.px(c, ox + 11, oy + 7, 2, 2, '#4b4844');
        break;
    }
  }

  private unit(c: CanvasRenderingContext2D, u: Unit): void {
    const px = u.x * TILE;
    const py = u.y * TILE;
    const color = this.sim.colorOf(u.owner);
    if (u.flash > 0) {
      c.fillStyle = 'rgba(255,255,255,.75)';
      c.fillRect(px - 3, py - 3, 8, 8);
    }
    switch (u.kind) {
      case UnitKind.Citizen:
        this.px(c, px - 1, py - 4, 4, 3, '#f0c79b');
        this.px(c, px - 2, py - 1, 6, 5, color);
        this.px(c, px - 1, py + 4, 2, 2, '#3d3b46');
        this.px(c, px + 1, py + 4, 2, 2, '#3d3b46');
        break;
      case UnitKind.Soldier:
        this.px(c, px - 2, py - 4, 5, 3, '#e2b88a');
        this.px(c, px - 3, py - 1, 7, 6, color);
        this.px(c, px + 4, py - 8, 1, 12, '#c8cdd4');
        this.px(c, px + 3, py - 9, 3, 2, '#e6e9ee');
        this.px(c, px - 4, py, 2, 4, '#d8c08a');
        break;
      case UnitKind.Ship:
        this.px(c, px - 5, py, 11, 3, '#6b4728');
        this.px(c, px - 4, py + 3, 9, 2, '#8a5f34');
        this.px(c, px - 1, py - 6, 1, 7, '#4c3b2a');
        this.px(c, px, py - 6, 4, 5, '#ece7d8');
        this.px(c, px, py - 7, 3, 1, color);
        break;
      case UnitKind.Orc:
        this.px(c, px - 3, py - 4, 7, 4, '#6da842');
        this.px(c, px - 2, py - 1, 7, 6, '#4e7a35');
        this.px(c, px - 2, py - 3, 1, 1, '#ff5c4d');
        this.px(c, px + 2, py - 3, 1, 1, '#ff5c4d');
        this.px(c, px + 4, py - 5, 1, 9, '#9b7650');
        break;
      case UnitKind.Naga:
        this.px(c, px - 3, py + 2, 5, 3, '#7c47b5');
        this.px(c, px - 1, py - 1, 5, 4, '#9a5ed4');
        this.px(c, px, py - 5, 4, 4, '#b57bf5');
        this.px(c, px + 2, py - 4, 1, 1, '#ffe66e');
        break;
    }
    if (u.hp < u.maxHp) {
      const w = 8;
      this.px(c, px - 4, py - 11, w, 2, '#2a1e1e');
      this.px(c, px - 4, py - 11, Math.max(1, Math.round(w * u.hp / u.maxHp)), 2, u.hp / u.maxHp > 0.4 ? '#7ce07c' : '#ff6b6b');
    }
  }

  // ------------------------------------------------------------- main render
  render(tool: Tool): void {
    if (this.sim.world.dirty) this.rebuildTerrain();
    const ctx = this.ctx;
    const z = this.camera.zoom;
    const shakeX = (Math.random() - 0.5) * this.sim.shake;
    const shakeY = (Math.random() - 0.5) * this.sim.shake;

    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.fillStyle = '#102a3c';
    ctx.fillRect(0, 0, this.width, this.height);
    ctx.save();
    ctx.translate(-this.camera.x * z + shakeX, -this.camera.y * z + shakeY);
    ctx.scale(z, z);

    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(this.cache, 0, 0);

    const x0 = Math.max(0, Math.floor(this.camera.x / TILE) - 1);
    const y0 = Math.max(0, Math.floor(this.camera.y / TILE) - 1);
    const x1 = Math.min(MAP_W - 1, Math.ceil((this.camera.x + this.width / z) / TILE) + 1);
    const y1 = Math.min(MAP_H - 1, Math.ceil((this.camera.y + this.height / z) / TILE) + 1);

    // Territory overlay with distinct translucent borders
    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const i = this.sim.world.index(x, y);
        const t = this.sim.world.tiles[i];
        if (t.owner < 0) continue;
        const color = this.sim.colorOf(t.owner);
        ctx.globalAlpha = 0.17;
        ctx.fillStyle = color;
        ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        ctx.globalAlpha = 0.5;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1;
        ctx.beginPath();
        const left = x === 0 ? -1 : this.sim.world.tiles[i - 1].owner;
        const right = x === MAP_W - 1 ? -1 : this.sim.world.tiles[i + 1].owner;
        const up = y === 0 ? -1 : this.sim.world.tiles[i - MAP_W].owner;
        const down = y === MAP_H - 1 ? -1 : this.sim.world.tiles[i + MAP_W].owner;
        if (left !== t.owner) { ctx.moveTo(x * TILE + 0.5, y * TILE); ctx.lineTo(x * TILE + 0.5, y * TILE + TILE); }
        if (right !== t.owner) { ctx.moveTo(x * TILE + TILE - 0.5, y * TILE); ctx.lineTo(x * TILE + TILE - 0.5, y * TILE + TILE); }
        if (up !== t.owner) { ctx.moveTo(x * TILE, y * TILE + 0.5); ctx.lineTo(x * TILE + TILE, y * TILE + 0.5); }
        if (down !== t.owner) { ctx.moveTo(x * TILE, y * TILE + TILE - 0.5); ctx.lineTo(x * TILE + TILE, y * TILE + TILE - 0.5); }
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;

    for (let y = y0; y <= y1; y++) {
      for (let x = x0; x <= x1; x++) {
        const t = this.sim.world.tiles[this.sim.world.index(x, y)];
        if (t.building !== Building.None) this.building(ctx, t, x, y);
      }
    }

    // War banners over capitals of kingdoms that are fighting.
    for (const k of this.sim.kingdoms) {
      if (!k.alive || !k.wars.size) continue;
      const capital = this.sim.cities.get(k.capital);
      if (!capital) continue;
      const px = (capital.x + 0.5) * TILE;
      const py = capital.y * TILE - 15;
      const pulse = 0.55 + Math.sin(performance.now() / 240) * 0.35;
      ctx.globalAlpha = pulse;
      ctx.strokeStyle = '#ff5a5a';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(px - 4, py + 6);
      ctx.lineTo(px + 4, py - 4);
      ctx.moveTo(px + 4, py + 6);
      ctx.lineTo(px - 4, py - 4);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    for (const u of this.sim.units) {
      if (u.x * TILE < this.camera.x - TILE || u.y * TILE < this.camera.y - TILE) continue;
      if (u.x * TILE > this.camera.x + this.width / z + TILE) continue;
      if (u.y * TILE > this.camera.y + this.height / z + TILE) continue;
      this.unit(ctx, u);
    }

    for (const r of this.sim.rings) {
      ctx.globalAlpha = Math.max(0, r.life / r.maxLife) * 0.8;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc((r.x + 0.5) * TILE, (r.y + 0.5) * TILE, Math.max(0.5, r.r * TILE), 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    for (const p of this.sim.particles) {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.fillRect(p.x * TILE, p.y * TILE, p.size, p.size);
    }
    ctx.globalAlpha = 1;

    if (this.cursor && this.sim.world.inBounds(this.cursor.x, this.cursor.y)) this.cursorMark(ctx, tool);
    ctx.restore();
  }

  private cursorMark(ctx: CanvasRenderingContext2D, tool: Tool): void {
    const { x, y } = this.cursor!;
    if (tool.kind === 'pan') return;
    let color = '#57d6a5';
    let r = 0;
    if (tool.kind === 'paint') { color = '#ffd76e'; r = tool.size - 1; }
    if (tool.kind === 'spawn') color = '#7ce07c';
    if (tool.kind === 'god' && tool.power !== null) {
      color = tool.power === GodPower.Orc || tool.power === GodPower.Naga ? '#a8ff77' : '#ff7654';
      r = tool.power === GodPower.Earthquake ? 5 : tool.power === GodPower.Meteor ? 3 : tool.power === GodPower.Lightning ? 1 : 0;
    }
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5 / this.camera.zoom;
    ctx.globalAlpha = 0.9;
    if (r > 0) {
      ctx.beginPath();
      ctx.arc((x + 0.5) * TILE, (y + 0.5) * TILE, (r + 0.5) * TILE, 0, Math.PI * 2);
      ctx.stroke();
    } else {
      ctx.strokeRect(x * TILE + 0.5, y * TILE + 0.5, TILE - 1, TILE - 1);
    }
    ctx.beginPath();
    ctx.moveTo((x + 0.5) * TILE - 5, (y + 0.5) * TILE);
    ctx.lineTo((x + 0.5) * TILE + 5, (y + 0.5) * TILE);
    ctx.moveTo((x + 0.5) * TILE, (y + 0.5) * TILE - 5);
    ctx.lineTo((x + 0.5) * TILE, (y + 0.5) * TILE + 5);
    ctx.stroke();
    ctx.globalAlpha = 1;
  }
}
