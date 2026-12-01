/**
 * AI Employee Builder LLM call — multi-provider with local fallback.
 * Supports create (new hire) and edit (existing employee) modes.
 * Product loop: connect apps → hire AI employee → run work → Work Board results.
 */
import { registryCatalogForPrompt } from "./validate";
import { callOpenAICompat, callGemini, callOllama } from "./modelClients";
import {
  formatLiveOptionsForPrompt,
  type LiveAccountOptions,
} from "./liveAccountOptions";

const OFF_TOPIC_CREATE =
  "I hire and shape AI employees for real work on your connected apps.\n\n" +
  "Describe a role, for example:\n" +
  "• Research assistant that saves notes to Notion\n" +
  "• Inbox helper that checks Gmail\n" +
  "• Ops employee that posts updates to Slack\n\n" +
  "What should this employee own?";

const OFF_TOPIC_EDIT =
  "I update this AI employee — schedule, apps, steps, or purpose.\n\n" +
  "Try:\n" +
  "• Run every weekday at 9 AM\n" +
  "• Add a Slack update step\n" +
  "• Change the Notion destination\n\n" +
  "What should change?";

function getApiKey(...names: string[]): string | null {
  for (const name of names) {
    const raw = process.env[name];
    if (raw && raw.trim()) return raw.trim();
  }
  return null;
}

function connectionSummary(
  connections?:_string": 