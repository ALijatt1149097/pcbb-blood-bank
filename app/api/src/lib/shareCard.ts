// The picture of an appeal that travels on WhatsApp.
//
// When someone pastes a link into WhatsApp, WhatsApp fetches the page and
// shows a picture from it. This file draws that picture: 1200 x 630 pixels,
// the size every chat app expects.
//
// How it is drawn, in two steps:
//   1. The card is written as an SVG (a picture described in text). Letters
//      are turned into shapes here, with the font file that ships with the
//      API, so the server needs no installed fonts and the text can never
//      be read as SVG code, whatever a person typed as the hospital's name.
//   2. The SVG is turned into a PNG image.
//
// What is on the card is exactly what publicAppeal() allows a stranger to
// read: blood group, bags, hospital, city, the date and who stands behind
// it. Never a name, never a phone number. The card says it is a demo.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { Resvg } from '@resvg/resvg-js';
import opentype from 'opentype.js';
import type { publicAppeal } from './appeals.js';

export type CardAppeal = ReturnType<typeof publicAppeal>;

export const CARD_WIDTH = 1200;
export const CARD_HEIGHT = 630;

// ------------------------------------------------------------------ Fonts

const require = createRequire(import.meta.url);
const fonts = new Map<number, opentype.Font>();

/** Loads a weight of the typeface once and keeps it. */
function font(weight: 400 | 600 | 800): opentype.Font {
  let loaded = fonts.get(weight);
  if (!loaded) {
    const file = readFileSync(require.resolve(`@fontsource/figtree/files/figtree-latin-${weight}-normal.woff`));
    loaded = opentype.parse(file.buffer.slice(file.byteOffset, file.byteOffset + file.byteLength));
    fonts.set(weight, loaded);
  }
  return loaded;
}

interface TextOptions {
  size: number;
  weight?: 400 | 600 | 800;
  fill?: string;
  /** 'middle' centres the text on x, 'end' ends it at x. */
  anchor?: 'start' | 'middle' | 'end';
  /** The text is cut, with "…", when it would be wider than this. */
  maxWidth?: number;
}

/** Characters the font file has no shape for (Urdu, emoji) are dropped, not drawn as empty boxes. */
function drawable(text: string, face: opentype.Font): string {
  return [...text.replace(/\s+/g, ' ').trim()].filter((char) => char === ' ' || face.charToGlyphIndex(char) !== 0).join('');
}

function fitted(text: string, face: opentype.Font, size: number, maxWidth: number | undefined): string {
  if (!maxWidth || face.getAdvanceWidth(text, size) <= maxWidth) return text;
  let cut = text;
  while (cut.length > 1 && face.getAdvanceWidth(`${cut}…`, size) > maxWidth) cut = cut.slice(0, -1);
  return `${cut.trimEnd()}…`;
}

/** A line of text as an SVG shape. Returns the shape and how wide it is. */
function line(text: string, x: number, y: number, { size, weight = 400, fill = '#0f172a', anchor = 'start', maxWidth }: TextOptions) {
  const face = font(weight);
  const shown = fitted(drawable(text, face), face, size, maxWidth);
  const width = face.getAdvanceWidth(shown, size);
  const left = anchor === 'middle' ? x - width / 2 : anchor === 'end' ? x - width : x;
  return { svg: `<path fill="${fill}" d="${face.getPath(shown, left, y, size).toPathData(1)}"/>`, width };
}

// ---------------------------------------------------------------- Wording

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sept', 'Oct', 'Nov', 'Dec'];
/** '2026-12-24' becomes '24 Dec 2026'. */
const dayText = (day: string): string => {
  const [year, month, date] = day.split('-').map(Number);
  return `${date} ${MONTHS[(month ?? 1) - 1]} ${year}`;
};

const URGENCY: Record<string, { label: string; fill: string; text: string } | undefined> = {
  EMERGENCY: { label: 'EMERGENCY', fill: '#b91c1c', text: '#ffffff' },
  URGENT: { label: 'URGENT', fill: '#fef3c7', text: '#92400e' },
};

const ENDED: Record<string, string> = {
  EXPIRED: 'This request has ended',
  FULFILLED: 'The blood was found',
  CLOSED: 'This request has ended',
  REMOVED: 'This request has ended',
};

/** The words of the card, also used as the text of the link preview. */
export function cardWords(appeal: CardAppeal) {
  const open = appeal.state === 'OPEN';
  const count = open ? appeal.unitsStillNeeded : appeal.unitsNeeded;
  return {
    open,
    headline: open ? `${appeal.bloodGroup} blood needed` : (ENDED[appeal.state] ?? 'This request has ended'),
    amount: `${count} ${count === 1 ? 'bag' : 'bags'} of ${appeal.bloodGroup}`,
    place: `${appeal.hospitalName}, ${appeal.city}`,
    when: `Needed by ${dayText(appeal.neededBy)}`,
    trust: [
      appeal.postedBy === 'HOSPITAL' ? 'Posted by the hospital' : 'Posted by an ID-verified person',
      ...(appeal.checkedByBank ? ['Checked by the blood bank'] : []),
    ],
  };
}

// ---------------------------------------------------------------- Drawing

const DROP = 'M16 3C11 10 7 15 7 20a9 9 0 0 0 18 0c0-5-4-10-9-17z';
const TICK = 'M9 12.5l2 2 4-4.5';

/** The card as SVG text. Exported so a test can read what is on it. */
export function cardSvg(appeal: CardAppeal): string {
  const words = cardWords(appeal);
  const parts: string[] = [];
  const add = (piece: { svg: string }) => parts.push(piece.svg);
  const red = words.open ? '#b91c1c' : '#94a3b8';

  // Background, and a red band down the left that holds the drop.
  parts.push(`<rect width="${CARD_WIDTH}" height="${CARD_HEIGHT}" fill="#ffffff"/>`);
  parts.push(`<rect width="400" height="${CARD_HEIGHT}" fill="${words.open ? '#fef2f2' : '#f1f5f9'}"/>`);
  parts.push(`<g transform="translate(-40 60) scale(15)"><path d="${DROP}" fill="${red}"/></g>`);
  add(line(appeal.bloodGroup, 200, 396, { size: appeal.bloodGroup.length > 2 ? 84 : 100, weight: 800, fill: '#ffffff', anchor: 'middle' }));

  // The name of the service, top right of the band.
  add(line('Pakistan Central Blood Bank', 460, 92, { size: 28, weight: 600, fill: '#b91c1c' }));

  let y = 190;
  const urgency = words.open ? URGENCY[appeal.urgency] : undefined;
  if (urgency) {
    const label = line(urgency.label, 482, y + 2, { size: 26, weight: 800, fill: urgency.text });
    parts.push(`<rect x="460" y="${y - 30}" width="${label.width + 44}" height="46" rx="23" fill="${urgency.fill}"/>`);
    parts.push(label.svg);
    y += 86;
  } else {
    y += 30;
  }

  add(line(words.headline, 460, y, { size: words.open ? 68 : 58, weight: 800, maxWidth: 690 }));
  y += 74;
  add(line(words.amount, 460, y, { size: 44, weight: 600, fill: '#334155', maxWidth: 690 }));
  y += 62;
  // A long hospital name is cut, so that the city after it always stays on the card.
  const city = `, ${appeal.city}`;
  const hospital = line(appeal.hospitalName, 460, y, { size: 38, fill: '#334155', maxWidth: 690 - font(400).getAdvanceWidth(drawable(city, font(400)), 38) });
  parts.push(hospital.svg);
  add(line(city, 460 + hospital.width, y, { size: 38, fill: '#334155' }));
  y += 54;
  add(line(words.when, 460, y, { size: 38, fill: '#334155', maxWidth: 690 }));

  // Who stands behind the request: green ticks, bottom right.
  let x = 460;
  for (const claim of words.trust) {
    parts.push(`<g transform="translate(${x} 496) scale(1.5)"><circle cx="12" cy="12" r="11" fill="#15803d"/><path d="${TICK}" fill="none" stroke="#ffffff" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/></g>`);
    const label = line(claim, x + 46, 524, { size: 26, weight: 600, fill: '#14532d' });
    parts.push(label.svg);
    x += 46 + label.width + 36;
  }

  // The foot: this is a demonstration. It is on every card, on purpose.
  parts.push(`<rect y="570" width="${CARD_WIDTH}" height="60" fill="#0f172a"/>`);
  add(line('Demo system for a university project. The request and the people are made up.', 600, 609, { size: 24, fill: '#e2e8f0', anchor: 'middle' }));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${CARD_WIDTH}" height="${CARD_HEIGHT}" viewBox="0 0 ${CARD_WIDTH} ${CARD_HEIGHT}">${parts.join('')}</svg>`;
}

// ------------------------------------------------------------ SVG to PNG

// Drawing takes a few hundredths of a second of processor time. A card that
// is being shared is asked for many times, so the last ones are kept. The
// key is the card's own content, so a changed appeal gets a new picture.
const KEPT = 100;
const kept = new Map<string, Buffer>();

export function cardPng(appeal: CardAppeal): Buffer {
  const svg = cardSvg(appeal);
  const ready = kept.get(svg);
  if (ready) return ready;
  const png = Buffer.from(new Resvg(svg, { fitTo: { mode: 'width', value: CARD_WIDTH }, font: { loadSystemFonts: false } }).render().asPng());
  if (kept.size >= KEPT) kept.delete(kept.keys().next().value!);
  kept.set(svg, png);
  return png;
}
