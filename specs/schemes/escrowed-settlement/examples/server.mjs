// Reference server for the `escrowed-settlement` scheme (EVM,
// `timotheia-agreement` binding). Dependency-free: `node server.mjs`.
//
// Env:
//   PAY_TO        recipient address (required)
//   ARBITER       dispute-window arbiter address, neither payer nor PAY_TO (required)
//   PORT          default 4021
//   FACILITATOR   default https://api.timotheia.com/api/x402
//   NETWORK       default eip155:8453 (Base)
//   ASSET         default Base USDC
//   AMOUNT        atomic units, default 25000000 (25 USDC)
//   WINDOW_SECONDS default 86400
import { createServer } from "node:http";
import { randomBytes } from "node:crypto";

const FACILITATOR = process.env.FACILITATOR ?? "https://api.timotheia.com/api/x402";
const PAY_TO = process.env.PAY_TO;
const ARBITER = process.env.ARBITER;
if (!PAY_TO || !ARBITER) {
  console.error("PAY_TO and ARBITER env vars are required");
  process.exit(1);
}

// One-time nonces this server has issued and not yet consumed.
const pendingNonces = new Set();

function requirement() {
  const nonce = `req_${randomBytes(16).toString("hex")}`;
  pendingNonces.add(nonce);
  return {
    scheme: "escrowed-settlement",
    network: process.env.NETWORK ?? "eip155:8453",
    amount: process.env.AMOUNT ?? "25000000",
    asset: process.env.ASSET ?? "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    payTo: PAY_TO,
    maxTimeoutSeconds: 300,
    extra: {
      assetTransferMethod: "timotheia-agreement",
      paymentFlow: "escrow",
      nonce,
      arbiter: ARBITER,
      windowSeconds: Number(process.env.WINDOW_SECONDS ?? 86400),
      facilitator: FACILITATOR,
    },
  };
}

// The live facilitator predates the generic scheme name and knows this
// binding as `timotheia-agreement`; translate on facilitator calls only.
function forFacilitator(req) {
  return { ...req, scheme: "timotheia-agreement" };
}

async function facilitator(path, paymentPayload, paymentRequirements) {
  const res = await fetch(`${FACILITATOR}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ x402Version: 2, paymentPayload, paymentRequirements }),
  });
  return res.json();
}

const b64 = (obj) => Buffer.from(JSON.stringify(obj)).toString("base64");
const unb64 = (s) => JSON.parse(Buffer.from(s, "base64").toString("utf8"));

createServer(async (req, res) => {
  const send = (status, obj, headers = {}) => {
    res.writeHead(status, { "content-type": "application/json", ...headers });
    res.end(JSON.stringify(obj));
  };

  if (req.url !== "/premium-data") return send(404, { error: "not found" });

  const header = req.headers["payment-signature"];
  if (!header) {
    const required = {
      x402Version: 2,
      error: "PAYMENT-SIGNATURE header is required",
      resource: { url: `http://localhost:${process.env.PORT ?? 4021}/premium-data`, mimeType: "application/json" },
      accepts: [requirement()],
      extensions: {},
    };
    return send(402, required, { "PAYMENT-REQUIRED": b64(required) });
  }

  let payload;
  try {
    payload = unb64(header);
  } catch {
    return send(400, { error: "malformed PAYMENT-SIGNATURE header" });
  }
  const accepted = payload.accepted;
  if (accepted?.scheme !== "escrowed-settlement" || !pendingNonces.has(accepted?.extra?.nonce)) {
    return send(402, { error: "unknown or already-consumed nonce; request a fresh 402" });
  }

  // Verify = funds locked in the agreement and bound to this requirement.
  // It is NOT payout; payout is the post-window release.
  const verify = await facilitator("/verify", { ...payload, accepted: forFacilitator(accepted) }, forFacilitator(accepted));
  if (!verify.isValid) {
    return send(402, { error: `payment not valid: ${verify.invalidReason ?? "unknown"}` });
  }

  // Serve first, then settle `accept` to bind the agreement + consume nonce.
  const data = { data: "premium result", agreementId: payload.payload?.agreementId };
  const settle = await facilitator(
    "/settle",
    { ...payload, accepted: forFacilitator(accepted), payload: { ...payload.payload, step: "accept" } },
    forFacilitator(accepted),
  );
  if (!settle.success) {
    return send(502, { error: `settle failed: ${settle.errorReason ?? "unknown"}` });
  }
  pendingNonces.delete(accepted.extra.nonce);
  return send(200, data, { "PAYMENT-RESPONSE": b64(settle) });
}).listen(process.env.PORT ?? 4021, () =>
  console.log(`escrowed-settlement server on :${process.env.PORT ?? 4021}, facilitator ${FACILITATOR}`),
);
