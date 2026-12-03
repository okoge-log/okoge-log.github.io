/** Notion の選択肢色 -> Tailwind クラス (バッジ用) */
export const NOTION_COLOR_CLASSES: Record<string, string> = {
  default: 'border-stone-300 bg-stone-100 text-stone-700',
  gray: 'border-stone-300 bg-stone-100 text-stone-700',
  brown: 'border-amber-300 bg-amber-100 text-amber-900',
  orange: 'border-orange-300 bg-orange-100 text-orange-900',
  yellow: 'border-yellow-300 bg-yellow-100 text-yellow-900',
  green: 'border-green-300 bg-green-100 text-green-900',
  blue: 'border-sky-300 bg-sky-100 text-sky-900',
  purple: 'border-purple-300 bg-purple-100 text-purple-900',
  pink: 'border-pink-300 bg-pink-100 text-pink-900',
  red: 'border-red-300 bg-red-100 text-red-900',
};

export const categoryClass = (color: string | undefined): string =>
  NOTION_COLOR_CLASSES[color ?? 'default'] ?? NOTION_COLOR_CLASSES.default;
