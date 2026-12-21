// Reference client for the `escrowed-settlement` scheme (EVM,
// `timotheia-agreement` binding). Dependency-free: `node client.mjs`.
//
// The client never hands its key to anyone: the facilitator only *prepares*
// the approve + createAgreement transactions; the client sends them from its
// own wallet, then retries with the resulting agreement id.
//
// Env:
//   RESOURCE_URL  default http://localhost:4021/premium-data
//   PAYER         payer address (required)
//   AGREEMENT_ID  set on the second run, after sending the lock transactions
//   FACILITATOR   default https://api.timotheia.com/api/x402
import { readFileSync, writeFileSync, existsSync } from "node:fs";
const STATE = process.env.STATE_FILE ?? "./escrow-requirement.json";
const RESOURCE_URL = process.env.RESOURCE_URL ?? "http://localhost:4021/premium-data";
const FACILITATOR = process.env.FACILITATOR ?? "https://api.timotheia.com/api/x402";
const PAYER = process.env.PAYER;
if (!PAYER) {
  console.error("PAYER env var is required");
  process.exit(1);
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64");
const unb64 = (s) => JSON.parse(Buffer.from(s, "base64").toString("utf8"));

// On the second run the agreement is bound to the ORIGINAL nonce, so reuse
// the saved requirement instead of requesting a fresh 402 (new nonce).
let required, accepted;
if (process.env.AGREEMENT_ID && existsSync(STATE)) {
  ({ required, accepted } = JSON.parse(readFileSync(STATE, "utf8")));
} else {
// 1. Ask for the resource; expect a 402 naming the escrow terms.
const first = await fetch(RESOURCE_URL);
if (first.status !== 402) {
  console.log("no payment required:", first.status, await first.text());
  process.exit(0);
}
required = unb64(first.headers.get("payment-required"));
accepted = required.accepts.find(
  (a) => a.scheme === "escrowed-settlement" && a.extra?.assetTransferMethod === "timotheia-agreement",
);
if (!accepted) {
  console.error("server does not offer escrowed-settlement/timotheia-agreement");
  process.exit(1);
}
// Refuse terms we cannot attribute: the arbiter must be a third party.
if (!accepted.extra.arbiter || accepted.extra.arbiter.toLowerCase() === accepted.payTo.toLowerCase()
    || accepted.extra.arbiter.toLowerCase() === PAYER.toLowerCase()) {
  console.error("refusing requirement: arbiter is missing or not a third party");
  process.exit(1);
}
writeFileSync(STATE, JSON.stringify({ required, accepted }));
}
console.log(
  `lock ${accepted.amount} of ${accepted.asset} on ${accepted.network} for ${accepted.payTo}, ` +
  `arbiter ${accepted.extra.arbiter}, window ${accepted.extra.windowSeconds}s, nonce ${accepted.extra.nonce}`,
);

// 2. Without an agreement yet: get the lock transactions from the facilitator
//    and print them for the client's own wallet to send. (The live
//    facilitator knows this binding as scheme `timotheia-agreement`.)
if (!process.env.AGREEMENT_ID) {
  const prep = await fetch(`${FACILITATOR}/prepare`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      payer: PAYER,
      paymentRequirements: { ...accepted, scheme: "timotheia-agreement" },
    }),
  }).then((r) => r.json());
  console.log("send these transactions from your wallet, in order:");
  console.log(JSON.stringify(prep.transactions ?? prep, null, 2));
  console.log(`then re-run with AGREEMENT_ID=<id from createAgreement>; the requirement (nonce ${accepted.extra.nonce}) is saved in ${STATE} and will be reused.`);
  process.exit(0);
}

// 3. Funds are locked: retry with the agreement reference. The server
//    verifies the lock, serves, and settles `accept`; payout to payTo is the
//    automatic post-window release unless the arbiter objects.
const payload = { x402Version: 2, resource: required.resource, accepted, payload: { agreementId: process.env.AGREEMENT_ID }, extensions: {} };
const paid = await fetch(RESOURCE_URL, { headers: { "PAYMENT-SIGNATURE": b64(payload) } });
console.log(paid.status, await paid.text());
const settle = paid.headers.get("payment-response");
if (settle) console.log("settlement:", JSON.stringify(unb64(settle)));
