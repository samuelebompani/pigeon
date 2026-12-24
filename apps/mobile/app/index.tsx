import { Redirect } from 'expo-router';
import { useAuth } from '../src/auth';

export default function Index() {
  const { session, booting, pendingRecoveryCodes } = useAuth();
  if (booting) return null;
  const target = !session ? '/login' : pendingRecoveryCodes?.length ? '/recovery-kit' : '/home';
  return <Redirect href={target as never} />;
}
