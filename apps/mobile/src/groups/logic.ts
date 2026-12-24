// Pure rules about groups: who takes over, and who may do what.
import type { ChatMember, MemberRole } from '@pigeon/shared';

/** Who becomes the owner when the current one leaves. The same rule as the server: oldest admin, else oldest member. */
export function successorOf(members: ChatMember[], leavingId: number): ChatMember | null {
  const rest = members.filter((m) => m.user.id !== leavingId)
    .sort((a, b) => Date.parse(a.joinedAt) - Date.parse(b.joinedAt) || a.user.id - b.user.id);
  return rest.find((m) => m.role === 'admin') ?? rest[0] ?? null;
}

export type MemberAction = 'promote' | 'demote' | 'transfer' | 'remove';

export function memberActions(myRole: MemberRole, target: MemberRole, isMe: boolean): MemberAction[] {
  if (isMe || myRole === 'member' || target === 'owner') return [];
  if (myRole === 'admin') return target === 'member' ? ['remove'] : [];
  return [target === 'admin' ? 'demote' : 'promote', 'transfer', 'remove'];
}
