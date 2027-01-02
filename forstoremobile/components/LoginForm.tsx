import React, { useState } from 'react';
import { Image, KeyboardAvoidingView, Platform, TouchableOpacity } from 'react-native';
import { Formik } from 'formik';
import * as Yup from 'yup';
import { useRouter } from 'expo-router';
import { useDispatch } from 'react-redux';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Button, Input, ScrollView, Spinner, Text, XStack, YStack } from 'tamagui';
import { Ionicons } from '@expo/vector-icons';
import { AppDispatch } from '@/(redux)/store';
import { login } from '@/(redux)/authSlice';
import { AppColors } from '@/constants/colors';

const logo = require('@/assets/images/nuna-logo.png');

const LoginSchema = Yup.object().shape({
  email: Yup.string().email('Invalid email address').required('Email is required'),
  password: Yup.string()
    .min(6, 'Password must be at least 6 characters')
    .required('Password is required'),
});

type Field = 'email' | 'password';
type Message = { type: 'error' | 'success' | 'info'; text: string } | null;

const messageLook = {
  error: { bg: '#FEF2F2', color: '#991B1B', icon: 'alert-circle-outline' },
  success: { bg: '#F0FDF4', color: '#166534', icon: 'checkmark-circle-outline' },
  info: { bg: '#F9FAFB', color: '#374151', icon: 'information-circle-outline' },
} as const;

export default function LoginForm() {
  const router = useRouter();
  const dispatch = useDispatch<AppDispatch>();
  const insets = useSafeAreaInsets();

  const [message, setMessage] = useState<Message>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [focusedField, setFocusedField] = useState<Field | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const handleLogin = async (values: { email: string; password: string }) => {
    setMessage(null);
    setIsLoading(true);
    try {
      await dispatch(login(values)).unwrap();
      setMessage({ type: 'success', text: 'Login successful!' });
      setTimeout(() => {
        router.replace('/(tabs)/home' as any);
      }, 1000);
    } catch (error: any) {
      setMessage({
        type: 'error',
        text: typeof error === 'string' && error ? error : 'Invalid email or password. Please try again.',
      });
    } finally {
      setIsLoading(false);
    }
  };

  const fieldBox = (field: Field, hasError: boolean) => ({
    alignItems: 'center' as const,
    backgroundColor: AppColors.surface,
    borderWidth: 1,
    borderColor: hasError ? AppColors.error : focusedField === field ? AppColors.primary : AppColors.borderStrong,
    borderRadius: 10,
    height: 52,
  });

  const inputLook = {
    flex: 1,
    height: 50,
    backgroundColor: 'transparent',
    borderWidth: 0,
    focusStyle: { borderWidth: 0, outlineWidth: 0 },
    color: AppColors.textPrimary,
    fontSize: 16,
    paddingHorizontal: 14,
    placeholderTextColor: AppColors.textMuted as any,
    autoCapitalize: 'none' as const,
    autoCorrect: false,
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: AppColors.background }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView
        backgroundColor={AppColors.background}
        contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', paddingBottom: insets.bottom }}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
      >
        <YStack padding={24} gap={32} width="100%" maxWidth={420} alignSelf="center">
          <YStack alignItems="center" gap={20}>
            <Image
              source={logo}
              style={{ width: 104, height: 104, borderRadius: 22 }}
              accessibilityLabel="nuna"
            />
            <YStack alignItems="center" gap={6}>
              <Text fontSize={24} fontWeight="700" color={AppColors.textPrimary}>
                Stock Management
              </Text>
              <Text fontSize={15} color={AppColors.textSecondary}>
                Sign in to your staff account
              </Text>
            </YStack>
          </YStack>

          <Formik
            initialValues={{ email: '', password: '' }}
            validationSchema={LoginSchema}
            onSubmit={handleLogin}
          >
            {({ handleChange, handleBlur, handleSubmit, values, errors, touched }) => (
              <YStack gap={18}>
                {message ? (
                  <XStack
                    padding={12}
                    borderRadius={10}
                    gap={8}
                    alignItems="center"
                    backgroundColor={messageLook[message.type].bg}
                  >
                    <Ionicons
                      name={messageLook[message.type].icon}
                      size={18}
                      color={messageLook[message.type].color}
                    />
                    <Text flex={1} fontSize={14} color={messageLook[message.type].color}>
                      {message.text}
                    </Text>
                  </XStack>
                ) : null}

                <YStack gap={6}>
                  <Text fontSize={14} fontWeight="600" color={AppColors.textSecondaryStrong}>
                    Email
                  </Text>
                  <XStack {...fieldBox('email', !!(errors.email && touched.email))}>
                    <Input
                      {...inputLook}
                      placeholder="Enter your email"
                      value={values.email}
                      onChangeText={handleChange('email')}
                      onFocus={() => setFocusedField('email')}
                      onBlur={(e) => {
                        setFocusedField(null);
                        handleBlur('email')(e);
                      }}
                      keyboardType="email-address"
                      autoComplete="email"
                    />
                  </XStack>
                  {errors.email && touched.email ? (
                    <Text fontSize={13} color={AppColors.error}>{errors.email}</Text>
                  ) : null}
                </YStack>

                <YStack gap={6}>
                  <Text fontSize={14} fontWeight="600" color={AppColors.textSecondaryStrong}>
                    Password
                  </Text>
                  <XStack {...fieldBox('password', !!(errors.password && touched.password))}>
                    <Input
                      {...inputLook}
                      placeholder="Enter your password"
                      value={values.password}
                      onChangeText={handleChange('password')}
                      onFocus={() => setFocusedField('password')}
                      onBlur={(e) => {
                        setFocusedField(null);
                        handleBlur('password')(e);
                      }}
                      onSubmitEditing={() => handleSubmit()}
                      returnKeyType="go"
                      secureTextEntry={!showPassword}
                      autoComplete="password"
                    />
                    <TouchableOpacity
                      onPress={() => setShowPassword((shown) => !shown)}
                      accessibilityRole="button"
                      accessibilityLabel={showPassword ? 'Hide password' : 'Show password'}
                      style={{ width: 48, height: 50, alignItems: 'center', justifyContent: 'center' }}
                    >
                      <Ionicons
                        name={showPassword ? 'eye-off-outline' : 'eye-outline'}
                        size={22}
                        color={AppColors.textSecondary}
                      />
                    </TouchableOpacity>
                  </XStack>
                  {errors.password && touched.password ? (
                    <Text fontSize={13} color={AppColors.error}>{errors.password}</Text>
                  ) : null}
                </YStack>

                <Button
                  onPress={() => handleSubmit()}
                  disabled={isLoading}
                  opacity={isLoading ? 0.7 : 1}
                  backgroundColor={AppColors.primary}
                  borderWidth={0}
                  borderRadius={10}
                  pressStyle={{ backgroundColor: AppColors.primaryDark }}
                  height={52}
                  icon={isLoading ? () => <Spinner size="small" color="white" /> : undefined}
                >
                  <Text color="white" fontWeight="700" fontSize={16}>
                    {isLoading ? 'Signing in...' : 'Login'}
                  </Text>
                </Button>

                <TouchableOpacity
                  onPress={() =>
                    setMessage({ type: 'info', text: 'Ask your administrator to reset your password.' })
                  }
                  accessibilityRole="button"
                  style={{ alignSelf: 'center', padding: 8 }}
                >
                  <Text color={AppColors.textSecondary} fontSize={14} fontWeight="600">
                    Forgot password?
                  </Text>
                </TouchableOpacity>
              </YStack>
            )}
          </Formik>
        </YStack>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
