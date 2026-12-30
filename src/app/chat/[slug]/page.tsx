"use client";

import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppShell } from "@/components/AppShell";
import { loadOperatorState } from "@/lib/operatorStore";
import { authHeaders } from "@/lib/authHeaders";
import {
  LAUNCH_INTEGRATIONS,
  getLaunchIntegration,
  normalizeLaunchSlug,
} from "@/lib/composio/launchIntegrations";
import {
  loadConnectorThread,
  saveConnectorThread,
  type ConnectorChatMessage,
} from "@/lib/connectorChatStore";
import { crmConnectorPrompt, getCrmAction, isCrmConnector } from "@/lib/nexa/crmConnectors";
import { aiConnectorPrompt, getAiAction, isAiConnector } from "@/lib/nexa/aiConnectors";
import { getSocialAction, isSocialConnector, socialConnectorPrompt } from "@/lib/nexa/socialConnectors";
import { developerConnectorPrompt, getDeveloperAction, isDeveloperConnector } from "@/lib/nexa/developerConnectors";
import { getProductivityAction, isProductivityConnector, productivityConnectorPrompt } from "@/lib/nexa/productivityConnectors";
import { communicationConnectorPrompt, getCommunicationAction, isCommunicationConnector } from "@/lib/nexa/communicationConnectors";
import { getMarketingAction, isMarketingConnector, marketingConnectorPrompt } from "@/lib/nexa/marketingConnectors";
import { customerSupportConnectorPrompt, getCustomerSupportAction, isCustomerSupportConnector } from "@/lib/nexa/customerSupportConnectors";
import { ecommerceConnectorPrompt, getEcommerceAction, isEcommerceConnector } from "@/lib/nexa/ecommerceConnectors";
import { dataFormsConnectorPrompt, getDataFormsAction, isDataFormsConnector } from "@/lib/nexa/dataFormsConnectors";

type TempAttachment = {
  name: string;
  mime: string;
  size: number;
  dataUrl: string;
  file: File;
  text?: string;
};

function uid() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;
}

function latestInstagramCaption(messages: ConnectorChatMessage[]): string {
  const latest = [...messages].reverse().find((item) => item.role === "assistant");
  if (!latest) return "";
  const captionMatch = latest.content.match(
    /(?:^|\n)\s*\*{0,2}Caption(?: draft)?\*{0,2}\s*[:：-]\s*([\s\S]*?)(?=\n\s*\*{0,2}(?:Hashtags|Alt text|Notes|CTA)\*{0,2}\s*[:：-]|$)/i
  );
  const hashtagMatch = latest.content.match(
    /(?:^|\n)\s*\*{0,2}Hashtags\*{0,2}\s*[:：-]\s*([\s\S]*?)(?=\n\s*\*{0,2}(?:Alt text|Notes|CTA)\*{0,2}\s*[:：-]|$)/i
  );
  const caption = (captionMatch?.[1] || "").trim();
  const tags = (hashtagMatch?.[1] || "").match(/#[\p{L}\p{N}_]+/gu) || [];
  const missingTags = [...new Set(tags)].filter((tag) => !caption.includes(tag));
  return [caption, missingTags.join(" ")].filter(Boolean).join("\n\n").slice(0, 2200);
}

function latestInstagramAltText(messages: ConnectorChatMessage[]): string {
  const latest = [...messages].reverse().find((item) => item.role === "assistant");
  if (!latest) return "";
  const match = latest.content.match(
    /(?:^|\n)\s*\*{0,2}Alt text\*{0,2}\s*[:：-]\s*([\s\S]*?)(?=\n\s*\*{0,2}(?:Notes|CTA)\*{0,2}\s*[:：-]|$)/i
  );
  return (match?.[1] || "").trim().slice(0, 1000);
}

export default function ConnectorChatPage() {
  const params = useParams();
  const router = useRouter();
  const slug = normalizeLaunchSlug(String(params?.slug || ""));
  const meta = getLaunchIntegration(slug);
  const name = meta?.name || slug;

  const [userId, setUserId] = useState("");
  const [ready, setReady] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [messages, setMessages] = useState<ConnectorChatMessage[]>([]);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [attachments, setAttachments] = useState<TempAttachment[]>([]);
  const [error, setError] = useState("");
  const [needsActivityReview, setNeedsActivityReview] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const systemHint = useMemo(() => {
    return (
      `You are the Nexa assistant for the "${name}" app connection only. ` +
      `Help the user with tasks related to ${name}. ` +
      `Do not claim actions were executed unless a real tool run happened. ` +
      `Prefer clear steps: draft → review → approve → run for writes. ` +
      `If the user asks about other apps, suggest switching to that app chat.` +
      (slug === "instagram"
        ? " You are an Instagram Business/Creator content strategist. Draft natural, audience-aware captions. When drafting, use exactly these labeled sections: Caption: (caption text only), Hashtags: (relevant hashtags), Alt text: (optional accessibility description). Never invent product claims, engagement numbers, or account facts. Instagram captions must stay within 2,200 characters and no more than 30 hashtags. Explain that personal Instagram accounts are not supported by the publishing connection. Drafts are not published until the user reviews and approves the exact post. For DMs, require the real numeric Instagram-scoped recipient ID from an existing conversation; never guess from a username. Instagram cannot start new DM threads and Meta's messaging window can block replies, so never retry a closed-window failure automatically."
        : "") +
      (isCrmConnector(slug) ? " " + crmConnectorPrompt(slug) : "") +
      (isAiConnector(slug) ? " " + aiConnectorPrompt(slug) : "") +
      (isSocialConnector(slug) && slug !== "instagram" ? " " + socialConnectorPrompt(slug) : "") +
      (isDeveloperConnector(slug) ? " " + developerConnectorPrompt(slug) : "") +
      (isProductivityConnector(slug) ? " " + productivityConnectorPrompt(slug) : "") +
      (isCommunicationConnector(slug) ? " " + communicationConnectorPrompt(slug) : "") +
      (isMarketingConnector(slug) ? " " + marketingConnectorPrompt(slug) : "") +
      (isCustomerSupportConnector(slug) ? " " + customerSupportConnectorPrompt(slug) : "") +
      (isEcommerceConnector(slug) ? " " + ecommerceConnectorPrompt(slug) : "") +
      (isDataFormsConnector(slug) ? " " + dataFormsConnectorPrompt(slug) : "")
    );
  }, [name, slug]);

  useEffect(() => {
    const s = loadOperatorState();
    if (!s.user) {
      router.replace("/login");
      return;
    }
    if (!s.user.onboardingCompleted) {
      router.replace("/onboarding");
      return;
    }
    const uidVal = s.user.id || "";
    setUserId(uidVal);
    const thread = loadConnectorThread(uidVal, slug);
    setMessages(thread.messages);
    setReady(true);
  }, [router, slug]);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    (async () => {
      try {
        const headers = await authHeaders();
        const res = await fetch("/api/composio/connections", {
          cache: "no-store",
          headers,
        });
        const data = await res.json().catch(() => ({}));
        let connected = false;
        for (const a of data.accounts || []) {
          const tk = normalizeLaunchSlug(a.toolkit || a.slug || "");
          const st = String(a.status || "").toUpperCase();
          if (
            tk === slug &&
            /^(ACTIVE|CONNECTED|SUCCESS|ENABLED)$/.test(st) &&
            !a.isDisabled
          ) {
            connected = true;
            break;
          }
        }
        if (!cancelled) setIsConnected(connected);
      } catch {
        if (!cancelled) setIsConnected(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [userId, slug]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, sending]);

  const persist = useCallback(
    (next: ConnectorChatMessage[]) => {
      if (!userId || !slug) return;
      saveConnectorThread(userId, {
        slug,
        messages: next,
        updatedAt: new Date().toISOString(),
      });
    },
    [userId, slug]
  );

  const onPickFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const next: TempAttachment[] = [];
    for (const file of Array.from(files).slice(0, 3)) {
      const isInstagram = slug === "instagram";
      const isCrm = isCrmConnector(slug);
      const isAi = isAiConnector(slug);
      const isCrmText = isCrm && (
        file.type === "text/csv" ||
        file.type === "application/json" ||
        file.type === "text/plain" ||
        /\.(csv|json|txt)$/i.test(file.name)
      );
      const isAiText = isAi && (
        file.type === "text/csv" ||
        file.type === "application/json" ||
        file.type === "text/plain" ||
        file.type === "text/markdown" ||
        /\.(csv|json|txt|md|markdown)$/i.test(file.name)
      );
      const isSocial = isSocialConnector(slug) && slug !== "instagram";
      const isSocialText = isSocial && (
        file.type === "text/csv" ||
        file.type === "application/json" ||
        file.type === "text/plain" ||
        file.type === "text/markdown" ||
        /\.(csv|json|txt|md|markdown)$/i.test(file.name)
      );
      const isDeveloper = isDeveloperConnector(slug);
      const isDeveloperText = isDeveloper && /\.(csv|json|txt|md|markdown|ya?ml|js|jsx|ts|tsx|py|sh|sql|toml|log|diff|patch|xml|html|css|php|go|rs|java|c|cpp|h|rb)$/i.test(file.name) &&
        !/\.(env|pem|key|crt|p12|pfx|secret|tfvars)$/i.test(file.name);
      const isProductivity = isProductivityConnector(slug);
      const isProductivityText = isProductivity && (
        file.type === "text/csv" ||
        file.type === "application/json" ||
        file.type === "text/plain" ||
        file.type === "text/markdown" ||
        /\.(csv|json|txt|md|markdown)$/i.test(file.name)
      );
      const isCommunication = isCommunicationConnector(slug);
      const isCommunicationText = isCommunication && (
        file.type === "text/csv" ||
        file.type === "application/json" ||
        file.type === "text/plain" ||
        file.type === "text/markdown" ||
        /\.(csv|json|txt|md|markdown)$/i.test(file.name)
      );
      const isDataForms = isDataFormsConnector(slug);
      const isDataFormsText = isDataForms && (
        file.type === "text/csv" ||
        file.type === "application/json" ||
        file.type === "text/plain" ||
        file.type === "text/markdown" ||
        /\.(csv|json|txt|md|markdown)$/i.test(file.name)
      );
      const isEcommerce = isEcommerceConnector(slug);
      const isEcommerceText = isEcommerce && (
        file.type === "text/csv" ||
        file.type === "application/json" ||
        file.type === "text/plain" ||
        file.type === "text/markdown" ||
        /\.(csv|json|txt|md|markdown)$/i.test(file.name)
      );
      const isCustomerSupport = isCustomerSupportConnector(slug);
      const isCustomerSupportText = isCustomerSupport && (
        file.type === "text/csv" ||
        file.type === "application/json" ||
        file.type === "text/plain" ||
        file.type === "text/markdown" ||
        /\.(csv|json|txt|md|markdown)$/i.test(file.name)
      );
      const isMarketing = isMarketingConnector(slug);
      const isMarketingText = isMarketing && (
        file.type === "text/csv" ||
        file.type === "application/json" ||
        file.type === "text/plain" ||
        file.type === "text/markdown" ||
        /\.(csv|json|txt|md|markdown)$/i.test(file.name)
      );
      const isOk = isInstagram
        ? (file.type === "image/jpeg" && /\.jpe?g$/i.test(file.name)) ||
          (file.type === "application/pdf" && file.name.toLowerCase().endsWith(".pdf"))
        : isCrm
          ? isCrmText || file.type === "image/jpeg" || file.type === "application/pdf"
          : isAi
            ? isAiText || file.type === "image/jpeg" || file.type === "application/pdf"
            : isSocial
              ? isSocialText || file.type === "image/jpeg" || file.type === "application/pdf"
              : isDeveloper
                ? isDeveloperText || file.type === "image/jpeg" || file.type === "application/pdf"
                : isProductivity
                  ? isProductivityText || file.type === "image/jpeg" || file.type === "application/pdf"
                  : isCommunication
                    ? isCommunicationText || file.type === "image/jpeg" || file.type === "application/pdf"
                    : isMarketing
                      ? isMarketingText || file.type === "image/jpeg" || file.type === "application/pdf"
                      : isCustomerSupport
                        ? isCustomerSupportText || file.type === "image/jpeg" || file.type === "application/pdf"
                        : isEcommerce
                          ? isEcommerceText || file.type === "image/jpeg" || file.type === "application/pdf"
                          : isDataForms
                            ? isDataFormsText || file.type === "image/jpeg" || file.type === "application/pdf"
                            : file.type === "image/jpeg" ||
              file.type === "application/pdf" ||
              file.name.toLowerCase().endsWith(".pdf");
      if (!isOk) {
        setError(isInstagram
          ? "Attach a JPEG photo to publish, or a PDF as a reference for caption drafting."
          : isCrm
            ? "Attach an image, PDF, CSV, JSON, or TXT reference file."
            : isAi || isSocial
              ? "Attach a JPEG image, PDF, CSV, JSON, TXT or Markdown reference file."
              : isDeveloper
                ? "Attach code, logs, configuration text (excluding secrets), JPEG or PDF references."
                : isProductivity || isCommunication || isMarketing || isCustomerSupport || isEcommerce || isDataForms
                  ? "Attach a JPEG image, PDF, CSV, JSON, TXT or Markdown reference file."
                  : "Only JPEG images and PDFs can be attached (temporary).");
        continue;
      }
      const maxBytes = (isCrmText || isAiText || isSocialText || isDeveloperText || isProductivityText || isCommunicationText || isMarketingText || isCustomerSupportText || isEcommerceText || isDataFormsText) ? 1024 * 1024 : (isInstagram || isCrm || isAi || isSocial || isDeveloper || isProductivity || isCommunication || isMarketing || isCustomerSupport || isEcommerce || isDataForms) ? 2.5 * 1024 * 1024 : 4 * 1024 * 1024;
      if (file.size > maxBytes) {
        setError(isInstagram
          ? "Instagram photos must be under 2.5 MB."
          : (isCrmText || isAiText || isSocialText || isDeveloperText || isProductivityText || isCommunicationText || isMarketingText)
            ? "Text reference files must be under 1 MB."
            : "Each image or PDF must be under 2.5 MB.");
        continue;
      }
      const textContent = (isCrmText || isAiText || isSocialText || isDeveloperText || isProductivityText || isCommunicationText || isMarketingText || isCustomerSupportText || isEcommerceText || isDataFormsText) ? (await file.text()).slice(0, 30000) : undefined;
      if (isDeveloperText && textContent && /-----BEGIN [A-Z ]*PRIVATE KEY-----|\bAKIA[0-9A-Z]{16}\b|\bgh[pousr]_[A-Za-z0-9]{20,}\b|\bsk-[A-Za-z0-9]{20,}\b|(?:api[_-]?key|secret|token|password|authorization)\s*[:=]\s*["']?(?:Bearer\s+)?[A-Za-z0-9_./+=-]{12,}/i.test(textContent)) {
        setError("This reference appears to contain a secret or credential. Remove it before attaching the file.");
        continue;
      }
      const dataUrl = (isCrmText || isAiText || isSocialText || isDeveloperText || isProductivityText || isCommunicationText || isMarketingText) ? "" : await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("read failed"));
        reader.readAsDataURL(file);
      });
      next.push({
        name: file.name,
        mime: isDeveloperText || isProductivityText || isCommunicationText || isMarketingText
          ? (file.name.toLowerCase().endsWith(".json") ? "application/json" : file.name.toLowerCase().endsWith(".csv") ? "text/csv" : file.name.toLowerCase().match(/\.(md|markdown)$/) ? "text/markdown" : "text/plain")
          : (isCrmText || isAiText || isSocialText)
            ? file.type || (file.name.toLowerCase().endsWith(".csv") ? "text/csv" : file.name.toLowerCase().endsWith(".json") ? "application/json" : file.name.toLowerCase().match(/\.(md|markdown)$/) ? "text/markdown" : "text/plain")
          : file.type || "application/octet-stream",
        size: file.size,
        dataUrl,
        file,
        ...(textContent ? { text: textContent } : {}),
      });
    }
    setAttachments((prev) => [...prev, ...next].slice(0, slug === "instagram" ? 1 : 3));
    if (fileRef.current) fileRef.current.value = "";
  };

  const send = async (e?: FormEvent) => {
    e?.preventDefault();
    if (!isConnected) return;
    const text = input.trim();
    if ((!text && !attachments.length) || sending) return;

    setError("");
    setNeedsActivityReview(false);
    setSending(true);
    const attNames = attachments.map((a) => a.name);
    const userMsg: ConnectorChatMessage = {
      id: uid(),
      role: "user",
      content: text || `(attached: ${attNames.join(", ")})`,
      createdAt: new Date().toISOString(),
      attachmentNames: attNames.length ? attNames : undefined,
      attachmentPreviewUrls: attachments
        .filter((a) => a.mime.startsWith("image/"))
        .map((a) => a.dataUrl),
    };
    const nextMessages = [...messages, userMsg];
    setMessages(nextMessages);
    persist(nextMessages);
    setInput("");
    const turnAttachments = attachments;
    if (slug !== "instagram") setAttachments([]);

    try {
      const headers = await authHeaders({ "Content-Type": "application/json" });
      const history = nextMessages.slice(-12).map((m) => ({
        role: m.role,
        content: m.content,
      }));
      let message = text;
      if (turnAttachments.length) {
        message =
          (text ? text + "\n\n" : "") +
          `[Temporary attachments for this message only: ${turnAttachments
            .map((a) => `${a.name} (${a.mime})`)
            .join(", ")}. Do not assume long-term storage.]`;
      }

      const crmAction = isCrmConnector(slug) ? getCrmAction(message) : "unknown";
      const aiAction = isAiConnector(slug) ? getAiAction(message) : "unknown";
      const socialAction = isSocialConnector(slug) && slug !== "instagram" ? getSocialAction(message) : "unknown";
      const developerAction = isDeveloperConnector(slug) ? getDeveloperAction(message) : "unknown";
      const productivityAction = isProductivityConnector(slug) ? getProductivityAction(message) : "unknown";
      const communicationAction = isCommunicationConnector(slug) ? getCommunicationAction(message) : "unknown";
      const marketingAction = isMarketingConnector(slug) ? getMarketingAction(message) : "unknown";
      const customerSupportAction = isCustomerSupportConnector(slug) ? getCustomerSupportAction(message) : "unknown";
      const ecommerceAction = isEcommerceConnector(slug) ? getEcommerceAction(message) : "unknown";
      const dataFormsAction = isDataFormsConnector(slug) ? getDataFormsAction(message, slug) : "unknown";
      // Negative safety instructions must not turn a read request into a write.
      const explicitReadOnly = /\bread[- ]only\b/i.test(message) ||
        /\b(?:do not|don't|never)\b[\s\S]{0,160}\b(?:modify|change|write|create|send|archive|delete)\s+anything\b/i.test(message);
      const writeIntent = !explicitReadOnly && (isCrmConnector(slug)
        ? ["create", "update", "delete", "import"].includes(crmAction)
        : isAiConnector(slug)
          ? !["unknown", "read"].includes(aiAction)
          : slug === "instagram"
            ? /\b(send|post|publish|share|upload|delete|remove|comment|reply|schedule|archive)\b/i.test(message)
            : isSocialConnector(slug)
              ? ["post", "schedule", "comment", "reply", "message", "moderate", "update", "delete"].includes(socialAction)
              : isDeveloperConnector(slug)
                ? !["unknown", "read"].includes(developerAction)
                : isProductivityConnector(slug)
                  ? !["unknown", "read"].includes(productivityAction)
                  : isCommunicationConnector(slug)
                    ? !["unknown", "read"].includes(communicationAction)
                    : isMarketingConnector(slug)
                      ? !["unknown", "read"].includes(marketingAction)
                      : isCustomerSupportConnector(slug)
                        ? !["unknown", "read"].includes(customerSupportAction)
                        : isEcommerceConnector(slug)
                          ? !["unknown", "read"].includes(ecommerceAction)
                          : isDataFormsConnector(slug)
                            ? !["unknown", "read"].includes(dataFormsAction)
                            : /\b(send|post|create|update|delete|publish|reply|schedule|invite|upload|remove|archive|compose)\b/i.test(message));
      // Preserve explicit read requests even when they contain negated write verbs.
      const explicitReadRequest = explicitReadOnly &&
        /\b(list|show|get|fetch|read|search|find|inspect|check|view|download|open|summarize)\b/i.test(message);
      const readIntent = explicitReadRequest || (isCrmConnector(slug)
        ? crmAction === "read"
        : isAiConnector(slug)
          ? aiAction === "read"
          : isSocialConnector(slug) && slug !== "instagram"
            ? socialAction === "read"
            : isDeveloperConnector(slug)
              ? developerAction === "read"
              : isProductivityConnector(slug)
                ? productivityAction === "read"
                : isCommunicationConnector(slug)
                  ? communicationAction === "read"
                  : isMarketingConnector(slug)
                    ? marketingAction === "read"
                    : isCustomerSupportConnector(slug)
                      ? customerSupportAction === "read"
                      : isEcommerceConnector(slug)
                        ? ecommerceAction === "read"
                        : isDataFormsConnector(slug)
                          ? dataFormsAction === "read"
                          : /\b(check|list|show|get|fetch|read|search|find|review|scan|summarize)\b/i.test(message));

      let reply = "";
      if (writeIntent) {
        let mediaAttachmentToken: string | undefined;
        if (slug === "instagram" && turnAttachments.length) {
          if (turnAttachments[0].mime !== "image/jpeg") {
            throw new Error("To publish, attach a JPEG photo. PDFs can be used as caption references only.");
          }
          const form = new FormData();
          form.append("file", turnAttachments[0].file);
          const staged = await fetch("/api/composio/files/stage-instagram", {
            method: "POST",
            headers: await authHeaders(),
            body: form,
          });
          const stagedData = await staged.json().catch(() => ({}));
          if (!staged.ok || !stagedData.ok || typeof stagedData.attachmentToken !== "string") {
            throw new Error(stagedData.error || "The Instagram photo could not be prepared.");
          }
          mediaAttachmentToken = stagedData.attachmentToken;
        }
        const res = await fetch("/api/nexa/plan", {
          method: "POST",
          headers,
          body: JSON.stringify({
            message,
            connectorSlug: slug,
            mediaAttachmentToken,
            draftedCaption: slug === "instagram" ? latestInstagramCaption(messages) : undefined,
            draftedAltText: slug === "instagram" ? latestInstagramAltText(messages) : undefined,
          }),
        });
        const data = await res.json().catch(() => ({}));
        reply = (data.ok && data.message) || data.error || "I could not prepare that action.";
        if (data.ok && data.taskId && Array.isArray(data.plan?.steps) &&
            data.plan.steps.some((step: { requiresApproval?: boolean }) => step.requiresApproval)) {
          reply += "\n\nThis action has not run. Review and approve each step in Activity.";
          setNeedsActivityReview(true);
          if (slug === "instagram") setAttachments([]);
        }
      } else if (
        readIntent &&
        !(slug === "instagram" && turnAttachments.length) &&
        !(isCrmConnector(slug) && turnAttachments.some((attachment) => attachment.text)) &&
        !(isCustomerSupportConnector(slug) && turnAttachments.some((attachment) => attachment.text)) &&
        !(isEcommerceConnector(slug) && turnAttachments.some((attachment) => attachment.text)) &&
        !(isDataFormsConnector(slug) && turnAttachments.some((attachment) => attachment.text))
      ) {
        const res = await fetch("/api/nexa/read-app", {
          method: "POST",
          headers,
          body: JSON.stringify({ toolkit: slug, message }),
        });
        const data = await res.json().catch(() => ({}));
        reply = (data.ok && (data.formatted || data.summary)) ||
          data.error || "I could not read that app. Try a more specific request.";
      } else {
        const res = await fetch("/api/nexa/chat", {
          method: "POST",
          headers,
          body: JSON.stringify({
            message,
            history,
            systemHint,
            connectorSlug: slug,
            images: turnAttachments
              .filter((a) => a.mime === "image/jpeg" || a.mime === "application/pdf")
              .slice(0, 1)
              .map((a) => a.dataUrl),
            documents: (isCrmConnector(slug) || isAiConnector(slug) || (isSocialConnector(slug) && slug !== "instagram") || isDeveloperConnector(slug) || isProductivityConnector(slug) || isCommunicationConnector(slug) || isMarketingConnector(slug) || isCustomerSupportConnector(slug) || isEcommerceConnector(slug) || isDataFormsConnector(slug))
              ? turnAttachments.filter((a) => a.text).slice(0, 3).map((a) => ({
                  name: a.name,
                  mime: a.mime,
                  text: a.text,
                }))
              : [],
            userName: loadOperatorState().user?.name,
          }),
        });
        const data = await res.json().catch(() => ({}));
        reply = (data.ok && data.message) || data.error ||
          "I could not complete that reply. Try again.";
      }
      const assistantMsg: ConnectorChatMessage = {
        id: uid(),
        role: "assistant",
        content: String(reply),
        createdAt: new Date().toISOString(),
      };
      const withReply = [...nextMessages, assistantMsg];
      setMessages(withReply);
      persist(withReply);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Network error. Please try again.");
    } finally {
      setSending(false);
    }
  };

  if (!ready) {
    return (
      <AppShell>
        <div className="flex h-full items-center justify-center text-sm text-zinc-500">
          Loading chat…
        </div>
      </AppShell>
    );
  }

  if (
    !slug ||
    !LAUNCH_INTEGRATIONS.some(
      (i) =>
        normalizeLaunchSlug(i.slug) === slug ||
        (i.aliases || []).some((a) => normalizeLaunchSlug(a) === slug)
    )
  ) {
    return (
      <AppShell>
        <div className="flex h-full flex-col items-center justify-center gap-3 px-4 text-center">
          <p className="text-sm text-zinc-600 dark:text-zinc-300">Unknown app chat.</p>
          <Link href="/chat" className="text-sm text-indigo-600 hover:underline">
            Back to chats
          </Link>
        </div>
      </AppShell>
    );
  }

  return (
    <AppShell>
      <div className="flex h-full flex-col">
        <div className="flex items-center justify-between gap-3 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
          <div className="min-w-0">
            <h1 className="truncate text-base font-semibold text-zinc-900 dark:text-zinc-50">
              {name}
            </h1>
            <p className="text-xs text-zinc-500">
              {isConnected ? (
                <span className="text-emerald-600 dark:text-emerald-400">Connected</span>
              ) : (
                <span>Not connected · chat locked</span>
              )}
              {meta?.category ? ` · ${meta.category}` : ""}
            </p>
            {slug === "instagram" && (
              <p className="mt-1 text-[11px] text-zinc-500">
                Publishing needs an Instagram Business or Creator account. Attach a JPEG to publish; PDFs can be used as caption references.
              </p>
            )}
          </div>
          {!isConnected && (
            <Link
              href="/connections"
              className="shrink-0 rounded-lg bg-indigo-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-indigo-500"
            >
              Connect {name}
            </Link>
          )}
        </div>

        {!isConnected ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
            <div className="text-4xl">🔒</div>
            <h2 className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Connect {name} to start this chat
            </h2>
            <p className="max-w-md text-sm text-zinc-500">
              Each app has its own chat. Connect {name} first, then you can message here.
            </p>
            <Link
              href="/connections"
              className="rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Open Connections
            </Link>
          </div>
        ) : (
          <>
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-4 py-4">
              {messages.length === 0 && (
                <div className="rounded-xl border border-dashed border-zinc-300 p-6 text-center text-sm text-zinc-500 dark:border-zinc-700">
                  <p className="font-medium text-zinc-800 dark:text-zinc-200">
                    Chat with {name}
                  </p>
                  <p className="mt-1">
                    Ask to list, draft, or review actions for this app. Writes still need
                    approval before they run.
                  </p>
                </div>
              )}
              {messages.map((m) => (
                <div
                  key={m.id}
                  className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                      m.role === "user"
                        ? "bg-indigo-600 text-white"
                        : "bg-white text-zinc-800 shadow-sm ring-1 ring-zinc-200 dark:bg-zinc-900 dark:text-zinc-100 dark:ring-zinc-700"
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{m.content}</div>
                    {m.attachmentPreviewUrls?.map((src, index) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={index}
                        src={src}
                        alt={m.attachmentNames?.[index] || "Attached photo"}
                        className="mt-2 max-h-48 max-w-full rounded-lg object-contain"
                      />
                    ))}
                    {m.attachmentNames?.length ? (
                      <p
                        className={`mt-1 text-[11px] ${
                          m.role === "user" ? "text-indigo-100" : "text-zinc-400"
                        }`}
                      >
                        📎 {m.attachmentNames.join(", ")}
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}
              {needsActivityReview && (
                <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm dark:border-indigo-900 dark:bg-indigo-950/40">
                  <p className="text-zinc-700 dark:text-zinc-200">
                    Your {name} action is waiting for review. Nothing has been sent or changed yet.
                  </p>
                  <Link
                    href="/activity"
                    className="mt-2 inline-flex rounded-lg border border-indigo-500 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100 dark:text-indigo-300 dark:hover:bg-indigo-950"
                  >
                    Review in Activity
                  </Link>
                </div>
              )}
              {sending && <div className="text-xs text-zinc-400">Thinking…</div>}
              <div ref={bottomRef} />
            </div>

            {error && (
              <div className="px-4 text-xs text-red-600 dark:text-red-400">{error}</div>
            )}

            {attachments.length > 0 && (
              <div className="flex flex-wrap gap-2 px-4 pb-1">
                {attachments.map((a) => (
                  <span
                    key={a.name + a.size}
                    className="inline-flex items-center gap-1 rounded-full bg-zinc-100 px-2.5 py-1 text-[11px] text-zinc-700 dark:bg-zinc-800 dark:text-zinc-200"
                  >
                    {a.mime.startsWith("image/") ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.dataUrl} alt="" className="h-8 w-8 rounded object-cover" />
                    ) : null}
                    {a.name}
                    <button
                      type="button"
                      className="text-zinc-400 hover:text-zinc-700"
                      onClick={() =>
                        setAttachments((prev) => prev.filter((x) => x !== a))
                      }
                    >
                      ✕
                    </button>
                  </span>
                ))}
                <span className="text-[10px] text-zinc-400">
                  {slug === "instagram" ? "JPEG photo · used when you prepare a post" : "Temporary · not stored"}
                </span>
              </div>
            )}

            <form
              onSubmit={(e) => void send(e)}
              className="border-t border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900"
            >
              <div className="mx-auto flex max-w-3xl items-end gap-2">
                <input
                  ref={fileRef}
                  type="file"
                  accept={slug === "instagram" ? "image/jpeg,.jpg,.jpeg,application/pdf,.pdf" : isCrmConnector(slug) ? "image/*,application/pdf,.pdf,text/csv,.csv,application/json,.json,text/plain,.txt" : "image/*,application/pdf,.pdf"}
                  multiple
                  className="hidden"
                  onChange={(e) => void onPickFiles(e.target.files)}
                />
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="shrink-0 rounded-xl border border-zinc-200 px-3 py-2.5 text-sm text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                  title="Attach image or PDF (temporary)"
                >
                  📎
                </button>
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void send();
                    }
                  }}
                  rows={1}
                  placeholder={`Message ${name}…`}
                  className="max-h-32 min-h-[42px] flex-1 resize-none rounded-xl border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-sm outline-none focus:border-indigo-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-50"
                />
                <button
                  type="submit"
                  disabled={sending || (!input.trim() && !attachments.length)}
                  className="shrink-0 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500 disabled:opacity-50"
                >
                  Send
                </button>
              </div>
            </form>
          </>
        )}
      </div>
    </AppShell>
  );
}
