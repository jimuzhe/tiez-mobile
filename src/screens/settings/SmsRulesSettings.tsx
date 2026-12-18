import { useLanguage } from '../../i18n/language';
import { t } from '../../i18n/core.ts';
import { useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import { showAlert } from '../../components/AppDialog';
import { useHaptics } from '../../context/HapticContext';
import { monospace } from '../../theme/tokens';
import {
  getSmsCodeRules,
  parseKeywords,
  previewSmsCode,
  saveSmsCodeRules,
  type SmsCodeRules,
} from '../../lib/smsForwarding';
import { Field, FormBlock, Group, Note, PrimaryButton, SettingsPage } from './ui';

type Preview = { code: string | null; patternError: string | null };

/** 识别规则: extra keywords and an optional regex for SMS code forwarding, with a live try-out. */
export default function SmsRulesSettings() {
  useLanguage();
  const { triggerHaptic } = useHaptics();
  const [keywords, setKeywords] = useState('');
  const [pattern, setPattern] = useState('');
  const [sample, setSample] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getSmsCodeRules()
      .then((rules) => {
        setKeywords(rules.keywords.join(' '));
        setPattern(rules.pattern);
      })
      .catch(() => {});
  }, []);

  const rules: SmsCodeRules = useMemo(
    () => ({ keywords: parseKeywords(keywords), pattern: pattern.trim() }),
    [keywords, pattern],
  );

  // The relay's own matcher answers, so what's shown is exactly what would be sent.
  useEffect(() => {
    if (!sample.trim()) {
      setPreview(null);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(() => {
      previewSmsCode(sample, rules).then((next) => { if (!cancelled) setPreview(next); }).catch(() => {});
    }, 250);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [sample, rules]);

  const save = async () => {
    if (saving) return;
    triggerHaptic();
    setSaving(true);
    try {
      await saveSmsCodeRules(rules);
      triggerHaptic('success');
      showAlert(t("已保存"), t("之后收到的短信会按新规则识别。"));
    } catch (error) {
      triggerHaptic('error');
      showAlert(t("正则表达式有误"), error instanceof Error ? error.message : String(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <SettingsPage>
      <Group footer={t("内置规则会找「验证码」「code」等词附近的 4–8 位数字。这里加的词和它们一样生效，用空格或逗号分隔。")}>
        <FormBlock>
          <Field
            label={t("额外关键词")}
            value={keywords}
            onChangeText={setKeywords}
            placeholder={t("例如：取件码 提货码")}
          />
        </FormBlock>
      </Group>

      <Group footer={t("先用这条规则；有括号时只发送第一个括号里的内容，没有括号时发送整段匹配。匹配不到时再用内置规则。")}>
        <FormBlock>
          <Field
            label={t("自定义正则（高级）")}
            value={pattern}
            onChangeText={setPattern}
            placeholder={'code[:：]?\\s*([A-Z0-9]{6})'}
            style={styles.code}
          />
          {preview?.patternError ? <Note tone="danger">{t("正则表达式有误：{0}", preview.patternError)}</Note> : null}
        </FormBlock>
      </Group>

      <Group title={t("试一试")}>
        <FormBlock>
          <Field
            value={sample}
            onChangeText={setSample}
            placeholder={t("粘贴一条短信，看看会发送什么")}
            accessibilityLabel={t("试一试")}
            multiline
            style={styles.sample}
          />
          {preview ? (
            <Note tone={preview.code ? 'muted' : 'warning'}>
              {preview.code ? t("会发送：{0}", preview.code) : t("这条短信不会转发。")}
            </Note>
          ) : null}
          <PrimaryButton label={saving ? t("保存中…") : t("保存")} busy={saving} onPress={() => void save()} />
        </FormBlock>
      </Group>
    </SettingsPage>
  );
}

const styles = StyleSheet.create({
  code: { fontFamily: monospace },
  sample: { minHeight: 96, textAlignVertical: 'top' },
});
