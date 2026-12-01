'use client';

import { useEffect, useMemo, useState } from 'react';
import { Alert, App, Card, Checkbox, Divider, Modal, Select, Space, Tag, Typography } from 'antd';
import { errorMessage } from '@/lib/api';
import {
  DEFAULT_FULL_MODULE_PERMISSIONS,
  DEFAULT_GROUP_MODULE_PERMISSIONS,
  MODULE_PERMISSIONS,
  MODULE_PERMISSION_LABEL,
  MODULE_SCOPE_LABEL,
  groupApi,
  learningApi,
  memberDirectoryApi,
  type DirectoryMember,
  type GroupView,
  type LearningModule,
  type ModuleAdminsConfig,
  type ModulePermissionCode
} from '@/services/hlcApi';

/**
 * Chỉ định người quản lý module học tập kèm quyền con động và phạm vi dữ liệu:
 * 1. Quản lý toàn module (chức vụ "Admin module <tên>"): thao tác trên mọi thành viên của module theo các quyền được tích.
 * 2. Phụ trách theo nhóm MTE ("Phụ trách nhóm MTE · <tên>"): dành cho các Nhóm trưởng / Nhóm phó cụ thể chỉ cần chấm bài
 *    và xem tiến độ của các nhóm MTE mà họ phụ trách (nếu phụ trách nhiều nhóm thì chấm được tất cả các nhóm đó).
 * Cả hai chức vụ đều ánh xạ sang tab "Chức vụ & quyền" và sửa được hai chiều.
 */
export default function ModuleAdminsModal({
  module,
  onClose,
  onSaved
}: {
  module: LearningModule | null;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { message } = App.useApp();
  const [config, setConfig] = useState<ModuleAdminsConfig | null>(null);
  const [fullIds, setFullIds] = useState<string[]>([]);
  const [fullPerms, setFullPerms] = useState<ModulePermissionCode[]>(DEFAULT_FULL_MODULE_PERMISSIONS);
  const [groupIds, setGroupIds] = useState<string[]>([]);
  const [groupPerms, setGroupPerms] = useState<ModulePermissionCode[]>(DEFAULT_GROUP_MODULE_PERMISSIONS);
  const [members, setMembers] = useState<DirectoryMember[]>([]);
  const [mteGroups, setMteGroups] = useState<GroupView[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!module) return;
    let active = true;
    Promise.resolve()
      .then(() => {
        if (active) setLoading(true);
        return Promise.all([
          learningApi.moduleAdmins(module._id),
          memberDirectoryApi.list(),
          groupApi.list().catch(() => [] as GroupView[])
        ]);
      })
      .then(([current, all, groups]) => {
        if (!active) return;
        setConfig(current);
        setFullIds(current.members.map((item) => item._id));
        setFullPerms(current.permissions?.length ? current.permissions : DEFAULT_FULL_MODULE_PERMISSIONS);
        setGroupIds(current.groupMembers.map((item) => item._id));
        setGroupPerms(current.groupPermissions?.length ? current.groupPermissions : DEFAULT_GROUP_MODULE_PERMISSIONS);
        setMembers(all.filter((item) => item.status === 'ACTIVE'));
        setMteGroups(groups.filter((g) => g.isActive && (g.groupKind ?? 'MENTEE') === 'MENTEE'));
      })
      .catch((error) => message.error(errorMessage(error)))
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [module, message]);

  // Map memberId -> các nhóm MTE mà người đó đang làm Leader / Phó nhóm / giữ chức vụ
  const managedMteByMember = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const grp of mteGroups) {
      const holders = [
        ...(grp.leader ? [grp.leader._id] : []),
        ...(grp.deputy ? [grp.deputy._id] : []),
        ...((grp.roles ?? []).filter((h) => h.isActive).map((h) => h.memberId))
      ];
      for (const mid of new Set(holders)) {
        const list = map.get(mid) ?? [];
        if (!list.includes(grp.name)) list.push(grp.name);
        map.set(mid, list);
      }
    }
    return map;
  }, [mteGroups]);

  const memberOptions = useMemo(
    () => members.map((item) => {
      const mteNames = managedMteByMember.get(item._id);
      return {
        value: item._id,
        label: `${item.memberCode} – ${item.fullName}${mteNames?.length ? ` (Phụ trách: ${mteNames.join(', ')})` : ''}`
      };
    }),
    [members, managedMteByMember]
  );

  // Ưu tiên hiển thị những người đang phụ trách nhóm MTE lên đầu danh sách chọn theo nhóm
  const groupLeaderOptions = useMemo(() => {
    const sorted = [...members].sort(
      (a, b) => Number((managedMteByMember.get(b._id)?.length ?? 0) > 0) - Number((managedMteByMember.get(a._id)?.length ?? 0) > 0)
    );
    return sorted.map((item) => {
      const mteNames = managedMteByMember.get(item._id);
      return {
        value: item._id,
        label: `${item.memberCode} – ${item.fullName}${mteNames?.length ? ` (Nhóm MTE: ${mteNames.join(', ')})` : ' (Chưa phụ trách nhóm MTE)'}`
      };
    });
  }, [members, managedMteByMember]);

  const permissionCheckboxOptions = MODULE_PERMISSIONS.map((value) => ({
    value,
    label: MODULE_PERMISSION_LABEL[value]
  }));

  const save = async () => {
    if (!module) return;
    if (fullIds.length > 0 && !fullPerms.length) {
      message.warning('Chọn ít nhất 1 quyền cho người quản lý toàn module');
      return;
    }
    if (groupIds.length > 0 && !groupPerms.length) {
      message.warning('Chọn ít nhất 1 quyền cho người phụ trách theo nhóm MTE');
      return;
    }
    setSaving(true);
    try {
      await learningApi.saveModuleAdmins(module._id, {
        memberIds: fullIds,
        permissions: fullPerms,
        groupMemberIds: groupIds,
        groupPermissions: groupPerms
      });
      window.dispatchEvent(new Event('hlc-access-change'));
      message.success(`Đã lưu phân quyền động cho module "${module.name}"`);
      onSaved();
      onClose();
    } catch (error) {
      message.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={module ? `Phân quyền quản lý module · ${module.name}` : ''}
      open={Boolean(module)}
      onCancel={onClose}
      onOk={save}
      okText="Lưu phân quyền"
      confirmLoading={saving || loading}
      width={720}
      destroyOnHidden
    >
      <div className="space-y-3">
        <Alert
          type="info"
          showIcon
          title="Ánh xạ tự động sang Chức vụ & quyền"
          description="Mọi cấu hình bên dưới được lưu động thành chức vụ riêng của module trong tab Tổ chức & phân quyền → Chức vụ & quyền (có thể chỉnh sửa từ cả hai nơi). Tab Cấu hình module và Thư viện sách tự động ẩn với người không được bật quyền tương ứng."
        />

        {Boolean(config?.inheritedRoles?.length) && (
          <Card size="small" className="bg-blue-50/40 border-blue-100">
            <Typography.Text strong className="text-xs text-blue-900">
              Chức vụ chung đang được bật quyền trên module này (cấu hình tại tab Chức vụ &amp; quyền):
            </Typography.Text>
            <div className="mt-1.5 space-y-1">
              {config!.inheritedRoles.map((role) => (
                <div key={role._id} className="flex flex-wrap items-center gap-1 text-xs">
                  <Tag color="geekblue" className="!m-0">{role.name}</Tag>
                  <Tag color={role.scope === 'OWN_MTE_GROUPS' ? 'cyan' : 'blue'} className="!m-0">
                    {MODULE_SCOPE_LABEL[role.scope]}
                  </Tag>
                  {role.permissions.map((perm) => (
                    <Tag key={perm} className="!m-0">{MODULE_PERMISSION_LABEL[perm] ?? perm}</Tag>
                  ))}
                </div>
              ))}
            </div>
          </Card>
        )}

        <Card size="small" title={<span>1. Quản lý trên toàn module <Tag color="blue" className="ml-1">Mọi nhóm</Tag></span>}>
          <div className="space-y-3">
            <div>
              <Typography.Text strong className="text-sm">
                Người giữ chức vụ “Admin module {module?.name ?? ''}”
              </Typography.Text>
              <Select
                mode="multiple"
                className="mt-1 w-full"
                placeholder="Chọn thành viên quản lý chung toàn module"
                value={fullIds}
                onChange={setFullIds}
                optionFilterProp="label"
                options={memberOptions}
              />
            </div>
            <div>
              <Typography.Text strong className="text-sm">Được quản lý những phần nào trong module:</Typography.Text>
              <Checkbox.Group
                className="mt-1.5 flex flex-col gap-1.5"
                value={fullPerms}
                onChange={(vals) => setFullPerms(vals as ModulePermissionCode[])}
                options={permissionCheckboxOptions}
              />
            </div>
          </div>
        </Card>

        <Divider className="!my-1" />

        <Card size="small" title={<span>2. Chỉ định riêng theo nhóm MTE phụ trách <Tag color="cyan" className="ml-1">Chỉ nhóm MTE của mình</Tag></span>}>
          <div className="space-y-3">
            <Typography.Text type="secondary" className="block text-xs">
              Dành cho một số Nhóm trưởng / Nhóm phó cụ thể cần chấm bài học tập của đúng nhóm MTE mình phụ trách (nếu một người phụ trách nhiều nhóm MTE thì hệ thống tự gộp tất cả các nhóm đó; bài của nhóm khác sẽ không hiển thị).
            </Typography.Text>
            <div>
              <Typography.Text strong className="text-sm">
                Người giữ chức vụ “Phụ trách nhóm MTE · {module?.name ?? ''}”
              </Typography.Text>
              <Select
                mode="multiple"
                className="mt-1 w-full"
                placeholder="Chọn Nhóm trưởng / Nhóm phó cần cấp quyền ở module này"
                value={groupIds}
                onChange={setGroupIds}
                optionFilterProp="label"
                options={groupLeaderOptions}
              />
            </div>
            <div>
              <Space align="baseline" wrap>
                <Typography.Text strong className="text-sm">Quyền trong nhóm MTE phụ trách:</Typography.Text>
                <Typography.Text type="secondary" className="text-xs">(Khuyến nghị chỉ bật Xem tiến độ &amp; Duyệt bài)</Typography.Text>
              </Space>
              <Checkbox.Group
                className="mt-1.5 flex flex-col gap-1.5"
                value={groupPerms}
                onChange={(vals) => setGroupPerms(vals as ModulePermissionCode[])}
                options={permissionCheckboxOptions}
              />
            </div>
          </div>
        </Card>
      </div>
    </Modal>
  );
}
