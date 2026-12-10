import React, { createContext, useContext, useEffect, useState, useCallback, useMemo, useRef } from 'react';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';

type HapticStyle = number | Haptics.ImpactFeedbackStyle | 'selection' | 'success' | 'warning' | 'error' | 'light' | 'medium' | 'heavy';

interface HapticContextType {
  hapticLevel: number;
  setHapticLevel: (level: number) => Promise<void>;
  triggerHaptic: (style?: HapticStyle) => void;
}

const HapticContext = createContext<HapticContextType | undefined>(undefined);

/** Map our 1–5 strength slider to a real ImpactFeedbackStyle. */
function styleForLevel(level: number): Haptics.ImpactFeedbackStyle {
  if (level >= 5) return Haptics.ImpactFeedbackStyle.Heavy;
  if (level >= 4) return Haptics.ImpactFeedbackStyle.Rigid;
  if (level >= 3) return Haptics.ImpactFeedbackStyle.Medium;
  if (level >= 2) return Haptics.ImpactFeedbackStyle.Soft;
  return Haptics.ImpactFeedbackStyle.Light;
}

export const HapticProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [hapticLevel, setLevel] = useState<number>(3);
  const hapticLevelRef = useRef(3);

  useEffect(() => {
    AsyncStorage.getItem('hapticLevel').then(val => {
      if (val !== null) {
        const parsed = parseInt(val, 10);
        if (!isNaN(parsed)) {
          hapticLevelRef.current = parsed;
          setLevel(parsed);
        }
      }
    });
  }, []);

  useEffect(() => {
    hapticLevelRef.current = hapticLevel;
  }, [hapticLevel]);

  const setHapticLevel = useCallback(async (level: number) => {
    hapticLevelRef.current = level;
    setLevel(level);
    await AsyncStorage.setItem('hapticLevel', level.toString());
  }, []);

  const triggerHaptic = useCallback((style?: HapticStyle) => {
    // A bare number is a settings-slider preview for that exact strength.
    // Passing the raw level used to cast 1/2/3… into ImpactFeedbackStyle,
    // which the native API ignores — so the slider felt dead.
    if (typeof style === 'number') {
      if (style <= 0) return;
      void Haptics.impactAsync(styleForLevel(style)).catch(() => {});
      return;
    }

    if (hapticLevelRef.current === 0) return;

    if (style === 'selection') {
      void Haptics.selectionAsync().catch(() => {});
      return;
    }
    if (style === 'success') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
      return;
    }
    if (style === 'warning') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning).catch(() => {});
      return;
    }
    if (style === 'error') {
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error).catch(() => {});
      return;
    }

    let impactStyle: Haptics.ImpactFeedbackStyle;
    if (style === 'light') {
      impactStyle = Haptics.ImpactFeedbackStyle.Light;
    } else if (style === 'medium') {
      impactStyle = Haptics.ImpactFeedbackStyle.Medium;
    } else if (style === 'heavy') {
      impactStyle = Haptics.ImpactFeedbackStyle.Heavy;
    } else {
      impactStyle = styleForLevel(hapticLevelRef.current);
    }

    void Haptics.impactAsync(impactStyle).catch(() => {});
  }, []);

  const value = useMemo(
    () => ({ hapticLevel, setHapticLevel, triggerHaptic }),
    [hapticLevel, setHapticLevel, triggerHaptic],
  );

  return (
    <HapticContext.Provider value={value}>
      {children}
    </HapticContext.Provider>
  );
};

export const useHaptics = () => {
  const context = useContext(HapticContext);
  if (!context) {
    throw new Error('useHaptics must be used within a HapticProvider');
  }
  return context;
};
