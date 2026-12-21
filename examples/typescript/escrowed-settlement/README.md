# Escrowed Settlement Example

Reference client/server for the `escrowed-settlement` extension
(`specs/extensions/escrowed-settlement.md`).

- `server.ts` — answers `402` with the extension for orders of $5+,
  verifies the funded agreement id on retry, returns the result with its
  content hash.
- `client.ts` — reads the 402, creates/funds an escrow agreement with the
  provider API, retries with `dealId`, attests the response hash to
  release funds.

No funds move in this example unless you point it at a live provider with
a funded wallet; the agreement calls are stubbed behind
`createAgreement` / `verifyAgreement` / `attest` so the wire shape can be
reviewed without a wallet.
