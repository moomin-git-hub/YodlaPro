// Deck / folder / category icons: real vector icons instead of emoji.
// A cover is stored as "i:<key>" (icon) or "t:<XX>" (2-letter badge, e.g. a language code).
// Older data stored emoji: they are mapped to the closest icon so nothing has to be migrated.
import type { LucideIcon } from 'lucide-react';
import {
  BookOpen, Brain, Languages, FlaskConical, Globe, Landmark, Code, Calculator, Hotel, Plane, Stethoscope, GraduationCap, Palette, Music,
  Trophy, Lightbulb, TrendingUp, ChefHat, MoonStar, ScrollText, Heart, Folder, Library, Briefcase, Star, Flame, Sparkles, Package, Microscope,
  Mic, Camera, Car, Dumbbell, Leaf, Atom, PenTool, Gamepad2, Scale, Building2, Coffee, Rocket, Target, Map, Headphones, Film, Shapes,
} from 'lucide-react';
import { cx } from './util';

export const ICONS: Record<string, LucideIcon> = {
  book: BookOpen, brain: Brain, language: Languages, flask: FlaskConical, microscope: Microscope, globe: Globe, landmark: Landmark, code: Code,
  calc: Calculator, hotel: Hotel, plane: Plane, health: Stethoscope, cap: GraduationCap, palette: Palette, music: Music, trophy: Trophy,
  bulb: Lightbulb, chart: TrendingUp, chef: ChefHat, mosque: MoonStar, scroll: ScrollText, heart: Heart, folder: Folder, library: Library,
  briefcase: Briefcase, star: Star, fire: Flame, sparkles: Sparkles, box: Package, mic: Mic, camera: Camera, car: Car, gym: Dumbbell,
  leaf: Leaf, atom: Atom, pen: PenTool, game: Gamepad2, law: Scale, city: Building2, coffee: Coffee, rocket: Rocket, target: Target,
  map: Map, audio: Headphones, film: Film, shapes: Shapes,
};

/** Covers offered in the deck editor (same list on Android). */
export const COVERS = ['i:book', 'i:language', 't:EN', 't:UZ', 't:RU', 'i:brain', 'i:cap', 'i:flask', 'i:atom', 'i:globe', 'i:landmark', 'i:code',
  'i:calc', 'i:chart', 'i:briefcase', 'i:hotel', 'i:plane', 'i:health', 'i:law', 'i:palette', 'i:music', 'i:film', 'i:chef', 'i:mosque', 'i:scroll',
  'i:pen', 'i:bulb', 'i:target', 'i:gym', 'i:leaf', 'i:car', 'i:game'];
/** Folder icons offered in the folder dialog. */
export const FOLDER_ICONS = ['i:folder', 'i:library', 'i:language', 'i:cap', 'i:flask', 'i:briefcase', 'i:hotel', 'i:health', 'i:code', 'i:globe', 'i:star', 'i:fire'];

const EMOJI: Record<string, string> = {
  '📘': 'i:book', '📖': 'i:book', '📚': 'i:library', '🧠': 'i:brain', '🗣️': 'i:language', '🗣': 'i:language', '🇬🇧': 't:EN', '🇺🇸': 't:EN', '🇺🇿': 't:UZ',
  '🇷🇺': 't:RU', '🇩🇪': 't:DE', '🇫🇷': 't:FR', '🇪🇸': 't:ES', '🇹🇷': 't:TR', '🇰🇷': 't:KO', '🇯🇵': 't:JA', '🇨🇳': 't:ZH', '🇸🇦': 't:AR',
  '🔬': 'i:microscope', '🧪': 'i:flask', '🌍': 'i:globe', '🌎': 'i:globe', '🌏': 'i:globe', '🏛️': 'i:landmark', '🏛': 'i:landmark', '💻': 'i:code',
  '➗': 'i:calc', '🏨': 'i:hotel', '✈️': 'i:plane', '🩺': 'i:health', '🎓': 'i:cap', '🎨': 'i:palette', '🎵': 'i:music', '⚽': 'i:trophy',
  '💡': 'i:bulb', '📈': 'i:chart', '🍳': 'i:chef', '🕌': 'i:mosque', '📜': 'i:scroll', '📁': 'i:folder', '💼': 'i:briefcase', '⭐': 'i:star',
  '🔥': 'i:fire', '✨': 'i:sparkles', '📦': 'i:box', '❤️': 'i:heart', '🚀': 'i:rocket', '🎯': 'i:target', '🗺️': 'i:map', '🎧': 'i:audio',
};
/** Normalises any stored cover (icon key, badge, legacy emoji, empty) to "i:…" / "t:…". */
export function coverKey(cover?: string | null, fallback = 'i:book'): string {
  const c = (cover ?? '').trim();
  if (!c) return fallback;
  if (/^i:/.test(c)) return ICONS[c.slice(2)] ? c : fallback;
  if (/^t:/.test(c)) return `t:${c.slice(2, 4).toUpperCase()}`;
  return EMOJI[c] ?? EMOJI[c.replace(/\uFE0F/g, '')] ?? fallback;
}

/** Renders a cover / folder / category icon (inherits text colour). */
export function CoverGlyph({ cover, size = 24, className, fallback }: { cover?: string | null; size?: number; className?: string; fallback?: string }) {
  const k = coverKey(cover, fallback);
  if (k.startsWith('t:')) return <span className={cx('font-extrabold tracking-tight', className)} style={{ fontSize: size * 0.72, lineHeight: 1 }}>{k.slice(2)}</span>;
  const I = ICONS[k.slice(2)] ?? BookOpen;
  return <I size={size} strokeWidth={2.1} className={className} />;
}
