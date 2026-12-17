import { argon2id } from "hash-wasm";

export type KdfParams = { m: number; t: number; p: number };

export function deriveInThread(passphrase: string, salt: Uint8Array, kdf: KdfParams): Promise<Uint8Array> {
  return argon2id({
    password: passphrase,
    salt,
    memorySize: kdf.m,
    iterations: kdf.t,
    parallelism: kdf.p,
    hashLength: 32,
    outputType: "binary",
  });
}
