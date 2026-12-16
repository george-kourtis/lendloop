import { convexData } from "./commands";

/*
 * Lookups for the rows demo:seed created (see auth.setup.ts). Seeded rows have
 * fixed names, so tests find them by tool and borrower name; a test that
 * changes a seeded row must be the only one that touches it.
 */

type Row = Record<string, unknown>;

/**
 * The id of the seeded loan of `toolName`, borrowed by `borrowerName` (a
 * demo neighbour: "Carol", "Dan" or "Eve"). Without a borrower, the tool must
 * have exactly one loan.
 */
export async function seededLoanId(
  toolName: string,
  borrowerName?: string,
): Promise<string> {
  const [tools, users, loans] = await Promise.all([
    convexData("tools", 500),
    convexData("users", 500),
    convexData("loans", 500),
  ]);
  const tool = tools.find(
    (t) => t.name === toolName && t.removedAt === undefined,
  );
  if (!tool) throw new Error(`No seeded tool named ${toolName}.`);
  const borrower = borrowerName
    ? users.find((u) => u.name === borrowerName)
    : undefined;
  if (borrowerName && !borrower) {
    throw new Error(`No seeded user named ${borrowerName}.`);
  }
  const matches = loans.filter(
    (l: Row) =>
      l.toolId === tool._id && (!borrower || l.borrowerId === borrower._id),
  );
  if (matches.length !== 1) {
    throw new Error(
      `Expected one loan of ${toolName}${borrowerName ? ` to ${borrowerName}` : ""}, found ${matches.length}.`,
    );
  }
  return String(matches[0]?._id);
}
