# Scheme: `escrowed-settlement`

## Summary

`escrowed-settlement` is a payment scheme in which the client does not transfer
value to the resource server at request time. Instead, the client locks the
full amount in a neutral, non-custodial agreement (escrow) contract that is
bound to one specific payment requirement. The resource server serves the
request as soon as a facilitator verifies that the funds are locked and bound
to that requirement. The locked amount is released to `payTo` automatically
after a dispute window, unless a named third-party arbiter objects inside that
window, in which case the client is refunded after expiry.

The defining property is asymmetric recourse: after locking, the client
**cannot** unilaterally take the money back, so the server can safely serve
before payout; the server also cannot take the money early, because release
is governed by the agreement contract and the arbiter's objection right, not
by either counterparty alone.

This differs from neighbouring schemes:

| Aspect | `exact` | `auth-capture` | `batch-settlement` | `escrowed-settlement` |
| --- | --- | --- | --- | --- |
| Amount | Fixed | Up to a maximum | Per-request commitment | Fixed |
| Funds at request time | Transferred | Held / authorized | Committed, settled later in batches | Locked in a neutral agreement contract |
| Who can undo it | Nobody | Server (`void`/`refund`), client (`reclaim` after deadline) | Binding-defined | Only the named arbiter, by objecting inside the dispute window |
| Payout timing | Immediate | Capture, server-led | Later redemption | Automatic release after the dispute window |
| Trust anchor | Settlement transaction | Hold operator / facilitator | Capital or credit backing | Agreement contract + named arbiter |

`escrowed-settlement` is therefore not a rename of `auth-capture`'s `escrow`
flow: there is no server-led `capture`/`void`, no partial capture, and no
client `reclaim` escape hatch during the window. The only lifecycle decision
after locking is the arbiter's objection.

## Use Cases

- Paying an unknown agent or API for work or data where delivery is not
  instant and the buyer wants a dispute window, while the seller wants proof
  the money exists and cannot be clawed back unilaterally.
- Higher-value, low-frequency agent-to-agent payments where per-request
  finality matters more than micro-payment latency or gas cost.
- Marketplaces that name a neutral arbiter per order and want the 402
  response itself to carry the escrow terms.

It is explicitly **not** intended for tiny pay-per-call micro-payments; use
`exact` or `batch-settlement` there.

## Payment flow

The scheme uses the `escrow` payment flow (see
[x402-specification-v2.md](../../x402-specification-v2.md), section 6.1), with
one scheme-specific ordering note: the deposit leg is performed by the client
directly against the agreement contract *before* the paid retry, so the
facilitator's pre-resource check is its read-only `/verify` (is the agreement
locked and bound to this requirement?) rather than a facilitator-broadcast
settle. Resource servers MUST still run that check before executing the
resource; the core invariant — nothing executes unchecked — is preserved.

1. **Quote.** The server answers `402` with an `accepts[]` entry whose
   `scheme` is `escrowed-settlement` (fields below), including a fresh
   one-time `extra.nonce` and the `extra.arbiter` for this request.
2. **Lock.** The client creates/funds an agreement for exactly `amount` of
   `asset`, payable to `payTo`, whose sole condition is a dispute window of
   `extra.windowSeconds` that only `extra.arbiter` can exercise, bound to
   `extra.nonce`. How the agreement is created is defined by the network
   binding (`extra.assetTransferMethod`).
3. **Present.** The client retries with a `PaymentPayload` whose `accepted`
   is the chosen requirement and whose `payload` references the agreement
   (binding-defined identifier, e.g. `payload.agreementId`).
4. **Verify.** The server (via its facilitator) checks the agreement exists,
   is funded for exactly this requirement (amount, asset, `payTo`, nonce
   binding), has exactly the one arbiter-window condition, the arbiter has
   not objected, and no refund path opens before the window ends. A valid
   result means "locked and bound", **not** "paid out".
5. **Serve + accept.** The server executes the resource, then calls
   `/settle` with `payload.step: "accept"` to durably bind the agreement to
   this request and consume the nonce. The settlement response reports the
   agreement identifier; `transaction` MAY be empty if no transaction was
   broadcast by the facilitator.
6. **Release or refund.** When the window ends without an arbiter objection,
   the amount is released to `payTo` (by a keeper, by anyone the binding
   allows, or via `/settle` with `payload.step: "release"`). If the arbiter
   objected inside the window, the client is refunded after expiry
   (`payload.step: "refund"` where the binding relays it).

Steps 6's release/refund are scheme lifecycle operations outside the HTTP
request, analogous to `auth-capture`'s later lifecycle settles; a binding MAY
run them out of band instead of relaying them through the facilitator.

## `PaymentRequirements`

Core fields follow `PaymentRequirements` in
[x402-specification-v2.md](../../x402-specification-v2.md#5-types). The
scheme-specific `extra` fields are:

| Field | Type | Required | Description |
| --- | --- | --- | --- |
| `extra.assetTransferMethod` | `string` | Yes | Agreement mechanism, e.g. `timotheia-agreement` (see the EVM binding). |
| `extra.paymentFlow` | `string` | Yes | MUST be `"escrow"`. |
| `extra.nonce` | `string` | Yes | Fresh one-time value per request (8–64 chars, `[A-Za-z0-9_-]`). A server MUST NOT accept the same nonce twice. |
| `extra.arbiter` | `string` | Yes | Address of the only party that may object during the window. MUST NOT be the payer or `payTo`. |
| `extra.windowSeconds` | `number` | No | Dispute-window length requested by the server. Bindings define a default and a maximum. |
| `extra.maxWindowSeconds` | `number` | No | Upper bound the server accepts, when the client may choose the window. |
| `extra.agreementContract` | `string` | No | Agreement contract the lock must be created on, when the binding has more than one. |
| `extra.facilitator` | `string` | No | HTTPS base URL of a facilitator that can verify/settle this requirement, when not discoverable otherwise. |
| `extra.resource` | `string` | No | Opaque server reference echoed into the agreement terms, where the binding supports it. |

Example (Base, USDC, Timotheia binding):

```json
{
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
    "windowSeconds": 86400,
    "agreementContract": "0x6d2497adD067d06490b6D9Ed2a1F80710b4Ec404",
    "facilitator": "https://api.timotheia.com/api/x402"
  }
}
```

## `PaymentPayload`

`payload` is binding-defined but MUST contain the agreement identifier and,
for lifecycle settles, the step:

```json
{
  "x402Version": 2,
  "accepted": { "scheme": "escrowed-settlement", "network": "eip155:8453", "...": "..." },
  "payload": { "agreementId": "12345" }
}
```

Lifecycle settles add `"step": "accept" | "release" | "refund"` to `payload`.
Facilitators MUST distinguish steps from payload content, per the core spec's
multiple-settle rule, and MUST reject an unknown step.

## Verification

A facilitator verifying an `escrowed-settlement` payload MUST check, against
the agreement contract (not merely against client-supplied data):

1. The agreement exists on `network` and is funded with at least `amount` of
   `asset` (bindings SHOULD require exactly `amount`).
2. The agreement pays `payTo` and is bound to `extra.nonce` (e.g. via a terms
   hash), so it cannot be replayed against a different requirement.
3. The agreement has exactly one release condition: a dispute window of the
   agreed length that only `extra.arbiter` can exercise.
4. The arbiter is neither the payer nor `payTo`, and has not objected.
5. No refund or client-reclaim path can execute before the window ends; any
   expiry refund opens only after the window (plus binding-defined margin).
6. The nonce has not already been consumed by an earlier `accept`.

`isValid: true` MUST only be returned when all checks pass. It asserts the
funds are locked and bound; it MUST NOT be presented to the server or client
as payout finality.

## Settlement

- `accept` (in-request, after the resource executes): durably binds the
  agreement to the request and consumes the nonce. Idempotent per agreement:
  repeating `accept` for the same agreement and nonce MUST return the same
  outcome rather than double-binding.
- `release` (after the window, no objection): pays `payTo`. MAY be triggered
  by a keeper or any caller the binding permits; facilitators relaying it
  MUST first re-check that the window ended and no objection was recorded.
- `refund` (after expiry following an objection): returns the amount to the
  payer.

The `SettleResponse` SHOULD carry the agreement identifier in
`extensions` or binding-defined `extra`, and `amount` as the locked amount.

## Security considerations

- **Replay.** The one-time `extra.nonce` plus the agreement's terms binding
  prevents one lock from satisfying two requirements; servers MUST also
  consume the nonce at `accept` and reject reuse.
- **Arbiter trust.** The arbiter is the single trusted decision-maker during
  the window. Servers MUST name an arbiter the client can identify before
  locking; clients SHOULD refuse requirements whose arbiter is the server,
  the payer, or an address they cannot attribute. This scheme does not
  remove trust — it concentrates it in a named party instead of either
  counterparty.
- **Window length.** Too short a window makes the objection right nominal;
  too long delays seller payout. Bindings MUST publish a maximum
  (`extra.maxWindowSeconds` in `/supported`) and reject windows above it.
- **Authorization scope.** The client's lock authorizes exactly `amount` to
  `payTo` under the stated condition; facilitators MUST NOT be able to
  redirect, partially capture, or accelerate release.
- **Settlement atomicity.** Release and refund are mutually exclusive
  terminal states of one agreement; a binding MUST guarantee the amount is
  paid out at most once, to exactly one of `payTo` or the payer.
- **Facilitator honesty.** Verification reads contract state; a facilitator
  that lies about `isValid` can cause a server to serve unpaid. Servers that
  cannot tolerate this SHOULD verify onchain themselves or use a facilitator
  they trust, as with other schemes.

## Appendix

### Network requirements

Every `escrowed-settlement` network binding MUST specify:

1. **Agreement mechanism** — the contract/program, how an agreement is
   created and funded, and its identifier format.
2. **Terms binding** — how `extra.nonce` and the requirement fields are bound
   into the agreement so verification can check them onchain.
3. **Window semantics** — default/maximum window, when it starts, and how an
   objection is recorded.
4. **Verification rules** — the exact onchain checks behind `/verify`.
5. **Lifecycle operations** — who may trigger `accept`/`release`/`refund`,
   and which the facilitator relays versus runs out of band.
6. **Expiry/refund timing** — the earliest refund moment relative to the
   window end.
7. **Fees** — any protocol or facilitator fee, and who pays gas for each leg.

### Network bindings

- [`scheme_escrowed_settlement_evm.md`](./scheme_escrowed_settlement_evm.md)
  — EVM, `timotheia-agreement` asset transfer method (reference binding,
  live facilitator).

### Related schemes

[`exact`](../exact/scheme_exact.md) — value transfers immediately per request.

[`auth-capture`](../auth-capture/scheme_auth_capture.md) — server-led hold,
capture, void, and refund up to a client-authorized maximum.

[`batch-settlement`](../batch-settlement/scheme_batch_settlement.md) —
commitments accepted immediately, redeemed later in batches.

## Version History

| Version | Date | Changes | Authors |
| --- | --- | --- | --- |
| v1.0 | 2026-12-22 | Initial proposal | @thisALL |
