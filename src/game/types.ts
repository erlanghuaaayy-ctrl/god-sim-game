export const MAP_W = 100;
export const MAP_H = 68;
export const TILE = 16;

export enum Terrain {
  Water = 0,
  Sand = 1,
  Grass = 2,
  Forest = 3,
  Mountain = 4,
  Gold = 5,
}

export enum Building {
  None = 0,
  House = 1,
  City = 2,
  Port = 3,
  Farm = 4,
  Ruin = 5,
}

export enum UnitKind {
  Citizen = 0,
  Soldier = 1,
  Ship = 2,
  Orc = 3,
  Naga = 4,
}

export enum Task {
  Idle = 0,
  MoveToWork = 1,
  Work = 2,
  Return = 3,
  Sail = 4,
  FoundColony = 5,
  Attack = 6,
  Hunt = 7,
}

export enum WorkType {
  Wood = 0,
  Stone = 1,
  Gold = 2,
  Food = 3,
  House = 4,
  Port = 5,
  Soldier = 6,
}

export enum GodPower {
  Orc = 0,
  Naga = 1,
  Meteor = 2,
  Lightning = 3,
  Earthquake = 4,
}

export interface Tile {
  terrain: Terrain;
  amount: number;
  owner: number;
  building: Building;
  hp: number;
  variant: number;
}

export interface Unit {
  id: number;
  kind: UnitKind;
  owner: number;
  x: number;
  y: number;
  hp: number;
  maxHp: number;
  task: Task;
  work: WorkType;
  targetX: number;
  targetY: number;
  path: number[];
  pathIndex: number;
  timer: number;
  carry: number;
  homeCity: number;
  enemyCity: number;
  enemyUnit: number;
  life: number;
  flash: number;
  repath: number;
}

export interface City {
  id: number;
  owner: number;
  x: number;
  y: number;
  pop: number;
  houses: number;
  hp: number;
  port: boolean;
  cooldown: number;
  soldierTimer: number;
  shipTimer: number;
  name: string;
}

export interface Kingdom {
  id: number;
  name: string;
  color: string;
  dark: string;
  tiles: Set<number>;
  cities: Set<number>;
  wood: number;
  stone: number;
  gold: number;
  food: number;
  wars: Set<number>;
  alive: boolean;
  capital: number;
  expandTimer: number;
}

export interface LogEntry {
  time: number;
  text: string;
  tone: 'info' | 'good' | 'warn' | 'god';
}

export interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  color: string;
  size: number;
  gravity: number;
}

export interface Ring {
  x: number;
  y: number;
  r: number;
  maxR: number;
  life: number;
  maxLife: number;
  color: string;
}

export interface Tool {
  kind: 'pan' | 'paint' | 'spawn' | 'god';
  terrain: Terrain;
  size: number;
  /**null = tidak ada kekuatan dewa yang dipilih.*/
  power: GodPower | null;
}

export const TERRAIN_NAMES = ['Laut', 'Pasir', 'Rumput', 'Hutan', 'Gunung', 'Emas'];
export const KINGDOM_NAMES = [
  'Kerajaan Merah', 'Kerajaan Biru', 'Kerajaan Hijau', 'Kerajaan Kuning',
  'Kerajaan Ungu', 'Kerajaan Oranye', 'Kerajaan Sian', 'Kerajaan Putih',
];
export const KINGDOM_COLORS = [
  '#ef5350', '#4d9bff', '#54d67a', '#ffd54f',
  '#b57bf5', '#ff9e4d', '#3fd8d0', '#e8e8f0',
];
export const KINGDOM_DARKS = [
  '#8f2a2a', '#285a9c', '#247a44', '#9a7a1e',
  '#6a3f9c', '#9a5620', '#187a78', '#7a7a88',
];
