import React, { useState } from 'react';
import { Image as BundledImage, StyleSheet, View } from 'react-native';
import { Image } from 'expo-image';
import { AVATAR_COLOR_HEX, AVATAR_COLORS, type ConversationV2, type UserV2 } from '@pigeon/shared';
import { GroupAvatarArt, groupAvatarFor } from '../art/group-avatars';
import { avatarSource } from '../avatars';
import { mediaUrl } from '../data/actions';
import { usePresence } from '../data/hooks';
import { useTheme } from '../theme';

/** Same group, same colour, on every device. */
function groupColor(title: string): string {
  let hash = 7;
  for (const char of title) hash = (hash * 31 + (char.codePointAt(0) ?? 0)) >>> 0;
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

export type AvatarProps = {
  /** Illustrated badge: avatar id (or the emoji older accounts still have) and colour name. */
  emoji?: string;
  color?: string;
  /** Photo; falls back to the badge while loading or if it fails. */
  url?: string | null;
  size?: number;
  ring?: boolean;
  online?: boolean;
};

export function Avatar({ emoji = 'pigeon', color = 'slate', url, size = 44, ring, online }: AvatarProps) {
  const { colors, scheme } = useTheme();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const base = AVATAR_COLOR_HEX[color] ?? colors.primary;
  const uri = mediaUrl(url);
  const badge = Math.round(size * 0.7);
  const dot = Math.max(10, Math.round(size * 0.27));
  return (
    <View style={{ width: size, height: size }} accessible={false}>
      <View
        style={[
          styles.circle,
          {
            width: size, height: size, borderRadius: size / 2, backgroundColor: `${base}${scheme === 'dark' ? '4D' : '26'}`,
            borderColor: ring ? base : `${base}55`, borderWidth: ring ? 2 : 1,
          },
        ]}
      >
        <BundledImage source={avatarSource(emoji)} style={{ width: badge, height: badge }} resizeMode="contain" />
        {uri && failedUrl !== uri ? (
          <Image
            // Signed addresses change at every load: the part before "?" is what identifies the picture.
            source={{ uri, cacheKey: uri.split('?')[0] }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={120}
            onError={() => setFailedUrl(uri)}
          />
        ) : null}
      </View>
      {online ? (
        <View style={[styles.dot, { width: dot, height: dot, borderRadius: dot / 2, backgroundColor: colors.neck, borderColor: colors.surface }]} />
      ) : null}
    </View>
  );
}

/** Avatar of a person; `presence` adds the green dot while they are online. */
export function UserAvatar({ user, presence, ...rest }: { user: UserV2; presence?: boolean } & Pick<AvatarProps, 'size' | 'ring'>) {
  const { online } = usePresence(presence ? user.id : null);
  return <Avatar emoji={user.avatarEmoji} color={user.avatarColor} url={user.avatarUrl} online={Boolean(presence && online)} {...rest} />;
}

/** Avatar of any conversation: the partner, the group photo, or a drawing. By title and not by id: an invite only knows the title, and must show the same one. */
export function ChatAvatar({ chat, ...rest }: { chat: Pick<ConversationV2, 'kind' | 'partner' | 'group'> } & Pick<AvatarProps, 'size' | 'ring'>) {
  if (chat.partner) return <UserAvatar user={chat.partner} presence {...rest} />;
  if (!chat.group?.avatarUrl) return <GroupAvatarArt id={groupAvatarFor(chat.group?.title ?? '')} size={rest.size ?? 44} />;
  return <Avatar emoji="nest" color={groupColor(chat.group?.title ?? '')} url={chat.group?.avatarUrl} {...rest} />;
}

const styles = StyleSheet.create({
  circle: { alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  dot: { position: 'absolute', right: -1, bottom: -1, borderWidth: 2 },
});
