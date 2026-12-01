'use client';

import { Alert, Card, Empty, Tag, Typography } from 'antd';
import {
  PAIR_STATUS_COLOR, PAIR_STATUS_LABEL, REVIEW_STATUS_LABEL, ROLE_STATUS_COLOR, ROLE_STATUS_LABEL, WATCH_TARGET_LABEL,
  formatDateTime, type WatchBoard, type WatchSide
} from '@/services/mentoringApi';

const REVIEW_COLOR = { PENDING: 'gold', APPROVED: 'green', REJECTED: 'red' } as const;

function SideTags({ label, side, strong }: { label: string; side: WatchSide; strong: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      <span className={`w-10 text-xs ${strong ? 'font-semibold' : 'text-gray-500'}`}>{label}</span>
      <Tag className="!m-0" color={ROLE_STATUS_COLOR[side.status]}>{ROLE_STATUS_LABEL[side.status]}</Tag>
      {side.reviewStatus && <Tag className="!m-0" color={REVIEW_COLOR[side.reviewStatus]}>{REVIEW_STATUS_LABEL[side.reviewStatus]}</Tag>}
    </div>
  );
}

/** Trạng thái các cặp của một danh sách theo dõi (chỉ xem) */
export default function WatchBoardView({ board }: { board: WatchBoard }) {
  if (!board.pairs.length) return <Empty description="Danh sách chưa có cặp" />;
  return (
    <div className="space-y-3">
      <Typography.Text type="secondary" className="block text-xs">
        Theo dõi phía {WATCH_TARGET_LABEL[board.targetType]} · Tải lúc {formatDateTime(board.generatedAt)}
      </Typography.Text>
      <div className="grid grid-cols-1 gap-3 xl:grid-cols-3">
        {board.pairs.map((pair) => (
          <Card
            key={pair._id}
            size="small"
            title={<span className="whitespace-normal break-words">{pair.mentor?.fullName ?? '—'} – {pair.mentee?.fullName ?? '—'}</span>}
            extra={pair.status === 'ACTIVE' && (pair.attention.length
              ? <Tag color="red" className="!m-0">Cần chú ý</Tag>
              : pair.months.length
                ? <Tag color="green" className="!m-0">Ổn định</Tag>
                : <Tag className="!m-0">Chưa có buổi</Tag>)}
          >
            <div className="space-y-3">
              <div className="text-xs text-gray-500">
                <div>{pair.code}</div>
                <div>MTO {pair.mentor?.memberCode ?? '—'} · MTE {pair.mentee?.memberCode ?? '—'}</div>
              </div>
              {pair.status !== 'ACTIVE' && (
                <Alert type="warning" showIcon title={pair.status === null ? 'Cặp này đã bị xóa khỏi hệ thống' : 'Cặp này đã kết thúc hoặc được đổi'} />
              )}
              {pair.attention.length > 0 && (
                <Alert type="error" showIcon title={<ul className="m-0 list-none p-0">{pair.attention.map((item) => <li key={item}>{item}</li>)}</ul>} />
              )}
              <div className="text-sm">
                <div><span className="text-gray-500">Buổi gần nhất:</span> {formatDateTime(pair.lastSchedule?.startAt)}</div>
                <div><span className="text-gray-500">Buổi sắp tới:</span> {formatDateTime(pair.nextSchedule?.startAt)}</div>
              </div>
              {pair.months.map((item) => (
                <div key={`${item.year}-${item.month}`} className="space-y-1 rounded border border-slate-200 p-2">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-sm">Tháng {item.month}/{item.year}</strong>
                    <Tag className="!m-0" color={PAIR_STATUS_COLOR[item.pairStatus]}>{PAIR_STATUS_LABEL[item.pairStatus]}</Tag>
                  </div>
                  <div className="text-xs text-gray-500">Lịch: {formatDateTime(item.startAt)}</div>
                  <SideTags label="MTE" side={item.mentee} strong={board.targetType === 'MENTEE'} />
                  <SideTags label="MTO" side={item.mentor} strong={board.targetType === 'MENTOR'} />
                </div>
              ))}
              <div className="text-xs text-gray-500">Dữ liệu cập nhật gần nhất: {formatDateTime(pair.lastUpdatedAt)}</div>
            </div>
          </Card>
        ))}
      </div>
    </div>
  );
}
