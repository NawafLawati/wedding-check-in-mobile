import React, { useCallback, useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  Alert,
} from 'react-native';
import {
  CameraView,
  useCameraPermissions,
  type BarcodeScanningResult,
} from 'expo-camera';
import { router } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../../src/lib/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';

const { width } = Dimensions.get('window');

export default function ScannerScreen() {
  const [eventId, setEventId] = useState<string>('');
  const [eventName, setEventName] = useState<string>('');
  const [permission, requestPermission] = useCameraPermissions();
  
  // Load the selected event from AsyncStorage
  useEffect(() => {
    const loadSelectedEvent = async () => {
      try {
        const selectedEventStr = await AsyncStorage.getItem('selectedEvent');
        if (selectedEventStr) {
          const selectedEvent = JSON.parse(selectedEventStr);
          setEventId(selectedEvent.id);
          setEventName(selectedEvent.name);
          console.log('Loaded event:', selectedEvent);
        }
      } catch (error) {
        console.error('Error loading selected event:', error);
      }
    };
    
    loadSelectedEvent();
  }, []);
  const [scanned, setScanned] = useState(false);
  const [scanResult, setScanResult] = useState<{
    success: boolean;
    message: string;
    alreadyCheckedIn?: boolean;
    checkedInAt?: string;
    guestName?: string;
  } | null>(null);

  const handleBarcodeScanned = useCallback(
    async (result: BarcodeScanningResult) => {
      if (scanned) return;
      setScanned(true);

      try {
        const phoneNumber = result.data.trim();
        
        // Validate phone number format
        if (!phoneNumber || phoneNumber.length < 7) {
          throw new Error('Invalid QR code format');
        }

        console.log('Scanning for phone:', phoneNumber, 'eventId:', eventId);
        
        // Normalize phone number - try both with and without +968 prefix
        const normalizedPhone = phoneNumber.replace(/^\+/, ''); // Remove + if present
        const searchPhones = [
          phoneNumber, // Original input
          `+968${normalizedPhone}`, // With +968 prefix
          normalizedPhone // Without +968 prefix
        ];
        
        console.log('Searching for phones:', searchPhones);
        
        // First check if guest exists with any of the phone number formats
        let guestData = null;
        let guestError = null;
        
        for (const searchPhone of searchPhones) {
          const { data, error } = await supabase
            .from('guests')
            .select('id, name, phone')
            .eq('phone', searchPhone)
            .single();
            
          if (data && !error) {
            guestData = data;
            guestError = null;
            console.log('Found guest with phone:', searchPhone);
            break;
          }
        }

        if (guestError || !guestData) {
          console.log('Guest not found:', guestError);
          throw new Error('Guest not found');
        }

        console.log('Guest found:', guestData);

        // Check if guest is assigned to this event
        const { data: guestEventData, error: guestEventError } = await supabase
          .from('guest_events')
          .select('event_id, checked_in_at')
          .eq('guest_id', guestData.id)
          .eq('event_id', eventId)
          .single();

        if (guestEventError || !guestEventData) {
          console.log('Guest not assigned to event:', guestEventError);
          throw new Error('Guest not assigned to this event');
        }

        console.log('Guest event found:', guestEventData);

        // Check if already checked in
        if (guestEventData.checked_in_at) {
          const checkInTime = new Date(guestEventData.checked_in_at).toLocaleTimeString();
          setScanResult({
            success: false,
            message: 'Guest already checked in',
            alreadyCheckedIn: true,
            checkedInAt: checkInTime,
            guestName: guestData.name,
          });
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
          return;
        }

        // Record the check-in
        console.log('Attempting to update guest_events:', {
          guest_id: guestData.id,
          event_id: eventId,
          checked_in_at: new Date().toISOString()
        });
        
        const { error: checkInError } = await supabase
          .from('guest_events')
          .update({ 
            checked_in_at: new Date().toISOString()
          })
          .eq('guest_id', guestData.id)
          .eq('event_id', eventId);

        if (checkInError) {
          console.error('Check-in update error:', checkInError);
          throw new Error(`Failed to record check-in: ${checkInError.message}`);
        }

        // Success!
        setScanResult({
          success: true,
          message: `Successfully checked in ${guestData.name}`,
          guestName: guestData.name,
        });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      } catch (error) {
        console.error('Scan error:', error);
        const errorMessage = error instanceof Error ? error.message : 'An error occurred while processing the scan';
        setScanResult({
          success: false,
          message: errorMessage,
        });
        Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
      }
    },
    [scanned, eventId]
  );

  const handleScanAgain = () => {
    setScanned(false);
    setScanResult(null);
  };

  const handleGoBack = () => {
    router.back();
  };

  // Permissions loading state
  if (!permission) {
    return (
      <View style={styles.container}>
        <Text style={styles.message}>Loading camera permissions...</Text>
      </View>
    );
  }

  // No event selected
  if (!eventId || !eventName) {
    return (
      <View style={styles.container}>
        <Text style={styles.message}>No event selected</Text>
        <TouchableOpacity style={styles.button} onPress={() => router.back()}>
          <Text style={styles.buttonText}>Go Back</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Permissions not granted yet
  if (!permission.granted) {
    return (
      <View style={styles.container}>
        <Text style={styles.message}>
          We need your permission to show the camera
        </Text>
        <TouchableOpacity style={styles.button} onPress={requestPermission}>
          <Text style={styles.buttonText}>Grant Permission</Text>
        </TouchableOpacity>
      </View>
    );
  }

  // Result screen (unmounts camera to save resources)
  if (scanResult) {
    return (
      <View style={styles.container}>
        <View style={styles.header}>
          <TouchableOpacity style={styles.backButton} onPress={handleGoBack}>
            <Ionicons name="arrow-back" size={24} color="white" />
          </TouchableOpacity>
          <Text style={styles.headerTitle}>Scan Result</Text>
        </View>

        <View style={styles.resultContainer}>
          <View style={styles.resultIcon}>
            {scanResult.success ? (
              <Ionicons name="checkmark-circle" size={64} color="#10B981" />
            ) : (
              <Ionicons name="close-circle" size={64} color="#EF4444" />
            )}
          </View>

          <Text style={styles.resultTitle}>
            {scanResult.success ? 'Success!' : 'Error'}
          </Text>

          <Text style={styles.resultMessage}>{scanResult.message}</Text>

          {scanResult.alreadyCheckedIn && (
            <View style={styles.alreadyCheckedIn}>
              <Text style={styles.alreadyCheckedInText}>
                Already checked in at {scanResult.checkedInAt}
              </Text>
            </View>
          )}

          <View style={styles.buttonRow}>
            <TouchableOpacity style={styles.button} onPress={handleScanAgain}>
              <Text style={styles.buttonText}>Scan Again</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryButton} onPress={handleGoBack}>
              <Text style={styles.secondaryButtonText}>Go Back</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    );
  }

  // Scanner screen
  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.backButton} onPress={handleGoBack}>
          <Ionicons name="arrow-back" size={24} color="white" />
        </TouchableOpacity>
        <Text style={styles.headerTitle}>QR Scanner - {eventName || 'No Event'}</Text>
      </View>

      <View style={styles.scannerContainer}>
        <CameraView
          style={styles.scanner}
          facing="back"
          active={!scanned} // pause scanning after first hit
          onBarcodeScanned={handleBarcodeScanned}
          barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
        />

        {/* Overlay frame */}
        <View style={styles.overlay}>
          <View style={styles.scanFrame}>
            <View style={styles.corner} />
            <View style={[styles.corner, styles.cornerTopRight]} />
            <View style={[styles.corner, styles.cornerBottomLeft]} />
            <View style={[styles.corner, styles.cornerBottomRight]} />
          </View>
        </View>

        <View style={styles.instructions}>
          <Text style={styles.instructionsText}>
            Point camera at guest&apos;s QR code
          </Text>
        </View>
      </View>
    </View>
  );
}

const BLUE = '#3B82F6';

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#000',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    paddingTop: 50,
  },
  backButton: {
    padding: 8,
  },
  headerTitle: {
    color: 'white',
    fontSize: 18,
    fontWeight: '600',
    marginLeft: 8,
  },
  message: {
    color: 'white',
    fontSize: 18,
    textAlign: 'center',
    marginTop: 100,
  },
  button: {
    backgroundColor: BLUE,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    marginTop: 20,
    alignSelf: 'center',
  },
  secondaryButton: {
    backgroundColor: 'white',
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#E5E7EB',
    marginTop: 20,
    alignSelf: 'center',
  },
  buttonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButtonText: {
    color: '#374151',
    fontSize: 16,
    fontWeight: '600',
  },
  scannerContainer: {
    flex: 1,
    position: 'relative',
  },
  scanner: {
    ...StyleSheet.absoluteFillObject,
  },
  overlay: {
    ...StyleSheet.absoluteFillObject,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scanFrame: {
    width: width * 0.7,
    height: width * 0.7,
    position: 'relative',
  },
  corner: {
    position: 'absolute',
    width: 30,
    height: 30,
    borderTopWidth: 4,
    borderLeftWidth: 4,
    borderColor: BLUE,
  },
  cornerTopRight: {
    top: 0,
    right: 0,
    borderTopWidth: 4,
    borderRightWidth: 4,
    borderLeftWidth: 0,
  },
  cornerBottomLeft: {
    bottom: 0,
    left: 0,
    borderBottomWidth: 4,
    borderLeftWidth: 4,
    borderTopWidth: 0,
  },
  cornerBottomRight: {
    bottom: 0,
    right: 0,
    borderBottomWidth: 4,
    borderRightWidth: 4,
    borderTopWidth: 0,
    borderLeftWidth: 0,
  },
  instructions: {
    position: 'absolute',
    bottom: 100,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  instructionsText: {
    color: 'white',
    fontSize: 16,
    textAlign: 'center',
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  resultContainer: {
    flex: 1,
    backgroundColor: 'white',
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  resultIcon: {
    marginBottom: 20,
  },
  resultTitle: {
    fontSize: 24,
    fontWeight: 'bold',
    marginBottom: 16,
    textAlign: 'center',
  },
  resultMessage: {
    fontSize: 18,
    textAlign: 'center',
    marginBottom: 24,
    color: '#374151',
    lineHeight: 24,
  },
  alreadyCheckedIn: {
    backgroundColor: '#F3F4F6',
    padding: 10,
    borderRadius: 8,
    marginTop: 20,
  },
  alreadyCheckedInText: {
    color: '#374151',
    fontSize: 14,
    textAlign: 'center',
  },
  buttonRow: {
    flexDirection: 'row',
    gap: 16,
    marginTop: 10,
  },
});
