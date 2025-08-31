import React, { useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ScrollView,
  TextInput,
  Modal,
} from 'react-native';
import { router } from 'expo-router';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../src/lib/supabase';
import AsyncStorage from '@react-native-async-storage/async-storage';

interface Event {
  id: string;
  slug: string;
  name: string;
  starts_at?: string;
  created_at: string;
}

export default function HomeScreen() {
  const [events, setEvents] = useState<Event[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<Event | null>(null);
  const [stats, setStats] = useState<Record<string, { total: number; checkedIn: number }>>({});
  const [loading, setLoading] = useState(true);
  const [showManualModal, setShowManualModal] = useState(false);
  const [manualPhoneNumber, setManualPhoneNumber] = useState('');

  useEffect(() => {
    fetchEvents();
  }, []);

  const fetchEvents = async () => {
    try {
      const { data, error } = await supabase
        .from('events')
        .select('id, slug, name, starts_at, created_at')
        .order('created_at', { ascending: false });

      if (error) {
        console.error('Error fetching events:', error);
        Alert.alert('Error', 'Failed to load events');
        return;
      }

      if (data && data.length > 0) {
        setEvents(data);
        setSelectedEvent(data[0]);
      }
    } catch (error) {
      console.error('Error fetching events:', error);
      Alert.alert('Error', 'Failed to load events');
    } finally {
      setLoading(false);
    }
  };

  const handleStartScanning = async () => {
    if (!selectedEvent) {
      Alert.alert('Error', 'Please select an event first');
      return;
    }
    
    // Store the selected event in AsyncStorage
    await AsyncStorage.setItem('selectedEvent', JSON.stringify(selectedEvent));
    
    // Navigate to scanner
    router.push('/scanner');
  };

  const handleManualEntry = () => {
    if (!selectedEvent) {
      Alert.alert('Error', 'Please select an event first');
      return;
    }
    
    setShowManualModal(true);
  };

  const handleManualCheckIn = () => {
    if (!manualPhoneNumber || manualPhoneNumber.trim().length < 7) {
      Alert.alert('Error', 'Please enter a valid phone number (at least 7 digits)');
      return;
    }
    
    performCheckIn(manualPhoneNumber.trim());
    setShowManualModal(false);
    setManualPhoneNumber('');
  };

  const performCheckIn = async (phoneNumber: string) => {
    try {
      console.log('Manual check-in for phone:', phoneNumber, 'eventId:', selectedEvent?.id);
      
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
        Alert.alert('Error', 'Guest not found');
        return;
      }

      console.log('Guest found:', guestData);

      // Check if guest is assigned to this event
      const { data: guestEventData, error: guestEventError } = await supabase
        .from('guest_events')
        .select('event_id, checked_in_at')
        .eq('guest_id', guestData.id)
        .eq('event_id', selectedEvent!.id)
        .single();

      if (guestEventError || !guestEventData) {
        console.log('Guest not assigned to event:', guestEventError);
        Alert.alert('Error', 'Guest not assigned to this event');
        return;
      }

      console.log('Guest event found:', guestEventData);

      // Check if already checked in
      if (guestEventData.checked_in_at) {
        const checkInTime = new Date(guestEventData.checked_in_at).toLocaleTimeString();
        Alert.alert('Already Checked In', `Guest ${guestData.name} was already checked in at ${checkInTime}`);
        return;
      }

      // Record the check-in
      console.log('Attempting to update guest_events:', {
        guest_id: guestData.id,
        event_id: selectedEvent!.id,
        checked_in_at: new Date().toISOString()
      });
      
      const { error: checkInError } = await supabase
        .from('guest_events')
        .update({ 
          checked_in_at: new Date().toISOString()
        })
        .eq('guest_id', guestData.id)
        .eq('event_id', selectedEvent!.id);

      if (checkInError) {
        console.error('Check-in update error:', checkInError);
        Alert.alert('Error', `Failed to record check-in: ${checkInError.message}`);
        return;
      }

      Alert.alert('Success', `Successfully checked in ${guestData.name}`);
      
      // Force a small delay to ensure the database update is committed
      await new Promise(resolve => setTimeout(resolve, 100));
      
      console.log('Manual check-in completed successfully');
      
    } catch (error) {
      console.error('Manual check-in error:', error);
      Alert.alert('Error', 'An error occurred during check-in');
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <Text style={styles.loadingText}>Loading events...</Text>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView>
        <View style={styles.header}>
          <Text style={styles.title}>Wedding Check-In</Text>
          <Text style={styles.subtitle}>Select an event to start scanning</Text>
        </View>

        {/* Event Selection */}
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <Text style={styles.sectionTitle}>Select Event</Text>
            <TouchableOpacity onPress={fetchEvents} style={styles.refreshButton}>
              <Ionicons name="refresh" size={20} color="#3B82F6" />
            </TouchableOpacity>
          </View>
          <View style={styles.eventSelector}>
            {events.map((event) => (
              <TouchableOpacity
                key={event.id}
                style={[
                  styles.eventButton,
                  selectedEvent?.id === event.id && styles.eventButtonActive
                ]}
                onPress={() => setSelectedEvent(event)}
              >
                <Text style={[
                  styles.eventButtonText,
                  selectedEvent?.id === event.id && styles.eventButtonTextActive
                ]}>
                  {event.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        {/* Action Buttons */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Actions</Text>
          <TouchableOpacity
            style={styles.primaryButton}
            onPress={handleStartScanning}
            disabled={!selectedEvent}
          >
            <Text style={styles.primaryButtonText}>Start Scanning QR Codes</Text>
          </TouchableOpacity>

          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={handleManualEntry}
            disabled={!selectedEvent}
          >
            <Text style={styles.secondaryButtonText}>Manual Phone Entry</Text>
          </TouchableOpacity>
        </View>

        {/* Instructions */}
        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Instructions</Text>
          <View style={styles.instructionItem}>
            <Text style={styles.instructionNumber}>1</Text>
            <Text style={styles.instructionText}>Select the active event above</Text>
          </View>
          <View style={styles.instructionItem}>
            <Text style={styles.instructionNumber}>2</Text>
            <Text style={styles.instructionText}>Tap "Start Scanning" to open camera</Text>
          </View>
          <View style={styles.instructionItem}>
            <Text style={styles.instructionNumber}>3</Text>
            <Text style={styles.instructionText}>Point camera at guest's QR code</Text>
          </View>
          <View style={styles.instructionItem}>
            <Text style={styles.instructionNumber}>4</Text>
            <Text style={styles.instructionText}>Guest will be marked as checked in</Text>
          </View>
        </View>
      </ScrollView>

      {/* Manual Entry Modal */}
      <Modal
        visible={showManualModal}
        transparent={true}
        animationType="slide"
        onRequestClose={() => setShowManualModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent}>
            <Text style={styles.modalTitle}>Manual Check-In</Text>
            <Text style={styles.modalSubtitle}>Enter guest phone number:</Text>
            
            <TextInput
              style={styles.phoneInput}
              placeholder="e.g., 96195854"
              value={manualPhoneNumber}
              onChangeText={setManualPhoneNumber}
              keyboardType="phone-pad"
              autoFocus={true}
            />
            
            <View style={styles.modalButtons}>
              <TouchableOpacity
                style={styles.modalCancelButton}
                onPress={() => {
                  setShowManualModal(false);
                  setManualPhoneNumber('');
                }}
              >
                <Text style={styles.modalCancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              
              <TouchableOpacity
                style={styles.modalCheckInButton}
                onPress={handleManualCheckIn}
                disabled={!manualPhoneNumber || manualPhoneNumber.trim().length < 7}
              >
                <Text style={styles.modalCheckInButtonText}>Check In</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#f5f5f5',
  },
  header: {
    backgroundColor: '#3B82F6',
    padding: 20,
    alignItems: 'center',
  },
  title: {
    fontSize: 24,
    fontWeight: 'bold',
    color: 'white',
    marginBottom: 8,
  },
  subtitle: {
    fontSize: 16,
    color: 'white',
    opacity: 0.9,
  },
  section: {
    backgroundColor: 'white',
    margin: 16,
    padding: 16,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1F2937',
  },
  refreshButton: {
    padding: 8,
  },
  eventSelector: {
    flexDirection: 'row',
    gap: 12,
  },
  eventButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#E5E7EB',
    alignItems: 'center',
  },
  eventButtonActive: {
    borderColor: '#3B82F6',
    backgroundColor: '#EFF6FF',
  },
  eventButtonText: {
    fontSize: 16,
    fontWeight: '500',
    color: '#6B7280',
  },
  eventButtonTextActive: {
    color: '#3B82F6',
  },
  primaryButton: {
    backgroundColor: '#3B82F6',
    paddingVertical: 16,
    borderRadius: 8,
    alignItems: 'center',
    marginBottom: 12,
  },
  primaryButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '600',
  },
  secondaryButton: {
    backgroundColor: 'white',
    paddingVertical: 16,
    borderRadius: 8,
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#E5E7EB',
  },
  secondaryButtonText: {
    color: '#374151',
    fontSize: 16,
    fontWeight: '600',
  },
  instructionItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  instructionNumber: {
    width: 24,
    height: 24,
    borderRadius: 12,
    backgroundColor: '#3B82F6',
    color: 'white',
    textAlign: 'center',
    lineHeight: 24,
    fontSize: 14,
    fontWeight: 'bold',
    marginRight: 12,
  },
  instructionText: {
    fontSize: 16,
    color: '#374151',
    flex: 1,
  },
  loadingText: {
    fontSize: 18,
    textAlign: 'center',
    marginTop: 100,
    color: '#6B7280',
  },
  // Modal styles
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    backgroundColor: 'white',
    borderRadius: 12,
    padding: 24,
    width: '85%',
    maxWidth: 400,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '600',
    color: '#1F2937',
    textAlign: 'center',
    marginBottom: 8,
  },
  modalSubtitle: {
    fontSize: 16,
    color: '#6B7280',
    textAlign: 'center',
    marginBottom: 20,
  },
  phoneInput: {
    borderWidth: 1,
    borderColor: '#D1D5DB',
    borderRadius: 8,
    padding: 16,
    fontSize: 16,
    marginBottom: 24,
    textAlign: 'center',
  },
  modalButtons: {
    flexDirection: 'row',
    gap: 12,
  },
  modalCancelButton: {
    flex: 1,
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#D1D5DB',
    alignItems: 'center',
  },
  modalCancelButtonText: {
    color: '#6B7280',
    fontSize: 16,
    fontWeight: '500',
  },
  modalCheckInButton: {
    flex: 1,
    backgroundColor: '#3B82F6',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 8,
    alignItems: 'center',
  },
  modalCheckInButtonText: {
    color: 'white',
    fontSize: 16,
    fontWeight: '500',
  },
});
