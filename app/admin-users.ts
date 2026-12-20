export function isPendingPlatformUser(
  user: { id: string; role: string; hasPendingMembershipRequest?: boolean },
  invitations: { accountUserId?: string }[],
): boolean {
  return user.role === "En attente" && (
    user.hasPendingMembershipRequest === true ||
    invitations.some(invitation => invitation.accountUserId === user.id)
  );
}
