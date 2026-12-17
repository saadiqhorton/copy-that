// Prints a placeholder JWKS so the very first deploy can pass Convex's auth-config check.
// Only its public half is ever used, and only until the real keys are generated.
import { generateKeyPairSync, randomUUID } from "node:crypto";
const { publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const jwk = { ...publicKey.export({ format: "jwk" }), alg: "RS256" };
process.stdout.write(JSON.stringify([{ id: randomUUID(), publicKey: JSON.stringify(jwk), privateKey: "bootstrap", createdAt: Date.now(), alg: "RS256" }]));
