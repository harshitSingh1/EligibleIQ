'use client';

import { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import AuthenticationModal from './AuthenticationModal';
import { useFirebase } from './FirebaseProvider';

export default function AccessPage({ mode }: { mode: 'login' | 'signup' }) {
  const router = useRouter();
  const close = useCallback(() => router.replace('/'), [router]);
  const { authController, authenticatedUserSummary, signOutUser, migrationReport } = useFirebase();
  return (
    <AuthenticationModal
      isOpen
      initialMode={authenticatedUserSummary ? undefined : mode}
      onClose={close}
      controller={authController}
      authenticatedUser={authenticatedUserSummary}
      migrationReport={migrationReport}
      onSignOut={signOutUser}
      onUserAuthenticated={() => router.replace(mode==='signup'?'/?tab=passport':new URLSearchParams(window.location.search).get('next')==='/community'?'/community':'/?tab=dashboard')}
    />
  );
}
