// Somebody else may sign in in another tab while a page stays open. So every write, and every read of
// something private, says for which account its page was opened. Another account answers 409 other_account.

/** `account` is the one the page was drawn for. Never ask for it again just before a write: then it would always fit. */
export const forAccount = (account: string | null): Record<string, string> => account === null ? {} : { "X-Souqak-Account": account };
