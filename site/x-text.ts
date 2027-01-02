// Writes the text of an X post and keeps it within X's limit.

const LIMIT = 280;
// X shortens every link, so each one counts as 23 whatever its length.
const LINK = 23;
// Characters that count as one in X's own rules (twitter-text, version 3). All others count as two.
const NARROW = [[0, 4351], [8192, 8205], [8208, 8223], [8242, 8247]] as const;

const weigh = (text: string) => [...text].reduce((sum, character) => sum + (NARROW.some(([from, to]) => character.codePointAt(0)! >= from && character.codePointAt(0)! <= to) ? 1 : 2), 0);

// Never lower than X's own count. Anything like "example.com" in a headline becomes a link too.
export function xLength(text: string) {
  const links = text.match(/[\p{L}\p{N}_-]+(?:\.[\p{L}\p{N}_-]+)*\.\p{L}{2,}/gu) ?? [];
  return weigh(text) + links.reduce((sum, link) => sum + Math.max(0, LINK - weigh(link)), 0);
}

// Shortens at the end of a word when the text does not fit.
function fit(text: string, room: number) {
  if (xLength(text) <= room) return text;
  const characters = [...text];
  while (characters.length && xLength(`${characters.join("")}…`) > room) characters.pop();
  const cut = characters.join("");
  const next = text.charAt(cut.length);
  const whole = /\s/.test(next) ? cut : cut.replace(/\s+\S*$/, "");
  const trimmed = whole.replace(/[\s.,;:!?–—-]+$/u, "");
  return trimmed ? `${trimmed}…` : "";
}

// Headline, summary and link. The link is always complete, and the summary gives way first.
export function xText({ title, summary }: { title: string; summary: string }, link: string) {
  const gap = 2;
  const room = LIMIT - LINK - gap;
  const headline = fit(title.normalize("NFC"), room);
  const left = room - xLength(headline) - gap;
  const full = summary.normalize("NFC");
  // Less than this is only a few words, which says less than nothing at all.
  const short = xLength(full) <= left || left >= 40 ? fit(full, left) : "";
  return [headline, short, link].filter(Boolean).join("\n\n");
}
