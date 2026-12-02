import './style.css';
import { Sim } from './game/sim';
import { Renderer } from './game/renderer';
import { Input } from './game/input';
import { AppState, UI } from './game/ui';
import { GodPower, Terrain, Tool } from './game/types';

const canvas = document.getElementById('game') as HTMLCanvasElement;
const sim = new Sim();
const renderer = new Renderer(canvas, sim);

const state: AppState = {
  tool: { kind: 'pan', terrain: Terrain.Grass, size: 1, power: GodPower.Meteor } as Tool,
  speed: 1,
  paused: false,
};

const ui = new UI(state, sim, renderer);
new Input(canvas, renderer, sim, () => state.tool);

sim.onChange = () => ui.refresh();

/**
 * Chrome Android reports a layout viewport that can be taller than the visible
 * area while the address bar is showing. visualViewport gives the real visible
 * size, so the app + canvas always fit without being clipped.
 */
function syncViewport(): void {
  const vv = window.visualViewport;
  const h = Math.max(1, Math.round(vv ? vv.height : window.innerHeight));
  const w = Math.max(1, Math.round(vv ? vv.width : window.innerWidth));
  const root = document.documentElement;
  root.style.setProperty('--app-h', `${h}px`);
  root.style.setProperty('--app-w', `${w}px`);
  renderer.resize();
  renderer.clampCamera();
}

let resizeFrame = 0;
function scheduleViewportSync(): void {
  if (resizeFrame) cancelAnimationFrame(resizeFrame);
  resizeFrame = requestAnimationFrame(() => {
    resizeFrame = 0;
    syncViewport();
  });
}

window.addEventListener('resize', scheduleViewportSync);
window.addEventListener('orientationchange', () => setTimeout(syncViewport, 160));
window.visualViewport?.addEventListener('resize', scheduleViewportSync);
window.visualViewport?.addEventListener('scroll', scheduleViewportSync);
document.addEventListener('fullscreenchange', () => setTimeout(syncViewport, 120));
document.addEventListener('webkitfullscreenchange', () => setTimeout(syncViewport, 120));
syncViewport();

const TICK_MS = 100;
let accumulator = 0;
let lastTime = performance.now();
let uiTimer = 0;

function frame(now: number): void {
  const dt = Math.min(now - lastTime, 250);
  lastTime = now;
  // gameOver is latched by the sim when a sole kingdom remains; never keep
  // advancing the world behind the victory popup.
  if (!state.paused && !sim.gameOver) {
    accumulator += dt * state.speed;
    let steps = 0;
    while (accumulator >= TICK_MS && steps < 10 && !sim.gameOver) {
      sim.update();
      accumulator -= TICK_MS;
      steps++;
    }
    if (steps >= 10) accumulator = 0;
  } else {
    accumulator = 0;
  }
  renderer.render(state.tool);
  uiTimer += dt;
  if (uiTimer > 400) {
    uiTimer = 0;
    ui.refresh();
  }
  requestAnimationFrame(frame);
}

requestAnimationFrame(frame);
