import { Fragment, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  Animated,
  Dimensions,
  Easing,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { MenuView } from '@react-native-menu/menu';
import { Feather } from '@expo/vector-icons';
import { useTheme } from '../theme/ThemeContext';
import { useHaptics } from '../context/HapticContext';
import { useReduceMotion } from '../lib/motion';
import { DISABLED_OPACITY, FontSize, Radius } from '../theme/tokens';

export type AppMenuAction = {
  id: string;
  title: string;
  subtitle?: string;
  state?: 'on' | 'off';
  /** SF Symbol name for iOS UIMenu. */
  iosIcon?: string;
  /** Feather icon name for Android custom popover menu. */
  androidIcon?: keyof typeof Feather.glyphMap;
  disabled?: boolean;
};

type Props = {
  title?: string;
  actions: AppMenuAction[];
  onSelect: (id: string) => void;
  /** Open on tap (default) or on long press (e.g. chat message bubble). */
  openOnLongPress?: boolean;
  /** Align popover to the trigger's right edge (default true). */
  alignRight?: boolean;
  children: ReactNode | ((openMenu: () => void) => ReactNode);
};

type AnchorRect = { x: number; y: number; width: number; height: number };

const MENU_MIN_WIDTH = 188;
const MENU_MAX_WIDTH = 240;
const SCREEN_MARGIN = 14;
const ROW_HEIGHT = 46;

/**
 * Unified dropdown/context menu:
 * - iOS: native UIMenu (preserves iOS 26 Liquid Glass).
 * - Android: crisp custom floating popover card matching TieZ's design language.
 */
export default function AppMenu({
  title,
  actions,
  onSelect,
  openOnLongPress = false,
  alignRight = true,
  children,
}: Props) {
  const { colors, isDark } = useTheme();
  const { triggerHaptic } = useHaptics();
  const reduceMotion = useReduceMotion();
  const triggerRef = useRef<View>(null);
  const [anchor, setAnchor] = useState<AnchorRect | null>(null);
  const anim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (!anchor) return;
    if (reduceMotion) {
      anim.setValue(1);
      return;
    }
    anim.setValue(0);
    Animated.timing(anim, {
      toValue: 1,
      duration: 140,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [anchor, anim, reduceMotion]);

  if (Platform.OS === 'ios') {
    return (
      <MenuView
        shouldOpenOnLongPress={openOnLongPress}
        isAnchoredToRight={alignRight}
        themeVariant={isDark ? 'dark' : 'light'}
        title={title}
        onPressAction={({ nativeEvent }) => onSelect(nativeEvent.event)}
        actions={actions.map((a) => ({
          id: a.id,
          title: a.title,
          subtitle: a.subtitle,
          state: a.state,
          image: a.iosIcon,
          attributes: a.disabled ? { disabled: true } : undefined,
        }))}
      >
        {typeof children === 'function' ? children(() => {}) : children}
      </MenuView>
    );
  }

  const openMenu = () => {
    triggerHaptic('light');
    triggerRef.current?.measureInWindow((x, y, width, height) => {
      setAnchor({ x, y, width, height });
    });
  };

  const closeMenu = () => setAnchor(null);

  const handleChoose = (action: AppMenuAction) => {
    if (action.disabled) return;
    closeMenu();
    setTimeout(() => onSelect(action.id), 16);
  };

  const renderPopover = () => {
    if (!anchor) return null;
    const { width: screenW, height: screenH } = Dimensions.get('window');
    const estimatedHeight =
      (title ? 34 : 0) +
      actions.reduce((sum, a) => sum + (a.subtitle ? ROW_HEIGHT + 12 : ROW_HEIGHT), 0) +
      12;

    const menuWidth = Math.min(MENU_MAX_WIDTH, Math.max(MENU_MIN_WIDTH, Math.min(anchor.width, MENU_MAX_WIDTH)));
    let left = alignRight ? anchor.x + anchor.width - menuWidth : anchor.x;
    left = Math.max(SCREEN_MARGIN, Math.min(left, screenW - menuWidth - SCREEN_MARGIN));

    const spaceBelow = screenH - (anchor.y + anchor.height) - SCREEN_MARGIN;
    const openAbove = spaceBelow < estimatedHeight && anchor.y > estimatedHeight + SCREEN_MARGIN;
    const top = openAbove
      ? Math.max(SCREEN_MARGIN, anchor.y - estimatedHeight - 6)
      : Math.min(screenH - estimatedHeight - SCREEN_MARGIN, anchor.y + anchor.height + 6);

    const translateY = anim.interpolate({
      inputRange: [0, 1],
      outputRange: [openAbove ? 6 : -6, 0],
    });
    const scale = anim.interpolate({
      inputRange: [0, 1],
      outputRange: [0.96, 1],
    });

    return (
      <Modal
        visible
        transparent
        statusBarTranslucent
        animationType="none"
        onRequestClose={closeMenu}
      >
        <Pressable style={styles.backdrop} onPress={closeMenu}>
          <Animated.View
            style={[
              styles.popover,
              {
                top,
                left,
                width: menuWidth,
                backgroundColor: colors.panel,
                borderColor: colors.line,
                opacity: anim,
                transform: [{ translateY }, { scale }],
              },
            ]}
          >
            {title ? (
              <View style={[styles.header, { borderBottomColor: colors.line }]}>
                <Text style={[styles.headerText, { color: colors.mutedText }]} numberOfLines={1}>
                  {title}
                </Text>
              </View>
            ) : null}
            {actions.map((action, idx) => {
              const selected = action.state === 'on';
              return (
                <Fragment key={action.id}>
                  {idx > 0 ? <View style={[styles.divider, { backgroundColor: colors.line }]} /> : null}
                  <Pressable
                    onPress={() => handleChoose(action)}
                    disabled={action.disabled}
                    accessibilityRole="menuitem"
                    accessibilityState={{ selected, disabled: !!action.disabled }}
                    style={({ pressed }) => [
                      styles.item,
                      pressed && !action.disabled && { backgroundColor: colors.fill },
                      action.disabled && { opacity: DISABLED_OPACITY },
                    ]}
                  >
                    {action.androidIcon ? (
                      <Feather
                        name={action.androidIcon}
                        size={16}
                        color={selected ? colors.accent : colors.secondaryText}
                        style={styles.itemIcon}
                      />
                    ) : null}
                    <View style={styles.itemBody}>
                      <Text
                        style={[
                          styles.itemTitle,
                          { color: selected ? colors.accent : colors.text },
                          selected && styles.itemTitleSelected,
                        ]}
                        numberOfLines={1}
                      >
                        {action.title}
                      </Text>
                      {action.subtitle ? (
                        <Text style={[styles.itemSub, { color: colors.mutedText }]} numberOfLines={1}>
                          {action.subtitle}
                        </Text>
                      ) : null}
                    </View>
                    {selected ? (
                      <Feather name="check" size={16} color={colors.accent} />
                    ) : null}
                  </Pressable>
                </Fragment>
              );
            })}
          </Animated.View>
        </Pressable>
      </Modal>
    );
  };

  return (
    <View ref={triggerRef} collapsable={false}>
      {typeof children === 'function' ? (
        children(openMenu)
      ) : (
        <Pressable
          onPress={openOnLongPress ? undefined : openMenu}
          onLongPress={openOnLongPress ? openMenu : undefined}
          delayLongPress={320}
        >
          {children}
        </Pressable>
      )}
      {renderPopover()}
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.14)',
  },
  popover: {
    position: 'absolute',
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
    elevation: 8,
  },
  header: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  headerText: {
    fontSize: 12,
    fontWeight: '500',
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    marginHorizontal: 14,
  },
  item: {
    minHeight: ROW_HEIGHT,
    paddingHorizontal: 14,
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  itemIcon: {
    width: 18,
    textAlign: 'center',
  },
  itemBody: {
    flex: 1,
    minWidth: 0,
  },
  itemTitle: {
    fontSize: 15,
    fontWeight: '400',
  },
  itemTitleSelected: {
    fontWeight: '600',
  },
  itemSub: {
    fontSize: FontSize.min,
    marginTop: 2,
  },
});
