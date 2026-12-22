import { Armchair, BookOpen, Coffee, GraduationCap, Laptop, Library, MapPin, ShoppingBag, Wifi } from 'lucide';
import type { Category } from '../services/venues';

export type IconNode = [tag: string, attrs: Record<string, string | number | undefined>][];

export const CATEGORY_ICONS: Record<Category, IconNode> = {
  cafe: Coffee,
  library: Library,
  coworking: Laptop,
  university: GraduationCap,
  bookstore: BookOpen,
  mall: ShoppingBag,
  ikea: Armchair,
  municipal_wifi: Wifi,
  other_public: MapPin,
};

/** Draws a 24-unit icon node on a canvas, because map pins cannot use React elements. */
export function strokeIcon(ctx: CanvasRenderingContext2D, node: IconNode, x: number, y: number, size: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const [tag, a] of node) {
    if (tag === 'path') ctx.stroke(new Path2D(String(a.d)));
    if (tag === 'circle') {
      ctx.beginPath();
      ctx.arc(Number(a.cx), Number(a.cy), Number(a.r), 0, Math.PI * 2);
      ctx.stroke();
    }
  }
  ctx.restore();
}
