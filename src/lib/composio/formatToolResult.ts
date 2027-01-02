/**
 * Format Composio tool results for chat — real content, no secrets, no tool names.
 * Handles nested Gmail-style fields where subject/from are objects or header arrays.
 */

function asArray(v: unknown): unknown[] | null {
  return Array.isArray(v) ? v : null;
}

function digArray(root: unknown, keys: string[]): unknown[] | null {
  if (!root || typeof root !== "object") return null;
  const o = root as Record<string, unknown>;
  for (const k of keys) {
    const arr = asArray(o[k]);
    if (arr && arr.length) return arr;
  }
  for (const nest of ["data", "result", "response_data", "response", "payload", "body"]) {
    if (o[nest] && typeof o[nest] === "object") {
      const inner = digArray(o[nest], keys);
      if (inner) return inner;
    }
  }
  return null;
}

/** Pull a readable string out of scalars OR nested objects (Gmail subject/from). */
function deepStr(v: unknown, max = 140): string {
  if (v == null) return "";
  if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") {
    return String(v).replace(/\s+/g, " ").trim().slice(0, max);
  }
  if (Array.isArray(v)) {
    // Header list: [{ name: "Subject", value: "..." }]
    for (const item of v) {
      if (item && typeof item === "object") {
        const o = item as Record<string, unknown>;
        const name = String(o.name || o.key || "").toLowerCase();
        if (name === "subject" || name === "from" || name === "date") {
          const got = deepStr(o.value ?? o.text ?? o.data, max);
          if (got) return got;
        }
      }
    }
    const parts = v
      .map((x) => deepStr(x, Math.min(max, 80)))
      .filter(Boolean);
    return parts.join(", ").slice(0, max);
  }
  if (typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of [
      "value",
      "text",
      "name",
      "email",
      "address",
      "displayName",
      "display_name",
      "subject",
      "title",
      "label",
      "stringValue",
    ]) {
      if (o[k] != null && typeof o[k] !== "object") {
        const got = deepStr(o[k], max);
        if (got) return got;
      }
    }
    // email object: { name, email }
    if (o.email || o.address) {
      const name = deepStr(o.name || o.displayName, 40);
      const email = deepStr(o.email || o.address, 60);
      return (name ? `${name} <${email}>` : email).slice(0, max);
    }
  }
  return "";
}

function headerValue(obj: Record<string, unknown>, headerName: string): string {
  const headers = obj.headers || obj.payload_headers || obj.PayloadHeaders;
  if (!Array.isArray(headers)) return "";
  const want = headerName.toLowerCase();
  for (const h of headers) {
    if (!h || typeof h !== "object") continue;
    const o = h as Record<string, unknown>;
    if (String(o.name || o.key || "").toLowerCase() === want) {
      return deepStr(o.value ?? o.text, 120);
    }
  }
  return "";
}

function emailLabel(item: unknown, index: number): string {
  if (!item || typeof item !== "object") {
    return `${index + 1}. ${deepStr(item, 100) || "(empty)"}`;
  }
  const o = item as Record<string, unknown>;
  const payload =
    o.message && typeof o.message === "object"
      ? (o.message as Record<string, unknown>)
      : o.payload && typeof o.payload === "object"
        ? (o.payload as Record<string, unknown>)
        : o;

  let subject =
    deepStr(payload.subject ?? payload.Subject ?? o.subject ?? o.Subject, 90) ||
    headerValue(payload, "Subject") ||
    headerValue(o, "Subject");
  if (!subject || subject === "[object Object]") subject = "(no subject)";

  let from =
    deepStr(
      payload.from ??
        payload.From ??
        payload.sender ??
        payload.from_email ??
        o.from ??
        o.sender,
      60
    ) || headerValue(payload, "From") || headerValue(o, "From");

  let date = deepStr(
    payload.date ??
      payload.Date ??
      payload.internalDate ??
      payload.received_at ??
      payload.receivedAt ??
      o.date,
    32
  );
  if (/^\d{10,13}$/.test(date)) {
    const n = Number(date);
    const ms = n < 1e12 ? n * 1000 : n;
    try {
      date = new Date(ms).toISOString().slice(0, 10);
    } catch {
      /* keep raw */
    }
  }

  const snippet = deepStr(
    payload.snippet ?? payload.preview ?? payload.body_preview ?? o.snippet,
    90
  );

  const bits = [subject];
  if (from) bits.push(`from ${from}`);
  if (date) bits.push(date);
  let line = `${index + 1}. ${bits.join(" · ")}`;
  if (snippet) line += `\n   ${snippet}`;
  return line;
}

function genericLabel(item: unknown, index: number): string {
  if (item == null) return `${index + 1}. (empty)`;
  if (typeof item === "string") return `${index + 1}. ${item.slice(0, 120)}`;
  if (typeof item !== "object") return `${index + 1}. ${String(item).slice(0, 120)}`;
  const o = item as Record<string, unknown>;
  const main =
    deepStr(
      o.name ??
        o.title ??
        o.subject ??
        o.fullName ??
        o.email ??
        o.snippet ??
        o.text ??
        o.caption ??
        o.id,
      100
    ) || `Item ${index + 1}`;
  const extra = deepStr(
    o.email && o.name ? o.email : o.from ?? o.channel ?? o.status ?? o.username,
    60
  );
  return extra ? `${index + 1}. ${main} — ${extra}` : `${index + 1}. ${main}`;
}

function looksLikeEmailList(items: unknown[]): boolean {
  return items.slice(0, 5).some((it) => {
    if (!it || typeof it !== "object") return false;
    const o = it as Record<string, unknown>;
    return Boolean(
      o.subject ||
        o.Subject ||
        o.snippet ||
        o.threadId ||
        o.thread_id ||
        (o.message && typeof o.message === "object") ||
        (Array.isArray(o.headers) &&
          o.headers.some(
            (h: any) =>
              h &&
              /subject|from/i.test(String(h.name || ""))
          ))
    );
  });
}

export function formatToolResult(result: unknown): string {
  try {
    if (result == null) return "No data returned from the connected app.";
    if (typeof result === "string") {
      if (/\[object Object\]/i.test(result)) {
        return "Got data from the app, but it could not be displayed cleanly. Try again.";
      }
      return result.slice(0, 2000);
    }

    const root = result as Record<string, unknown>;
    const data = (root.data ??
      root.result ??
      root.response_data ??
      root) as Record<string, unknown>;

    const listKeys = [
      "messages",
      "emails",
      "channels",
      "items",
      "files",
      "events",
      "repos",
      "repositories",
      "issues",
      "tasks",
      "boards",
      "contacts",
      "pages",
      "results",
      "data",
      "threads",
      "posts",
      "media",
      "mail",
    ];

    let items = digArray(result, listKeys) || digArray(data, listKeys) || null;

    if (Array.isArray(data)) items = data;
    if (Array.isArray(result)) items = result as unknown[];

    if (items && items.length) {
      const isMail = looksLikeEmailList(items);
      const lines = items
        .slice(0, 10)
        .map((it, i) => (isMail ? emailLabel(it, i) : genericLabel(it, i)));
      const more =
        items.length > 10 ? `\n…and ${items.length - 10} more.` : "";
      const header = isMail
        ? `Latest ${Math.min(items.length, 10)} email${items.length === 1 ? "" : "s"}:`
        : `Found ${items.length}:`;
      return `${header}\n${lines.join("\n")}${more}`;
    }

    if (data && typeof data === "object") {
      // Never dump raw settings blobs (display_url, enabled, etc.)
      if (
        "display_url" in data ||
        "displayUrl" in data ||
        "enabled" in data ||
        "restrictToContacts" in data
      ) {
        return "Got settings from the app. Ask to list your latest emails or search a topic.";
      }
      const keys = Object.keys(data).filter(
        (k) => !/token|secret|password|key|auth|cookie|url|enabled|restrict/i.test(k)
      );
      if (!keys.length) return "The app responded, but there was nothing to show.";
      const scalars = keys
        .map((k) => {
          const v = data[k];
          const s = deepStr(v, 80);
          if (!s) return null;
          return `${k.replace(/_/g, " ")}: ${s}`;
        })
        .filter(Boolean)
        .slice(0, 8);
      if (scalars.length) return scalars.join("\n");
      return "Got a response from the connected app.";
    }

    return "Done.";
  } catch {
    return "Got a response from the connected app.";
  }
}
