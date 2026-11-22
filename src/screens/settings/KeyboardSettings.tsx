import { Switch } from 'react-native';
import { useSettings } from './SettingsModel';
import { Group, Row, SettingsPage } from './ui';

/** 剪贴板键盘: history in the TieZ keyboard and its automatic WebDAV pull. */
export default function KeyboardSettings() {
  const s = useSettings();
  const busy = s.isTogglingKeyboard || s.isSaving;

  return (
    <SettingsPage>
      <Group footer="在系统「设置 → 通用 → 键盘 → 键盘」添加「TieZ 剪贴板」。开启「键盘自动拉取」和系统的「允许完全访问」后，切到键盘即从你配置的 WebDAV 更新记录。离线时仍可使用缓存。">
        <Row
          icon="clipboard"
          label="键盘剪贴板历史"
          right={
            <Switch
              accessibilityLabel="键盘剪贴板历史"
              value={s.keyboardHistoryEnabled === true}
              disabled={s.keyboardHistoryEnabled === null || busy}
              onValueChange={(v) => void s.toggleKeyboardHistory(v)}
            />
          }
        />
        {s.keyboardHistoryEnabled ? (
          <Row
            icon="refresh-cw"
            label="键盘自动拉取"
            right={
              <Switch
                accessibilityLabel="键盘自动拉取"
                value={s.keyboardAutoRefresh}
                disabled={busy}
                onValueChange={(v) => void s.toggleKeyboardAutoRefresh(v)}
              />
            }
          />
        ) : null}
      </Group>
    </SettingsPage>
  );
}
