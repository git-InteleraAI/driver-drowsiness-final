import React, { useState } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TextInput,
  TouchableOpacity,
  ActivityIndicator,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
} from 'react-native';
import { Shield, Server, Mail, Lock, User } from 'lucide-react-native';
import { authApi, setApiBaseUrl, getApiBaseUrl } from '../services/api';

export default function LoginScreen({ navigation }: { navigation: any }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [serverUrl, setServerUrl] = useState(getApiBaseUrl());
  
  const [isRegister, setIsRegister] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  const handleAuth = async () => {
    if (!email || !password || (isRegister && !fullName)) {
      setError('Please fill in all required fields.');
      return;
    }

    setError('');
    setSuccess('');
    setLoading(true);
    
    // Save backend IP address
    setApiBaseUrl(serverUrl);

    try {
      if (isRegister) {
        await authApi.register(email, password, fullName);
        setSuccess('Account created! Please log in.');
        setIsRegister(false);
        setPassword('');
      } else {
        const res = await authApi.login(email, password);
        // Clear forms
        setEmail('');
        setPassword('');
        navigation.replace('Dashboard', { driverName: res.full_name, driverId: res.driver_id });
      }
    } catch (err: any) {
      setError(err.message || 'Authentication failed. Please verify credentials/server.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      style={styles.container}
    >
      <ScrollView contentContainerStyle={styles.scrollContainer}>
        <View style={styles.headerContainer}>
          <View style={styles.logoCircle}>
            <View style={styles.logoAccent}>
              <Shield size={32} color="#c4874a" />
            </View>
          </View>
          <Text style={styles.title}>AI Accident Prevention</Text>
          <Text style={styles.subtitle}>Driver Monitoring System (DAS)</Text>
        </View>

        <View style={styles.formCard}>
          <Text style={styles.cardTitle}>{isRegister ? 'Driver Registration' : 'Driver Login'}</Text>
          
          {error ? <Text style={styles.errorText}>{error}</Text> : null}
          {success ? <Text style={styles.successText}>{success}</Text> : null}

          {isRegister && (
            <View style={styles.inputWrapper}>
              <User size={16} color="#64748b" style={styles.inputIcon} />
              <TextInput
                style={styles.input}
                placeholder="Full Name"
                placeholderTextColor="#64748b"
                value={fullName}
                onChangeText={setFullName}
                autoCapitalize="words"
              />
            </View>
          )}

          <View style={styles.inputWrapper}>
            <Mail size={16} color="#64748b" style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="Driver Email"
              placeholderTextColor="#64748b"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View style={styles.inputWrapper}>
            <Lock size={16} color="#64748b" style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="Password"
              placeholderTextColor="#64748b"
              secureTextEntry
              value={password}
              onChangeText={setPassword}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <View style={styles.separator} />
          
          <Text style={styles.sectionLabel}>Backend Server IP</Text>
          <View style={styles.inputWrapper}>
            <Server size={16} color="#64748b" style={styles.inputIcon} />
            <TextInput
              style={styles.input}
              placeholder="http://10.0.2.2:8000/api"
              placeholderTextColor="#64748b"
              value={serverUrl}
              onChangeText={setServerUrl}
              autoCapitalize="none"
              autoCorrect={false}
            />
          </View>

          <TouchableOpacity style={styles.submitBtn} onPress={handleAuth} disabled={loading}>
            {loading ? (
              <ActivityIndicator color="#ffffff" />
            ) : (
              <Text style={styles.submitBtnText}>
                {isRegister ? 'REGISTER PROFILE' : 'AUTHENTICATE'}
              </Text>
            )}
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.toggleBtn}
            onPress={() => setIsRegister(!isRegister)}
            disabled={loading}
          >
            <Text style={styles.toggleBtnText}>
              {isRegister ? 'Already registered? Login here' : 'New Driver? Register profile here'}
            </Text>
          </TouchableOpacity>
        </View>

        <Text style={styles.footerText}>DAS MODULE v1.0.0 • SUPABASE CLOUD SYNC</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#0f0e0d',
  },
  scrollContainer: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: 24,
  },
  headerContainer: {
    alignItems: 'center',
    marginBottom: 32,
  },
  logoCircle: {
    width: 72,
    height: 72,
    borderRadius: 36,
    borderWidth: 1,
    borderColor: '#c4874a44',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 16,
  },
  logoAccent: {
    width: 54,
    height: 54,
    borderRadius: 27,
    backgroundColor: '#1b1a18',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: '#c4874a88',
  },
  title: {
    fontSize: 22,
    fontWeight: 'bold',
    color: '#f8fafc',
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 11,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    color: '#64748b',
    marginTop: 4,
    letterSpacing: 2,
    textTransform: 'uppercase',
  },
  formCard: {
    backgroundColor: '#161513',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#2e2c29',
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 10,
    elevation: 8,
  },
  cardTitle: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#f8fafc',
    marginBottom: 20,
  },
  sectionLabel: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#64748b',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 8,
    marginTop: 4,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f0e0d',
    borderWidth: 1,
    borderColor: '#2e2c29',
    borderRadius: 8,
    marginBottom: 16,
    paddingHorizontal: 12,
    height: 48,
  },
  inputIcon: {
    marginRight: 10,
  },
  input: {
    flex: 1,
    color: '#f8fafc',
    fontSize: 14,
  },
  separator: {
    height: 1,
    backgroundColor: '#2e2c29',
    marginVertical: 12,
  },
  submitBtn: {
    backgroundColor: '#c4874a',
    borderRadius: 8,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 12,
  },
  submitBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    fontWeight: 'bold',
    letterSpacing: 2,
  },
  toggleBtn: {
    marginTop: 16,
    alignItems: 'center',
  },
  toggleBtnText: {
    color: '#64748b',
    fontSize: 12,
  },
  errorText: {
    color: '#ef4444',
    fontSize: 13,
    marginBottom: 16,
  },
  successText: {
    color: '#22c55e',
    fontSize: 13,
    marginBottom: 16,
  },
  footerText: {
    textAlign: 'center',
    color: '#475569',
    fontSize: 9,
    fontFamily: Platform.OS === 'ios' ? 'Courier' : 'monospace',
    marginTop: 32,
    letterSpacing: 1,
  },
});
