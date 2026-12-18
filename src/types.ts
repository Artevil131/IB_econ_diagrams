export type Pt = { x: number; y: number };
export type Dash = 'solid' | 'dashed' | 'dotted' | 'dashdot';
export type FontKey = 'inter' | 'sans' | 'serif' | 'georgia' | 'rounded' | 'mono' | 'hand';

interface Base {
  id: string;
  stroke: string;
  width: number;
  dash: Dash;
  fontSize: number;
  bold?: boolean;
  italic?: boolean;
  /** user-dragged offsets for labels, keyed by label name */
  off?: Record<string, Pt>;
  /** shapes that share a group id are selected and moved as one */
  group?: string;
}
/** (x, y) is the origin (bottom-left corner); the axes extend right by w and up by h. */
export interface AxesShape extends Base {
  type: 'axes'; x: number; y: number; w: number; h: number;
  xLabel: string; yLabel: string; origin: string; xTick: string; yTick: string;
  /** numbered scale: the axis is marked every `step` up to `max` (both must be set) */
  xMax?: number; xStep?: number; yMax?: number; yStep?: number;
  /** axis titles sit at the ends of the axes (default) or run along them, as in data graphs */
  titles?: 'ends' | 'along';
  /** what is drawn on the axes normally moves, stretches and rescales with them; `loose` axes change alone */
  loose?: boolean;
}
export interface LineShape extends Base {
  type: 'line'; x1: number; y1: number; x2: number; y2: number;
  label: string; labelAt: 'start' | 'end'; arrowStart: boolean; arrowEnd: boolean;
}
export interface CurveShape extends Base {
  type: 'curve'; pts: Pt[];
  label: string; labelAt: 'start' | 'end'; arrowStart: boolean; arrowEnd: boolean;
}
export interface PointShape extends Base {
  type: 'point'; x: number; y: number; r: number; label: string;
  dropX: boolean; dropY: boolean; xLabel: string; yLabel: string;
}
export interface TextShape extends Base { type: 'text'; x: number; y: number; text: string }
/** `label` is text written in the middle of the figure; `square` keeps its width and height equal. */
export interface RectShape extends Base { type: 'rect'; x: number; y: number; w: number; h: number; fill: string; fillOpacity: number; label?: string; square?: boolean }
export interface EllipseShape extends Base { type: 'ellipse'; x: number; y: number; w: number; h: number; fill: string; fillOpacity: number; label?: string; square?: boolean }
export type Pattern = 'solid' | 'lines' | 'cross';
export interface AreaShape extends Base { type: 'area'; pts: Pt[]; fill: string; fillOpacity: number; label: string; pattern: Pattern; auto?: boolean;
  /** where the label goes: on the area, beside it with a pointer line, or in a colour key below the axes */
  labelMode?: 'inside' | 'pointer' | 'legend' }
export interface PenShape extends Base { type: 'pen'; pts: Pt[] }

export type Shape = AxesShape | LineShape | CurveShape | PointShape | TextShape | RectShape | EllipseShape | AreaShape | PenShape;

export interface Doc {
  name: string;
  shapes: Shape[];
  grid: boolean;
  gridSize: number;
  /** master switch for all snapping */
  magnet: boolean;
  snapGrid: boolean;
  snapObjects: boolean;
  font: FontKey;
}
