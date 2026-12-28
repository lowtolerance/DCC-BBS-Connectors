export type Destination = '/dcc/ratings' | '/dcc/spectate' | `/dcc/spectate/${number}`;
export interface Display {
  encoding: 'cp437' | 'utf8';
  color: 16 | 256 | 'truecolor';
  maxFPS: number;
  reducedMotion?: true;
}
export interface Options {
  root: string;
  userId: number;
  timeRemaining: number;
  alias?: string;
  columns?: number;
  rows?: number;
  display?: Display;
  mouse?: boolean;
  destination?: Destination;
  signal?: AbortSignal;
}
export interface Capabilities {
  readonly version: 1;
  readonly cols: readonly [number,number];
  readonly rows: readonly [number,number];
  readonly display: boolean;
  readonly mouse: boolean;
  readonly linking: boolean;
  readonly destination: Destination | null;
}
export interface Frame {
  revision: number;
  pointerRevision?: number;
  cols: number;
  rows: number;
  cursor: {x: number, y: number, visible: boolean};
  ch: string[];
  fg: Int32Array;
  bg: Int32Array;
  at: Uint8Array;
}
export type Key = {name: 'char', ch: string} |
  {name: 'up' | 'down' | 'left' | 'right' | 'home' | 'end' | 'enter' | 'escape' | 'backspace' |
    'tab' | 'pageup' | 'pagedown' | 'delete' | 'insert' | `f${1|2|3|4|5|6|7|8|9|10}`};
export type Pointer = {
  kind: 'pointer';
  revision: number;
  col: number;
  row: number;
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
} & ({action: 'press' | 'release', button: 0, deltaRows: 0} |
     {action: 'wheel', button: null, deltaRows: -1 | 1});
interface Events {
  capabilities: (caps: Capabilities) => void;
  frame: (image: Frame, full: boolean) => void;
}
export interface Session {
  readonly capabilities: Capabilities | undefined;
  readonly done: Promise<void>;
  on<K extends keyof Events>(type: K, listener: Events[K]): this;
  off<K extends keyof Events>(type: K, listener: Events[K]): this;
  input(event: Key | Pointer): boolean;
  resize(columns: number, rows: number): boolean;
  close(): void;
  linkStart(): Promise<{code: string, expiresIn: number}>;
  linkAccept(code: string): Promise<{linked: true, reconnect: true}>;
  unlink(): Promise<{removed: number}>;
}
export function connect(options: Options): Session;

export type ReportKind = 'bulletin' | 'scores' | 'local' | 'news' | 'online' | 'season' | 'deaths' | 'ticker' | 'boards';
export interface PlayerRow {
  board: string;
  player: string;
  floor: number;
  level: number;
  kills: number;
  alive: boolean;
}
export interface BoardRow {
  board: string;
  floor: number;
  players: number;
  alive: number;
  kills: number;
}
export interface Totals {
  season: number;
  alive: number;
  playing: number;
  boards: number;
}
export interface Daily {
  day: number;
  deaths: number;
  betrayals: number;
  bosses: number;
  descents: number;
}
export type Report<K extends ReportKind> = Totals & (K extends 'bulletin' ? {daily?:Daily} : unknown) & (
  K extends 'season' ? unknown :
  K extends 'boards' ? {standings: BoardRow[]} :
  K extends 'news' | 'bulletin' | 'ticker' ? {leaders: PlayerRow[], fallen: PlayerRow[], standings: BoardRow[]} :
  {players: PlayerRow[]}
);
export interface ReportEvent<K extends ReportKind> {
  kind: K;
  event: 'initial' | 'season' | 'activity';
  data: Report<K> | null;
}
export type Format = 'ascii' | 'ansi' | 'utf8' | 'cp437' | 'json' | 'html';
export function getReport<K extends ReportKind>(root: string, kind: K): Promise<Report<K> | null>;
export function renderReport<K extends ReportKind, F extends Format = 'ascii'>(
  kind: K, data: Report<K> | null, format?: F
): F extends 'cp437' ? Uint8Array : string;
export function subscribe<K extends ReportKind = 'news'>(
  root: string, kind?: K, options?: {signal?: AbortSignal, interval?: number}
): AsyncGenerator<ReportEvent<K>,void,unknown>;
