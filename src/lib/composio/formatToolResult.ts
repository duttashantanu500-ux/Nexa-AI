/**
 * Format Composio tool results for chat — real content, no secrets, no tool names.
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
  for (const nest of ["data", "result", "response_data", "response", "payload"]) {
    if (o[nest] && typeof o[nest] === "object") {
      const inner = digArray(o[nest], keys);
      if (inner) return inner;
    }
  }
  return null;
}

function str(v: unknown, max = 140): string {
  if (v == null) return "";
  return String(v).replace(/\s+/g, " ").trim().slice(0, max);
}

function emailLabel(item: unknown, index: number): string {
  if (!item || typeof item !== "object") {
    return `${index + 1}. ${str(item, 100) || "(empty)"}`;
  }
  const o = item as Record<string, unknown>;
  const payload =
    o.message && typeof o.message === "object"
      ? (o.message as Record<string, unknown>)
      : o;
  const subject =
    str(payload.subject || payload.Subject || o.subject, 90) || "(no subject)";
  const from = str(
    payload.from ||
      payload.From ||
      payload.sender ||
      o.from,
    50
  );
  const date = str(
    payload.date || payload.internalDate || payload.received_at || o.date,
    28
  );
  const snippet = str(
    payload.snippet || payload.preview || payload.body || o.snippet,
    80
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
  const name =
    o.name ||
    o.title ||
    o.subject ||
    o.fullName ||
    o.email ||
    o.snippet ||
    o.text ||
    o.caption ||
    o.id;
  const extra =
    o.email && o.name
      ? String(o.email)
      : o.from || o.channel || o.status || o.username;
  const main = name != null ? String(name).slice(0, 100) : `Item ${index + 1}`;
  return extra
    ? `${index + 1}. ${main} — ${String(extra).slice(0, 60)}`
    : `${index + 1}. ${main}`;
}

function looksLikeEmailList(items: unknown[]): boolean {
  return items.slice(0, 3).some((it) => {
    if (!it || typeof it !== "object") return false;
    const o = it as Record<string, unknown>;
    return Boolean(
      o.subject ||
        o.Subject ||
        o.snippet ||
        (o.message && typeof o.message === "object")
    );
  });
}

export function formatToolResult(result: unknown): string {
  try {
    if (result == null) return "No data returned from the connected app.";
    if (typeof result === "string") return result.slice(0, 2000);

    const root = result as Record<string, unknown>;
    const data = (root.data ?? root.result ?? root.response_data ?? root) as Record<
      string,
      unknown
    >;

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

    let items =
      digArray(result, listKeys) || digArray(data, listKeys) || null;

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
      const keys = Object.keys(data).filter(
        (k) => !/token|secret|password|key|auth|cookie/i.test(k)
      );
      if (!keys.length) return "The app responded, but there was nothing to show.";
      const scalars = keys
        .map((k) => {
          const v = data[k];
          if (v == null || typeof v === "object") return null;
          return `${k.replace(/_/g, " ")}: ${String(v).slice(0, 80)}`;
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
