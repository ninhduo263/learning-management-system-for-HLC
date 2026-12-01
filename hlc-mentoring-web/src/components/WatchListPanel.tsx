'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, App, Button, DatePicker, Form, Input, Modal, Popconfirm, Radio, Select, Space, Table, Tag, Timeline } from 'antd';
import { PlusOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import WatchBoardView from '@/components/WatchBoardView';
import { errorMessage } from '@/lib/api';
import {
  WATCH_MAX_VIEWERS, WATCH_PAIR_COUNT, WATCH_STATUS, WATCH_TARGET_LABEL, formatDateTime, mentoringWatchApi,
  type SessionView, type WatchBoard, type WatchListView, type WatchLog, type WatchTarget
} from '@/services/mentoringApi';
import { formatDate, memberDirectoryApi, type DirectoryMember } from '@/services/hlcApi';
import { getCurrentTime } from '@/utils/time';

interface Values {
  name: string;
  targetType: WatchTarget;
  pairIds: string[];
  viewerIds: string[];
  startDate: Dayjs;
  endDate?: Dayjs | null;
}

const pairLabel = (pair: { code: string; mentor?: { fullName: string; memberCode: string } | null; mentee?: { fullName: string; memberCode: string } | null }) =>
  `MTO ${pair.mentor?.fullName ?? '—'} (${pair.mentor?.memberCode ?? '—'}) – MTE ${pair.mentee?.fullName ?? '—'} (${pair.mentee?.memberCode ?? '—'}) · ${pair.code}`;

/** Trưởng ban Mentoring / Admin toàn cục: chỉ định cặp và người được theo dõi trạng thái mentoring */
export default function WatchListPanel({ sessions }: { sessions: SessionView[] }) {
  const { message } = App.useApp();
  const [rows, setRows] = useState<WatchListView[]>([]);
  const [members, setMembers] = useState<DirectoryMember[]>([]);
  const [editing, setEditing] = useState<WatchListView | 'new' | null>(null);
  const [saving, setSaving] = useState(false);
  const [board, setBoard] = useState<WatchBoard | null>(null);
  const [history, setHistory] = useState<{ name: string; rows: WatchLog[] } | null>(null);
  const [form] = Form.useForm<Values>();

  const load = useCallback(async () => {
    try {
      setRows(await mentoringWatchApi.list());
    } catch (error) {
      message.error(errorMessage(error, 'Không tải được danh sách theo dõi'));
    }
  }, [message]);

  useEffect(() => {
    let active = true;
    Promise.resolve().then(() => { if (active) void load(); });
    memberDirectoryApi.list().then((list) => { if (active) setMembers(list); }).catch(() => undefined);
    return () => { active = false; };
  }, [load]);

  // Cặp đang hiệu lực của quý + cặp đã có trong danh sách đang sửa (kể cả khi cặp đã kết thúc)
  const pairOptions = useMemo(() => {
    const options = new Map<string, string>();
    for (const item of sessions)
      if (item.pair?.status === 'ACTIVE' && !options.has(item.pair._id))
        options.set(item.pair._id, pairLabel({ code: item.pair.code, mentor: item.mentor, mentee: item.mentee }));
    if (editing && editing !== 'new')
      for (const pair of editing.pairs) if (!options.has(pair._id)) options.set(pair._id, pairLabel(pair));
    return [...options.entries()].map(([value, label]) => ({ value, label }));
  }, [sessions, editing]);

  const viewerOptions = useMemo(() => {
    const options = new Map(members.map((item) => [item._id, `${item.memberCode} – ${item.fullName}`]));
    if (editing && editing !== 'new')
      for (const item of editing.viewers) if (!options.has(item._id)) options.set(item._id, `${item.memberCode} – ${item.fullName}`);
    return [...options.entries()].map(([value, label]) => ({ value, label }));
  }, [members, editing]);

  const open = (row: WatchListView | 'new') => {
    form.resetFields();
    form.setFieldsValue(row === 'new'
      ? { targetType: 'MENTEE', pairIds: [], viewerIds: [], startDate: dayjs(getCurrentTime()) }
      : {
        name: row.name,
        targetType: row.targetType,
        pairIds: row.pairs.map((item) => item._id),
        viewerIds: row.viewers.map((item) => item._id),
        startDate: dayjs(row.startDate),
        endDate: row.endDate ? dayjs(row.endDate) : null
      });
    setEditing(row);
  };

  const save = async (values: Values) => {
    setSaving(true);
    try {
      const body = {
        name: values.name,
        targetType: values.targetType,
        pairIds: values.pairIds,
        viewerIds: values.viewerIds,
        startDate: values.startDate.format('YYYY-MM-DD'),
        endDate: values.endDate ? values.endDate.format('YYYY-MM-DD') : null
      };
      const saved = editing && editing !== 'new' ? await mentoringWatchApi.update(editing._id, body) : await mentoringWatchApi.create(body);
      message.success(`Đã lưu: ${saved.pairs.length} cặp, ${saved.viewers.length} người được xem (hiệu lực ngay)`);
      setEditing(null);
      await load();
    } catch (error) {
      message.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const run = async (action: () => Promise<void>) => {
    try {
      await action();
    } catch (error) {
      message.error(errorMessage(error));
    }
  };

  return (
    <div className="space-y-3">
      <Alert type="info" showIcon title="Người được chỉ định chỉ XEM trạng thái của đúng các cặp trong danh sách"
        description="Họ không thấy nội dung recap, điểm, số điện thoại, địa điểm hay link họp, và không sửa được gì. Gỡ tên hoặc kết thúc danh sách thì mất quyền xem ngay. Mọi thay đổi đều có lịch sử." />
      <div className="flex justify-end">
        <Button type="primary" icon={<PlusOutlined />} onClick={() => open('new')}>Tạo danh sách theo dõi</Button>
      </div>
      <Table<WatchListView>
        rowKey="_id"
        dataSource={rows}
        scroll={{ x: 'max-content' }}
        pagination={{ pageSize: 10, hideOnSinglePage: true }}
        locale={{ emptyText: 'Chưa có danh sách theo dõi nào' }}
        columns={[
          { title: 'Danh sách', render: (_: unknown, row: WatchListView) => <div><strong>{row.name}</strong><div className="text-xs text-gray-500">Tạo bởi {row.createdBy ?? '—'} · {formatDateTime(row.createdAt)}</div>{row.updatedBy && <div className="text-xs text-gray-500">Sửa bởi {row.updatedBy} · {formatDateTime(row.updatedAt)}</div>}</div> },
          { title: 'Đối tượng', render: (_: unknown, row: WatchListView) => <Tag className="!m-0">{WATCH_TARGET_LABEL[row.targetType]}</Tag> },
          { title: 'Cặp', render: (_: unknown, row: WatchListView) => <div className="space-y-1">{row.pairs.map((pair) => <div key={pair._id} className="text-sm">{pair.mentor?.fullName ?? pair.code} – {pair.mentee?.fullName ?? '—'}{pair.status !== 'ACTIVE' && <Tag color="orange" className="!ml-1">{pair.status === null ? 'Đã xóa' : 'Đã kết thúc'}</Tag>}</div>)}</div> },
          { title: 'Người xem', render: (_: unknown, row: WatchListView) => <span title={row.viewers.map((item) => item.fullName).join(', ')}>{row.viewers.length} người</span> },
          { title: 'Thời hạn', render: (_: unknown, row: WatchListView) => `${formatDate(row.startDate)} → ${row.endDate ? formatDate(row.endDate) : 'khi kết thúc'}` },
          { title: 'Trạng thái', render: (_: unknown, row: WatchListView) => <Tag color={WATCH_STATUS[row.status].color} className="!m-0">{WATCH_STATUS[row.status].label}</Tag> },
          {
            title: '', render: (_: unknown, row: WatchListView) => (
              <Space size="small" wrap>
                <Button size="small" onClick={() => void run(async () => setBoard(await mentoringWatchApi.board(row._id)))}>Xem</Button>
                <Button size="small" onClick={() => void run(async () => setHistory({ name: row.name, rows: await mentoringWatchApi.history(row._id) }))}>Lịch sử</Button>
                {row.status !== 'ENDED' && <Button size="small" onClick={() => open(row)}>Sửa</Button>}
                {row.status !== 'ENDED' && (
                  <Popconfirm title="Kết thúc danh sách theo dõi này?" description="Mọi người xem mất quyền ngay và không mở lại được." okText="Kết thúc" cancelText="Không"
                    onConfirm={() => run(async () => { await mentoringWatchApi.end(row._id); message.success('Đã kết thúc danh sách theo dõi'); await load(); })}>
                    <Button size="small" danger>Kết thúc</Button>
                  </Popconfirm>
                )}
              </Space>
            )
          }
        ]}
      />
      <Modal title={editing === 'new' ? 'Tạo danh sách theo dõi' : 'Sửa danh sách theo dõi'} open={editing !== null} onCancel={() => setEditing(null)} onOk={() => form.submit()} okText="Lưu" cancelText="Hủy" confirmLoading={saving} width={720} forceRender>
        <Form form={form} layout="vertical" onFinish={save}>
          <Form.Item name="name" label="Tên / mục đích theo dõi" rules={[{ required: true, whitespace: true, message: 'Nhập tên hoặc mục đích' }]}><Input maxLength={255} placeholder="VD: Hỗ trợ 3 cặp cần chú ý tháng 12" /></Form.Item>
          <Form.Item name="targetType" label="Đối tượng theo dõi" rules={[{ required: true }]} extra="Mục “Cần chú ý” xét recap của phía được chọn.">
            <Radio.Group options={(['MENTEE', 'MENTOR'] as WatchTarget[]).map((value) => ({ value, label: WATCH_TARGET_LABEL[value] }))} />
          </Form.Item>
          <Form.Item name="pairIds" label={`Cặp mentoring (đúng ${WATCH_PAIR_COUNT} cặp)`} rules={[{ required: true, type: 'array', len: WATCH_PAIR_COUNT, message: `Chọn đúng ${WATCH_PAIR_COUNT} cặp` }]}>
            <Select mode="multiple" maxCount={WATCH_PAIR_COUNT} optionFilterProp="label" options={pairOptions} placeholder="Tìm theo tên, mã MTO / MTE hoặc mã cặp" />
          </Form.Item>
          <Form.Item name="viewerIds" label={`Người được xem (tối đa ${WATCH_MAX_VIEWERS})`} rules={[{ required: true, type: 'array', min: 1, message: 'Chọn ít nhất một người' }]}>
            <Select mode="multiple" maxCount={WATCH_MAX_VIEWERS} optionFilterProp="label" options={viewerOptions} placeholder="Tìm theo mã hoặc họ tên" />
          </Form.Item>
          <Space wrap>
            <Form.Item name="startDate" label="Từ ngày" rules={[{ required: true, message: 'Chọn ngày bắt đầu' }]}><DatePicker format="DD/MM/YYYY" /></Form.Item>
            <Form.Item name="endDate" label="Đến ngày (bỏ trống: tới khi kết thúc)" dependencies={['startDate']}
              rules={[({ getFieldValue }) => ({ validator: (_, value?: Dayjs | null) => !value || !value.isBefore(getFieldValue('startDate'), 'day') ? Promise.resolve() : Promise.reject(new Error('Phải từ ngày bắt đầu trở đi')) })]}>
              <DatePicker format="DD/MM/YYYY" placeholder="Chọn ngày" />
            </Form.Item>
          </Space>
        </Form>
      </Modal>
      <Modal title={board?.name} open={board !== null} onCancel={() => setBoard(null)} footer={null} width={1200}>{board && <WatchBoardView board={board} />}</Modal>
      <Modal title={`Lịch sử · ${history?.name ?? ''}`} open={history !== null} onCancel={() => setHistory(null)} footer={null} width={720}>
        <Timeline className="!mt-4" items={(history?.rows ?? []).map((item) => ({ key: item._id, content: <div><div className="text-xs text-gray-500">{formatDateTime(item.createdAt)} · {item.actorName}</div>{item.summary}</div> }))} />
      </Modal>
    </div>
  );
}
