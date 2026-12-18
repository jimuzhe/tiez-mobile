import { observeLanguage } from './src/i18n/language';
import { useEffect } from 'react';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AppNavigator from './src/navigation/AppNavigator';
import { AppDialogHost } from './src/components/AppDialog';
import { ThemeProvider } from './src/theme/ThemeContext';
import { HapticProvider } from './src/context/HapticContext';
import { checkForUpdatesOnLaunch } from './src/lib/updateChecker';
import { loadMobileSyncSettings } from './src/lib/sync';
import { syncShortcutRelay } from './src/lib/shortcutRelay';

export default function App() {
  useEffect(observeLanguage, []);
  // Settings saved before the 上传到电脑 shortcut existed get their keychain copy here.
  useEffect(() => {
    loadMobileSyncSettings().then(syncShortcutRelay).catch(() => {});
  }, []);
  useEffect(() => {
    const timer = setTimeout(() => {
      void checkForUpdatesOnLaunch();
    }, 4000);
    return () => clearTimeout(timer);
  }, []);

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <ThemeProvider>
        <HapticProvider>
          <SafeAreaProvider>
            <AppNavigator />
            <AppDialogHost />
          </SafeAreaProvider>
        </HapticProvider>
      </ThemeProvider>
    </GestureHandlerRootView>
  );
}
