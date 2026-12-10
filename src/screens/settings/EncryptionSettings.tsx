import { useEffect, useMemo, useState } from 'react';
import { useHaptics } from '../../context/HapticContext';
import { parseE2eKey } from '../../lib/e2e';
import { useSettings } from './SettingsModel';
import { Field, FormBlock, Group, Note, PrimaryButton, SettingsPage } from './ui';

/** 端到端加密: local draft for the shared key, committed independently. */
export default function EncryptionSettings() {
  const { triggerHaptic } = useHaptics();
  const s = useSettings();
  const [key, setKey] = useState(s.syncSettings?.e2eKey ?? '');

  useEffect(() => {
    setKey(s.syncSettings?.e2eKey ?? '');
  }, [s.syncSettings?.e2eKey]);

  const fingerprint = useMemo(() => parseE2eKey(key)?.fingerprint ?? null, [key]);

  const save = async () => {
    triggerHaptic();
    await s.savePatch({ e2eKey: key.trim() }, { alertTitle: '已保存', alertMessage: '端到端加密设置已经更新' });
  };

  return (
    <SettingsPage>
      <Group footer="开启后，推送到电脑的内容和 WebDAV 同步文件会先在手机上加密，服务器只能看到密文。密钥必须和电脑端一致：扫描电脑端的配置二维码会自动导入，也可以把电脑上显示的密钥粘贴到这里。">
        <FormBlock>
          <Field
            label="密钥"
            value={key}
            onChangeText={(text) => setKey(text.trim())}
            placeholder="留空表示不加密"
            secureTextEntry
          />
          {!!key && !fingerprint ? <Note tone="danger">这不是有效的密钥。</Note> : null}
          {fingerprint ? <Note>密钥指纹 {fingerprint}，应和电脑端「端到端加密」里显示的一致。</Note> : null}
          <PrimaryButton label={s.isSaving ? '保存中…' : '保存加密设置'} busy={s.isSaving} onPress={() => void save()} />
        </FormBlock>
      </Group>
    </SettingsPage>
  );
}
