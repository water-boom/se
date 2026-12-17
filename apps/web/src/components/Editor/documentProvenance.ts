/** Only a name from this document's authorized workspace roster may label its creator. */
export function resolveDocumentCreatorName(
  creatorId: string | null | undefined,
  scopedRoster: readonly { userId: string; username: string }[],
): string | undefined {
  if (!creatorId) return undefined;
  const name = scopedRoster.find(({ userId }) => userId === creatorId)?.username;
  return typeof name === 'string' ? name.trim() || undefined : undefined;
}
