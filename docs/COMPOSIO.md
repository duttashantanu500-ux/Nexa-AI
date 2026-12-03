# Composio integration (Nexa)

Nexa uses **Composio as the only third-party app integration provider** for marketplace connections.

## Environment

```
COMPOSIO_API_KEY=your_project_api_key
```

- Server-only. Never expose to the browser, client bundles, or LLM prompts.
- One project key serves all Nexa users; connected accounts are isolated by Composio `userId` (= Nexa user id).

## Connection limit

Plan limits:

- **Free:** 5 fully connected accounts.
- **Pro:** Unlimited Nexa connection slots, subject to Composio/provider availability.

Each distinct connected-account ID consumes one slot, including multiple accounts from the same toolkit (for example, two Gmail accounts). Repeated provider rows with the same account ID are de-duplicated. Pending, failed, expired, disabled, or disconnected accounts do not consume slots. Account listing follows Composio's `next_cursor` until all pages are read; pagination failures reject new connections rather than undercounting usage.

Enforced server-side by `POST /api/composio/connect` using the plan limits in `src/lib/plans.ts` and `assertCanAddConnection`. If the provider account list cannot be verified, a new connection is rejected rather than bypassing the limit.

## APIs

| Route | Purpose |
|-------|--------|
| `GET /api/composio/toolkits` | Catalogue (search, logos from Composio) |
| `GET /api/composio/connections` | User's connected accounts + slot usage |
| `POST /api/composio/connect` | Start authorize / Connect Link |
| `POST /api/composio/disconnect` | Delete account (ownership-checked) |
| `POST /api/composio/execute` | Real tool execution |

## Billing note

Composio usage (tool calls, OAuth) is billed against the **Nexa project** API key, not automatically per end customer. Monitor usage in the Composio dashboard and set alerts. Do not assume silent per-seat Composio charges to end users unless a separate commercial arrangement is configured.

## Native connectors

Legacy native OAuth paths (Notion/Slack/Buffer/HubSpot/Ideogram) are superseded by the Composio marketplace UI. Prefer Composio for exernal apps. Local data and Vault remain first-party Nexa features.
