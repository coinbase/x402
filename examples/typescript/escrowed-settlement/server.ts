import { createHash } from "node:crypto";
import { createServer } from "node:http";

// Stub: replace with a read against the agreement contract / provider API.
async function verifyAgreement(dealId: string): Promise<boolean> {
  return dealId.startsWith("deal_");
}

const server = createServer(async (req, res) => {
  const dealId = req.headers["x-escrow-deal-id"];
  if (typeof dealId !== "string" || !(await verifyAgreement(dealId))) {
    res.writeHead(402, { "content-type": "application/json" });
    res.end(
      JSON.stringify({
        x402Version: 2,
        accepts: [{ scheme: "exact", network: "base", maxAmountRequired: "5000000" }],
        extensions: {
          "escrowed-settlement": {
            info: {
              required: false,
              minAmount: "5",
              releaseConditions: ["arbiter-attest", "optimistic"],
              disputeWindowHours: 24,
              agreementUrlTemplate: "https://timotheia.com/agreement/{dealId}",
            },
          },
        },
      }),
    );
    return;
  }
  const body = JSON.stringify({ result: "delivered", dealId });
  res.writeHead(200, {
    "content-type": "application/json",
    "x-content-hash": createHash("sha256").update(body).digest("hex"),
  });
  res.end(body);
});

server.listen(4021, () => console.log("escrowed-settlement server on :4021"));
