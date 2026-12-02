import { Renderer } from './renderer';
import { Sim } from './sim';
import { GOD_INFO, TERRAIN_ICONS, TERRAIN_LIST } from './input';
import { GodPower, TERRAIN_NAMES, Tool, WorkType } from './types';

export interface AppState {
  tool: Tool;
  speed: number;
  paused: boolean;
}

/** DOM overlay UI: large touch targets, compact landscape layout. */
export class UI {
  private terrainBtns: HTMLButtonElement[] = [];
  private brushBtns: HTMLButtonElement[] = [];
  private godBtns: HTMLButtonElement[] = [];
  private spawnBtn!: HTMLButtonElement;
  private godSpawnBtn!: HTMLButtonElement;
  private panBtn!: HTMLButtonElement;
  private leftPanel = document.getElementById('leftPanel') as HTMLElement;
  private rightPanel = document.getElementById('rightPanel') as HTMLElement;
  private logBox = document.getElementById('eventLog') as HTMLElement;
  private logLines = document.getElementById('logLines') as HTMLElement;
  private stats = document.getElementById('stats') as HTMLElement;
  private hintTextEl = document.getElementById('hintText') as HTMLElement;
  private hintCancelBtn = document.getElementById('btnCancelTool') as HTMLButtonElement;
  private kingdomList = document.getElementById('kingdomList') as HTMLElement;
  private kingdomCount = document.getElementById('kingdomCount') as HTMLElement;
  private victoryOverlay = document.getElementById('victoryOverlay') as HTMLElement;
  private victoryWinner = document.getElementById('victoryWinner') as HTMLElement;
  private victoryStats = document.getElementById('victoryStats') as HTMLElement;
  private lastLogKey = '';
  private victoryShown = false;

  constructor(private state: AppState, private sim: Sim, private renderer: Renderer) {
    this.buildTerrain();
    this.buildBrushes();
    this.buildGods();
    this.bind();
    if (window.innerWidth < 760) {
      this.leftPanel.classList.add('closed');
      this.rightPanel.classList.add('closed');
      this.logBox.classList.add('indent');
    }
    this.refresh();
  }

  private el<T extends HTMLElement>(id: string): T {
    return document.getElementById(id) as T;
  }

  private buildTerrain(): void {
    const host = this.el('terrainBtns');
    TERRAIN_LIST.forEach((terrain, i) => {
      const b = document.createElement('button');
      b.className = 'toolbtn';
      b.innerHTML = `<span class="ico">${TERRAIN_ICONS[i]}</span><span>${TERRAIN_NAMES[i]}</span>`;
      b.addEventListener('click', () => {
        this.state.tool.kind = 'paint';
        this.state.tool.terrain = terrain;
        this.refresh();
      });
      host.appendChild(b);
      this.terrainBtns.push(b);
    });
  }

  private buildBrushes(): void {
    const host = this.el('brushBtns');
    const labels = ['Kecil', 'Sedang', 'Besar'];
    [1, 2, 3].forEach((size, i) => {
      const b = document.createElement('button');
      b.className = 'action';
      b.textContent = labels[i];
      b.addEventListener('click', () => {
        this.state.tool.size = size;
        this.state.tool.kind = 'paint';
        this.refresh();
      });
      host.appendChild(b);
      this.brushBtns.push(b);
    });
  }

  private buildGods(): void {
    const host = this.el('godBtns');
    for (const info of GOD_INFO) {
      const b = document.createElement('button');
      b.className = 'toolbtn god';
      b.innerHTML = `<span class="ico">${info.icon}</span><span>${info.name}</span>`;
      b.addEventListener('click', () => {
        const samePower = this.state.tool.kind === 'god' && this.state.tool.power === info.power;
        if (samePower) {
          // Tapping the active power again clears the selection.
          this.state.tool.kind = 'pan';
          this.state.tool.power = null;
        } else {
          this.state.tool.kind = 'god';
          this.state.tool.power = info.power;
        }
        this.refresh();
      });
      host.appendChild(b);
      this.godBtns.push(b);
    }
  }

  private bind(): void {
    this.spawnBtn = this.el('btnSpawn');
    this.godSpawnBtn = this.el('btnGodSpawn');
    this.panBtn = this.el('btnPan');
    const selectSpawn = () => {
      this.state.tool.kind = 'spawn';
      this.state.tool.power = null;
      this.refresh();
    };
    this.spawnBtn.addEventListener('click', selectSpawn);
    this.godSpawnBtn.addEventListener('click', selectSpawn);
    this.panBtn.addEventListener('click', () => {
      this.state.tool.kind = 'pan';
      this.state.tool.power = null;
      this.refresh();
    });
    this.hintCancelBtn.addEventListener('click', () => {
      this.state.tool.kind = 'pan';
      this.state.tool.power = null;
      this.refresh();
    });
    this.el('btnRandom').addEventListener('click', () => {
      this.hideVictory();
      this.state.paused = false;
      this.sim.resetWithIsland();
      this.renderer.center();
      this.sim.log('Pulau acak baru terbentuk.', 'god');
      this.refresh();
    });
    this.el('btnClear').addEventListener('click', () => {
      this.hideVictory();
      this.state.paused = false;
      this.sim.clearMap();
      this.refresh();
    });
    this.el('btnZoomIn').addEventListener('click', () => this.renderer.zoomBy(1.25));
    this.el('btnZoomOut').addEventListener('click', () => this.renderer.zoomBy(1 / 1.25));
    this.el('btnCenter').addEventListener('click', () => this.renderer.center());

    this.el('btnFullscreen').addEventListener('click', () => void this.toggleFullscreen());
    const fullscreenBtn = this.el('btnFullscreen');
    const syncFullscreenBtn = () => fullscreenBtn.classList.toggle('active', !!document.fullscreenElement);
    document.addEventListener('fullscreenchange', syncFullscreenBtn);
    document.addEventListener('webkitfullscreenchange', syncFullscreenBtn);

    this.el('btnPlayAgain').addEventListener('click', () => {
      this.hideVictory();
      this.state.paused = false;
      this.state.speed = 1;
      this.sim.resetWithIsland();
      this.renderer.center();
      this.sim.log('Dunia baru dimulai. Semoga perang berikutnya berbeda.', 'good');
      this.refresh();
    });

    this.el('btnPause').addEventListener('click', () => {
      this.state.paused = !this.state.paused;
      this.refresh();
    });
    document.querySelectorAll<HTMLButtonElement>('.tbtn.speed').forEach(b => {
      b.addEventListener('click', () => {
        this.state.speed = Number(b.dataset.speed || 1);
        this.state.paused = false;
        this.refresh();
      });
    });

    const togglePanel = (panel: HTMLElement, other: HTMLElement, btn?: HTMLElement) => {
      panel.classList.toggle('closed');
      if (btn) btn.classList.toggle('active', !panel.classList.contains('closed'));
      if (this.leftPanel.classList.contains('closed')) this.logBox.classList.add('indent');
      else this.logBox.classList.remove('indent');
      if (!panel.classList.contains('closed')) other.classList.add('closed');
      // Closing the god panel always drops the selected power back to pan mode.
      if (this.rightPanel.classList.contains('closed') && this.state.tool.kind === 'god') {
        this.state.tool.kind = 'pan';
        this.state.tool.power = null;
      }
      this.refresh();
    };
    this.el('btnToggleLeft').addEventListener('click', () => togglePanel(this.leftPanel, this.rightPanel));
    this.el('btnToggleRight').addEventListener('click', () => togglePanel(this.rightPanel, this.leftPanel));
    this.el('btnCloseLeft').addEventListener('click', () => togglePanel(this.leftPanel, this.rightPanel));
    this.el('btnCloseRight').addEventListener('click', () => togglePanel(this.rightPanel, this.leftPanel));
  }

  refresh(): void {
    const t = this.state.tool;
    this.terrainBtns.forEach((b, i) => b.classList.toggle('active', t.kind === 'paint' && TERRAIN_LIST[i] === t.terrain));
    this.brushBtns.forEach((b, i) => b.classList.toggle('active', t.kind === 'paint' && t.size === i + 1));
    this.godBtns.forEach((b, i) => b.classList.toggle('active', t.kind === 'god' && GOD_INFO[i].power === t.power));
    this.spawnBtn.classList.toggle('active', t.kind === 'spawn');
    this.godSpawnBtn.classList.toggle('active', t.kind === 'spawn');
    this.panBtn.classList.toggle('active', t.kind === 'pan');
    this.hintCancelBtn.classList.toggle('show', t.kind === 'god' && t.power !== null);
    this.el('btnPause').classList.toggle('active', this.state.paused);
    document.querySelectorAll<HTMLButtonElement>('.tbtn.speed').forEach(b => {
      b.classList.toggle('active', !this.state.paused && Number(b.dataset.speed) === this.state.speed);
    });

    this.stats.textContent = this.sim.stats();
    this.hintTextEl.innerHTML = this.hintText();
    this.renderKingdoms();
    this.renderLog();
    this.syncVictory();
  }

  private renderKingdoms(): void {
    const rows = this.sim.kingdomRows();
    const scrollTop = this.kingdomList.scrollTop;
    this.kingdomCount.textContent = rows.length ? `${rows.length}` : '';
    this.kingdomList.innerHTML = '';

    if (!rows.length) {
      const empty = document.createElement('div');
      empty.className = 'kingdom-empty';
      empty.textContent = 'Belum ada kerajaan. Pilih tombol Manusia di panel DEWA, lalu ketuk rumput atau pasir kosong.';
      this.kingdomList.appendChild(empty);
      return;
    }

    for (const row of rows) {
      const el = document.createElement('div');
      el.className = 'kingdom-row';

      const dot = document.createElement('span');
      dot.className = 'dot';
      dot.style.background = row.color;

      const meta = document.createElement('div');
      meta.className = 'kingdom-meta';

      const name = document.createElement('div');
      name.className = 'kingdom-name';
      name.textContent = row.name;
      name.title = row.name;

      const sub = document.createElement('div');
      sub.className = 'kingdom-sub';
      const pop = document.createElement('span');
      pop.textContent = `${row.population} warga`;
      const pct = document.createElement('span');
      pct.className = 'kingdom-pct';
      pct.textContent = `${row.percent.toFixed(1)}%`;
      sub.append(pop, pct);

      const bar = document.createElement('div');
      bar.className = 'kingdom-bar';
      const fill = document.createElement('i');
      fill.style.width = `${Math.max(2, row.percent).toFixed(1)}%`;
      fill.style.background = row.color;
      bar.appendChild(fill);

      meta.append(name, sub, bar);
      el.append(dot, meta);
      this.kingdomList.appendChild(el);
    }
    this.kingdomList.scrollTop = scrollTop;
  }

  private syncVictory(): void {
    if (this.sim.gameOver && this.sim.winnerId >= 0) {
      if (!this.victoryShown) {
        this.victoryShown = true;
        this.state.paused = true;
        const winner = this.sim.kingdomOf(this.sim.winnerId);
        const row = this.sim.kingdomRows().find(r => r.id === this.sim.winnerId);
        this.victoryWinner.textContent = winner ? winner.name : 'Kerajaan Tak Dikenal';
        this.victoryStats.textContent = row
          ? `Menguasai ${row.percent.toFixed(1)}% wilayah yang dihuni · ${row.population} warga · ${row.cities} kota`
          : 'Tidak ada kerajaan lain yang tersisa.';
        this.victoryOverlay.classList.add('show');
        this.refreshTopButtons();
      }
    } else if (this.victoryShown) {
      this.hideVictory();
    }
  }

  private hideVictory(): void {
    this.victoryShown = false;
    this.victoryOverlay.classList.remove('show');
  }

  private refreshTopButtons(): void {
    this.el('btnPause').classList.toggle('active', this.state.paused);
    document.querySelectorAll<HTMLButtonElement>('.tbtn.speed').forEach(b => {
      b.classList.toggle('active', !this.state.paused && Number(b.dataset.speed) === this.state.speed);
    });
  }

  private async toggleFullscreen(): Promise<void> {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
        try {
          const orientation = screen.orientation as unknown as {
            lock?: (orientation: string) => Promise<void>;
          };
          await orientation.lock?.('landscape');
        } catch { /* orientation lock is optional */ }
      } else {
        await document.exitFullscreen();
      }
    } catch {
      this.sim.log('Mode layar penuh tidak didukung browser ini.', 'warn');
      this.refresh();
    }
  }

  private hintText(): string {
    const t = this.state.tool;
    if (t.kind === 'pan') return '✋ <b>Geser Peta</b>: geser 1 jari. Cubit 2 jari untuk zoom. Pilih alat lain untuk berinteraksi.';
    if (t.kind === 'paint') return `🖌 Melukis <b>${TERRAIN_NAMES[t.terrain]}</b> (kuas ${['Kecil', 'Sedang', 'Besar'][t.size - 1]}). Tarik jari untuk menggambar.`;
    if (t.kind === 'spawn') return '🧑 <b>Spawn Manusia</b>: ketuk rumput atau pasir kosong untuk mendirikan kerajaan baru.';
    if (t.power === null) return '⚡ Pilih kekuatan dewa di panel DEWA, atau pilih <b>Manusia</b> untuk spawn.';
    const names = ['Orc', 'Naga', 'Meteor', 'Petir', 'Gempa'];
    return `⚡ <b>${names[t.power]}</b>: ketuk peta untuk melepaskan kekuatan dewa. Geser 2 jari untuk zoom.`;
  }

  private renderLog(): void {
    const last = this.sim.logs[this.sim.logs.length - 1];
    const key = last ? `${last.time}:${last.text}` : '';
    if (this.lastLogKey === key) return;
    this.lastLogKey = key;
    this.logLines.innerHTML = '';
    const recent = this.sim.logs.slice(-6).reverse();
    for (const entry of recent) {
      const line = document.createElement('div');
      line.className = `log-line ${entry.tone}`;
      line.textContent = `[${entry.time}] ${entry.text}`;
      this.logLines.appendChild(line);
    }
  }
}

export function workName(w: WorkType): string {
  return ['menebang', 'menambang batu', 'menambang emas', 'bercocok tanam', 'membangun rumah', 'membangun pelabuhan', 'melatih prajurit'][w];
}

export const ALL_GOD_POWERS = [GodPower.Orc, GodPower.Naga, GodPower.Meteor, GodPower.Lightning, GodPower.Earthquake];
