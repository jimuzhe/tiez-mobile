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
    const matched = record.content.match(/^data:image\/[a-zA-Z0-9.+-]+;base64,(.+)$/);
    if (!matched) return false;
    await Clipboard.setImageAsync(matched[1]);
  } else {
    await Clipboard.setStringAsync(record.content);
  }
  return true;
}

export async function saveRecordImage(record: HomeRecord) {
  const imageUri = record.content;
  if (!isImageUri(imageUri)) {
    throw new RecordActionError('暂不可保存', '这张图片还没有同步完整，暂时无法保存到相册。');
  }
  const { status } = await MediaLibrary.requestPermissionsAsync();
  if (status !== 'granted') throw new RecordActionError('权限不足', '需要相册权限才能保存图片。');

  let assetUri = imageUri;
  const dir = LegacyFileSystem.cacheDirectory ?? LegacyFileSystem.documentDirectory ?? '';
  const fileUri = `${dir}tiez-sync-image-${Date.now()}.${imageFileExtensionFromUri(imageUri)}`;
  if (imageUri.startsWith('data:image/')) {
    const matched = imageUri.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
    if (!matched) throw new RecordActionError('保存失败', '图片数据格式不正确');
    await LegacyFileSystem.writeAsStringAsync(fileUri, matched[2], { encoding: LegacyFileSystem.EncodingType.Base64 });
    assetUri = fileUri;
  } else if (imageUri.startsWith('http://') || imageUri.startsWith('https://')) {
    assetUri = (await LegacyFileSystem.downloadAsync(imageUri, fileUri)).uri;
  }
  await MediaLibrary.saveToLibraryAsync(assetUri);
}
