import { t } from '../i18n/core.ts';
// Copy and save actions for a record, shared by the list and the detail sheet.
import * as Clipboard from 'expo-clipboard';
import * as MediaLibrary from 'expo-media-library';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import { imageFileExtensionFromUri, isImageUri, type HomeRecord } from './records';

/** Error whose message is ready to show to the user. */
export class RecordActionError extends Error {
  constructor(readonly title: string, message: string) {
    super(message);
  }
}

/**
 * Puts a record on the clipboard. Returns false for an image that hasn't
 * fully synced (only its preview is known), which can't be copied yet.
 */
export async function copyRecordContent(record: HomeRecord) {
  if (record.kind === 'image') {
    const content = record.content.trim();
    const matched = content.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/);
    if (matched) {
      await Clipboard.setImageAsync(matched[1]);
      return true;
    }
    if (content.startsWith('file://')) {
      const info = await LegacyFileSystem.getInfoAsync(content).catch(() => null);
      if (!info?.exists || info.isDirectory) return false;
      const base64 = await LegacyFileSystem.readAsStringAsync(content, {
        encoding: LegacyFileSystem.EncodingType.Base64,
      });
      await Clipboard.setImageAsync(base64);
      return true;
    }
    return false;
  } else {
    if (record.kind === 'rich' && !record.content.trim()) return false;
    await Clipboard.setStringAsync(record.content);
  }
  return true;
}

export async function saveRecordImage(record: HomeRecord) {
  const imageUri = record.content.trim();
  if (!isImageUri(imageUri)) {
    throw new RecordActionError(t("暂不可保存"), t("这张图片还没有同步完整，暂时无法保存到相册。"));
  }
  // Request write-only photo library permission when supported (avoids asking for full read access on iOS).
  const { status } = await MediaLibrary.requestPermissionsAsync(true);
  if (status !== 'granted') throw new RecordActionError(t("权限不足"), t("需要相册权限才能保存图片。"));

  let assetUri = imageUri;
  let scratchFile: string | null = null;
  const dir = LegacyFileSystem.cacheDirectory ?? LegacyFileSystem.documentDirectory ?? '';
  const fileUri = `${dir}tiez-sync-image-${Date.now()}.${imageFileExtensionFromUri(imageUri)}`;

  try {
    if (imageUri.startsWith('data:image/')) {
      const matched = imageUri.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
      if (!matched) throw new RecordActionError(t("保存失败"), t("图片数据格式不正确"));
      await LegacyFileSystem.writeAsStringAsync(fileUri, matched[2], { encoding: LegacyFileSystem.EncodingType.Base64 });
      scratchFile = fileUri;
      assetUri = fileUri;
    } else if (imageUri.startsWith('http://') || imageUri.startsWith('https://')) {
      assetUri = (await LegacyFileSystem.downloadAsync(imageUri, fileUri)).uri;
      scratchFile = assetUri;
    }
    await MediaLibrary.saveToLibraryAsync(assetUri);
  } finally {
    if (scratchFile) {
      await LegacyFileSystem.deleteAsync(scratchFile, { idempotent: true }).catch(() => {});
    }
  }
}
