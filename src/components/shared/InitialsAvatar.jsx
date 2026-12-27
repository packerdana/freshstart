import { initialsForName } from '../../utils/messaging';

/**
 * InitialsAvatar (Texts facelift, Concept 1 "Clean Modern",
 * Dec 27, 2026): the one round initials tile for Texts. Inbox
 * rows, the thread header, and a sender's message group all use
 * this same tile, so a carrier's face in Texts is their initials
 * in one steady color.
 *
 * The color is a pastel pair picked by hashing a stable seed (the
 * carrier's user id where there is one, else their name), so the
 * same carrier is the same color on every screen and every day.
 * The pairs are the app's own blue/green/amber family plus a few
 * neighbors; Sunlight Mode flattens the pastel backgrounds it
 * knows and leaves the dark initials readable on the rest.
 *
 * Display only: the tile is aria-hidden decoration next to a real
 * text name everywhere it appears, and it is never a tap target
 * of its own, so its 34px size (the mockup's) sets no target
 * floor; the rows and buttons around it keep their sizes.
 */
const TONES = [
  'bg-blue-100 text-blue-700',
  'bg-green-100 text-green-700',
  'bg-amber-100 text-amber-700',
  'bg-rose-100 text-rose-700',
  'bg-violet-100 text-violet-700',
  'bg-teal-100 text-teal-700',
  'bg-sky-100 text-sky-700',
  'bg-orange-100 text-orange-700',
];

function toneFor(seed) {
  const s = String(seed ?? '');
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return TONES[h % TONES.length];
}

export default function InitialsAvatar({ name, seed, toneClass, className = '', children }) {
  const tone = toneClass || toneFor(seed ?? name);
  return (
    <span
      aria-hidden="true"
      className={`flex-none w-[34px] h-[34px] rounded-full flex items-center justify-center text-[12.5px] font-extrabold ${tone} ${className}`}
    >
      {children ?? initialsForName(name)}
    </span>
  );
}
