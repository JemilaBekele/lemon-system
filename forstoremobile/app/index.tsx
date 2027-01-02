import React, { useEffect, useState } from 'react';
import { useRouter } from 'expo-router';
import { useDispatch } from 'react-redux';
import { Spinner, YStack } from 'tamagui';
import { AppDispatch } from '@/(redux)/store';
import { restoreSession } from '@/(redux)/authSlice';
import LoginForm from '@/components/LoginForm';
import { AppColors } from '@/constants/colors';

export default function Index() {
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  // true while checking for a saved login from a previous launch
  const [checkingSession, setCheckingSession] = useState(true);

  useEffect(() => {
    let active = true;
    dispatch(restoreSession())
      .unwrap()
      .then(() => {
        if (active) router.replace('/(tabs)/home' as any);
      })
      .catch(() => {
        if (active) setCheckingSession(false);
      });
    return () => {
      active = false;
    };
  }, [dispatch, router]);

  if (checkingSession) {
    return (
      <YStack flex={1} alignItems="center" justifyContent="center" backgroundColor={AppColors.background}>
        <Spinner size="large" color={AppColors.primary} />
      </YStack>
    );
  }

  return <LoginForm />;
}
