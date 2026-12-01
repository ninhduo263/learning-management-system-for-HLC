'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Alert, App, Button, Card, Checkbox, Form, Input, Modal, Space, Table, Tag, Typography } from 'antd';
import { errorMessage, getSessionUser } from '@/lib/api';
import { useAccess } from '@/lib/useAccess';
import { formatDateTime } from '@/services/mentoringApi';
import { adminAccountApi, passwordApi, type AdminAccount, type SecurityLog, type TemporaryPassword } from '@/services/hlcApi';

type Action = 'create' | 'reset' | 'disable' | 'enable';
type ActionValues = { username: string; email: string; fullname: string; reason: string; verified?: boolean };
const ACTION_TITLE: Record<Action, string> = { create: 'Tạo Admin vận hành', reset: 'Đặt lại mật khẩu', disable: 'Vô hiệu hóa tài khoản', enable: 'Mở lại tài khoản' };

/** Tài khoản & bảo mật của Admin: tự đổi mật khẩu, nhật ký bảo mật; Super Admin quản lý tài khoản Admin vận hành */
export default function AccountPage() {
  const { message } = App.useApp();
  const router = useRouter();
  const access = useAccess();
  const emergency = Boolean(access?.isEmergencyAdmin);
  const ready = Boolean(access?.isSuperAdmin && !access.mustChangePassword);
  const [logs, setLogs] = useState<SecurityLog[]>([]);
  const [accounts, setAccounts] = useState<AdminAccount[]>([]);
  const [saving, setSaving] = useState(false);
  const [target, setTarget] = useState<{ action: Action; account?: AdminAccount } | null>(null);
  const [issued, setIssued] = useState<TemporaryPassword | null>(null);
  const [form] = Form.useForm<{ oldPass: string; newPass: string; confirmPass: string }>();
  const [actionForm] = Form.useForm<ActionValues>();

  // Trang này chỉ dành cho Admin; thành viên đổi mật khẩu ở Hồ sơ cá nhân
  useEffect(() => { if (getSessionUser()?.role !== 'ADMIN') router.replace('/profile'); }, [router]);

  const load = useCallback(async () => {
    if (!ready) return;
    try {
      const [rows, list] = await Promise.all([adminAccountApi.securityLog(), emergency ? adminAccountApi.list() : []]);
      setLogs(rows);
      setAccounts(list);
    } catch (error) {
      message.error(errorMessage(error));
    }
  }, [ready, emergency, message]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    return () => { active = false; };
  }, [load]);

  const run = async (action: () => Promise<void>) => {
    setSaving(true);
    try {
      await action();
    } catch (error) {
      message.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const submit = (values: ActionValues) => run(async () => {
    if (!target) return;
    const id = target.account?._id ?? '';
    if (target.action === 'create') setIssued(await adminAccountApi.create({ username: values.username, email: values.email, fullname: values.fullname, reason: values.reason }));
    else if (target.action === 'reset') setIssued(await adminAccountApi.resetPassword(id, { reason: values.reason, verified: Boolean(values.verified) }));
    else await adminAccountApi.setDisabled(id, target.action === 'disable', values.reason);
    message.success('Đã thực hiện (có ghi nhật ký)');
    setTarget(null);
    await load();
  });
  const open = (action: Action, account?: AdminAccount) => { actionForm.resetFields(); setTarget({ action, account }); };

  if (!access?.isSuperAdmin) return null;
  return (
    <div className="space-y-4">
      <Typography.Title level={3} className="!mb-0">Tài khoản & bảo mật</Typography.Title>
      {access.mustChangePassword && <Alert type="warning" showIcon title="Bạn đang dùng mật khẩu tạm: đổi mật khẩu để tiếp tục" />}
      {emergency && <Alert type="error" showIcon title="Bạn đang dùng Super Admin khẩn cấp" description="Chỉ dùng để khôi phục truy cập hoặc xử lý sự cố. Xong việc hãy đăng xuất." />}
      <Card size="small" title="Đổi mật khẩu của tôi">
        <Form form={form} layout="vertical" className="max-w-md" onFinish={(values) => run(async () => {
          await passwordApi.change(values);
          message.success('Đã đổi mật khẩu; các phiên đăng nhập khác đã bị thu hồi');
          form.resetFields();
          window.dispatchEvent(new Event('hlc-access-change'));
        })}>
          <Form.Item name="oldPass" label="Mật khẩu hiện tại" rules={[{ required: true }]}><Input.Password autoComplete="current-password" /></Form.Item>
          <Form.Item name="newPass" label="Mật khẩu mới" rules={[{ required: true }, { pattern: /^(?=.*[A-Za-z])(?=.*\d).{8,}$/, message: 'Từ 8 ký tự, có cả chữ và số' }]}><Input.Password autoComplete="new-password" /></Form.Item>
          <Form.Item name="confirmPass" label="Nhập lại mật khẩu mới" dependencies={['newPass']} rules={[{ required: true }, ({ getFieldValue }) => ({ validator: (_, value) => !value || value === getFieldValue('newPass') ? Promise.resolve() : Promise.reject(new Error('Mật khẩu nhập lại không khớp')) })]}><Input.Password autoComplete="new-password" /></Form.Item>
          <Button type="primary" htmlType="submit" loading={saving}>Đổi mật khẩu</Button>
        </Form>
      </Card>
      {ready && emergency && (
        <Card size="small" title="Tài khoản Admin" extra={<Button size="small" type="primary" onClick={() => open('create')}>Tạo Admin</Button>}>
          <Table<AdminAccount> rowKey="_id" size="small" pagination={false} dataSource={accounts} scroll={{ x: 'max-content' }} columns={[
            { title: 'Tài khoản', render: (_: unknown, row) => <div><strong>{row.username}</strong><div className="text-xs text-gray-500">{row.fullname}</div></div> },
            { title: 'Loại', render: (_: unknown, row) => row.isSuperAdmin ? <Tag color="red">Super Admin</Tag> : <Tag color="blue">Admin vận hành</Tag> },
            { title: 'Trạng thái', render: (_: unknown, row) => row.disabledAt ? <Tag>Đã vô hiệu hóa</Tag> : row.mustChangePassword ? <Tag color="gold">Chờ đổi mật khẩu</Tag> : <Tag color="green">Đang dùng</Tag> },
            { title: 'Đổi mật khẩu gần nhất', render: (_: unknown, row) => formatDateTime(row.passwordChangedAt) },
            { title: '', render: (_: unknown, row) => row.isSuperAdmin ? null : <Space><Button size="small" onClick={() => open('reset', row)}>Đặt lại mật khẩu</Button><Button size="small" danger={!row.disabledAt} onClick={() => open(row.disabledAt ? 'enable' : 'disable', row)}>{row.disabledAt ? 'Mở lại' : 'Vô hiệu hóa'}</Button></Space> }
          ]} />
        </Card>
      )}
      {ready && (
        <Card size="small" title="Nhật ký bảo mật của tài khoản quản trị">
          <Table<SecurityLog> rowKey="_id" size="small" dataSource={logs} pagination={{ pageSize: 10, hideOnSinglePage: true }} columns={[
            { title: 'Thời điểm', render: (_: unknown, row) => formatDateTime(row.createdAt) },
            { title: 'Người thực hiện', dataIndex: 'actorName' },
            { title: 'Nội dung', dataIndex: 'summary' }
          ]} />
        </Card>
      )}
      <Modal title={target ? `${ACTION_TITLE[target.action]}${target.account ? ` · ${target.account.username}` : ''}` : ''} open={target !== null} onCancel={() => setTarget(null)} onOk={() => actionForm.submit()} okText="Xác nhận" cancelText="Hủy" confirmLoading={saving} forceRender>
        <Form form={actionForm} layout="vertical" onFinish={submit}>
          {target?.action === 'create' && <>
            <Form.Item name="username" label="Tên đăng nhập" rules={[{ required: true, pattern: /^[a-z0-9._-]{3,50}$/, message: 'Chữ thường, số, dấu . _ - (3-50 ký tự)' }]}><Input autoComplete="off" /></Form.Item>
            <Form.Item name="fullname" label="Họ tên người sở hữu" rules={[{ required: true, whitespace: true }]}><Input /></Form.Item>
            <Form.Item name="email" label="Email" rules={[{ required: true, type: 'email' }]}><Input /></Form.Item>
          </>}
          <Form.Item name="reason" label="Lý do" rules={[{ required: true, whitespace: true, message: 'Nhập lý do' }]}><Input.TextArea rows={2} maxLength={500} /></Form.Item>
          {target?.action === 'reset' && <Form.Item name="verified" valuePropName="checked" rules={[{ validator: (_, value) => value ? Promise.resolve() : Promise.reject(new Error('Cần xác minh trước')) }]}><Checkbox>Tôi đã xác minh danh tính người yêu cầu</Checkbox></Form.Item>}
        </Form>
      </Modal>
      <Modal title="Mật khẩu tạm (chỉ hiện một lần)" open={issued !== null} onCancel={() => setIssued(null)} footer={null} mask={{ closable: false }}>
        <p>Tài khoản <strong>{issued?.username}</strong>. Chuyển qua kênh bí mật; phải đổi ở lần đăng nhập đầu.</p>
        <Typography.Text code copyable>{issued?.password ?? ''}</Typography.Text>
      </Modal>
    </div>
  );
}
