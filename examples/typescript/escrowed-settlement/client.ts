// Stub: replace with the escrow provider SDK (create + fund agreement).
async function createAgreement(amountUsd: string): Promise<string> {
  console.log(`funding escrow agreement for $${amountUsd} (stub)`);
  return "deal_example_001";
}
async function attest(dealId: string, contentHash: string): Promise<void> {
  console.log(`attesting delivery for ${dealId}: ${contentHash} (stub)`);
}

const first = await fetch("http://localhost:4021/work");
if (first.status !== 402) throw new Error(`expected 402, got ${first.status}`);
const paymentRequired = (await first.json()) as {
  extensions: Record<string, { info: { minAmount: string } }>;
};
const escrow = paymentRequired.extensions["escrowed-settlement"].info;

const dealId = await createAgreement(escrow.minAmount);
const retry = await fetch("http://localhost:4021/work", {
  headers: { "x-escrow-deal-id": dealId },
});
if (!retry.ok) throw new Error(`retry failed: ${retry.status}`);
await attest(dealId, retry.headers.get("x-content-hash") ?? "");
console.log("released:", await retry.text());
