import { t } from '../i18n/core.ts';
// LAN transfer session state machine: pairing, WebSocket lifecycle with
// honest status + reconnect backfill, File-API chunked upload, and safe download.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Image, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Crypto from 'expo-crypto';
import * as Clipboard from 'expo-clipboard';
import { File } from 'expo-file-system';
import * as LegacyFileSystem from 'expo-file-system/legacy';
import * as MediaLibrary from 'expo-media-library';
import * as Sharing from 'expo-sharing';
import { useHaptics } from '../context/HapticContext';
import { showAlert } from '../components/AppDialog';
import { TRANSFER_DOWNLOAD_DIR } from '../lib/blobCache';
import {
  buildTransferUrl,
  clearStoredTransferConnection,
  loadStoredTransferConnection,
  openTransferSocket,
  parseTransferConnection,
  saveStoredTransferConnection,
  type TransferConnection,
} from '../lib/transferConnection';
import {
  clearTransferMediaCache,
  decodeSocketMessage,
  downloadTransferFile,
  encodeSocketMessage,
  fetchTransferMessages,
  probeTransferConnection,
  resolveTransferMedia,
  sanitizeTransferFileName,
  sendTransferText,
  transferFileName,
  TransferHttpError,
  uploadTransferChunk,
  uploadTransferChunkBytes,
} from '../lib/transferApi';
import { loadLanSenderName } from '../lib/sync';
import { TRANSFER_FIXTURE } from '../dev/transferFixture';

const TRANSFER_CHUNK_SIZE = 512 * 1024;
const MAX_RECONNECT_DELAY_MS = 15_000;
const MEDIA_MESSAGE_TYPES: TransferMessage['msg_type'][] = ['image', 'video', 'file'];

export interface TransferMessage {
  id: string | number;
  direction: 'in' | 'out'; // 'in' = PC收到 (Mobile->PC), 'out' = PC发出 (PC->Mobile)
  msg_type: 'text' | 'file' | 'image' | 'video';
  content: string;
  timestamp: number;
  sender_id: string;
  sender_name: string;
  isOptimistic?: boolean;
}

export type TransferLinkStatus =
  | 'booting'
  | 'connecting'
  | 'online'
  | 'reconnecting'
  | 'offline'
  | 'expired';

export function useTransferSession() {
  const { triggerHaptic } = useHaptics();

  const [savedDeviceIp, setSavedDeviceIp] = useState<string | null>(null);
  const [linkStatus, setLinkStatus] = useState<TransferLinkStatus>('booting');
  const [scanning, setScanning] = useState(false);
  const [isRetrying, setIsRetrying] = useState(false);
  const [messages, setMessages] = useState<TransferMessage[]>([]);
  const [resolvedMedia, setResolvedMedia] = useState<Record<string, string>>({});
  const [isUploading, setIsUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [isLoadingHistory, setIsLoadingHistory] = useState(false);
  const [hasLoadedHistory, setHasLoadedHistory] = useState(false);
  const [deviceId, setDeviceId] = useState('');

  const bootGenerationRef = useRef(0);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const shouldReconnectRef = useRef(false);
  const messagesRef = useRef<TransferMessage[]>([]);
  const seenMediaRef = useRef<Set<string>>(new Set());
  const linkStatusRef = useRef<TransferLinkStatus>(linkStatus);

  messagesRef.current = messages;
  linkStatusRef.current = linkStatus;

  const connection = useMemo<TransferConnection | null>(() => {
    if (!savedDeviceIp) return null;
    try {
      return parseTransferConnection(savedDeviceIp);
    } catch {
      return null;
    }
  }, [savedDeviceIp]);

  const resetMediaState = useCallback(() => {
    seenMediaRef.current.clear();
    setResolvedMedia({});
    clearTransferMediaCache();
  }, []);

  const fetchHistory = useCallback(async (conn?: TransferConnection | null) => {
    const target = conn ?? connection;
    if (!target) return;
    setIsLoadingHistory(true);
    try {
      const data = await fetchTransferMessages(target, 0);
      if (Array.isArray(data)) {
        setMessages(data);
      }
    } catch (error) {
      if (error instanceof TransferHttpError && (error.status === 401 || error.status === 403)) {
        shouldReconnectRef.current = false;
        setLinkStatus('expired');
      } else if (__DEV__) {
        console.log('Fetch history failed', error);
      }
    } finally {
      setHasLoadedHistory(true);
      setIsLoadingHistory(false);
    }
  }, [connection]);

  const checkPreviousConnection = useCallback(async () => {
    const generation = ++bootGenerationRef.current;
    try {
      setLinkStatus('booting');
      if (TRANSFER_FIXTURE === 'stale') {
        setSavedDeviceIp('http://192.168.1.20:8090');
        setScanning(false);
        setLinkStatus('offline');
        return;
      }
      const savedValue = await loadStoredTransferConnection();
      if (generation !== bootGenerationRef.current) return;
      if (!savedValue) {
        setScanning(true);
        setLinkStatus('offline');
        return;
      }

      let saved: TransferConnection;
      try {
        saved = parseTransferConnection(savedValue);
      } catch {
        await clearStoredTransferConnection();
        setScanning(true);
        setLinkStatus('offline');
        return;
      }

      setSavedDeviceIp(savedValue);
      setScanning(false);
      setLinkStatus('connecting');
      const probe = await probeTransferConnection(saved, 2500);
      if (generation !== bootGenerationRef.current) return;
      if (probe.ok) setLinkStatus('online');
      else setLinkStatus(probe.expired ? 'expired' : 'offline');
    } catch {
      if (generation === bootGenerationRef.current) {
        setScanning(true);
        setLinkStatus('offline');
      }
    }
  }, []);

  // Init device ID and check saved pairing once on mount.
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let id = await AsyncStorage.getItem('mobile_device_id');
      if (!id) {
        id = Crypto.randomUUID();
        await AsyncStorage.setItem('mobile_device_id', id);
      }
      if (!cancelled) setDeviceId(id);
    })();
    void checkPreviousConnection();

    return () => {
      cancelled = true;
      shouldReconnectRef.current = false;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      wsRef.current?.close();
      wsRef.current = null;
    };
  }, [checkPreviousConnection]);

  // WebSocket session lifecycle: active while paired and not offline/expired/scanning.
  const socketEnabled = Boolean(
    connection &&
    deviceId &&
    !scanning &&
    (linkStatus === 'online' || linkStatus === 'reconnecting'),
  );

  useEffect(() => {
    if (!socketEnabled || !connection || !deviceId) return;

    let disposed = false;
    let hasConnected = false;
    shouldReconnectRef.current = true;
    reconnectAttemptsRef.current = 0;

    void fetchHistory(connection);

    const connect = () => {
      if (disposed || !shouldReconnectRef.current) return;

      const socket = openTransferSocket(connection);
      if (connection.lanKey) socket.binaryType = 'arraybuffer';
      wsRef.current = socket;

      let opened = false;

      socket.onopen = () => {
        if (disposed || wsRef.current !== socket) {
          socket.close();
          return;
        }
        opened = true;
        reconnectAttemptsRef.current = 0;
        setLinkStatus('online');

        if (hasConnected) {
          // Backfill messages sent while the phone was backgrounded or offline.
          const lastId = messagesRef.current.reduce(
            (max, message) => (!message.isOptimistic && typeof message.id === 'number' ? Math.max(max, message.id) : max),
            0,
          );
          fetchTransferMessages(connection, lastId)
            .then((missed: TransferMessage[]) => {
              if (disposed || !Array.isArray(missed) || missed.length === 0) return;
              setMessages((prev) => {
                const known = new Set(prev.map((m) => m.id));
                const added = missed.filter((m) => m.id != null && !known.has(m.id));
                return added.length > 0 ? [...prev, ...added] : prev;
              });
            })
            .catch(() => {});
        }
        hasConnected = true;

        socket.send(encodeSocketMessage(connection, {
          type: 'identity',
          device_id: deviceId,
          device_name: Platform.OS === 'ios' ? 'iPhone' : 'Android Phone',
        }));
      };

      socket.onmessage = (event) => {
        try {
          const msg = decodeSocketMessage(connection, event.data);
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'devices_update') return;
          if (msg.type === 'clear_history') {
            setMessages([]);
            return;
          }
          // Ignore non-chat control messages that lack an id.
          if (msg.id === undefined || msg.id === null) return;

          setMessages((prev) => {
            let filtered = prev.filter((m) => !(m.isOptimistic && m.content === msg.content));
            if (
              msg.sender_id === deviceId &&
              MEDIA_MESSAGE_TYPES.includes(msg.msg_type) &&
              filtered.some((m) => m.isOptimistic)
            ) {
              const optimisticIndex = [...filtered]
                .map((m, index) => ({ m, index }))
                .reverse()
                .find(({ m }) => (
                  m.isOptimistic &&
                  m.sender_id === msg.sender_id &&
                  m.msg_type === msg.msg_type
                ))?.index;

              if (optimisticIndex !== undefined) {
                filtered = filtered.filter((_, index) => index !== optimisticIndex);
              }
            }
            if (filtered.some((m) => m.id === msg.id)) return filtered;
            return [...filtered, msg];
          });
        } catch (error) {
          if (__DEV__) console.warn('Ignored malformed transfer message', error);
        }
      };

      socket.onerror = () => {
        socket.close();
      };

      socket.onclose = () => {
        if (disposed || !shouldReconnectRef.current || wsRef.current !== socket) return;
        const attempt = reconnectAttemptsRef.current++;
        const delay = Math.min(MAX_RECONNECT_DELAY_MS, 750 * (2 ** Math.min(attempt, 5)));

        // Honestly report disconnect instead of keeping a green "已连接" dot.
        setLinkStatus((prev) => (prev === 'expired' || prev === 'offline' ? prev : 'reconnecting'));

        const scheduleRetry = () => {
          if (disposed || !shouldReconnectRef.current) return;
          if (attempt >= 4) {
            setLinkStatus((prev) => (prev === 'expired' ? prev : 'offline'));
            return;
          }
          reconnectTimerRef.current = setTimeout(connect, delay);
        };

        if (opened) {
          scheduleRetry();
          return;
        }

        // Probe why handshake failed (401/403 means desktop restarted and pairing expired).
        probeTransferConnection(connection, 2500).then((probe) => {
          if (disposed || !shouldReconnectRef.current) return;
          if (probe.expired) {
            shouldReconnectRef.current = false;
            setLinkStatus('expired');
          } else {
            scheduleRetry();
          }
        });
      };
    };

    connect();

    return () => {
      disposed = true;
      shouldReconnectRef.current = false;
      if (reconnectTimerRef.current) {
        clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
      const activeSocket = wsRef.current;
      wsRef.current = null;
      activeSocket?.close();
    };
  }, [connection, deviceId, fetchHistory, scanning, socketEnabled]);

  // Re-check link health when returning from background (iOS suspends sockets).
  useEffect(() => {
    let previous = AppState.currentState;
    const sub = AppState.addEventListener('change', (nextState) => {
      const becameActive = previous !== 'active' && nextState === 'active';
      previous = nextState;
      if (!becameActive || !connection || scanning) return;
      const currentStatus = linkStatusRef.current;
      if (currentStatus === 'booting' || currentStatus === 'expired') return;

      const socketOpen = wsRef.current?.readyState === WebSocket.OPEN;
      if (socketOpen && currentStatus === 'online') {
        // Still open; probe lightly to catch half-open sockets and backfill missed messages.
        const lastId = messagesRef.current.reduce(
          (max, m) => (!m.isOptimistic && typeof m.id === 'number' ? Math.max(max, m.id) : max),
          0,
        );
        fetchTransferMessages(connection, lastId)
          .then((missed: TransferMessage[]) => {
            if (!Array.isArray(missed) || missed.length === 0) return;
            setMessages((prev) => {
              const known = new Set(prev.map((m) => m.id));
              const added = missed.filter((m) => m.id != null && !known.has(m.id));
              return added.length > 0 ? [...prev, ...added] : prev;
            });
          })
          .catch((error) => {
            if (error instanceof TransferHttpError && (error.status === 401 || error.status === 403)) {
              shouldReconnectRef.current = false;
              wsRef.current?.close();
              setLinkStatus('expired');
            } else {
              wsRef.current?.close();
            }
          });
      } else if (currentStatus === 'offline') {
        void probeTransferConnection(connection, 2000).then((probe) => {
          if (probe.ok) setLinkStatus('online');
          else if (probe.expired) setLinkStatus('expired');
        });
      }
    });
    return () => sub.remove();
  }, [connection, scanning]);

  // Incrementally resolve ONLY newly arrived media messages (never re-scans old messages).
  useEffect(() => {
    if (!connection) return;
    let cancelled = false;

    for (const item of messages) {
      const needsResolve =
        (item.msg_type === 'image' || ((connection.lanKey || connection.accessToken) && item.msg_type === 'video')) &&
        item.content.startsWith('/download') &&
        !item.isOptimistic;
      if (!needsResolve) continue;
      const key = `${connection.baseUrl}|${item.content}`;
      if (seenMediaRef.current.has(key)) continue;
      seenMediaRef.current.add(key);

      if (!connection.lanKey && !connection.accessToken) {
        Image.prefetch(buildTransferUrl(connection, item.content)).catch(() => {
          seenMediaRef.current.delete(key);
        });
      } else {
        resolveTransferMedia(connection, item.content)
          .then((uri) => {
            if (!cancelled) {
              setResolvedMedia((prev) => (prev[item.content] === uri ? prev : { ...prev, [item.content]: uri }));
            }
          })
          .catch(() => {
            seenMediaRef.current.delete(key);
          });
      }
    }

    return () => {
      cancelled = true;
    };
  }, [messages, connection]);

  const retryConnection = useCallback(async () => {
    if (!savedDeviceIp) return;
    const generation = ++bootGenerationRef.current;
    setIsRetrying(true);
    setScanning(false);
    setLinkStatus('connecting');
    try {
      const probe = await probeTransferConnection(parseTransferConnection(savedDeviceIp), 2500);
      if (generation !== bootGenerationRef.current) return;
      if (probe.ok) {
        triggerHaptic('success');
        setLinkStatus('online');
      } else {
        triggerHaptic('error');
        setLinkStatus(probe.expired ? 'expired' : 'offline');
      }
    } catch {
      if (generation === bootGenerationRef.current) {
        triggerHaptic('error');
        setLinkStatus('offline');
      }
    } finally {
      if (generation === bootGenerationRef.current) setIsRetrying(false);
    }
  }, [savedDeviceIp, triggerHaptic]);

  const startRescan = useCallback(() => {
    bootGenerationRef.current += 1;
    triggerHaptic('light');
    setIsRetrying(false);
    setLinkStatus('offline');
    setScanning(true);
  }, [triggerHaptic]);

  const handleBarcodeScanned = useCallback(async (data: string) => {
    const normalized = String(data ?? '').trim();
    try {
      parseTransferConnection(normalized);
    } catch {
      throw new Error(t("这不是互传二维码，请扫电脑上「局域网互传」的码"));
    }
    bootGenerationRef.current += 1;
    resetMediaState();
    setIsRetrying(false);
    setScanning(false);
    setSavedDeviceIp(normalized);
    setMessages([]);
    setHasLoadedHistory(false);
    setLinkStatus('online');
    await saveStoredTransferConnection(normalized);
  }, [resetMediaState]);

  const clearConnection = useCallback(async () => {
    triggerHaptic('light');
    bootGenerationRef.current += 1;
    shouldReconnectRef.current = false;
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
    wsRef.current?.close();
    wsRef.current = null;
    await clearStoredTransferConnection();
    resetMediaState();
    setSavedDeviceIp(null);
    setScanning(true);
    setLinkStatus('offline');
    setMessages([]);
    setHasLoadedHistory(false);
    setIsLoadingHistory(false);
  }, [resetMediaState, triggerHaptic]);

  const sendText = useCallback(async (rawText: string) => {
    const text = rawText.trim();
    if (linkStatusRef.current !== 'online' || !text || !connection) return false;

    const tempId = Date.now();
    const optimisticMsg: TransferMessage = {
      id: tempId,
      direction: 'in',
      msg_type: 'text',
      content: text,
      timestamp: tempId,
      sender_id: deviceId,
      sender_name: '手机端',
      isOptimistic: true,
    };
    setMessages((prev) => [...prev, optimisticMsg]);
    triggerHaptic();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await sendTransferText(
        connection,
        { content: text, sender_id: deviceId, sender_name: await loadLanSenderName() },
        controller.signal,
      );
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          setLinkStatus('expired');
        }
        const message = await response.text().catch(() => '');
        throw new Error(message || `Send failed with status ${response.status}`);
      }
      return true;
    } catch {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      showAlert(t("发送失败"), t("请检查局域网连接"));
      return false;
    } finally {
      clearTimeout(timer);
    }
  }, [connection, deviceId, triggerHaptic]);

  const uploadFile = useCallback(async (uri: string, name: string, mimeType: string) => {
    if (!connection) {
      showAlert(t("上传失败"), t("连接已失效，请重新扫码"));
      return;
    }
    setIsUploading(true);
    setUploadProgress(0);

    const tempId = Date.now();
    const isImage = mimeType.startsWith('image');
    const isVideo = mimeType.startsWith('video');
    const optimisticMsg: TransferMessage = {
      id: tempId,
      direction: 'in',
      msg_type: isImage ? 'image' : isVideo ? 'video' : 'file',
      content: isImage || isVideo ? uri : name,
      timestamp: tempId,
      sender_id: deviceId,
      sender_name: '手机端',
      isOptimistic: true,
    };
    setMessages((prev) => [...prev, optimisticMsg]);

    try {
      const info = await LegacyFileSystem.getInfoAsync(uri);
      if (!info.exists || typeof info.size !== 'number') {
        throw new Error(t("无法读取文件大小"));
      }

      const totalSize = info.size;
      const senderName = await loadLanSenderName();
      const totalChunks = Math.max(1, Math.ceil(totalSize / TRANSFER_CHUNK_SIZE));
      const uploadId = Crypto.randomUUID();

      // Prefer expo-file-system v19 FileHandle.readBytes to avoid Base64 encode/decode overhead.
      let fileHandle: ReturnType<File['open']> | null = null;
      if (uri.startsWith('file://')) {
        try {
          fileHandle = new File(uri).open();
        } catch {
          fileHandle = null;
        }
      }

      try {
        for (let chunkIndex = 0; chunkIndex < totalChunks; chunkIndex += 1) {
          const position = chunkIndex * TRANSFER_CHUNK_SIZE;
          const length = Math.min(TRANSFER_CHUNK_SIZE, Math.max(0, totalSize - position));
          const metadata = {
            upload_id: uploadId,
            chunk_index: chunkIndex,
            total_chunks: totalChunks,
            file_name: name,
            sender_id: deviceId,
            sender_name: senderName,
            total_size: totalSize,
            content_type: mimeType,
          };

          let response: Response;
          if (fileHandle) {
            const bytes = length === 0 ? new Uint8Array(0) : fileHandle.readBytes(length);
            response = await uploadTransferChunkBytes(connection, metadata, bytes);
          } else {
            const dataBase64 = length === 0
              ? ''
              : await LegacyFileSystem.readAsStringAsync(uri, {
                encoding: LegacyFileSystem.EncodingType.Base64,
                position,
                length,
              });
            response = await uploadTransferChunk(connection, metadata, dataBase64);
          }

          if (!response.ok) {
            if (response.status === 401 || response.status === 403) {
              setLinkStatus('expired');
            }
            const errorText = await response.text().catch(() => '');
            throw new Error(errorText || `Chunk ${chunkIndex + 1} failed with status ${response.status}`);
          }
          setUploadProgress((chunkIndex + 1) / totalChunks);
        }
      } finally {
        fileHandle?.close();
      }

      setUploadProgress(1);
      triggerHaptic('success');
    } catch (error) {
      setMessages((prev) => prev.filter((m) => m.id !== tempId));
      const message = error instanceof Error ? error.message : t("未知错误");
      showAlert(t("上传失败"), t("无法发送文件，请检查电脑端连接状态。\n{0}", message));
    } finally {
      setIsUploading(false);
      setUploadProgress(0);
    }
  }, [connection, deviceId, triggerHaptic]);

  const copyText = useCallback(async (text: string) => {
    await Clipboard.setStringAsync(text);
    triggerHaptic('success');
  }, [triggerHaptic]);

  const downloadMessage = useCallback(async (item: TransferMessage) => {
    if (!connection) {
      showAlert(t("下载失败"), t("连接已失效，请重新扫码"));
      return;
    }

    const displayName = transferFileName(item.content);
    const safeName = sanitizeTransferFileName(displayName);
    const targetUri = `${TRANSFER_DOWNLOAD_DIR}${Date.now()}_${safeName}`;

    try {
      triggerHaptic('medium');
      const localUri = await downloadTransferFile(connection, item.content, targetUri);

      if (item.msg_type === 'image') {
        const { status } = await MediaLibrary.requestPermissionsAsync(true);
        if (status !== 'granted') {
          showAlert(t("权限不足"), t("需要相册写入权限才能保存图片。"));
          return;
        }
        await MediaLibrary.saveToLibraryAsync(localUri);
        await LegacyFileSystem.deleteAsync(localUri, { idempotent: true }).catch(() => {});
        triggerHaptic('success');
        showAlert(t("已存入相册"), t("图片 {0} 已存入系统相册", displayName));
      } else {
        await Sharing.shareAsync(localUri);
      }
    } catch (error) {
      if (error instanceof TransferHttpError && (error.status === 401 || error.status === 403)) {
        setLinkStatus('expired');
        showAlert(t("连接已失效"), t("电脑重新打开了互传，请重新扫码"));
      } else {
        showAlert(t("下载失败"), t("无法拉取文件，请检查局域网连接"));
      }
    }
  }, [connection, triggerHaptic]);

  return {
    savedDeviceIp,
    connection,
    linkStatus,
    scanning,
    isRetrying,
    messages,
    resolvedMedia,
    isUploading,
    uploadProgress,
    isLoadingHistory,
    hasLoadedHistory,
    fetchHistory,
    retryConnection,
    startRescan,
    handleBarcodeScanned,
    clearConnection,
    sendText,
    uploadFile,
    copyText,
    downloadMessage,
  };
}
