import React from 'react';
import { Redirect } from 'expo-router';
import { useAuth } from '../src/auth';

export default function Index() {
  const { session, booting } = useAuth();
  if (booting) return null;
  return <Redirect href={(session ? '/home' : '/login') as never} />;
}
