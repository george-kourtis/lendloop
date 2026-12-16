import { expect } from "@playwright/test";

/** The e2e stack's Mailpit (docker-compose.e2e.yml): its n8n sends here. */
const MAILPIT_URL = "http://localhost:8026";

type MessageSummary = { ID: string; Subject: string };
type SearchResult = { messages: MessageSummary[] };
type Message = { Text: string };

async function getJson<T>(path: string): Promise<T> {
  const res = await fetch(`${MAILPIT_URL}${path}`);
  if (!res.ok) {
    throw new Error(
      `Mailpit ${path} answered ${res.status}. Run npm run test:e2e (it starts the e2e stack).`,
    );
  }
  return (await res.json()) as T;
}

/** Emails to `to` with exactly this subject, newest first. */
export async function findEmails(
  to: string,
  subject: string,
): Promise<MessageSummary[]> {
  const query = encodeURIComponent(`to:"${to}" subject:"${subject}"`);
  const { messages } = await getJson<SearchResult>(
    `/api/v1/search?query=${query}`,
  );
  // Mailpit's subject search matches substrings; keep exact matches only.
  return messages.filter((m) => m.Subject === subject);
}

/** Emails whose subject starts with `prefix`, to anyone, newest first. */
export async function findEmailsBySubject(
  prefix: string,
): Promise<MessageSummary[]> {
  const query = encodeURIComponent(`subject:"${prefix}"`);
  const { messages } = await getJson<SearchResult>(
    `/api/v1/search?query=${query}`,
  );
  return messages.filter((m) => m.Subject.startsWith(prefix));
}

/** The plain-text body of a message. */
export async function emailText(id: string): Promise<string> {
  const { Text } = await getJson<Message>(`/api/v1/message/${id}`);
  return Text;
}

/**
 * Waits for an email to arrive (n8n sends it a moment after the action) and
 * returns its plain-text body.
 */
export async function waitForEmail(
  to: string,
  subject: string,
  timeout = 30_000,
): Promise<string> {
  let id: string | undefined;
  await expect
    .poll(
      async () => {
        id = (await findEmails(to, subject))[0]?.ID;
        return id;
      },
      { message: `email "${subject}" to ${to}`, timeout },
    )
    .toBeDefined();
  const { Text } = await getJson<Message>(`/api/v1/message/${String(id)}`);
  return Text;
}

/**
 * The app path of the link in an email, e.g. "/incoming?loan=abc". Emails use
 * LENDLOOP_APP_URL as their host; tests open the path on their own baseURL.
 */
export function linkPath(text: string, path: "/incoming" | "/requests") {
  const match = new RegExp(`https?://\\S+?(${path}\\?loan=(\\w+))`).exec(text);
  if (!match?.[1] || !match[2]) {
    throw new Error(`No ${path}?loan= link in the email:\n${text}`);
  }
  return { path: match[1], loanId: match[2] };
}
