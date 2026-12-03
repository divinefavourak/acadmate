import { isAllowedPushEndpoint } from './push-endpoint';

describe('isAllowedPushEndpoint', () => {
  it.each([
    'https://fcm.googleapis.com/fcm/send/abc:APA91b',
    'https://updates.push.services.mozilla.com/wpush/v2/gAAAA',
    'https://web.push.apple.com/QGuQyavXutnMx',
    'https://wns2-par02p.notify.windows.com/w/?token=BQYAAA',
  ])('accepts the browser push service %s', (url) => {
    expect(isAllowedPushEndpoint(url)).toBe(true);
  });

  it.each([
    ['plain http', 'http://fcm.googleapis.com/fcm/send/x'],
    ['an internal container', 'https://db:5432/'],
    ['a lookalike host', 'https://fcm.googleapis.com.evil.example/x'],
    ['a suffix trick', 'https://evilfcm.googleapis.com/x'],
    ['an explicit port', 'https://fcm.googleapis.com:8443/x'],
    ['credentials in the URL', 'https://user:pw@fcm.googleapis.com/x'],
    ['localhost', 'https://localhost/x'],
    ['not a URL', 'fcm.googleapis.com/x'],
  ])('rejects %s', (_label, url) => {
    expect(isAllowedPushEndpoint(url)).toBe(false);
  });
});
