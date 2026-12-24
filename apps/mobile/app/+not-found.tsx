import React from 'react';
import { useRouter } from 'expo-router';
import { PipPoster } from '../src/components/PipPoster';
import { useI18n } from '../src/i18n';
import { EmptyState, Header, Screen } from '../src/ui';

/** A mistyped or old address. */
export default function NotFoundScreen() {
  const { t } = useI18n();
  const router = useRouter();
  const home = () => router.replace('/home' as never);
  return (
    <Screen maxWidth={640}>
      <Header title={t('app.name')} onBack={home} />
      <EmptyState art={<PipPoster pose="sad" size={140} />} title={t('notFound.title')} body={t('notFound.body')} action={{ title: t('notFound.home'), onPress: home }} />
    </Screen>
  );
}
