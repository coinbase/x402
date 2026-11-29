# Research Brief x402

A pay-per-call x402 API that returns cited, structured research briefs.

- Live endpoint: https://research-brief-x402.lengrowth.workers.dev
- Price: 0.01 USDC per call via x402 on Base (eip155:8453)
- Asset: USDC on Base
- Response: structured brief with a source URL attached to each claim

## Usage

1. Request the endpoint; it replies HTTP 402 with an x402 v1 challenge.
2. Pay 0.01 USDC on Base to the advertised `payTo` address.
3. Replay the request with the payment proof header to receive the brief.

## Why

Agents and humans need quick, citation-backed research without a subscription. This service is metered per call and settles in USDC on Base.
