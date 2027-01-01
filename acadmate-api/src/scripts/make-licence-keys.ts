/**
 * Makes the key pair for school licences. Run it once, ever:
 *   npx ts-node src/scripts/make-licence-keys.ts
 *
 * The private key goes in the API's environment as LICENCE_PRIVATE_KEY, with a
 * backup somewhere safe. The public key gets built into the apps. Anyone with
 * the private key can make licences, so never commit it or paste it in a chat.
 */
import { newKeyPair } from '../modules/licences/licence-file';

const { privateKey, publicKey } = newKeyPair();
console.log(`LICENCE_PRIVATE_KEY=${privateKey}\n\nPublic key for the apps:\n${publicKey}`);
