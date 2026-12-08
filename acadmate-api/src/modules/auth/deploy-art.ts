/**
 * Block-letter banners for the deploy notice email ("API LIVE", "SITE LIVE").
 * A 5×5 font drawn with █, so the art stays aligned whatever the text; it is
 * shown in a <pre>, where every character is the same width.
 */

const FONT: Record<string, string[]> = {
  A: [' ### ', '#   #', '#####', '#   #', '#   #'],
  B: ['#### ', '#   #', '#### ', '#   #', '#### '],
  C: [' ####', '#    ', '#    ', '#    ', ' ####'],
  D: ['#### ', '#   #', '#   #', '#   #', '#### '],
  E: ['#####', '#    ', '#### ', '#    ', '#####'],
  I: ['#####', '  #  ', '  #  ', '  #  ', '#####'],
  L: ['#    ', '#    ', '#    ', '#    ', '#####'],
  M: ['#   #', '## ##', '# # #', '#   #', '#   #'],
  N: ['#   #', '##  #', '# # #', '#  ##', '#   #'],
  O: [' ### ', '#   #', '#   #', '#   #', ' ### '],
  P: ['#### ', '#   #', '#### ', '#    ', '#    '],
  S: [' ####', '#    ', ' ### ', '    #', '#### '],
  T: ['#####', '  #  ', '  #  ', '  #  ', '  #  '],
  V: ['#   #', '#   #', '#   #', ' # # ', '  #  '],
  W: ['#   #', '#   #', '# # #', '## ##', '#   #'],
  Y: ['#   #', ' # # ', '  #  ', '  #  ', '  #  '],
  ' ': ['  ', '  ', '  ', '  ', '  '],
};

/** Five lines of block letters; characters the font lacks are left out. */
export function blockBanner(text: string): string[] {
  const glyphs = [...text.toUpperCase()].map((c) => FONT[c]).filter((g): g is string[] => !!g);
  return [0, 1, 2, 3, 4].map((row) =>
    glyphs
      .map((g) => g[row])
      .join(' ')
      .replace(/#/g, '█')
      .replace(/\s+$/, ''),
  );
}

/** "API" → "API LIVE", "Website" → "SITE LIVE": short enough for a phone screen. */
export function bannerText(target: string): string {
  return `${/^web/i.test(target) ? 'SITE' : target.toUpperCase().slice(0, 4)} LIVE`;
}
