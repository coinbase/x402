# Extension: `escrowed-settlement`

## Summary

The `escrowed-settlement` extension lets a resource server offer payment
through an escrow agreement instead of immediate settlement: the client's
funds are locked in a smart contract, released when delivery is attested
(or after an optimistic dispute window), and refunded if the agreement
expires unreleased. This covers orders where the client does not yet trust
the server to deliver — e.g. agent-to-agent work priced above micro-payment
range — while keeping the plain `exact` scheme for small, trusted calls.

The escrow provider is not specified by this extension. Any agreement
contract that can lock funds, release on attestation, and refund after
expiry conforms; [Timotheia](https://timotheia.com/) is a reference
implementation (`timotheia-agreement`).

---

## `PaymentRequired`

Server advertises escrow as an alternative to immediate payment:

```json
{
  "extensions": {
    "escrowed-settlement": {
      "info": {
        "required": false,
        "minAmount": "5",
        "releaseConditions": ["arbiter-attest", "optimistic"],
        "disputeWindowHours": 24,
        "agreementUrlTemplate": "https://timotheia.com/agreement/{dealId}"
      },
      "schema": {
        "$schema": "https://json-schema.org/draft/2020-12/schema",
        "type": "object",
        "properties": {
          "required": { "type": "boolean" },
          "minAmount": { "type": "string" },
          "releaseConditions": {
            "type": "array",
            "items": { "enum": ["arbiter-attest", "optimistic", "confirmed-with-cooling"] }
          },
          "disputeWindowHours": { "type": "number" },
          "agreementUrlTemplate": { "type": "string" },
          "dealId": { "type": "string" }
        },
        "required": ["required"]
      }
    }
  }
}
```

---

## `PaymentPayload`

Client echoes the extension with the escrow agreement it funded:

```json
{
  "extensions": {
    "escrowed-settlement": {
      "info": {
        "required": false,
        "dealId": "deal_01J...",
        "releaseConditions": ["arbiter-attest"]
      }
    }
  }
}
```

The server MUST verify, before delivering, that the named agreement is
funded for at least the quoted amount, names the server as payee, and has
not expired. Verification is a read against the agreement contract or the
provider's public API; the server never takes custody of the funds.

---

## Settlement Semantics

1. **Fund**: client locks funds in the agreement; the 402 retry carries
   `dealId` instead of an immediate-settlement authorization.
2. **Deliver**: server returns the resource plus a content hash of the
   response, so delivery is attestable.
3. **Release**: the named arbiter attests delivery, or the optimistic
   dispute window passes without objection; the contract releases to the
   server.
4. **Refund**: if the agreement expires unreleased, anyone can refund the
   client. A server that never delivers cannot keep the funds.

## When Not To Use

Tiny pay-per-call micro-payments: use the `exact` scheme. Escrow adds a
locking transaction and a release step; it pays off when the order value
or counterparty risk justifies them (reference threshold: $5+).

## Reference Example

`examples/typescript/escrowed-settlement/` contains a minimal server that
answers `402` with this extension for orders of $5+ and a client that
funds an agreement, retries with `dealId`, and attests the response hash.
