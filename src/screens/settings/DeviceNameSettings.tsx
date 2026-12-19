import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { useEffect, useMemo, useState } from 'react';
import { useHaptics } from '../../context/HapticContext';
import { detectModelName, MAX_DEVICE_NAME_CHARS, sanitizeDeviceName } from '../../lib/deviceName';
import { useSettings } from './SettingsModel';
import { Field, FormBlock, Group, PrimaryButton, SecondaryButton, SettingsPage } from './ui';

/** 电脑上显示的名称: optional name the computer shows for this phone. Empty = off. */
export default function DeviceNameSettings() {
  useLanguage();
  const { triggerHaptic } = useHaptics();
  const s = useSettings();
  const [name, setName] = useState(s.syncSettings?.deviceName ?? '');
  const model = useMemo(() => detectModelName(), []);

  useEffect(() => {
    setName(s.syncSettings?.deviceName ?? '');
  }, [s.syncSettings?.deviceName]);

  const save = async () => {
    triggerHaptic();
    await s.savePatch(
      { deviceName: sanitizeDeviceName(name) },
      { alertTitle: t("已保存"), alertMessage: t("电脑上显示的名称已经更新") },
    );
  };

  return (
    <SettingsPage>
      <Group footer={t("从这台手机发到电脑的内容会标注这个名称，方便区分多台手机。留空则统一显示为「手机」。")}>
        <FormBlock>
          <Field
            label={t("名称")}
            value={name}
            onChangeText={setName}
            placeholder={t("留空则显示为「手机」")}
            maxLength={MAX_DEVICE_NAME_CHARS * 2}
            autoCapitalize="words"
          />
          {model && model !== name.trim() ? (
            <SecondaryButton
              icon="smartphone"
              label={t("使用本机型号：{0}", model)}
              onPress={() => {
                triggerHaptic('selection');
                setName(model);
              }}
            />
          ) : null}
          <PrimaryButton label={s.isSaving ? t("保存中…") : t("保存名称")} busy={s.isSaving} onPress={() => void save()} />
        </FormBlock>
      </Group>
    </SettingsPage>
  );
}
