import { useRef, useState, useEffect } from 'react';
import { PanResponder, StyleSheet, Text, View } from 'react-native';
import { useTheme } from '../../theme/ThemeContext';
import { useHaptics } from '../../context/HapticContext';
import { Group, SettingsPage } from './ui';

/** 触感反馈: the existing 0–5 strength slider (drag or tap a segment). */
export default function HapticSettings() {
  const { colors } = useTheme();
  const { hapticLevel, setHapticLevel, triggerHaptic } = useHaptics();
  const [trackWidth, setTrackWidth] = useState(0);
  const trackWidthRef = useRef(0);
  const levelRef = useRef(hapticLevel);

  useEffect(() => { levelRef.current = hapticLevel; }, [hapticLevel]);
  useEffect(() => { trackWidthRef.current = trackWidth; }, [trackWidth]);

  const handleDrag = (x: number) => {
    const w = trackWidthRef.current;
    if (w === 0) return;
    const next = Math.floor((Math.max(0, Math.min(x, w - 0.1)) / w) * 6);
    if (next !== levelRef.current && next >= 0 && next <= 5) {
      levelRef.current = next;
      void setHapticLevel(next);
      triggerHaptic(next);
    }
  };

  const pan = useRef(PanResponder.create({
    onStartShouldSetPanResponder: () => true,
    onMoveShouldSetPanResponder: () => true,
    onPanResponderGrant: (e) => handleDrag(e.nativeEvent.locationX),
    onPanResponderMove: (e) => handleDrag(e.nativeEvent.locationX),
  })).current;

  return (
    <SettingsPage>
      <Group footer={hapticLevel === 0 ? '已关闭触感反馈。' : `当前强度：${hapticLevel} 档。向左拖到「关」可关闭。`}>
        <View style={styles.wrap}>
          <View style={styles.track} onLayout={(e) => setTrackWidth(e.nativeEvent.layout.width)} {...pan.panHandlers}>
            {[0, 1, 2, 3, 4, 5].map((level) => (
              <View key={level} style={styles.cell} pointerEvents="none">
                {level === 0 ? (
                  <Text style={{ color: hapticLevel === 0 ? colors.text : colors.mutedText, fontSize: 13, fontWeight: '600' }}>关</Text>
                ) : (
                  <View
                    style={[
                      styles.bar,
                      { backgroundColor: hapticLevel >= level ? colors.accent : colors.fill },
                      level === 1 && styles.barStart,
                      level === 5 && styles.barEnd,
                    ]}
                  />
                )}
              </View>
            ))}
          </View>
        </View>
      </Group>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  wrap: { paddingHorizontal: 16, paddingVertical: 14 },
  track: { flexDirection: 'row', height: 40, alignItems: 'center' },
  cell: { flex: 1, height: '100%', justifyContent: 'center', alignItems: 'center' },
  bar: { height: 8, alignSelf: 'stretch', marginHorizontal: 2 },
  barStart: { borderTopLeftRadius: 4, borderBottomLeftRadius: 4 },
  barEnd: { borderTopRightRadius: 4, borderBottomRightRadius: 4 },
});
