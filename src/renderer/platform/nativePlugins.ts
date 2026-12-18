/**
 * Custom native mobile Capacitor plugins implemented under Android/iOS native hosts.
 */
import { registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import type { DownloadTask, OfflineVideoItem } from '../../shared/types';

export interface HelixSecureStoragePlugin {
  /** Read an encrypted secret from hardware/OS keystore storage. */
  getSecret(options: { key: string }): Promise<{ value: string | null }>;
  /** Encrypt and store a secret in hardware/OS keystore storage. */
  setSecret(options: { key: string; value: string }): Promise<void>;
  /** Remove a stored secret key if present. */
  removeSecret(options: { key: string }): Promise<void>;
}

export interface HelixSafeBrowserSessionInfo {
  userAgent: string;
  cookieHeader: string;
}

export interface HelixSafeBrowserOpenResult extends HelixSafeBrowserSessionInfo {
  closed: boolean;
}

export interface HelixSafeBrowserPlugin {
  getSessionInfo(): Promise<HelixSafeBrowserSessionInfo>;
  clearCookies(): Promise<void>;
  openBrowser(options?: { url?: string; title?: string }): Promise<HelixSafeBrowserOpenResult>;
}

export interface HelixDownloadsStartOptions {
  videoId: number;
  title: string;
  qualityLabel: string;
  url: string;
  pageUrl: string;
  thumbUrl: string;
  durationSec: number;
  durationText: string;
  tags: string[];
  categories: string[];
  models: string[];
  maxConcurrentDownloads: number;
}

export interface HelixDownloadsPlugin {
  start(options: HelixDownloadsStartOptions): Promise<{ task: DownloadTask }>;
  cancel(options: { taskId: string }): Promise<void>;
  pause(options: { taskId: string }): Promise<void>;
  resume(options: { taskId: string }): Promise<void>;
  retry(options: { taskId: string }): Promise<void>;
  remove(options: { taskId: string }): Promise<void>;
  clearFinished(): Promise<void>;
  list(): Promise<{ tasks: DownloadTask[] }>;
  openFolder(options: { taskId: string }): Promise<void>;
  getOfflineLibrary(): Promise<{ offline: OfflineVideoItem[] }>;
  deleteOffline(options: { videoId: number }): Promise<{ offline: OfflineVideoItem[] }>;
  addListener(
    eventName: 'downloadProgress',
    listenerFunc: (payload: { tasks: DownloadTask[] }) => void
  ): Promise<PluginListenerHandle>;
}

export const HelixSecureStorage =
  registerPlugin<HelixSecureStoragePlugin>('HelixSecureStorage');

export const HelixSafeBrowser =
  registerPlugin<HelixSafeBrowserPlugin>('HelixSafeBrowser');

export const HelixDownloads =
  registerPlugin<HelixDownloadsPlugin>('HelixDownloads');
