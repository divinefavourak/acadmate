/** Opens a question pack: 12-byte IV, 16-byte tag, then gzipped JSON under AES-256-GCM. */
import { EngineError, type PackContents } from './types.ts';

export const PACK_FORMAT = 1;

/** Throws if the key is wrong, or the file is damaged or from a newer app. */
export async function openPack(data: Uint8Array<ArrayBuffer>, key: Uint8Array<ArrayBuffer>): Promise<PackContents> {
  let contents: PackContents;
  try {
    const aes = await crypto.subtle.importKey('raw', key, 'AES-GCM', false, ['decrypt']);
    // WebCrypto wants the tag at the end.
    const sealed = new Uint8Array(data.length - 12);
    sealed.set(data.subarray(28));
    sealed.set(data.subarray(12, 28), data.length - 28);
    const zipped = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: data.subarray(0, 12) }, aes, sealed);
    const json = new Response(new Blob([zipped]).stream().pipeThrough(new DecompressionStream('gzip')));
    contents = (await json.json()) as PackContents;
  } catch {
    throw new EngineError('pack-damaged', 'This question file is damaged. Download it again.');
  }
  if (contents.format !== PACK_FORMAT) throw new EngineError('pack-too-new', 'Update the app to use these questions.');
  return contents;
}
