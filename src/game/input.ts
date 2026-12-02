import { Renderer } from './renderer';
import { Sim } from './sim';
import { GodPower, Terrain, Tool } from './types';

interface Pointer { x: number; y: number }

/** Pointer Events based input: 1 finger pan/paint, 2 finger pinch zoom + pan. */
export class Input {
  private static readonly TAP_SLOP = 10;
  private points = new Map<number, Pointer>();
  private mode: 'none' | 'pan' | 'paint' | 'tap' | 'pinch' = 'none';
  private last: Pointer = { x: 0, y: 0 };
  private start: Pointer = { x: 0, y: 0 };
  private pinch = { dist: 0, x: 0, y: 0 };
  private lastCell = '';
  private velocity = { x: 0, y: 0 };
  private lastMoveTime = 0;
  private inertiaFrame = 0;
  private tapSuppressed = false;

  constructor(
    private canvas: HTMLCanvasElement,
    private renderer: Renderer,
    private sim: Sim,
    private getTool: () => Tool,
  ) {
    canvas.addEventListener('pointerdown', this.down, { passive: false });
    canvas.addEventListener('pointermove', this.move, { passive: false });
    canvas.addEventListener('pointerup', this.up, { passive: false });
    canvas.addEventListener('pointercancel', this.cancel, { passive: false });
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      const rect = canvas.getBoundingClientRect();
      this.renderer.zoomBy(e.deltaY < 0 ? 1.12 : 1 / 1.12, e.clientX - rect.left, e.clientY - rect.top);
    }, { passive: false });
  }

  private local(e: PointerEvent): Pointer {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private down = (e: PointerEvent): void => {
    e.preventDefault();
    this.cancelInertia();
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* pointer already gone */ }
    const p = this.local(e);
    this.points.set(e.pointerId, p);
    this.lastMoveTime = performance.now();

    if (this.points.size === 1) {
      this.last = p;
      this.start = p;
      this.tapSuppressed = false;
      const tool = this.getTool();
      if (tool.kind === 'pan') {
        this.mode = 'pan';
      } else if (tool.kind === 'paint') {
        this.mode = 'paint';
        this.lastCell = '';
        this.apply(e);
      } else {
        // God power / human deploy only fire on a clean tap (pointerup).
        this.mode = 'tap';
        this.lastCell = '';
      }
    } else if (this.points.size === 2) {
      // A second finger always cancels the pending tap and starts pinch zoom.
      this.tapSuppressed = true;
      this.mode = 'pinch';
      this.initPinch();
    } else {
      this.tapSuppressed = true;
    }
  };

  private move = (e: PointerEvent): void => {
    e.preventDefault();
    const p = this.local(e);
    if (this.points.has(e.pointerId)) this.points.set(e.pointerId, p);
    const tool = this.getTool();
    const [tx, ty] = this.renderer.screenToTile(e.clientX, e.clientY);
    this.renderer.cursor = { x: tx, y: ty };

    if (this.mode === 'pinch' && this.points.size >= 2) {
      const [a, b] = [...this.points.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const cx = (a.x + b.x) / 2;
      const cy = (a.y + b.y) / 2;
      if (this.pinch.dist > 0) {
        this.renderer.zoomBy(Math.max(0.7, Math.min(1.4, dist / this.pinch.dist)), cx, cy);
        this.renderer.pan(cx - this.pinch.x, cy - this.pinch.y);
      }
      this.pinch = { dist, x: cx, y: cy };
      this.last = p;
      return;
    }
    if (this.mode === 'pan') {
      const now = performance.now();
      const dt = Math.max(8, now - this.lastMoveTime);
      const dx = p.x - this.last.x;
      const dy = p.y - this.last.y;
      this.panBy(dx, dy, dt);
      this.last = p;
      this.lastMoveTime = now;
    } else if (this.mode === 'paint') {
      this.apply(e);
    } else if (this.mode === 'tap') {
      const now = performance.now();
      const dt = Math.max(8, now - this.lastMoveTime);
      const dx = p.x - this.last.x;
      const dy = p.y - this.last.y;
      this.last = p;
      this.lastMoveTime = now;
      if (Math.hypot(p.x - this.start.x, p.y - this.start.y) > Input.TAP_SLOP) {
        // The finger has travelled too far: this is a camera pan, not a tap.
        this.mode = 'pan';
        this.panBy(dx, dy, dt);
      }
    }
  };

  private cancel = (e: PointerEvent): void => {
    this.tapSuppressed = true;
    this.up(e);
  };

  private up = (e: PointerEvent): void => {
    const p = this.local(e);
    const isTap = this.mode === 'tap'
      && !this.tapSuppressed
      && this.points.size === 1
      && Math.hypot(p.x - this.start.x, p.y - this.start.y) <= Input.TAP_SLOP;
    if (isTap) this.apply(e);

    const wasPan = this.mode === 'pan';
    this.points.delete(e.pointerId);
    if (this.canvas.hasPointerCapture(e.pointerId)) this.canvas.releasePointerCapture(e.pointerId);

    if (this.points.size >= 2) {
      this.tapSuppressed = true;
      this.mode = 'pinch';
      this.initPinch();
    } else if (this.points.size === 1) {
      const remaining = [...this.points.values()][0];
      this.last = remaining;
      this.start = remaining;
      this.lastMoveTime = performance.now();
      this.pinch.dist = 0;
      this.velocity.x = 0;
      this.velocity.y = 0;
      // After a pinch, the leftover finger may pan but must never fire a tap.
      this.tapSuppressed = true;
      const kind = this.getTool().kind;
      this.mode = kind === 'pan' ? 'pan' : kind === 'paint' ? 'paint' : 'tap';
    } else {
      this.mode = 'none';
      this.pinch.dist = 0;
      this.tapSuppressed = false;
      if (wasPan) this.startInertia();
      else {
        this.velocity.x = 0;
        this.velocity.y = 0;
      }
    }
  };

  private panBy(dx: number, dy: number, dt: number): void {
    this.renderer.pan(dx, dy);
    // Smooth velocity estimate (screen px per ms) powers release inertia.
    this.velocity.x = this.velocity.x * 0.55 + (dx / dt) * 0.45;
    this.velocity.y = this.velocity.y * 0.55 + (dy / dt) * 0.45;
  }

  /** Let the map glide briefly after a flick, then settle. */
  private startInertia(): void {
    if (this.inertiaFrame) {
      cancelAnimationFrame(this.inertiaFrame);
      this.inertiaFrame = 0;
    }
    let vx = this.velocity.x;
    let vy = this.velocity.y;
    const mag = Math.hypot(vx, vy);
    if (mag < 0.02) return;
    const maxV = 2.2;
    if (mag > maxV) {
      vx = (vx / mag) * maxV;
      vy = (vy / mag) * maxV;
    }
    let last = performance.now();
    const step = (now: number): void => {
      const dt = Math.min(48, Math.max(1, now - last));
      last = now;
      if (this.points.size > 0 || this.mode !== 'none') {
        this.inertiaFrame = 0;
        return;
      }
      this.renderer.pan(vx * dt, vy * dt);
      const decay = Math.pow(0.92, dt / 16);
      vx *= decay;
      vy *= decay;
      if (Math.hypot(vx, vy) > 0.015) this.inertiaFrame = requestAnimationFrame(step);
      else this.inertiaFrame = 0;
    };
    this.inertiaFrame = requestAnimationFrame(step);
  }

  private cancelInertia(): void {
    if (this.inertiaFrame) {
      cancelAnimationFrame(this.inertiaFrame);
      this.inertiaFrame = 0;
    }
    this.velocity.x = 0;
    this.velocity.y = 0;
  }

  private initPinch(): void {
    const [a, b] = [...this.points.values()];
    this.pinch = {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      x: (a.x + b.x) / 2,
      y: (a.y + b.y) / 2,
    };
  }

  private apply(e: PointerEvent): void {
    const tool = this.getTool();
    const [x, y] = this.renderer.screenToTile(e.clientX, e.clientY);
    if (!this.sim.world.inBounds(x, y)) return;
    const cell = `${x},${y},${tool.kind},${tool.terrain},${tool.power},${tool.size}`;
    if (cell === this.lastCell) return;
    this.lastCell = cell;
    if (tool.kind === 'paint') {
      if (this.sim.world.paint(x, y, tool.terrain, tool.size)) {
        this.renderer.repaintTiles(x, y, tool.size);
        this.sim.sanitizeAfterPaint();
      }
    } else if (tool.kind === 'spawn') {
      if (!this.sim.spawnKingdomAt([x, y], false, true)) {
        this.sim.log('Spawn Manusia hanya bisa di petak rumput atau pasir yang kosong.', 'warn');
      }
    } else if (tool.kind === 'god' && tool.power !== null) {
      this.sim.cast(tool.power, x, y);
    }
  }
}

export const TERRAIN_ICONS = ['🌊', '🏖️', '🌱', '🌳', '⛰️', '💰'];
export const GOD_INFO: Array<{ icon: string; name: string; power: GodPower }> = [
  { icon: '🧌', name: 'Orc', power: GodPower.Orc },
  { icon: '🐍', name: 'Naga', power: GodPower.Naga },
  { icon: '☄️', name: 'Meteor', power: GodPower.Meteor },
  { icon: '⚡', name: 'Petir', power: GodPower.Lightning },
  { icon: '🌋', name: 'Gempa', power: GodPower.Earthquake },
];

export const TERRAIN_LIST = [
  Terrain.Water, Terrain.Sand, Terrain.Grass, Terrain.Forest, Terrain.Mountain, Terrain.Gold,
];
