import React, { useState, useEffect } from 'react';
import { StyleSheet, Text, View, TextInput, TouchableOpacity, ActivityIndicator, KeyboardAvoidingView, Platform, ScrollView, Image } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Mail, Lock } from 'lucide-react-native';
import { authApi, setAuthToken, tripsApi } from '../services/api';
import { Theme } from '../constants/theme';

export default function LoginScreen({ navigation }: { navigation: any }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [checkingSession, setCheckingSession] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let isMounted = true;

    const checkSessionAndTrip = async () => {
      try {
        const token = await AsyncStorage.getItem('jwt_token');
        const name = await AsyncStorage.getItem('passenger_name');

        if (token && name && isMounted) {
          setAuthToken(token);

          const savedTripId = await AsyncStorage.getItem('active_trip_id');
          const savedVehicleId = await AsyncStorage.getItem('active_vehicle_id');
          const savedRouteName = await AsyncStorage.getItem('active_route_name');

          if (savedTripId && savedVehicleId && savedRouteName) {
            try {
              const data = await tripsApi.getDashboard(savedTripId);
              if (data && data.trip_status === 'ACTIVE' && isMounted) {
                navigation.replace('Dashboard', { tripId: savedTripId, vehicleId: savedVehicleId, routeName: savedRouteName, passengerName: name });
                return;
              }
            } catch (apiErr) {
              console.warn("Failed to check active trip status on startup:", apiErr);
            }
          }
          if (isMounted) navigation.replace('Verify', { passengerName: name });
        }
      } catch (err) {
        console.error("Session check failed:", err);
      } finally {
        if (isMounted) setCheckingSession(false);
      }
    };
    checkSessionAndTrip();

    return () => { isMounted = false; };
  }, []);

  const handleLogin = async () => {
    if (!email || !password) {
      setError('Please enter both email and password.');
      return;
    }
    setError('');
    setLoading(true);

    try {
      const res = await authApi.login(email, password);

      if (!res || !res.access_token) {
        setAuthToken(null);
        setError('Invalid Mail ID or Password');
        setPassword('');
        setLoading(false);
        return;
      }

      await AsyncStorage.setItem('jwt_token', res.access_token);
      const pName = res.name || (res as any).full_name || 'Passenger';
      await AsyncStorage.setItem('passenger_name', pName);

      navigation.replace('Verify', { passengerName: pName });
    } catch (err: any) {
      const errorMsg = String(err.message || '').toLowerCase();
      if (errorMsg.includes('network') || errorMsg.includes('fetch')) {
        setError('Network error. Please check your connection and try again.');
      } else {
        // Displays the backend HTTP 401 error natively
        setError(err.message || 'Invalid Mail ID or Password');
        setPassword(''); // Empties the password field on failure
      }
      setLoading(false);
    }
  };

  if (checkingSession) {
    return (
      <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
        <View style={{ flex: 1, justifyContent: 'center', alignItems: 'center' }}>
          <ActivityIndicator size="large" color={Theme.colors.brandEmerald} />
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={styles.container} edges={['top', 'left', 'right', 'bottom']}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : 'height'} style={{ flex: 1 }}>
        <ScrollView contentContainerStyle={styles.scrollContainer} keyboardShouldPersistTaps="handled">
          <View style={styles.headerContainer}>
            <Image source={require('../../images/drivko_logo-nobg.png')} style={styles.logoImage} resizeMode="contain" />
          </View>

          <View style={styles.formCard}>
            <Text style={styles.cardTitle}>Passenger Login</Text>
            {error ? <Text style={styles.errorText}>{error}</Text> : null}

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
                editable={!loading}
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
                editable={!loading}
              />
            </View>

            <View style={styles.separator} />

            <TouchableOpacity style={styles.submitBtn} onPress={handleLogin} disabled={loading}>
              {loading ? <ActivityIndicator color="#ffffff" /> : <Text style={styles.submitBtnText}>AUTHENTICATE</Text>}
            </TouchableOpacity>

            <TouchableOpacity style={styles.toggleBtn} onPress={() => navigation.replace('Register')} disabled={loading}>
              <Text style={styles.toggleBtnText}>
                New Passenger? <Text style={styles.linkText}>Register profile here</Text>
              </Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.footerText}>DRIVKO PASSENGER v1.0.0</Text>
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
  errorText: { color: Theme.colors.error, fontSize: 13, marginBottom: 16, textAlign: 'center' },
  footerText: { textAlign: 'center', color: Theme.colors.brandGray, fontSize: 9, marginTop: 32, letterSpacing: 1, fontWeight: 'bold' }
});