"use client";

import {
  ArrowRightOutlined,
  BookOutlined,
  TeamOutlined,
  TrophyOutlined,
  WalletOutlined,
} from "@ant-design/icons";
import { useRouter } from "next/navigation";

const PILLARS = [
  {
    icon: <TeamOutlined />,
    title: "Mentoring & Recap",
    desc: "Đặt lịch hẹn hàng tháng, ghi lại bài học sau mỗi buổi gặp cùng mentor.",
    tone: "blue",
  },
  {
    icon: <BookOutlined />,
    title: "Học tập định kỳ",
    desc: "Nộp bài theo chu kỳ, theo dõi tiến độ và nhận phản hồi từ ban học tập.",
    tone: "sky",
  },
  {
    icon: <WalletOutlined />,
    title: "HLC Fund",
    desc: "Gửi minh chứng đóng góp và theo dõi sổ quỹ minh bạch theo từng tuần.",
    tone: "green",
  },
  {
    icon: <TrophyOutlined />,
    title: "Điểm phụ cấp",
    desc: "Tổng hợp điểm hoạt động và phụ cấp hàng tháng rõ ràng, đối chiếu dễ dàng.",
    tone: "yellow",
  },
] as const;

export default function Home() {
  const router = useRouter();

  const openMentoring = () => {
    const savedUser = localStorage.getItem("hlc_user");
    if (!savedUser) {
      router.replace("/login");
      return;
    }

    try {
      const user = JSON.parse(savedUser) as { role?: string };
      const route = user.role === "ADMIN"
        ? "/admin-dashboard"
        : user.role === "MENTOR"
          ? "/mentor-dashboard"
          : "/mentee-dashboard";
      router.push(route);
    } catch {
      router.replace("/login");
    }
  };

  return (
    <div className="dashboard-shell">
      <section className="welcome-card">
        <div className="welcome-copy">
          <span className="eyebrow">Cộng đồng Happy Leadership</span>
          <h1>Kết nối, rèn luyện và đồng hành cùng nhau mỗi tháng.</h1>
          <p>
            Không gian tập trung của HLC giúp mentor, mentee và ban điều hành
            theo dõi lịch mentoring, bài học tập, sổ quỹ và điểm phụ cấp trong một nơi.
          </p>
          <button className="primary-action" type="button" onClick={openMentoring}>
            Vào không gian làm việc <ArrowRightOutlined />
          </button>
        </div>

        <div className="welcome-pillars" aria-label="Các phân hệ chính">
          {PILLARS.map((item) => (
            <div key={item.title} className={`pillar-card pillar-${item.tone}`}>
              <span className="pillar-icon">{item.icon}</span>
              <div>
                <strong>{item.title}</strong>
                <p>{item.desc}</p>
              </div>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}