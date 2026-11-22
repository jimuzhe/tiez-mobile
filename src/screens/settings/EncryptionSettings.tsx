import { useSettings } from './SettingsModel';
import { Field, FormBlock, Group, Note, PrimaryButton, SettingsPage } from './ui';

/** 端到端加密: the shared key, shown only to phones that already have one. */
export default function EncryptionSettings() {
  const s = useSettings();
  const key = s.syncSettings?.e2eKey ?? '';

  return (
    <SettingsPage>
      <Group footer="开启后，推送到电脑的内容和 WebDAV 同步文件会先在手机上加密，服务器只能看到密文。密钥必须和电脑端一致：扫描电脑端的配置二维码会自动导入，也可以把电脑上显示的密钥粘贴到这里。">
        <FormBlock>
          <Field
            label="密钥"
            value={key}
            onChangeText={(text) => void s.updateField('e2eKey', text.trim())}
            placeholder="留空表示不加密"
            secureTextEntry
          />
          {!!key && !s.e2eFingerprint ? <Note tone="danger">这不是有效的密钥。</Note> : null}
          {s.e2eFingerprint ? <Note>密钥指纹 {s.e2eFingerprint}，应和电脑端「端到端加密」里显示的一致。</Note> : null}
          <PrimaryButton label={s.isSaving ? '保存中…' : '保存加密设置'} busy={s.isSaving} onPress={() => void s.saveAll()} />
        </FormBlock>
      </Group>
    </SettingsPage>
  );
}
