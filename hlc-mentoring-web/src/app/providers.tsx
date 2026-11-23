'use client'; // Dòng này bắt buộc phải có ở trên cùng

import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ConfigProvider, App, type ThemeConfig } from 'antd'; // 1. Bổ sung import App
import { useState } from 'react';
import { BRAND } from '@/lib/brand';

const theme: ThemeConfig = {
  token: {
    // Bảng màu thương hiệu: xanh dương đậm cho hành động chính, navy cho chữ (xem lib/brand.ts)
    colorPrimary: BRAND.blue,
    colorInfo: BRAND.blue,
    colorLink: BRAND.blueDeep,
    colorSuccess: '#5B9A2D',
    colorWarning: '#C99200',
    colorError: BRAND.danger,
    colorBgLayout: '#F4F7FB',
    colorBgContainer: BRAND.white,
    colorText: BRAND.navy,
    colorTextHeading: BRAND.navy,
    colorTextSecondary: BRAND.muted,
    colorTextTertiary: BRAND.faint,
    colorTextDescription: BRAND.faint,
    colorBorder: '#CFD9E6',
    colorBorderSecondary: '#E2E9F2',
    borderRadius: 10,
    borderRadiusLG: 16,
    borderRadiusSM: 8,
    boxShadowSecondary: '0 10px 30px rgba(14, 27, 77, 0.08)',
    // Một họ font thống nhất (Nunito, đủ dấu tiếng Việt); chữ lớn hơn mặc định của antd (14px / 12px) để dễ đọc
    fontFamily: 'var(--font-brand), "Segoe UI", system-ui, -apple-system, sans-serif',
    fontSize: 16,
    fontSizeSM: 14,
    fontSizeLG: 18,
    fontSizeHeading1: 34,
    fontSizeHeading2: 28,
    fontSizeHeading3: 24,
    fontSizeHeading4: 20,
    fontSizeHeading5: 17,
    fontWeightStrong: 800,
    controlHeight: 40,
    controlHeightSM: 32,
    controlHeightLG: 46
  },
  components: {
    Card: {
      headerFontSize: 18,
      headerFontSizeSM: 16,
      headerHeight: 58,
      headerHeightSM: 48,
      paddingLG: 22
    },
    Button: {
      fontWeight: 700,
      primaryShadow: '0 2px 6px rgba(17, 114, 186, 0.22)',
      defaultShadow: 'none',
      borderRadius: 10,
      borderRadiusLG: 12
    },
    Input: {
      borderRadius: 10,
      borderRadiusLG: 12
    },
    Select: {
      borderRadius: 10,
      borderRadiusLG: 12
    },
    DatePicker: {
      borderRadius: 10,
      borderRadiusLG: 12
    },
    Table: {
      headerBg: '#F1F6FB',
      headerColor: BRAND.navy,
      headerSplitColor: 'transparent',
      headerBorderRadius: 10,
      rowHoverBg: '#F6FAFE',
      rowSelectedBg: BRAND.skySoft,
      rowSelectedHoverBg: '#D9F0FB',
      cellPaddingBlock: 14,
      cellPaddingBlockMD: 12,
      cellPaddingBlockSM: 10,
      cellFontSize: 15.5,
      cellFontSizeMD: 15.5,
      cellFontSizeSM: 14.5
    },
    Statistic: { titleFontSize: 15, contentFontSize: 30 },
    Tag: { fontSizeSM: 13.5, borderRadiusSM: 8 },
    // Menu tone sáng: nền trắng sạch, chữ navy; mục đang chọn nền xanh dương nhạt, chữ xanh đậm
    Menu: {
      itemHeight: 46,
      itemBg: 'transparent',
      itemColor: BRAND.muted,
      itemHoverColor: BRAND.navy,
      itemHoverBg: '#F1F7FC',
      itemSelectedBg: BRAND.blueSoft,
      itemSelectedColor: BRAND.blueDeep,
      itemActiveBg: BRAND.skySoft,
      itemBorderRadius: 10
    },
    Tabs: {
      itemSelectedColor: BRAND.blueDeep,
      itemColor: BRAND.muted,
      itemHoverColor: BRAND.blue,
      inkBarColor: BRAND.blue,
      titleFontSize: 16
    },
    Segmented: {
      itemSelectedColor: BRAND.navy,
      itemSelectedBg: BRAND.white,
      trackBg: '#EDF2F8',
      borderRadius: 10
    },
    Modal: {
      borderRadiusLG: 18,
      titleFontSize: 19
    },
    Progress: { defaultColor: BRAND.blue, remainingColor: '#E6ECF3' }
  }
};

export default function Providers({ children }: { children: React.ReactNode }) {
  // Khởi tạo QueryClient một lần duy nhất
  const [queryClient] = useState(() => new QueryClient());

  return (
    <QueryClientProvider client={queryClient}>
      <ConfigProvider theme={theme}>
        <App>
          {children}
        </App>
      </ConfigProvider>
    </QueryClientProvider>
  );
}
