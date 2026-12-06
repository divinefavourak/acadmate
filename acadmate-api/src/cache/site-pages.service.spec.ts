import { PURGE_DELAY_MS, PURGE_MAX_WAIT_MS, SitePagesService } from './site-pages.service';

describe('SitePagesService', () => {
  const env = { ...process.env };
  let fetchMock: jest.Mock;

  beforeEach(() => {
    jest.useFakeTimers();
    process.env.REVALIDATE_SECRET = 's3cret';
    process.env.FRONTEND_URL = 'https://site.test/';
    delete process.env.SITE_REVALIDATE_URL;
    fetchMock = jest.fn().mockResolvedValue({ ok: true, status: 200 });
    global.fetch = fetchMock as never;
  });

  afterEach(() => {
    jest.useRealTimers();
    process.env = { ...env };
  });

  /** Lets the fetch started by a timer settle. */
  const settle = () => Promise.resolve().then(() => undefined);

  it('batches a run of changes into one purge, sent after the quiet period', async () => {
    const pages = new SitePagesService();
    pages.changed();
    jest.advanceTimersByTime(PURGE_DELAY_MS - 1);
    pages.changed(); // restarts the wait
    jest.advanceTimersByTime(PURGE_DELAY_MS - 1);
    expect(fetchMock).not.toHaveBeenCalled();

    jest.advanceTimersByTime(1);
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      'https://site.test/api/revalidate',
      expect.objectContaining({ method: 'POST', headers: { authorization: 'Bearer s3cret' } }),
    );
  });

  it('sends by the max wait even if changes keep coming', async () => {
    const pages = new SitePagesService();
    for (let t = 0; t < PURGE_MAX_WAIT_MS; t += PURGE_DELAY_MS / 2) {
      pages.changed();
      jest.advanceTimersByTime(PURGE_DELAY_MS / 2);
    }
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('uses SITE_REVALIDATE_URL when set', async () => {
    process.env.SITE_REVALIDATE_URL = 'https://beta.site.test/api/revalidate';
    await new SitePagesService().flush();
    expect(fetchMock.mock.calls[0][0]).toBe('https://beta.site.test/api/revalidate');
  });

  it('does nothing without REVALIDATE_SECRET', async () => {
    delete process.env.REVALIDATE_SECRET;
    const pages = new SitePagesService();
    pages.changed();
    jest.runAllTimers();
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('reports a refused or failed purge without throwing', async () => {
    const pages = new SitePagesService();
    fetchMock.mockResolvedValueOnce({ ok: false, status: 401 });
    await expect(pages.flush()).resolves.toBe(false);
    fetchMock.mockRejectedValueOnce(new Error('network down'));
    await expect(pages.flush()).resolves.toBe(false);
  });

  it('sends a pending purge on shutdown instead of dropping it', async () => {
    const pages = new SitePagesService();
    pages.changed();
    await pages.onModuleDestroy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    jest.runAllTimers();
    await settle();
    expect(fetchMock).toHaveBeenCalledTimes(1); // the timer was cleared, not fired again
  });

  it('has nothing to send on shutdown when no change is pending', async () => {
    await new SitePagesService().onModuleDestroy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
