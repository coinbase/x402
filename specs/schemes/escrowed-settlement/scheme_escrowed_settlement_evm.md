# Scheme: `escrowed-settlement` EVM (`timotheia-agreement`)

## Summary

This is the reference EVM binding for
[`escrowed-settlement`](./scheme_escrowed_settlement.md), using
`extra.assetTransferMethod: "timotheia-agreement"`. The client locks the
chain's stablecoin in a Timotheia agreement contract; the only condition is a
dispute window that only the named arbiter can exercise. A live facilitator
implements this binding today under the scheme name `timotheia-agreement`
(the older name `bull-agreement` is also accepted by that facilitator);
this document proposes standardising the same mechanics under the generic
`escrowed-settlement` scheme name, with `timotheia-agreement` as the asset
transfer method. Until facilitators advertise the generic name, clients and
servers interoperate with the live facilitator by translating
`scheme: "escrowed-settlement"` + `extra.assetTransferMethod:
"timotheia-agreement"` to `scheme: "timotheia-agreement"` on facilitator
calls, as the reference examples in this directory do.

- Facilitator: `https://api.timotheia.com/api/x402`
  (`GET /supported`, `POST /verify`, `POST /settle`, `POST /prepare`)
- Protocol fee: 0% (network gas only, paid by whoever sends each transaction)
- Maximum dispute window: 604800 seconds (7 days), advertised per kind in
  `/supported` as `extra.maxWindowSeconds`

Supported networks are whatever `GET /supported` lists; at the time of
writing:

| Network | Asset | Agreement contract |
| --- | --- | --- |
| `eip155:8453` (Base) | USDC `0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913` | `0x6d2497adD067d06490b6D9Ed2a1F80710b4Ec404` |
| `eip155:4663` (Robinhood Chain) | USDG `0x5fc5360D0400a0Fd4f2af552ADD042D716F1d168` | `0x68EA365B103f98392B1e5Be9f38d4AD47B5178Ed` |
| `eip155:5042` (Arc) | USDC `0x3600000000000000000000000000000000000000` | `0x502035b1d7951e7827aDD7e7FCbfCbbafa3f77cA` |
| `eip155:99901` (Elysium) | USDC `0xb47c4C8F73F009CC0C0d3f92B388d13E293F0B65` | `0xCF509c2eABBdf00870D731523cdC5469274d8C65` |

Asset amounts are atomic units (6 decimals for the stablecoins above).
Clients MUST read `/supported` rather than hard-coding this table; the table
is a snapshot, `/supported` is authoritative.

## Payment header payload

The server's `402` response carries the requirement described in the scheme
overview, with `extra.nonce` (fresh, one-time, 8–64 chars
`[A-Za-z0-9_-]`, never accepted twice), `extra.arbiter` (a third wallet —
not the payer, not `payTo`), and optionally `extra.windowSeconds`,
`extra.maxWindowSeconds`, and `extra.resource`.

The client locks funds before retrying:

1. `POST https://api.timotheia.com/api/x402/prepare` with
   `{ "payer": "0x…", "paymentRequirements": { … } }` returns the
   `approve` + `createAgreement` transactions (each with its `chainId`) and
   a `PAYMENT-SIGNATURE` payload template
   `{ x402Version: 2, accepted, payload: { agreementId } }`.
2. The client sends those transactions from its own wallet (it needs a
   little of the network's gas token besides the stablecoin). The
   facilitator never holds the client's key or funds; the agreement
   contract does.
3. The client retries the resource request with the payment payload naming
   the created `agreementId`.

```json
{
  "x402Version": 2,
  "accepted": {
    "scheme": "escrowed-settlement",
    "network": "eip155:8453",
    "amount": "25000000",
    "asset": "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    "payTo": "0x209693Bc6afc0C5328bA36FaF03C514EF312287C",
    "maxTimeoutSeconds": 300,
    "extra": {
      "assetTransferMethod": "timotheia-agreement",
      "paymentFlow": "escrow",
      "nonce": "req_7d5d747be160e280504c099d984bcfe0",
      "arbiter": "0x857b06519E91e3A54538791bDbb0E22373e36b66",
      "windowSeconds": 86400
    }
  },
  "payload": { "agreementId": "12345" }
}
```

A buyer whose funds sit on a different chain first bridges to the seller's
chain and stablecoin, then locks as above; the scheme and requirement are
unchanged. Bridging is out of scope for this binding.

## Verification

`POST /verify` with the standard `{ x402Version, paymentPayload,
paymentRequirements }` body checks onchain, on the network the requirement
names, that:

- the agreement exists and was created for exactly this `extra.nonce`
  (terms-hash binding);
- it pays `payTo` in exactly this `asset` and `amount`;
- it has exactly one condition — a dispute window only `extra.arbiter` can
  use — and the arbiter has not objected;
- a refund is only possible long after the window ends, so the payer cannot
  reclaim during the window.

`isValid: true` means the amount is locked and bound to this request. It
does not mean `payTo` has been paid; payout happens at release.

## Settlement

- `accept`: after serving, the server calls `POST /settle` with the payment
  payload plus `payload.step: "accept"` (facilitators that predate the
  generic scheme name accept the plain payload for this step). This binds
  the agreement to the request and consumes the nonce.
- `release`: when the window ends without an arbiter objection, `payTo` is
  paid automatically by a keeper, or explicitly via `POST /settle` with
  `payload.step: "release"` (sent as `extra.step: "release"` to the current
  facilitator).
- `refund`: if the arbiter objected inside the window, the payer is
  refunded after expiry.

## Appendix

### Reference examples

Minimal, dependency-free client and server examples that speak this binding
against the live facilitator (with the scheme-name translation described
above) live alongside this spec:

- [`examples/server.mjs`](./examples/server.mjs) — issues the `402`
  requirement, verifies the lock, serves, and settles `accept`.
- [`examples/client.mjs`](./examples/client.mjs) — reads the `402`, asks
  the facilitator to prepare the lock transactions, and retries with the
  agreement id once the client has sent them from its own wallet.

### Trust model

Funds are held by the agreement contract, never by the facilitator or the
resource server. The named arbiter is trusted to object only for genuine
non-delivery during the window; neither counterparty can move the funds
alone during the window, and after it the contract releases to `payTo`
without further consent.

## Version History

| Version | Date | Changes | Authors |
| --- | --- | --- | --- |
| v1.0 | 2026-12-22 | Initial proposal | @thisALL |
