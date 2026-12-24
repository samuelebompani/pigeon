// What installed v1 apps get to see. They know nothing about groups, photos, polls or
// postcards, and crash on a conversation without a partner.
import { CLIENT_VERSION, type MessageV2, type SystemEvent } from '@pigeon/shared';

export function isV2Client(header: string | null | undefined): boolean {
  return Number(header) >= CLIENT_VERSION;
}

export function systemEventText(event: SystemEvent, locale: string): string {
  const it = locale === 'it';
  switch (event.kind) {
    case 'group_created': return it ? `${event.actorName} ha creato il gruppo` : `${event.actorName} created the group`;
    case 'left': return it ? `${event.actorName} ha lasciato il gruppo` : `${event.actorName} left the group`;
    case 'member_joined': return it ? `${event.actorName} ora fa parte del gruppo` : `${event.actorName} joined the group`;
    case 'member_added': return it ? `${event.actorName} ha aggiunto ${event.targetName}` : `${event.actorName} added ${event.targetName}`;
    case 'member_removed': return it ? `${event.actorName} ha tolto ${event.targetName} dal gruppo` : `${event.actorName} removed ${event.targetName}`;
    case 'title_changed': return it ? `${event.actorName} ha rinominato il gruppo in “${event.title}”` : `${event.actorName} renamed the group to “${event.title}”`;
    case 'pigeon_adopted': return it ? `Nel nido c’è un nuovo piccione: ${event.pigeonName}!` : `${event.pigeonName} moved in!`;
    case 'pigeon_level': return it ? `${event.pigeonName} raggiunge il livello ${event.level}!` : `${event.pigeonName} reached level ${event.level}!`;
  }
}

/** One-line description of anything that is not plain text ('' for text and deleted messages). */
export function messageLabel(message: MessageV2, locale: string): string {
  const it = locale === 'it';
  if (message.deletedAt) return '';
  if (message.system) return systemEventText(message.system, locale);
  if (message.postcard) return it ? '💌 Cartolina' : '💌 Postcard';
  if (message.poll) return `📊 ${message.poll.question}`;
  if (message.voice) return it ? '🎤 Messaggio vocale' : '🎤 Voice message';
  if (message.sticker) return it ? '🕊️ Sticker del piccione' : '🕊️ Pigeon sticker';
  if (message.media?.kind === 'image') return it ? '📷 Foto' : '📷 Photo';
  if (message.media?.kind === 'video') return '🎬 Video';
  if (message.media) return `📎 ${message.media.fileName ?? 'File'}`;
  return '';
}

/** Gives v1 clients some text where they would otherwise draw an empty bubble. */
export function legacyMessage(message: MessageV2, locale: string): MessageV2 {
  if (!message.system && !message.postcard && !message.poll && !message.media) return message;
  if (message.system) return { ...message, content: systemEventText(message.system, locale) };
  const hint = locale === 'it' ? ' (aggiorna Pigeon per vederlo)' : ' (update Pigeon to see it)';
  const label = messageLabel(message, locale);
  return {
    ...message,
    content: [label && `${label}${hint}`, message.content].filter(Boolean).join('\n'),
    // Editing would save this placeholder over the real caption.
    canEdit: false,
  };
}

/** Rewrites every message found inside a response or event for a v1 client. */
export function legacyPayload<T>(payload: T, locale: string): T {
  if (Array.isArray(payload)) return payload.map((item) => legacyPayload(item, locale)) as T;
  if (!payload || typeof payload !== 'object') return payload;
  if ('authorKind' in payload && 'reactions' in payload) return legacyMessage(payload as unknown as MessageV2, locale) as T;
  return Object.fromEntries(Object.entries(payload).map(([key, value]) => [key, legacyPayload(value, locale)])) as T;
}
