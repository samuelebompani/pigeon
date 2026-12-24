import React, { useMemo, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { chatTitle, useHome, useSettings } from '../../src/data';
import { column } from '../../src/home/column';
import { personalLink } from '../../src/home/links';
import { matchChats, parseLookup } from '../../src/home/logic';
import { PersonCard } from '../../src/home/PersonCard';
import { ShareCard } from '../../src/home/ShareCard';
import { useI18n } from '../../src/i18n';
import { openChat } from '../../src/navigation';
import { BottomInset, Button, ChatAvatar, Field, Header, KeyboardScrollView, ListRow, Screen, Section } from '../../src/ui';

export default function NewChatScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const params = useLocalSearchParams<{ u?: string }>();
  const { me } = useSettings();
  const { conversations } = useHome();
  const [text, setText] = useState(params.u ?? '');
  const [looking, setLooking] = useState<string | null>(params.u ?? null);
  const [error, setError] = useState<string | null>(null);
  const people = useMemo(() => {
    const direct = conversations.filter((c) => c.kind === 'direct');
    return (text.trim() ? matchChats(direct, text) : direct).slice(0, 30);
  }, [conversations, text]);

  const search = () => {
    const found = parseLookup(text);
    if (!found) {
      setError(t('auth.usernameHint'));
      return;
    }
    setError(null);
    if (found.kind === 'invite') router.replace(`/invite/${encodeURIComponent(found.code)}` as never);
    else setLooking(found.username);
  };
  const open = (chatId: number) => {
    router.dismissTo('/home' as never); // the chat goes over the list, not over this form
    openChat(router, chatId);
  };
  if (!me) return null;
  const link = personalLink(me.username);
  return (
    <Screen>
      <Header title={t('home.new.chat')} />
      <KeyboardScrollView contentContainerStyle={[column, { padding: 16, gap: 20 }]}>
        <View style={{ gap: 10 }}>
          <Field
            label={t('home.find.label')} value={text} icon="at" autoFocus={!params.u} autoCapitalize="none" autoCorrect={false} testID="find"
            autoComplete="off" placeholder={t('home.find.placeholder')} hint={t('home.find.hint')} error={error} returnKeyType="search" onSubmitEditing={search}
            onChangeText={(value) => {
              setText(value);
              setLooking(null);
              setError(null);
            }}
          />
          {looking ? null : <Button title={t('home.searchSubmit')} icon="search" fullWidth disabled={!text.trim()} onPress={search} />}
        </View>
        {looking ? <PersonCard key={looking} username={looking} onOpen={open} /> : null}
        {!text.trim() ? (
          <Section>
            <ListRow icon="people" title={t('home.new.group')} subtitle={t('home.new.groupBody')} chevron onPress={() => router.dismissTo('/new-group' as never)} />
            <ListRow icon="lock-closed" title={t('secret.title')} subtitle={t('home.new.secretBody')} chevron onPress={() => router.navigate('/secret' as never)} />
          </Section>
        ) : null}
        {people.length && !looking ? (
          <Section title={t('home.new.known')}>
            {people.map((chat) => (
              <ListRow key={chat.chatId} left={<ChatAvatar chat={chat} size={40} />} title={chatTitle(chat)} subtitle={chat.partner ? `@${chat.partner.username}` : undefined} onPress={() => open(chat.chatId)} />
            ))}
          </Section>
        ) : null}
        {!text.trim() ? (
          <ShareCard link={link} title={t('home.share.title')} body={t('home.share.body')} message={t('home.share.message', { username: me.username, url: link })} />
        ) : null}
        <BottomInset min={16} />
      </KeyboardScrollView>
    </Screen>
  );
}
