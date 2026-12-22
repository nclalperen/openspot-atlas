import { type Band, type Category, type Venue, speedBand } from '../services/venues';
import { CATEGORY_ICONS, strokeIcon } from './icons';

/** Each pair passes 4.5:1 contrast. The numbers carry the meaning; colour only supports it. */
export const BAND_COLOURS: Record<Band, { fill: string; text: string }> = {
  fast: { fill: '#047857', text: '#ffffff' },
  good: { fill: '#0e7490', text: '#ffffff' },
  basic: { fill: '#f59e0b', text: '#0f172a' },
  slow: { fill: '#be3a2b', text: '#ffffff' },
};
const INK = '#0f172a';
const FONT = "600 12px 'Instrument Sans Variable', system-ui, sans-serif";

/**
 * Image names describe what to draw, so an image is made only when the map first needs it:
 *   pin:cafe   chosen:cafe   group:1.2k   speed:fast:42:12   speed-stale:good:30:9
 */
export function pinName(venue: Venue): string {
  if (!venue.score) return `pin:${venue.category}`;
  const { down, up, tier } = venue.score;
  return `${tier === 'stale' ? 'speed-stale' : 'speed'}:${speedBand(down, up)}:${Math.round(down)}:${Math.round(up)}`;
}

export interface PinImage {
  data: ImageData;
  pixelRatio: number;
}

type Draw = (ctx: CanvasRenderingContext2D, width: number, height: number) => void;

function paint(width: number, height: number, draw: Draw): PinImage | null {
  const pixelRatio = Math.max(2, Math.ceil(window.devicePixelRatio || 1));
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(width) * pixelRatio;
  canvas.height = Math.ceil(height) * pixelRatio;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.scale(pixelRatio, pixelRatio);
  draw(ctx, Math.ceil(width), Math.ceil(height));
  return { data: ctx.getImageData(0, 0, canvas.width, canvas.height), pixelRatio };
}

function textWidth(text: string): number {
  const ctx = document.createElement('canvas').getContext('2d');
  if (!ctx) return text.length * 7;
  ctx.font = FONT;
  return ctx.measureText(text).width;
}

function pill(ctx: CanvasRenderingContext2D, width: number, height: number, inset: number) {
  ctx.beginPath();
  ctx.roundRect(inset, inset, width - inset * 2, height - inset * 2, (height - inset * 2) / 2);
}

function label(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, colour: string) {
  ctx.font = FONT;
  ctx.fillStyle = colour;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, x, y + 0.5);
}

export function drawPin(name: string): PinImage | null {
  const [kind, ...parts] = name.split(':');
  const icon = CATEGORY_ICONS[parts[0] as Category];

  if (kind === 'pin' && icon) {
    return paint(24, 24, (ctx, w) => {
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, 10.5, 0, Math.PI * 2);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.lineWidth = 1.5;
      ctx.strokeStyle = '#475569';
      ctx.stroke();
      ctx.strokeStyle = INK;
      strokeIcon(ctx, icon, 6, 6, 12);
    });
  }
  if (kind === 'chosen' && icon) {
    return paint(44, 52, (ctx, w) => {
      ctx.beginPath();
      ctx.moveTo(w / 2, 50);
      ctx.bezierCurveTo(w / 2 - 6, 43, 4, 34, 4, 21);
      ctx.arc(w / 2, 21, 18, Math.PI, 0);
      ctx.bezierCurveTo(w - 4, 34, w / 2 + 6, 43, w / 2, 50);
      ctx.closePath();
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.strokeStyle = '#34d399';
      strokeIcon(ctx, icon, w / 2 - 10, 11, 20);
    });
  }
  if (kind === 'group') {
    const text = parts[0] ?? '';
    const size = Math.max(30, textWidth(text) + 16);
    return paint(size, size, (ctx, w) => {
      ctx.beginPath();
      ctx.arc(w / 2, w / 2, w / 2 - 2, 0, Math.PI * 2);
      ctx.fillStyle = INK;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      label(ctx, text, w / 2, w / 2, '#ffffff');
    });
  }
  if (kind === 'speed' || kind === 'speed-stale') {
    const colours = BAND_COLOURS[parts[0] as Band];
    if (!colours) return null;
    const stale = kind === 'speed-stale';
    const text = `↓${parts[1]} ↑${parts[2]}`;
    return paint(textWidth(text) + 20, 26, (ctx, w, h) => {
      pill(ctx, w, h, 1.5);
      ctx.fillStyle = stale ? '#f1f5f9' : colours.fill;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = stale ? '#475569' : '#ffffff';
      if (stale) ctx.setLineDash([4, 3]);
      ctx.stroke();
      label(ctx, text, w / 2, h / 2, stale ? '#334155' : colours.text);
    });
  }
  return null;
}
