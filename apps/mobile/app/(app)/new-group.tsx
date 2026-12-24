import React, { useState } from 'react';
import { View } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { GROUP_TITLE_MAX, type UserV2 } from '@pigeon/shared';
import { groups, uploadAvatar, type LocalFile } from '../../src/data';
import { GroupAvatarArt, groupAvatarFor } from '../../src/art';
import { PeoplePicker } from '../../src/groups/PeoplePicker';
import { column } from '../../src/home/column';
import { useAction } from '../../src/home/useAction';
import { useI18n } from '../../src/i18n';
import { useUnsavedChanges } from '../../src/leave-guard';
import { openChat } from '../../src/navigation';
import { PhotoButton } from '../../src/settings/PhotoButton';
import { BottomInset, Button, Field, Header, KeyboardScrollView, Screen, Txt, useDialog } from '../../src/ui';

export default function NewGroupScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const { busy, run } = useAction();
  const [title, setTitle] = useState('');
  const [people, setPeople] = useState<UserV2[]>([]);
  const [photo, setPhoto] = useState<LocalFile | null>(null);
  const [error, setError] = useState<string | null>(null);

  const begun = title.trim() !== '' || people.length > 0 || photo !== null;
  const allow = useUnsavedChanges(begun, { title: t('groups.unsaved.title'), body: t('groups.unsaved.body') });


  const create = () => {
    const name = title.trim();
    if (!name) {
      setError(t('error.group.title_invalid'));
      return;
    }
    void run('create', async () => {
      const { chatId } = await groups.create(name, people.map((p) => p.username));
      allow();
      router.dismissTo('/home' as never);
      openChat(router, chatId);
      // The group exists already: a picture that fails must not look like a failed group.
      if (photo) await groups.update(chatId, { avatarMediaId: await uploadAvatar(photo) });
    });
  };
  return (
    <Screen>
      <Header title={t('home.new.group')} />
      <KeyboardScrollView contentContainerStyle={[column, { padding: 16, gap: 18 }]}>
        <View style={{ alignItems: 'center' }}>
          <PhotoButton size={96} hasPhoto={photo !== null} label={t('groups.photo')} onPick={async (file) => setPhoto(file)}>
            {photo ? <Image source={{ uri: photo.uri }} style={{ width: 96, height: 96, borderRadius: 48 }} /> : <GroupAvatarArt id={title.trim() ? groupAvatarFor(title.trim()) : 'flock'} size={96} />}
          </PhotoButton>
        </View>
        <Field
          label={t('groups.name')} value={title} maxLength={GROUP_TITLE_MAX} counter placeholder={t('groups.namePlaceholder')} error={error} testID="group-name"
          onChangeText={(value) => {
            setTitle(value);
            setError(null);
          }}
        />
        <View style={{ gap: 6 }}>
          <Txt variant="label" color="muted" accessibilityRole="header">{t('groups.pick.title')}{people.length ? ` (${people.length})` : ''}</Txt>
          <PeoplePicker selected={people} onChange={setPeople} onInvite={() => router.navigate('/new-chat' as never)} />
          <Txt variant="small">{t('groups.pick.hint')}</Txt>
        </View>
      </KeyboardScrollView>
      <View style={[column, { paddingHorizontal: 16, paddingTop: 10 }]}>
        <Button title={t('groups.create')} size="lg" fullWidth loading={busy === 'create'} onPress={create} />
        <BottomInset min={14} />
      </View>
    </Screen>
  );
}
