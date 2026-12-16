import React, { useState, useEffect, useRef } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Mail, Lock, User } from 'lucide-react-native';
import { authApi } from '../services/api';
import { Theme } from '../constants/theme';

export default function RegisterScreen({ navigation }: { navigation: any }) {
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const timeoutRef = useRef<NodeJS.Timeout | null>(null);

  // Clean up the timeout if the component unmounts before navigation fires
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    };
  }, []);

  const handleRegister = async () => {
    if (!fullName || !email || !password) {
      setError('Please fill in all fields.');
      return;
    }
    setError('');
    setSuccess('');
    setLoading(true);

    try {
      await authApi.register(email, password, fullName);
      setSuccess('Profile created successfully! Redirecting to login...');

      timeoutRef.current = setTimeout(() => {
        navigation.replace('Login');
      }, 2000);

    } catch (err: any) {
      setError(err.message || 'Registration failed.');
      setLoading(false);
    }
  };

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
          <View style={styles.headerContainer}>
            <Image source={require('../../images/drivko_logo-nobg.png')} style={styles.logoImage} resizeMode="contain" />
          </View>

          <View style={styles.formCard}>
            <Text style={styles.cardTitle}>Passenger Registration</Text>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}
            {success ? <Text style={styles.successText}>{success}</Text> : null}

            <View style={styles.inputWrapper}>
              <User size={16} color={Theme.colors.brandGray} style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Full Name"
                placeholderTextColor={Theme.colors.brandGray}
                value={fullName}
                onChangeText={setFullName}
                autoCapitalize="words"
                editable={!loading && !success}
              />
            </View>

            <View style={styles.inputWrapper}>
              <Mail size={16} color={Theme.colors.brandGray} style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Passenger Email"
                placeholderTextColor={Theme.colors.brandGray}
                value={email}
                onChangeText={(text) => setEmail(text.trim())}
                keyboardType="email-address"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading && !success}
              />
            </View>

            <View style={styles.inputWrapper}>
              <Lock size={16} color={Theme.colors.brandGray} style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Password"
                placeholderTextColor={Theme.colors.brandGray}
                secureTextEntry
                value={password}
                onChangeText={setPassword}
                autoCapitalize="none"
                autoCorrect={false}
                editable={!loading && !success}
              />
            </View>

            <View style={styles.separator} />

            <TouchableOpacity style={styles.submitBtn} onPress={handleRegister} disabled={loading || !!success}>
              {loading ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.submitBtnText}>REGISTER PROFILE</Text>}
            </TouchableOpacity>

            <TouchableOpacity style={styles.toggleBtn} onPress={() => navigation.replace('Login')} disabled={loading || !!success}>
              <Text style={styles.toggleBtnText}>
                Already registered? <Text style={styles.linkText}>Login here</Text>
              </Text>
            </TouchableOpacity>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Theme.colors.background },
  scrollContainer: { flexGrow: 1, padding: 24, paddingTop: 48 },
  headerContainer: { alignItems: 'center', marginBottom: 32 },
  logoImage: { width: 165, height: 70, marginBottom: 8 },
  formCard: { backgroundColor: Theme.colors.card, borderRadius: 16, borderWidth: 1, borderColor: Theme.colors.border, padding: 24, shadowColor: Theme.colors.brandDarkBlue, shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.05, shadowRadius: 10, elevation: 4 },
  cardTitle: { fontSize: 16, fontWeight: 'bold', color: Theme.colors.brandDarkBlue, marginBottom: 20 },
  inputWrapper: { flexDirection: 'row', alignItems: 'center', backgroundColor: '#F8FAFC', borderWidth: 1, borderColor: Theme.colors.border, borderRadius: 8, marginBottom: 16, paddingHorizontal: 12, height: 48 },
  inputIcon: { marginRight: 10 },
  input: { flex: 1, color: Theme.colors.brandDarkBlue, fontSize: 14 },
  separator: { height: 1, backgroundColor: Theme.colors.border, marginVertical: 12 },
  submitBtn: { backgroundColor: Theme.colors.brandEmerald, borderRadius: 8, height: 48, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  submitBtnText: { color: '#ffffff', fontSize: 12, fontWeight: 'bold', letterSpacing: 1 },
  toggleBtn: { marginTop: 16, alignItems: 'center' },
  toggleBtnText: { color: Theme.colors.brandGray, fontSize: 12, fontWeight: '600' },
  linkText: { color: '#3b82f6', fontWeight: 'bold' },
  errorText: { color: Theme.colors.error, fontSize: 13, marginBottom: 16 },
  successText: { color: Theme.colors.success, fontSize: 13, marginBottom: 16 }
});