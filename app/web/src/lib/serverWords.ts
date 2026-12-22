// Sentences the server sends that have a changing part (a number, a date,
// a blood group). The server writes them in English. Here each one is
// matched by its shape, so the same sentence can be shown in Urdu with the
// changing part put back in. A sentence with no changing part needs no
// entry here: it is looked up as it is.
import { hasUrdu, screenLang, t } from './i18n';

/** Keeps a code, a date or a blood group reading left to right inside an Urdu sentence. */
const ltr = (text: string): string => `\u2066${text}\u2069`;

const SHAPES: [RegExp, string][] = [
  [/^No donor can be alerted right now\. Either nobody nearby has a safe blood group and is free to donate, or they were all alerted in the last (\d+) hours$/, 'No donor can be alerted right now. Either nobody nearby has a safe blood group and is free to donate, or they were all alerted in the last {a} hours'],
  [/^You already have an open appeal for (\S+) at this hospital \((.+)\)$/, 'You already have an open appeal for {a} at this hospital ({b})'],
  [/^There is already a visit booked \((.+)\)\. Change or cancel it first$/, 'There is already a visit booked ({a}). Change or cancel it first'],
  [/^This card was replaced on (\S+) and no longer works\. Ask the donor to open their current card in PCBB$/, 'This card was replaced on {a} and no longer works. Ask the donor to open their current card in PCBB'],
  [/^Haemoglobin is below ([\d.]+) g\/dL\. This person should not donate today$/, 'Haemoglobin is below {a} g/dL. This person should not donate today'],
  [/^A drive runs between (\S+) and (\S+)$/, 'A drive runs between {a} and {b}'],
  [/^A drive lasts at least (\d+) hours$/, 'A drive lasts at least {a} hours'],
  [/^You already have (\d+) proposals waiting for an answer\. Wait for the blood bank to reply before sending another$/, 'You already have {a} proposals waiting for an answer. Wait for the blood bank to reply before sending another'],
  [/^A circle holds up to (\d+) people\. Remove someone to add another$/, 'A circle holds up to {a} people. Remove someone to add another'],
  [/^This gift was already collected on (\S+)$/, 'This gift was already collected on {a}'],
  [/^This gift code ran out on (\S+) and can no longer be used$/, 'This gift code ran out on {a} and can no longer be used'],
  [/^(\S+) is already the login ID of a PCBB account\. If it is yours, choose "I already have a PCBB account"$/, '{a} is already the login ID of a PCBB account. If it is yours, choose "I already have a PCBB account"'],
  [/^Blood can be requested up to (\d+) days ahead$/, 'Blood can be requested up to {a} days ahead'],
  [/^This patient already has an open request \((.+)\)$/, 'This patient already has an open request ({a})'],
  [/^The hospital asked for (\d+)\. You cannot approve more than that$/, 'The hospital asked for {a}. You cannot approve more than that'],
  [/^The record says (\S+) and you chose (\S+)\. Check the sample again, then confirm the change$/, 'The record says {a} and you chose {b}. Check the sample again, then confirm the change'],
  [/^This bag is in date until (\S+)\. Choose another reason$/, 'This bag is in date until {a}. Choose another reason'],
  [/^PCBB: (\S+) blood is needed now for an emergency at (.+), ([^,]+)\. Your blood group can help\. If you are well and can give blood today, please answer in your PCBB account or come to the blood bank\. Thank you\.$/, 'PCBB: {a} blood is needed now for an emergency at {b}, {c}. Your blood group can help. If you are well and can give blood today, please answer in your PCBB account or come to the blood bank. Thank you.'],
  [/^PCBB: (\S+) blood is needed urgently at (.+), ([^,]+)\. Your blood group can help\. If you are well and can give blood today, please answer in your PCBB account or come to the blood bank\. Thank you\.$/, 'PCBB: {a} blood is needed urgently at {b}, {c}. Your blood group can help. If you are well and can give blood today, please answer in your PCBB account or come to the blood bank. Thank you.'],
];

/** A sentence from the server, in the language of the screen. English comes back as it is when no Urdu is known. */
export function serverText(english: string): string {
  if (screenLang() !== 'ur' || hasUrdu(english)) return t(english);
  for (const [shape, words] of SHAPES) {
    const found = shape.exec(english);
    if (found && hasUrdu(words)) return t(words, { a: ltr(found[1] ?? ''), b: ltr(found[2] ?? ''), c: ltr(found[3] ?? '') });
  }
  return english;
}
