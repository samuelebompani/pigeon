import { pigeonVoiceLine, type MessageV2 } from '@pigeon/shared';
import type { Translate } from './i18n';

type Previewable = Pick<MessageV2, 'content' | 'sticker' | 'voice' | 'media' | 'poll' | 'postcard' | 'system' | 'deletedAt' | 'authorKind'>;

/** One line that says what a message is: chat list, banners, quoted replies. */
export function messagePreview(message: Previewable, t: Translate): string {
  if (message.deletedAt) return t('chat.deleted');
  if (message.system) {
    const e = message.system;
    return t(`groups.system.${e.kind}`, {
      actor: 'actorName' in e ? e.actorName : '', target: 'targetName' in e ? e.targetName : '',
      title: 'title' in e ? e.title : '', pigeon: 'pigeonName' in e ? e.pigeonName : '', level: 'level' in e ? e.level : '',
    });
  }
  if (message.postcard) return t(message.postcard.landed ? 'chat.preview.postcard' : 'chat.preview.postcardFlying');
  if (message.poll) return t('chat.preview.poll', { question: message.poll.question });
  if (message.voice) return t('chat.preview.voice');
  if (message.sticker) return t('chat.preview.sticker');
  if (message.media) {
    const label = message.media.kind === 'image' ? t('chat.preview.photo')
      : message.media.kind === 'video' ? t('chat.preview.video')
        : message.media.fileName || t('chat.preview.file');
    return message.content ? `${label}: ${message.content}` : label;
  }
  if (message.authorKind === 'pigeon') return pigeonVoiceLine(message.content, t('common.lang'));
  return message.content;
}
