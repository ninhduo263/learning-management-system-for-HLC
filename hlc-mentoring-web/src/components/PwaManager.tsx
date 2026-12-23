'use client';

import { useEffect, useState } from 'react';
import { Button } from 'antd';
import { CloseOutlined, DownloadOutlined, ShareAltOutlined } from '@ant-design/icons';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

const DISMISS_KEY = 'hlc_pwa_prompt_dismissed_at';
const DISMISS_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 ngày

function isStandaloneMode() {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function isIosSafari() {
  if (typeof window === 'undefined') return false;
  const ua = window.navigator.userAgent;
  const isIos = /iPhone|iPad|iPod/i.test(ua) || (ua.includes('Macintosh') && 'ontouchend' in document);
  const isOtherIosBrowser = /CriOS|FxiOS|EdgiOS|OPiOS|Zalo/i.test(ua);
  return isIos && !isOtherIosBrowser;
}

function wasRecentlyDismissed() {
  try {
    const raw = localStorage.getItem(DISMISS_KEY);
    if (!raw) return false;
    return Date.now() - Number(raw) < DISMISS_TTL_MS;
  } catch {
    return false;
  }
}

/**
 * Đăng ký Service Worker cho PWA và hiển thị thanh gợi ý cài đặt HLC System
 * lên màn hình chính (1 chạm trên Android/Chrome, hướng dẫn nhanh trên iPhone Safari).
 */
export default function PwaManager() {
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [showIosGuide, setShowIosGuide] = useState(false);
  const [installing, setInstalling] = useState(false);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    // 1. Đăng ký Service Worker (bắt buộc để Android/Chrome cho phép cài như App)
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js', { scope: '/' }).catch(() => undefined);
    }

    // Đã mở dưới dạng App cài sẵn hoặc người dùng mới ẩn gần đây thì không làm phiền
    if (isStandaloneMode() || wasRecentlyDismissed()) return;

    // 2. Android / Chrome / Edge: bắt sự kiện beforeinstallprompt
    const onBeforeInstall = (event: Event) => {
      event.preventDefault();
      setDeferredPrompt(event as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setShowIosGuide(false);
    };

    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);

    // 3. iPhone / iPad Safari: hiện gợi ý "Thêm vào MH chính" sau 2.5 giây
    let iosTimer: number | undefined;
    if (isIosSafari()) {
      iosTimer = window.setTimeout(() => setShowIosGuide(true), 2500);
    }

    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
      if (iosTimer) window.clearTimeout(iosTimer);
    };
  }, []);

  const dismiss = () => {
    try {
      localStorage.setItem(DISMISS_KEY, String(Date.now()));
    } catch { /* bỏ qua */ }
    setDeferredPrompt(null);
    setShowIosGuide(false);
  };

  const handleInstall = async () => {
    if (!deferredPrompt) return;
    setInstalling(true);
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      // Mỗi sự kiện chỉ gọi prompt() được một lần: từ chối thì ẩn luôn, bấm lại sẽ lỗi
      if (choice.outcome === 'accepted') setDeferredPrompt(null);
      else dismiss();
    } catch {
      setDeferredPrompt(null);
    } finally {
      setInstalling(false);
    }
  };

  if (!deferredPrompt && !showIosGuide) return null;

  return (
    <div className="pwa-install-banner" role="dialog" aria-label="Cài đặt ứng dụng HLC System">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src="/icons/icon-192x192.png" alt="HLC System" className="pwa-install-icon" />
      <div className="pwa-install-body">
        <div className="pwa-install-title">Cài HLC System như ứng dụng</div>
        {deferredPrompt ? (
          <div className="pwa-install-desc">Mở toàn màn hình nhanh từ màn hình chính điện thoại.</div>
        ) : (
          <div className="pwa-install-desc">
            Chạm <ShareAltOutlined /> <b>Chia sẻ</b> ở thanh Safari rồi chọn <b>Thêm vào MH chính</b>.
          </div>
        )}
      </div>
      {deferredPrompt && (
        <Button type="primary" size="small" icon={<DownloadOutlined />} loading={installing} onClick={() => void handleInstall()}>
          Cài App
        </Button>
      )}
      <button type="button" className="pwa-install-close" onClick={dismiss} aria-label="Đóng gợi ý cài ứng dụng">
        <CloseOutlined />
      </button>
    </div>
  );
}
