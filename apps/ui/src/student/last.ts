/** The engine has answered, and will never take these. Anything else is worth another try. */
const FINAL = ['not-writing', 'bad-answer'];

/** Tries a few times. False means the answers are still only on this screen, so they must be kept. */
export async function delivered(send: () => Promise<unknown>, wait: () => Promise<unknown> = () => new Promise((next) => setTimeout(next, 500))): Promise<boolean> {
  for (let i = 0; i < 3; i++) {
    if (i > 0) await wait();
    try {
      await send();
      return true;
    } catch (err) {
      if (FINAL.includes((err as { code?: string }).code ?? '')) return true;
    }
  }
  return false;
}
