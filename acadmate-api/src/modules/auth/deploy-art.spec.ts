import { bannerText, blockBanner } from './deploy-art';

describe('blockBanner', () => {
  it('draws five rows of block letters', () => {
    const rows = blockBanner('API');
    expect(rows).toHaveLength(5);
    expect(rows[0]).toBe(' ███  ████  █████');
    expect(rows[4]).toBe('█   █ █     █████');
  });

  it('keeps every letter column aligned', () => {
    // Letters are 5 wide plus a 1-space gap; trailing spaces are trimmed.
    const rows = blockBanner('SITE LIVE');
    expect(Math.max(...rows.map((r) => r.length))).toBe(8 * 6 + 2 + 1 - 1);
  });

  it('skips characters it has no glyph for', () => {
    expect(blockBanner('A!')).toEqual(blockBanner('A'));
  });
});

describe('bannerText', () => {
  it('fits each deploy target into a short banner', () => {
    expect(bannerText('API')).toBe('API LIVE');
    expect(bannerText('Website')).toBe('SITE LIVE');
  });
});
