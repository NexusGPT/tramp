/**
 * A software passkey for the tests: a P-256 key made here, registration answers with the "none" attestation and
 * sign-in answers signed by node:crypto, both encoded as a browser sends them. Each answer can be bent (origin, RP id,
 * sign counter, a signature by another key) to show what the service refuses.
 */
import { createHash, generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { isoBase64URL, isoCBOR } from "@simplewebauthn/server/helpers";

const b64 = (b: Uint8Array) => isoBase64URL.fromBuffer(new Uint8Array(b));
const u32 = (n: number) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};

export interface SoftPasskey {
  credentialId: string;
  counter: number;
  register(challenge: string): Record<string, unknown>;
  signIn(challenge: string, bend?: { origin?: string; rpID?: string; counter?: number; forge?: boolean }): Record<string, unknown>;
}

export function softPasskey(rp: { rpID: string; origin: string }): SoftPasskey {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const otherKey = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  const jwk = publicKey.export({ format: "jwk" });
  const cose = isoCBOR.encode(
    new Map<number, number | Uint8Array>([
      [1, 2],
      [3, -7],
      [-1, 1],
      [-2, Buffer.from(String(jwk.x), "base64url")],
      [-3, Buffer.from(String(jwk.y), "base64url")],
    ]),
  );
  const credId = randomBytes(16);
  const rpHash = (id: string) => createHash("sha256").update(id).digest();
  const clientData = (type: string, challenge: string, origin: string) => Buffer.from(JSON.stringify({ type, challenge, origin, crossOrigin: false }));
  const key: SoftPasskey = {
    credentialId: b64(credId),
    counter: 0,
    register(challenge) {
      const idLen = Buffer.alloc(2);
      idLen.writeUInt16BE(credId.length);
      const authData = Buffer.concat([rpHash(rp.rpID), Buffer.from([0x45]), u32(0), Buffer.alloc(16), idLen, credId, Buffer.from(cose)]);
      const attestationObject = isoCBOR.encode(new Map<string, unknown>([["fmt", "none"], ["attStmt", new Map()], ["authData", authData]]) as never);
      return {
        id: key.credentialId,
        rawId: key.credentialId,
        type: "public-key",
        response: { clientDataJSON: b64(clientData("webauthn.create", challenge, rp.origin)), attestationObject: b64(attestationObject), transports: ["internal"] },
        clientExtensionResults: {},
      };
    },
    signIn(challenge, bend = {}) {
      const counter = bend.counter ?? key.counter + 1;
      if (bend.counter === undefined) key.counter = counter;
      const authData = Buffer.concat([rpHash(bend.rpID ?? rp.rpID), Buffer.from([0x05]), u32(counter)]);
      const cd = clientData("webauthn.get", challenge, bend.origin ?? rp.origin);
      const signature = sign("sha256", Buffer.concat([authData, createHash("sha256").update(cd).digest()]), bend.forge === true ? otherKey : privateKey);
      return {
        id: key.credentialId,
        rawId: key.credentialId,
        type: "public-key",
        response: { clientDataJSON: b64(cd), authenticatorData: b64(authData), signature: b64(signature) },
        clientExtensionResults: {},
      };
    },
  };
  return key;
}
