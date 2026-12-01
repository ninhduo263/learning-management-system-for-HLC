'use client';

import { useCallback, useEffect, useState } from 'react';
import { App, Button, Card, Empty, Select, Spin, Typography } from 'antd';
import { ReloadOutlined } from '@ant-design/icons';
import WatchBoardView from '@/components/WatchBoardView';
import { errorMessage } from '@/lib/api';
import { mentoringWatchApi, type WatchBoard, type WatchListSummary } from '@/services/mentoringApi';

/** Người được chỉ định: xem trạng thái các cặp mentoring được giao theo dõi (không sửa được gì) */
export default function MentoringWatchPage() {
  const { message } = App.useApp();
  const [lists, setLists] = useState<WatchListSummary[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [board, setBoard] = useState<WatchBoard | null>(null);
  const [loading, setLoading] = useState(true);

  // Mỗi lần tải đều hỏi lại quyền: bị gỡ tên hoặc danh sách kết thúc thì xóa ngay dữ liệu đang hiện
  const load = useCallback(async () => {
    try {
      const rows = await mentoringWatchApi.mine();
      const current = rows.find((item) => item._id === selected) ?? rows[0];
      setLists(rows);
      setBoard(current ? await mentoringWatchApi.board(current._id) : null);
    } catch (error) {
      setBoard(null);
      message.error(errorMessage(error, 'Không tải được danh sách theo dõi'));
    } finally {
      setLoading(false);
    }
  }, [message, selected]);

  useEffect(() => {
    let active = true;
    const refresh = () => { if (active) void load(); };
    Promise.resolve().then(refresh);
    const timer = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => { active = false; window.clearInterval(timer); window.removeEventListener('focus', refresh); };
  }, [load]);

  return (
    <div className="space-y-4">
      <Typography.Title level={3} className="!mb-0">Theo dõi cặp mentoring</Typography.Title>
      <Card>
        {loading ? <div className="flex justify-center py-10"><Spin /></div> : !board ? <Empty description="Bạn chưa được chỉ định theo dõi cặp nào" /> : (
          <div className="space-y-4">
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select className="w-full min-w-0 sm:!w-96" value={board._id} onChange={setSelected} options={lists.map((item) => ({ value: item._id, label: item.name }))} />
              <Button icon={<ReloadOutlined />} onClick={() => void load()}>Tải lại</Button>
            </div>
            <WatchBoardView board={board} />
          </div>
        )}
      </Card>
    </div>
  );
}
