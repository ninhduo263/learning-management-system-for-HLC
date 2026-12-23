'use client';
import React, { useEffect, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { App, Badge, Layout, Menu, Button, Drawer, Grid, Modal, DatePicker, Tag } from 'antd';
import {
  DashboardOutlined,
  TeamOutlined,
  LogoutOutlined,
  LockOutlined,
  MenuOutlined,
  UserOutlined,
  CalendarOutlined,
  ClockCircleOutlined,
  ReloadOutlined,
  TrophyOutlined,
  WalletOutlined,
  BookOutlined,
  ApartmentOutlined,
  IdcardOutlined,
  CrownOutlined,
  SolutionOutlined,
  BarChartOutlined,
  AuditOutlined,
  EyeOutlined,
  SafetyCertificateOutlined,
} from '@ant-design/icons';
import type { Dayjs } from 'dayjs';
import dayjs from 'dayjs';
import { apiFetch, apiJson, clearSession, getSessionUser, SESSION_CHANGE_EVENT } from '@/lib/api';
import { getCurrentTime, syncServerTime } from '@/utils/time';
import { proposalApi, type AdminScope } from '@/services/hlcApi';
import { loadAccess } from '@/lib/useAccess';
import { confirmLeave } from '@/lib/unsavedGuard';
import { profileApprovalApi } from '@/services/hlcApi';
import { mentoringWatchApi } from '@/services/mentoringApi';

const { Header, Sider, Content } = Layout;

/**
 * Logo HLC trên menu: logo ngang (hlc-logo-horizontal.png, tạo từ Logo_HLC_text.png với phần chữ đổi sang navy để hiện trên nền trắng).
 * Menu thu gọn chỉ hiện biểu tượng tròn (ảnh vuông).
 */
function BrandLogo({ compact = false }: { compact?: boolean }) {
  /* eslint-disable @next/next/no-img-element */
  return compact
    ? <img className="brand-logo" src="/brand/hlc-logo-256.png" alt="HLC – Happy Leadership Community" width={44} height={44} />
    : <img className="brand-logo-horizontal" src="/brand/hlc-logo-horizontal.png" alt="HLC – Happy Leadership Community" width={1024} height={330} />;
  /* eslint-enable @next/next/no-img-element */
}
const { useBreakpoint } = Grid;

export default function MainLayout({ children }: { children: React.ReactNode }) {
  const [collapsed, setCollapsed] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [currentDateTime, setCurrentDateTime] = useState<Date | null>(null);
  const [mockDate, setMockDate] = useState<string | null>(null);
  const [mockDateSource, setMockDateSource] = useState<'runtime' | 'environment' | 'real'>('real');
  const [mockDateModalOpen, setMockDateModalOpen] = useState(false);
  const [draftMockDate, setDraftMockDate] = useState<Dayjs | null>(null);
  const [savingMockDate, setSavingMockDate] = useState(false);
  const [user, setUser] = useState<{ userId: string; fullName: string; role: 'ADMIN' | 'MENTOR' | 'MENTEE' } | null>(null);
  const [scopes, setScopes] = useState<AdminScope[]>([]);
  const [isGroupLeader, setIsGroupLeader] = useState(false);
  const [actions, setActions] = useState<string[]>([]);
  const [canViewLearningAvg, setCanViewLearningAvg] = useState(false);
  const [proposalAbility, setProposalAbility] = useState({ canPropose: 0, canDecide: 0, pending: 0 });
  const [isWatcher, setIsWatcher] = useState(false);
  const [mustChangePassword, setMustChangePassword] = useState(false);
  const { message, modal } = App.useApp();
  const [canApproveProfile, setCanApproveProfile] = useState(false);
  const [pendingProfile, setPendingProfile] = useState(0);
  /** Chuyển trang: hỏi lưu / bỏ nếu trang hiện tại còn thay đổi chưa lưu */
  const go = async (target: string, replace = false) => {
    if (!(await confirmLeave(modal))) return false;
    if (replace) router.replace(target); else router.push(target);
    return true;
  };
  const router = useRouter();
  const pathname = usePathname();
  const screens = useBreakpoint();
  const isMobile = screens.xs === true;
  /** Điện thoại và máy tính bảng: menu nằm trong ngăn kéo, nhường chỗ cho nội dung */
  const menuInDrawer = screens.lg === false;
  const isMockDateEnabled = mockDate !== null;

  useEffect(() => {
    const updateDateTime = () => setCurrentDateTime(getCurrentTime());
    updateDateTime();
    const timer = window.setInterval(updateDateTime, 1000);
    const handleMockDateChange = () => updateDateTime();
    window.addEventListener('hlc-mock-date-change', handleMockDateChange);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('hlc-mock-date-change', handleMockDateChange);
    };
  }, []);

  // Đăng xuất / đăng nhập tài khoản khác: xóa sạch quyền, menu, huy hiệu của tài khoản trước (không cần tải lại trang)
  useEffect(() => {
    const reset = () => {
      setUser(null);
      setScopes([]);
      setIsGroupLeader(false);
      setActions([]);
      setCanViewLearningAvg(false);
      setIsWatcher(false);
      setProposalAbility({ canPropose: 0, canDecide: 0, pending: 0 });
      setMustChangePassword(false);
      setCanApproveProfile(false);
      setPendingProfile(0);
    };
    window.addEventListener(SESSION_CHANGE_EVENT, reset);
    return () => window.removeEventListener(SESSION_CHANGE_EVENT, reset);
  }, []);

  useEffect(() => {
    if (pathname === '/login') return;
    const savedUser = getSessionUser();
    if (!localStorage.getItem('hlc_token') || !savedUser) {
      clearSession();
      router.replace('/login');
      return;
    }
    let active = true;
    Promise.resolve().then(() => { if (active) setUser(savedUser); });
    return () => { active = false; };
  }, [pathname, router]);

  useEffect(() => {
    if (!user || pathname === '/login') return;
    let active = true;
    const loadMockDate = async () => {
      try {
        const { date, source, now } = await apiJson<{
          date: string | null;
          source: 'runtime' | 'environment' | 'real';
          now: string;
        }>('/time/mock');
        if (!active) return;
        setMockDate(date);
        setMockDateSource(source);
        syncServerTime(now);
        setCurrentDateTime(getCurrentTime());
      } catch (error) {
        if (active) {
          message.error(error instanceof Error ? error.message : 'Không thể đồng bộ ngày giả lập từ máy chủ');
        }
      }
    };
    void loadMockDate();
    return () => { active = false; };
  }, [message, pathname, user]);

  // Quyền quản trị theo phạm vi (mentee/mentor được giao duyệt quỹ, quản lý module, vai trò cấp ban, ủy quyền...)
  useEffect(() => {
    if (!user) return;
    let active = true;
    const refresh = () => loadAccess(true).then((access) => {
      if (!active) return;
      setScopes(access.scopes);
      setIsGroupLeader(access.leaderGroups.length > 0);
      setActions(access.actions ?? []);
      const hasProgressPerm = Object.values(access.moduleAccess ?? {}).some((m) => m.permissions.includes('VIEW_MODULE_PROGRESS'));
      setCanViewLearningAvg(access.scopes.includes('LEARNING') || hasProgressPerm);
      setMustChangePassword(Boolean(access.mustChangePassword));
    }).catch(() => undefined);
    void refresh();
    window.addEventListener('hlc-access-change', refresh);
    return () => { active = false; window.removeEventListener('hlc-access-change', refresh); };
  }, [user]);

  // Duyệt thay đổi hồ sơ nhạy cảm: Admin toàn cục và người được ủy quyền; huy hiệu = số yêu cầu chờ duyệt
  useEffect(() => {
    if (!user) return;
    let active = true;
    const refresh = async () => {
      try {
        const ability = await profileApprovalApi.canApprove();
        if (!active) return;
        setCanApproveProfile(ability.canApprove);
        if (ability.canApprove) {
          const pending = await profileApprovalApi.list('PENDING');
          if (active) setPendingProfile(pending.length);
        }
      } catch { /* bỏ qua */ }
    };
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('hlc-profile-request-change', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('hlc-profile-request-change', refresh); };
  }, [user]);

  // Đề xuất giữa các chức vụ: hiện menu khi được gửi / duyệt, huy hiệu = số đề xuất đang chờ tôi duyệt
  useEffect(() => {
    if (!user) return;
    let active = true;
    const refresh = () => proposalApi.summary().then((summary) => {
      if (active) setProposalAbility({ canPropose: summary.canPropose.length, canDecide: summary.canDecide.length, pending: summary.pendingInbox });
    }).catch(() => undefined);
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('hlc-proposal-change', refresh);
    window.addEventListener('hlc-access-change', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('hlc-proposal-change', refresh); window.removeEventListener('hlc-access-change', refresh); };
  }, [user]);

  // Được chỉ định theo dõi cặp mentoring: hiện menu khi còn danh sách hiệu lực (gỡ tên / kết thúc thì ẩn)
  useEffect(() => {
    if (!user || user.role === 'ADMIN') return;
    let active = true;
    const refresh = () => mentoringWatchApi.mine().then((rows) => { if (active) setIsWatcher(rows.length > 0); }).catch(() => undefined);
    void refresh();
    const timer = window.setInterval(refresh, 60_000);
    return () => { active = false; window.clearInterval(timer); };
  }, [user]);

  // Công tắc "bắt buộc đổi mật khẩu lần đầu" (Admin bật khi lên production): chỉ cho ở trang hồ sơ
  useEffect(() => {
    // Admin dùng trang Tài khoản & bảo mật; trang Hồ sơ chỉ dành cho thành viên
    if (user?.role === 'ADMIN') {
      if (pathname === '/profile' || (mustChangePassword && pathname !== '/account')) router.replace('/account');
    } else if (mustChangePassword && pathname !== '/profile') router.replace('/profile?doiMatKhau=1');
  }, [mustChangePassword, pathname, router, user]);

  // Lối tắt của app (manifest.json) trỏ vào trang Mentee: chuyển sang trang tương ứng của vai trò đang đăng nhập
  useEffect(() => {
    if (!user) return;
    const match = /^\/(mentee|mentor)-(dashboard|mentoring|learning|fund)$/.exec(pathname);
    if (!match || match[1] === user.role.toLowerCase()) return;
    const admin: Record<string, string> = { dashboard: '/admin-dashboard', mentoring: '/admin-mentoring', learning: '/admin-modules', fund: '/admin-fund' };
    router.replace(user.role === 'ADMIN' ? admin[match[2]] : `/${user.role.toLowerCase()}-${match[2]}`);
  }, [user, pathname, router]);

  if (pathname === '/login') return <>{children}</>;
  if (!user) return null;

  const proposalLabel = (text: string) => (
    <span className="flex items-center justify-between gap-2">{text}{proposalAbility.pending > 0 && <Badge count={proposalAbility.pending} size="small" />}</span>
  );

  const profileApprovalLabel = (
    <span className="flex items-center justify-between gap-2">Duyệt hồ sơ{pendingProfile > 0 && <Badge count={pendingProfile} size="small" />}</span>
  );

  const adminMenuItems = [
    { key: 'admin-dashboard', icon: <DashboardOutlined />, label: 'Dashboard tháng' },
    { key: 'admin-mentoring', icon: <TeamOutlined />, label: 'Ghép cặp mentoring' },
    { key: 'admin-points', icon: <TrophyOutlined />, label: 'Điểm phụ cấp' },
    { key: 'admin-fund', icon: <WalletOutlined />, label: 'HLC Fund' },
    { key: 'admin-modules', icon: <BookOutlined />, label: 'Học tập' },
    { key: 'admin-organization', icon: <ApartmentOutlined />, label: 'Tổ chức & phân quyền' },
    { key: 'leader', icon: <CrownOutlined />, label: 'Tiến độ theo nhóm' },
    { key: 'learning-dashboard', icon: <BarChartOutlined />, label: 'Điểm học tập TB' },
    { key: 'proposals', icon: <AuditOutlined />, label: proposalLabel('Đề xuất') },
    { key: 'admin-members', icon: <IdcardOutlined />, label: 'Thành viên & báo cáo' },
    { key: 'profile-approvals', icon: <SafetyCertificateOutlined />, label: profileApprovalLabel },
    { key: 'account', icon: <LockOutlined />, label: 'Tài khoản & bảo mật' },
  ];

  // Trang quản trị mở cho mentor/mentee được giao quyền
  type MenuEntry = { key: string; icon: React.JSX.Element; label: React.ReactNode };
  const scopedMenuItems = ([
    isWatcher && { key: 'mentoring-watch', icon: <EyeOutlined />, label: 'Theo dõi cặp' },
    isGroupLeader && { key: 'leader', icon: <CrownOutlined />, label: 'Nhóm của tôi' },
    scopes.includes('MENTORING') && { key: 'admin-mentoring', icon: <TeamOutlined />, label: 'Quản lý ghép cặp' },
    !scopes.includes('MENTORING') && scopes.includes('MENTORING_VIEW') && { key: 'admin-mentoring', icon: <EyeOutlined />, label: 'Mentoring (chỉ xem)' },
    scopes.includes('POINT') && { key: 'admin-points', icon: <TrophyOutlined />, label: 'Quản lý điểm' },
    scopes.includes('FUND') && { key: 'admin-fund', icon: <WalletOutlined />, label: 'Duyệt HLC Fund' },
    scopes.includes('LEARNING_MODULE') && { key: 'admin-modules', icon: <BookOutlined />, label: 'Quản lý module' },
    (scopes.includes('MENTEE') || actions.includes('VIEW_ACTIVITY_LOG')) && { key: 'admin-organization', icon: <ApartmentOutlined />, label: scopes.includes('MENTEE') ? 'Nhóm MTE' : 'Nhật ký thao tác' },
    canViewLearningAvg && { key: 'learning-dashboard', icon: <BarChartOutlined />, label: 'Điểm học tập TB' },
    (proposalAbility.canPropose > 0 || proposalAbility.canDecide > 0) && { key: 'proposals', icon: <AuditOutlined />, label: proposalLabel('Đề xuất') },
    canApproveProfile && { key: 'profile-approvals', icon: <SafetyCertificateOutlined />, label: profileApprovalLabel },
  ] as (MenuEntry | false)[]).filter((item): item is MenuEntry => Boolean(item));

  const menteeMenuItems = [
    { key: 'mentee-dashboard', icon: <DashboardOutlined />, label: 'Tổng quan' },
    { key: 'mentee-mentoring', icon: <TeamOutlined />, label: 'Mentoring & Recap' },
    { key: 'mentee-learning', icon: <BookOutlined />, label: 'Học tập' },
    { key: 'mentee-fund', icon: <WalletOutlined />, label: 'HLC Fund' },
    ...scopedMenuItems,
    { key: 'profile', icon: <SolutionOutlined />, label: 'Hồ sơ cá nhân' },
  ];

  const mentorMenuItems = [
    { key: 'mentor-dashboard', icon: <DashboardOutlined />, label: 'Tổng quan' },
    { key: 'mentor-mentoring', icon: <TeamOutlined />, label: 'Mentoring & Recap' },
    { key: 'mentor-learning', icon: <BookOutlined />, label: 'Học tập' },
    { key: 'mentor-fund', icon: <WalletOutlined />, label: 'HLC Fund' },
    ...scopedMenuItems,
    { key: 'profile', icon: <SolutionOutlined />, label: 'Hồ sơ cá nhân' },
  ];

  const menuItems = user.role === 'ADMIN' ? adminMenuItems : user.role === 'MENTOR' ? mentorMenuItems : menteeMenuItems;
  const roleTheme = user.role === 'MENTOR' ? 'role-mentor' : user.role === 'MENTEE' ? 'role-mentee' : 'role-admin';
  const roleLabel = user.role === 'MENTOR' ? 'Không gian Mentor' : user.role === 'MENTEE' ? 'Không gian Mentee' : 'Khu vực quản trị';
  const roleTabs = menuItems.slice(0, 4);

  const saveMockDate = async (date: string | null) => {
    setSavingMockDate(true);
    try {
      const result = await apiJson<{ date: string | null; enabled: boolean; now: string }>('/time/mock', {
        method: 'PUT',
        json: { date }
      });
      syncServerTime(result.now);
      message.success(result.enabled
        ? `Đã bật ngày giả lập ${dayjs(result.date).format('DD/MM/YYYY')} cho toàn hệ thống`
        : 'Đã tắt ngày giả lập; toàn hệ thống dùng ngày thật');
      window.location.reload();
    } catch (error) {
      message.error(error instanceof Error ? error.message : 'Không thể cập nhật ngày giả lập');
      setSavingMockDate(false);
    }
  };

  const routeMap: Record<string, string> = {
    'admin-dashboard': '/admin-dashboard',
    'admin-mentoring': '/admin-mentoring',
    'admin-modules': '/admin-modules',
    'admin-fund': '/admin-fund',
    'admin-points': '/admin-points',
    'admin-organization': '/admin-organization',
    'admin-members': '/admin-members',
    'learning-dashboard': '/learning-dashboard',
    proposals: '/proposals',
    'profile-approvals': '/profile-approvals',
    'mentoring-watch': '/mentoring-watch',
    account: '/account',
    'mentor-learning': '/mentor-learning',
    'mentor-fund': '/mentor-fund',
    leader: '/leader',
    profile: '/profile',
    'mentee-dashboard': '/mentee-dashboard',
    'mentee-learning': '/mentee-learning',
    'mentee-mentoring': '/mentee-mentoring',
    'mentee-fund': '/mentee-fund',
    'mentor-dashboard': '/mentor-dashboard',
    'mentor-mentoring': '/mentor-mentoring'
  };

  const navigation = (
    <Menu
      theme="light"
      mode="inline"
      selectedKeys={menuItems.some((item) => routeMap[item.key] === pathname) ? [menuItems.find((item) => routeMap[item.key] === pathname)?.key ?? ''] : []}
      items={menuItems}
      onClick={({ key }) => {
        const target = routeMap[String(key)];
        setDrawerOpen(false);
        void go(target || '/');
      }}
    />
  );

  return (
    <Layout className={`min-h-screen app-shell ${roleTheme}`}>
      {!menuInDrawer && <Sider className="role-sider" collapsible collapsed={collapsed} onCollapse={(value) => setCollapsed(value)} width={260}>
        <div className={`brand-lockup${collapsed ? ' is-collapsed' : ''}`}>
          <BrandLogo compact={collapsed} />
        </div>
        {!collapsed && <div className="role-caption">{roleLabel}</div>}
        {navigation}
      </Sider>}

      <Layout className="min-w-0">
        <Header className="app-header sticky top-0 z-20 px-4 sm:px-6 flex items-center justify-between">
          <div className="flex items-center gap-3 min-w-0">
            {menuInDrawer && <Button aria-label="Mở menu" type="text" size="large" icon={<MenuOutlined />} onClick={() => setDrawerOpen(true)} />}
            <div className="header-title"><span>{roleLabel}</span><strong>Xin chào, {user.fullName.split(' ').slice(-1)[0]}</strong></div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            {user.role === 'ADMIN' ? (
              <Button
                className={`mock-date-button${isMockDateEnabled ? ' is-active' : ''}`}
                icon={isMockDateEnabled ? <CalendarOutlined /> : <ClockCircleOutlined />}
                onClick={() => {
                  setDraftMockDate(isMockDateEnabled && mockDate ? dayjs(mockDate) : dayjs(currentDateTime || new Date()));
                  setMockDateModalOpen(true);
                }}
                aria-label={isMockDateEnabled ? 'Thay đổi ngày giả lập' : 'Mở cài đặt ngày giả lập'}
              >
                <span className="mock-date-caption">
                  {isMockDateEnabled ? (isMobile ? 'Ngày test' : 'Ngày giả lập') : (isMobile ? 'Đặt ngày test' : 'Mô phỏng ngày')}
                </span>
                {currentDateTime
                  ? new Intl.DateTimeFormat('vi-VN', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    ...(!isMockDateEnabled && !isMobile ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
                    timeZone: 'Asia/Ho_Chi_Minh'
                  }).format(currentDateTime)
                  : '--/--/----'}
              </Button>
            ) : (
              <div className={`mock-date-display${isMockDateEnabled ? ' is-active' : ''}`} title={isMockDateEnabled ? `Ngày giả lập toàn hệ thống (${mockDateSource})` : 'Ngày giờ hiện tại'}>
                {isMockDateEnabled ? <CalendarOutlined /> : <ClockCircleOutlined />}
                <span className="mock-date-caption">{isMockDateEnabled ? (isMobile ? 'Ngày test' : 'Ngày giả lập') : (isMobile ? '' : 'Ngày hiện tại')}</span>
                {currentDateTime
                  ? new Intl.DateTimeFormat('vi-VN', {
                    day: '2-digit',
                    month: '2-digit',
                    year: 'numeric',
                    ...(!isMockDateEnabled && !isMobile ? { hour: '2-digit', minute: '2-digit', hour12: false } : {}),
                    timeZone: 'Asia/Ho_Chi_Minh'
                  }).format(currentDateTime)
                  : '--/--/----'}
              </div>
            )}
            <div className="header-user-pill">
              <span className="hidden md:inline text-sm font-semibold text-[#0E1B4D] truncate max-w-48">{user.fullName} <span className="text-[#5A6480] font-normal">({user.userId})</span></span>
              <Tag className="role-tag !m-0"><UserOutlined /> {user.role}</Tag>
            </div>
            <Button
              type="text"
              size={isMobile ? 'large' : 'middle'}
              className="header-logout-btn"
              icon={<LogoutOutlined />}
              onClick={async () => {
                if (!(await confirmLeave(modal))) return;
                const refreshToken = localStorage.getItem('hlc_refresh_token');
                if (refreshToken) {
                  void apiFetch('/auth/logout', { method: 'POST', body: JSON.stringify({ refreshToken }) }).catch(() => undefined);
                }
                clearSession();
                router.replace('/login');
              }}
            >
              <span className="hidden sm:inline">Đăng xuất</span>
            </Button>
          </div>
        </Header>
        {roleTabs.length > 0 && <nav className="role-tabs" aria-label="Điều hướng nhanh">
          {roleTabs.map((item) => {
            const target = routeMap[item.key];
            return <button key={item.key} type="button" className={pathname === target ? 'active' : ''} onClick={() => void go(target)}>{item.icon}<span>{item.label}</span></button>;
          })}
        </nav>}

        <Content className="app-content p-3 sm:p-6 overflow-x-hidden">
          {children}
        </Content>
      </Layout>
      <Drawer title={<span className="brand-lockup !m-0 !h-auto"><BrandLogo /></span>} placement="left" open={drawerOpen} onClose={() => setDrawerOpen(false)} size={280} styles={{ body: { padding: 0 } }} rootClassName={`nav-drawer ${roleTheme}`}>
        {navigation}
      </Drawer>
      <Modal
        title="Giả lập ngày hệ thống"
        open={mockDateModalOpen}
        onCancel={() => setMockDateModalOpen(false)}
        onOk={() => { if (draftMockDate) void saveMockDate(draftMockDate.format('YYYY-MM-DD')); }}
        okText="Áp dụng ngày"
        cancelText="Hủy"
        confirmLoading={savingMockDate}
        okButtonProps={{ disabled: !draftMockDate }}
        destroyOnHidden
      >
        <div className="space-y-3">
          <p>Chọn ngày để kiểm thử các mốc ghép cặp, lịch mentoring và recap. Ngày giả lập sẽ tác động đến toàn bộ người dùng và các quy tắc backend.</p>
          <DatePicker
            className="w-full"
            value={draftMockDate}
            onChange={setDraftMockDate}
            format="DD/MM/YYYY"
            allowClear={false}
            inputReadOnly
          />
          {isMockDateEnabled && (
            <Button
              block
              icon={<ReloadOutlined />}
              loading={savingMockDate}
              onClick={() => void saveMockDate(null)}
            >
              Tắt giả lập, dùng ngày thật
            </Button>
          )}
        </div>
      </Modal>
    </Layout>
  );
}
