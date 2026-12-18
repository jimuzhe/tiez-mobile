import { observeLanguage } from './src/i18n/language';
import { useEffect } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { AppDialogHost } from './src/components/AppDialog';
import { ThemeProvider } from './src/theme/ThemeContext';
import { HapticProvider } from './src/context/HapticContext';
import { checkForUpdatesOnLaunch } from './src/lib/updateChecker';

export default function App() {
  useEffect(observeLanguage, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      void checkForUpdatesOnLaunch();
    }, 4000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <ThemeProvider>
      <HapticProvider>
        <SafeAreaProvider>
          <AppNavigator />
          <AppDialogHost />
        </SafeAreaProvider>
      </HapticProvider>
    </ThemeProvider>
  );
}
