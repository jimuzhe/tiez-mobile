import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { useEffect, useMemo, useState } from 'react';
import { useHaptics } from '../../context/HapticContext';
import { parseE2eKey } from '../../lib/e2e';
import { useSettings } from './SettingsModel';
import { Field, FormBlock, Group, Note, PrimaryButton, SettingsPage } from './ui';

/** 端到端加密: local draft for the shared key, committed independently. */
export default function EncryptionSettings() {
  useLanguage();
  const { triggerHaptic } = useHaptics();
  const s = useSettings();
  const [key, setKey] = useState(s.syncSettings?.e2eKey ?? '');

  useEffect(() => {
    setKey(s.syncSettings?.e2eKey ?? '');
  }, [s.syncSettings?.e2eKey]);

  const fingerprint = useMemo(() => parseE2eKey(key)?.fingerprint ?? null, [key]);

  const save = async () => {
    triggerHaptic();
    await s.savePatch({ e2eKey: key.trim() }, { alertTitle: t("已保存"), alertMessage: t("端到端加密设置已经更新") });
  };

  return (
    <SettingsPage>
      <Group footer={t("需与电脑端使用同一把密钥，扫码导入配置时会自动填入。")}>
        <FormBlock>
          <Field
            label={t("密钥")}
            value={key}
            onChangeText={(text) => setKey(text.trim())}
            placeholder={t("留空表示不加密")}
            secureTextEntry
          />
          {!!key && !fingerprint ? <Note tone="danger">{t("这不是有效的密钥。")}</Note> : null}
          {fingerprint ? <Note>{t("密钥指纹 {0}，应和电脑端「端到端加密」里显示的一致。", fingerprint)}</Note> : null}
          <PrimaryButton label={s.isSaving ? t("保存中…") : t("保存加密设置")} busy={s.isSaving} onPress={() => void save()} />
        </FormBlock>
      </Group>
    </SettingsPage>
  );
}
